import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";

export const bun = process.execPath;

const terminalColors: Record<string, number> = {
  START: 94,
  INFO: 94,
  RUN: 36,
  PASS: 32,
  READY: 32,
  WARN: 33,
  FAIL: 31,
};

export function workflowEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "TMPDIR",
    "TERM",
    "NO_COLOR",
    "SSH_AUTH_SOCK",
    "SystemRoot",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "no_proxy",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "NODE_EXTRA_CA_CERTS",
    "CI",
    "GITHUB_ACTIONS",
  ]) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return { ...env, LC_ALL: "C", COMPOSE_DISABLE_ENV_FILE: "1" };
}

export interface CommandOptions {
  cwd?: string;
  env?: Record<string, string>;
  quiet?: boolean;
  stdin?: Blob;
  stdout?: number;
  // A safe description for the log. The subprocess arguments stay private.
  displayCommand?: string;
}

interface StepResult {
  name: string;
  result: "PASS" | "FAIL";
  durationMs: number;
}

export interface WorkflowReport {
  steps: StepResult[];
  state: string;
  ready?: { url: string; revision: string };
}

function seconds(durationMs: number) {
  return `${(durationMs / 1000).toFixed(1)}s`;
}

export class Workflow {
  readonly env = workflowEnv();
  readonly secrets = new Set<string>();
  nextAction = "Review the log, resolve the error, and run the command again.";
  state = "No development services or database were changed.";
  step = "Startup";
  updateLockFd?: number;
  ready?: WorkflowReport["ready"];
  private readonly started = performance.now();
  private readonly results: StepResult[] = [];
  private stepStarted?: number;
  private readonly color = Boolean(
    process.stdout.isTTY && process.env.TERM !== "dumb" && !process.env.NO_COLOR,
  );

  constructor(readonly logPath: string) {
    mkdirSync(dirname(logPath), { recursive: true, mode: 0o700 });
    this.log(`[INFO] Run log: ${logPath}`);
  }

  redact(message: string) {
    let safe = message
      .replace(/([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/gi, "$1[REDACTED]@")
      .replace(
        /((?:password|token|secret|csrf_key|authorization)\s*[":=]+\s*["']?)[^\s"',}]+/gi,
        "$1[REDACTED]",
      );
    for (const secret of this.secrets) {
      if (secret) safe = safe.replaceAll(secret, "[REDACTED]");
    }
    return safe;
  }

  private plain(message: string) {
    return this.redact(stripVTControlCharacters(message).replaceAll("\r", ""));
  }

  private paint(message: string, label?: string) {
    const color = label && this.color ? terminalColors[label] : undefined;
    return color ? `\x1b[${color}m${message}\x1b[0m` : message;
  }

  private append(safe: string) {
    appendFileSync(this.logPath, `${new Date().toISOString()} ${safe}\n`, { mode: 0o600 });
  }

  log(message: string, display = true) {
    const plain = this.plain(message);
    const safe = /^\s*(?:warning[: ]|\(!\)|⚠)/i.test(plain) ? `[WARN] ${plain.trimStart()}` : plain;
    if (display) console.log(this.paint(safe, /^\[([A-Z]+)\]/.exec(safe)?.[1]));
    this.append(safe);
  }

  stage(step: string, nextAction: string) {
    this.done();
    this.step = step;
    this.nextAction = nextAction;
    this.stepStarted = performance.now();
    this.log(`[START] ${step}`);
  }

  done() {
    if (this.stepStarted === undefined) return;
    const durationMs = performance.now() - this.stepStarted;
    this.results.push({ name: this.step, result: "PASS", durationMs });
    this.stepStarted = undefined;
    this.log(`[PASS] ${this.step} (${seconds(durationMs)})`);
  }

  failure(error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    const name = this.stepStarted === undefined ? "Finalize workflow" : this.step;
    const now = performance.now();
    this.results.push({ name, result: "FAIL", durationMs: now - (this.stepStarted ?? now) });
    this.stepStarted = undefined;
    this.log(
      `[FAIL] ${name}\nReason: ${reason}\nState: ${this.state}\nNext action: ${this.nextAction}\nLog: ${this.logPath}`,
    );
  }

  getReport(): WorkflowReport {
    const ready = this.ready && {
      url: this.plain(this.ready.url),
      revision: this.plain(this.ready.revision),
    };
    return { steps: this.results, state: this.plain(this.state), ready };
  }

  addReport({ steps, state, ready }: WorkflowReport) {
    this.results.push(...steps);
    this.state = state;
    this.ready = ready;
  }

  printSummary(exitCode: number) {
    const heading = `RUN SUMMARY — ${exitCode === 0 ? "PASSED" : "FAILED"}`;
    const total = seconds(performance.now() - this.started);
    const rows = this.results.map(({ name, result, durationMs }) => ({
      name: this.plain(name),
      result,
      time: seconds(durationMs),
    }));
    const stepWidth = Math.max("Step".length, ...rows.map(({ name }) => name.length));
    const timeWidth = Math.max("Time".length, ...rows.map(({ time }) => time.length));
    const footer =
      exitCode !== 0
        ? [`State: ${this.plain(this.state)}`]
        : this.ready
          ? [`URL: ${this.plain(this.ready.url)}`, `Revision: ${this.plain(this.ready.revision)}`]
          : [];

    const render = (colored: boolean) =>
      [
        "",
        colored ? this.paint(heading, exitCode === 0 ? "PASS" : "FAIL") : heading,
        "",
        `${"Step".padEnd(stepWidth)}  Result  ${"Time".padStart(timeWidth)}`,
        `${"-".repeat(stepWidth)}  ------  ${"-".repeat(timeWidth)}`,
        ...rows.map(({ name, result, time }) => {
          const status = result.padEnd("Result".length);
          return `${name.padEnd(stepWidth)}  ${colored ? this.paint(status, result) : status}  ${time.padStart(timeWidth)}`;
        }),
        "",
        `Total: ${total}`,
        ...footer,
        `Log: ${this.plain(this.logPath)}`,
      ].join("\n");
    console.log(render(this.color));
    this.append(render(false));
  }

  async run(
    args: string[],
    { cwd, env = this.env, quiet, stdin, stdout, displayCommand }: CommandOptions = {},
  ) {
    if (displayCommand) this.log(`[RUN] ${displayCommand}`, !quiet);
    const child = Bun.spawn(args, {
      cwd,
      env,
      stdio: [
        stdin ?? "ignore",
        stdout ?? "pipe",
        "pipe",
        ...(this.updateLockFd !== undefined ? [this.updateLockFd] : []),
      ],
    });
    const capture = async (stream: ReadableStream<Uint8Array> | undefined, report: boolean) => {
      if (!stream) return "";
      let pending = "";
      let captured = "";
      const decoder = new TextDecoder();
      const reader = stream.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        const chunk = decoder.decode(value, { stream: !done });
        const lines = (pending + chunk).split("\n");
        pending = lines.pop() ?? "";
        if (report) for (const line of lines) this.log(line, !quiet);
        captured += chunk;
        if (done) break;
      }
      if (pending && report) this.log(pending, !quiet);
      return captured.trim();
    };
    const [code, output, error] = await Promise.all([
      child.exited,
      capture(typeof child.stdout === "number" ? undefined : child.stdout, !quiet),
      capture(child.stderr, true),
    ]);
    if (code !== 0) {
      const detail = (error || output).split("\n").filter(Boolean).at(-1);
      throw new Error(
        `${args[0] === bun ? "bun" : args[0]} exited with code ${code}${detail ? `. ${detail}` : ""}`,
      );
    }
    return output;
  }
}

export function newLog(root: string, name: string) {
  return join(root, ".local", "logs", name, `${Date.now()}-${crypto.randomUUID()}.log`);
}

export async function localDocker(workflow: Workflow) {
  const context = await workflow.run(["docker", "context", "show"], { quiet: true });
  const endpoint = await workflow.run(
    ["docker", "context", "inspect", "--format", "{{.Endpoints.docker.Host}}", context],
    { quiet: true },
  );
  if (!endpoint.startsWith("unix://"))
    throw new Error("The active Docker context must use a local Unix socket.");

  workflow.env.DOCKER_CONTEXT = context;
  await workflow.run(["docker", "info", "--format", "{{.ServerVersion}}"], { quiet: true });
  await workflow.run(["docker", "compose", "version"], { quiet: true });
}

export function compose(
  workflow: Workflow,
  directory: string,
  project: string,
  env: Record<string, string>,
  files: string | string[] = join(directory, "compose.yaml"),
) {
  return (
    args: [string, ...string[]],
    options: Pick<CommandOptions, "quiet" | "stdin" | "stdout"> = {},
  ) => {
    const [action, ttyOption, service, tool] = args;
    const mongoTool =
      action === "exec" &&
      ttyOption === "-T" &&
      service === "mongo" &&
      tool &&
      ["mongosh", "mongodump", "mongorestore"].includes(tool);
    const operation = mongoTool ? `exec -T mongo ${tool}` : action;
    return workflow.run(
      [
        "docker",
        "compose",
        "--env-file",
        "/dev/null",
        "--project-directory",
        directory,
        ...[files].flat().flatMap((file) => ["-f", file]),
        "-p",
        project,
        ...args,
      ],
      { cwd: directory, env, displayCommand: `docker compose ${operation}`, ...options },
    );
  };
}

export async function mongoPrimary(runCompose: ReturnType<typeof compose>) {
  await runCompose(
    [
      "exec",
      "-T",
      "mongo",
      "mongosh",
      "--quiet",
      "--eval",
      `try { rs.status() } catch (error) {
      if (error.code !== 94) throw error;
      const result = rs.initiate({_id:"church-local",members:[{_id:0,host:"localhost:27017"}]});
      if (result.ok !== 1) quit(1);
    }
    for (let attempt = 0; attempt < 60; attempt++) {
      if (db.hello().isWritablePrimary) quit(0);
      sleep(500);
    }
    print("MongoDB did not elect a writable primary.");
    quit(1);`,
    ],
    { quiet: true },
  );
}

export async function publishedPort(
  runCompose: ReturnType<typeof compose>,
  service: string,
  port: number,
) {
  const value = await runCompose(["port", service, String(port)], { quiet: true });
  const match = /^127\.0\.0\.1:(\d+)$/.exec(value);
  if (!match) throw new Error(`Unexpected loopback binding for ${service}.`);
  return Number(match[1]);
}
