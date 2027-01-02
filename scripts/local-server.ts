import { type SpawnOptions, spawn } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { localAppOrigin, readLocalServerEndpoint } from "./local-dev-config";
import { bun, type Workflow } from "./local-workflow";

interface Server {
  pid: number;
  token: string;
  entry: string;
  sha: string;
  revision?: string;
  origin?: string;
  ca?: string;
}

function serverRecordPath(root: string) {
  return join(root, ".local", "server.json");
}

export async function managedServer(root: string) {
  const record = (await Bun.file(serverRecordPath(root))
    .json()
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    })) as Server | undefined;
  if (record === undefined) return;
  if (
    !record ||
    !Number.isInteger(record.pid) ||
    record.pid <= 1 ||
    !/^[-\da-f]{36}$/.test(record.token) ||
    typeof record.entry !== "string" ||
    !record.entry.startsWith(`${join(root, ".local", "releases")}/`)
  ) {
    throw new Error("The dev process record is invalid. Review .local/server.json.");
  }
  const result = Bun.spawnSync(["ps", "-p", String(record.pid), "-o", "command="], {
    stderr: "ignore",
  });
  if (!result.stdout.toString().includes(`${record.entry} --local-run=${record.token}`)) return;
  return record;
}

export function serverLogPath(root: string, token: string) {
  return join(root, ".local", "logs", "dev-server", `${token}.log`);
}

async function localRequestOptions(ca: string) {
  return {
    tls: { ca: await Bun.file(ca).text(), rejectUnauthorized: true },
    redirect: "error" as const,
  };
}

async function serverIsReady(
  origin: string,
  revision: string,
  options: Awaited<ReturnType<typeof localRequestOptions>>,
) {
  const ready = await fetch(`${origin}/api/health/ready`, {
    ...options,
    signal: AbortSignal.timeout(2000),
  });
  await ready.body?.cancel();
  return ready.ok && ready.headers.get("X-Church-Local-Revision") === revision;
}

export async function localServerReadiness(root: string, active: Server) {
  const endpoint =
    active.origin && active.ca
      ? { origin: active.origin, ca: active.ca }
      : await readLocalServerEndpoint(root);
  const { origin } = localAppOrigin(endpoint.origin);
  const revision = active.revision ?? active.sha;
  const ready = await localRequestOptions(endpoint.ca)
    .then((options) => serverIsReady(origin, revision, options))
    .catch(() => false);
  return { origin, ready, revision };
}

export function assertAppPortAvailable(port: number) {
  try {
    const listener = Bun.listen({ hostname: "127.0.0.1", port, socket: { data() {} } });
    listener.stop(true);
  } catch {
    throw new Error(`Port ${port} is in use by a process the workflow could not verify.`);
  }
}

export async function stopLocalServer(root: string) {
  const active = await managedServer(root);
  if (!active) return false;
  try {
    process.kill(active.pid, "SIGTERM");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
  for (let attempt = 0; attempt < 60; attempt++) {
    if (!(await managedServer(root))) {
      await rm(serverRecordPath(root), { force: true });
      return true;
    }
    await Bun.sleep(500);
  }
  throw new Error("The managed dev server did not drain within 30 seconds.");
}

export async function startLocalServer(
  workflow: Workflow,
  root: string,
  directory: string,
  sha: string,
  env: Record<string, string>,
  ca: string,
  revision = sha,
) {
  const token = crypto.randomUUID();
  const entry = join(directory, "api", "main.ts");
  const log = serverLogPath(root, token);
  const { origin } = localAppOrigin(env.APP_ORIGIN ?? "");
  await mkdir(dirname(log), { recursive: true, mode: 0o700 });
  const fd = openSync(log, "wx", 0o600);
  const processOptions: SpawnOptions = {
    cwd: directory,
    env: { ...env, CHURCH_LOCAL_REVISION: revision },
    detached: true,
    stdio: ["ignore", fd, fd],
  };
  workflow.log("[RUN] bun --no-env-file api/main.ts");
  const child = spawn(bun, ["--no-env-file", entry, `--local-run=${token}`], processOptions);
  closeSync(fd);
  try {
    await new Promise<void>((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    if (!child.pid) throw new Error("The dev server did not start.");
    const record = serverRecordPath(root);
    const pendingRecord = `${record}.${token}.tmp`;
    try {
      await writeFile(
        pendingRecord,
        JSON.stringify({ pid: child.pid, token, entry, sha, revision, origin, ca }),
        { mode: 0o600, flag: "wx" },
      );
      await rename(pendingRecord, record);
    } catch (error) {
      await rm(pendingRecord, { force: true });
      throw error;
    }
    child.unref();

    const options = await localRequestOptions(ca);
    for (let attempt = 0; attempt < 60 && child.exitCode === null; attempt++) {
      try {
        if (await serverIsReady(origin, revision, options)) {
          const page = await fetch(`${origin}/owner/login`, {
            ...options,
            signal: AbortSignal.timeout(2000),
          });
          if (
            page.ok &&
            page.headers.get("Content-Type")?.includes("text/html") &&
            /<html[\s>]/i.test(await page.text())
          ) {
            workflow.log(
              `[INFO] Verified HTTPS, readiness and the app page at revision ${revision}.`,
            );
            return;
          }
        }
      } catch {
        // A process starting up may not have opened its listener yet.
      }
      await Bun.sleep(500);
    }
    throw new Error(`HTTPS, readiness or app page verification failed. Server log: ${log}`);
  } catch (error) {
    child.kill("SIGTERM");
    await stopLocalServer(root);
    throw error;
  }
}
