import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { copyCheckout } from "./local-source";
import { localTls } from "./local-tls";
import {
  bun,
  compose,
  localDocker,
  mongoPrimary,
  newLog,
  publishedPort,
  Workflow,
} from "./local-workflow";

export async function runCi(workflow: Workflow, directory: string) {
  const project = `church-cms-ci-${crypto.randomUUID()}`;
  const env = {
    ...workflow.env,
    COMPOSE_PROJECT_NAME: project,
    CHURCH_MONGO_PORT: "",
    CHURCH_REDIS_PORT: "",
  };
  const runCompose = compose(workflow, directory, project, env, [
    join(directory, "compose.yaml"),
    join(directory, "compose.mongo-limits.yaml"),
  ]);
  const runBun = (args: string[]) =>
    workflow.run([bun, "--no-env-file", ...args], {
      cwd: directory,
      env,
      displayCommand: `bun ${args.join(" ")}`,
    });
  const tls = await localTls(join(directory, ".local"));
  const csrfKey = crypto.randomUUID() + crypto.randomUUID();
  workflow.secrets.add(csrfKey);
  let failure: unknown;

  try {
    await runBun(["install", "--frozen-lockfile", "--ignore-scripts"]);
    await runCompose(["up", "-d", "--wait", "--wait-timeout", "120"]);
    await mongoPrimary(runCompose);
    const mongoPort = await publishedPort(runCompose, "mongo", 27017);
    const redisPort = await publishedPort(runCompose, "redis", 6379);
    Object.assign(env, {
      APP_ORIGIN: "https://localhost:3443",
      APP_PORT: "3443",
      MONGO_URL: `mongodb://127.0.0.1:${mongoPort}/?replicaSet=church-local&directConnection=true`,
      MONGO_DB: "church_cms_ci",
      REDIS_URL: `redis://127.0.0.1:${redisPort}`,
      CSRF_KEY: csrfKey,
      TLS_CERT: tls.cert,
      TLS_KEY: tls.key,
    });
    await runBun(["run", "db:init"]);
    await mkdir(join(directory, "output"), { recursive: true });
    for (const check of [
      "lint",
      "typecheck",
      "build",
      "build:ui",
      "ui:check",
      "test",
      "qualify:p1.4",
      "benchmark",
    ]) {
      workflow.nextAction = `Review the ${check} output in the log, fix the failing check, and retry.`;
      try {
        await runBun(["run", check]);
      } catch (error) {
        throw new Error(`CI check ${check} failed. ${(error as Error).message}`);
      }
    }
  } catch (error) {
    failure = error;
  }
  try {
    await runCompose(["down", "--volumes", "--timeout", "15"]);
  } catch (error) {
    workflow.log(`[FAIL] Could not clean CI project ${project}. ${(error as Error).message}`);
    if (!failure) {
      workflow.nextAction = `Restore Docker access and clean the disposable Compose project ${project}.`;
      failure = error;
    }
  }
  if (failure) throw failure;
}

if (import.meta.main) {
  const root = process.cwd();
  const workflow = new Workflow(newLog(root, "ci"));
  let directory: string | undefined;
  try {
    workflow.stage(
      "Check local Docker and Bun",
      "Start local Docker and use the Bun version in package.json.",
    );
    const manifest = await Bun.file("package.json").json();
    if (`bun@${Bun.version}` !== manifest.packageManager)
      throw new Error(`Expected ${manifest.packageManager}.`);
    await localDocker(workflow);
    workflow.stage(
      "Run isolated CI",
      "Review the failing CI operation in the log and retry after fixing it.",
    );
    directory = await mkdtemp(resolve(root, ".local", "ci-"));
    await copyCheckout(workflow, directory);
    await runCi(workflow, directory);
    workflow.done();
  } catch (error) {
    workflow.failure(error);
    process.exitCode = 1;
  } finally {
    try {
      if (directory) await rm(directory, { recursive: true, force: true });
    } catch (error) {
      workflow.failure(error);
      process.exitCode ||= 1;
    }
    workflow.printSummary(Number(process.exitCode ?? 0));
  }
}
