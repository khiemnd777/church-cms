import { dlopen, FFIType, read } from "bun:ffi";
import { closeSync, constants, fstatSync, openSync, statSync } from "node:fs";
import { lstat, mkdir, rm, writeFile } from "node:fs/promises";
import { constants as osConstants } from "node:os";
import { basename, join } from "node:path";
import { type Workflow, workflowEnv } from "./local-workflow";

export const inheritedUpdateLockFd = 3;
export const inheritedUpdateLockEnv = "CHURCH_UPDATE_LOCK_INHERITED";

interface LockOwner {
  pid?: number;
  log?: string;
}

function guardPath(root: string) {
  return join(root, ".local", "update.guard");
}

function tryFlock(fd: number) {
  const mac = process.platform === "darwin";
  if (!mac && process.platform !== "linux") {
    throw new Error("The local update lock requires macOS or Linux.");
  }

  const flockSignature = { args: [FFIType.i32, FFIType.i32], returns: FFIType.i32 } as const;
  const fcntlSignature = {
    args: [FFIType.i32, FFIType.i32, FFIType.i32],
    returns: FFIType.i32,
  } as const;
  const errnoSignature = { args: [], returns: FFIType.ptr } as const;
  const library = mac
    ? dlopen("/usr/lib/libSystem.B.dylib", { flock: flockSignature, __error: errnoSignature })
    : dlopen("libc.so.6", {
        flock: flockSignature,
        fcntl: fcntlSignature,
        __errno_location: errnoSignature,
      });
  try {
    const { flock } = library.symbols;
    const lockExclusive = 2;
    const lockNonblocking = 4;
    if (flock(fd, lockExclusive | lockNonblocking) === 0) {
      // Pass the guard to workflow workers explicitly. A detached server must not inherit it.
      const setDescriptorFlags = 2;
      const closeOnExec = 1;
      if (
        "fcntl" in library.symbols &&
        library.symbols.fcntl(fd, setDescriptorFlags, closeOnExec)
      ) {
        throw new Error("Could not limit inheritance of the local update lock.");
      }
      return true;
    }

    const errnoPointer =
      "__error" in library.symbols ? library.symbols.__error() : library.symbols.__errno_location();
    const errno = errnoPointer ? read.i32(errnoPointer) : undefined;
    if (errno === osConstants.errno.EWOULDBLOCK || errno === osConstants.errno.EAGAIN) return false;
    throw new Error(`Could not acquire the local update lock (errno ${errno ?? "unknown"}).`);
  } finally {
    library.close();
  }
}

function openGuard(root: string) {
  // Keep this inode in place. Replacing it would let two processes lock different files.
  const fd = openSync(
    guardPath(root),
    constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    if (!fstatSync(fd).isFile()) throw new Error("The local update guard must be a regular file.");
    if (tryFlock(fd)) return fd;
  } catch (error) {
    closeSync(fd);
    throw error;
  }
  closeSync(fd);
}

async function fileInfo(path: string) {
  return lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
}

async function readOwner(lock: string): Promise<LockOwner | undefined> {
  if (!(await fileInfo(lock))?.isDirectory()) return;
  const path = join(lock, "owner.json");
  if (!(await fileInfo(path))?.isFile()) return;
  return Bun.file(path)
    .json()
    .catch(() => undefined);
}

function previousUpdateIsRunning(
  root: string,
  owner: LockOwner | undefined,
  env: NodeJS.ProcessEnv,
) {
  // Check older launchers and Compose plugins that may not have inherited the guard.
  const processes = Bun.spawnSync(["ps", "-axww", "-o", "pid=,command="], {
    env,
    stdin: "ignore",
    stderr: "ignore",
  });
  if (processes.exitCode !== 0) {
    throw new Error("Could not verify the processes associated with the previous update lock.");
  }

  return processes.stdout
    .toString()
    .split("\n")
    .some((line) => {
      const match = /^\s*(\d+)\s+(\S+)(?:\s+(.*))?$/.exec(line);
      if (!match?.[2] || Number(match[1]) === process.pid) return false;

      const executable = basename(match[2]);
      const args = match[3] ?? "";
      if (executable === "bun" || executable === "bun-debug") {
        if (/\bscripts\/local-update\.ts(?:\s|$)/.test(args)) {
          return !owner?.pid || Number(match[1]) === owner.pid;
        }
        return (
          /\bscripts\/local-activate\.ts(?:\s|$)/.test(args) &&
          args.includes(root) &&
          (!owner?.log || args.includes(owner.log))
        );
      }
      return (
        (executable === "docker" || executable === "docker-compose") &&
        args.includes(`--project-directory ${root}`)
      );
    });
}

function activeUpdate(owner: LockOwner | undefined, root: string) {
  const logDirectory = `${join(root, ".local", "logs", "local-update")}/`;
  const log =
    typeof owner?.log === "string" && owner.log.startsWith(logDirectory)
      ? ` Previous run log: ${owner.log}`
      : "";
  return new Error(`Another update process still holds the local update lock.${log}`);
}

export async function claimUpdateLock(root: string, lock: string, workflow: Workflow) {
  const fd = openGuard(root);
  if (fd === undefined) throw activeUpdate(await readOwner(lock), root);

  let ownedDirectory = false;
  try {
    const existing = await fileInfo(lock);
    if (existing) {
      if (!existing.isDirectory()) throw new Error("The previous update lock must be a directory.");

      const owner = await readOwner(lock);
      if (previousUpdateIsRunning(root, owner, workflow.env)) {
        throw activeUpdate(owner, root);
      }
      await rm(lock, { recursive: true });
      workflow.log("[INFO] Recovered a stale local update lock.");
    }

    await mkdir(lock, { mode: 0o700 });
    ownedDirectory = true;
    await writeFile(
      join(lock, "owner.json"),
      JSON.stringify({ pid: process.pid, log: workflow.logPath }),
      { mode: 0o600, flag: "wx" },
    );
    return fd;
  } catch (error) {
    try {
      if (ownedDirectory) await rm(lock, { recursive: true, force: true });
    } finally {
      closeSync(fd);
    }
    throw error;
  }
}

export async function claimLocalStopLock(root: string) {
  if (!(await fileInfo(join(root, ".local")))) return;

  const fd = openGuard(root);
  if (fd === undefined) throw new Error("A local update or stop is already running.");

  try {
    const lock = join(root, ".local", "update.lock");
    if (
      (await fileInfo(lock)) &&
      previousUpdateIsRunning(root, await readOwner(lock), workflowEnv())
    ) {
      throw new Error("A previous local update still has active processes.");
    }
    return fd;
  } catch (error) {
    closeSync(fd);
    throw error;
  }
}

export function attachUpdateLock(root: string) {
  if (process.env[inheritedUpdateLockEnv] === "1") {
    const inherited = fstatSync(inheritedUpdateLockFd);
    const guard = statSync(guardPath(root));
    if (
      !inherited.isFile() ||
      inherited.dev !== guard.dev ||
      inherited.ino !== guard.ino ||
      !tryFlock(inheritedUpdateLockFd)
    ) {
      throw new Error("The activation process did not inherit the local update lock.");
    }
    return inheritedUpdateLockFd;
  }

  // A launcher that fetched this revision may still be from before the kernel lock change.
  const fd = openGuard(root);
  if (fd === undefined) throw activeUpdate(undefined, root);
  return fd;
}

export async function checkInterruptedMaintenance(root: string, workflow: Workflow) {
  if (!(await fileInfo(join(root, ".local", "maintenance.json")))) return;

  workflow.state =
    "The previous database maintenance is unresolved. This run did not change the database.";
  workflow.nextAction =
    "Keep dev writers stopped and follow the interrupted maintenance procedure in the local runbook.";
  throw new Error("An earlier database update did not complete. Review .local/maintenance.json.");
}
