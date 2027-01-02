import { closeSync, openSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { copyCheckout } from "./local-source";
import {
  checkInterruptedMaintenance,
  claimUpdateLock,
  inheritedUpdateLockEnv,
} from "./local-update-lock";
import { bun, localDocker, newLog, Workflow, type WorkflowReport } from "./local-workflow";

const root = process.cwd();
const workflow = new Workflow(newLog(root, "local-update"));
const lock = join(root, ".local", "update.lock");
const quiet = { quiet: true };
const args = process.argv.slice(2);
const local = args[0] === "--local";
let lockFd: number | undefined;
let interrupted = false;
let archive: string | undefined;
let unclaimedRelease: string | undefined;

try {
  workflow.stage(
    "Preflight",
    "Check the tool prerequisites in README.md. Resolve any running update before retrying.",
  );
  if (args.length && (!local || args.length !== 1)) {
    workflow.nextAction = "Use bun run local:update or bun run local:update --local.";
    throw new Error("Unsupported local update arguments.");
  }
  workflow.nextAction = "Wait for any active update process to exit, then retry.";
  lockFd = await claimUpdateLock(root, lock, workflow);
  workflow.updateLockFd = lockFd;
  await checkInterruptedMaintenance(root, workflow);

  workflow.nextAction = "Check the tool prerequisites in README.md.";
  const manifest = await Bun.file("package.json").json();
  if (`bun@${Bun.version}` !== manifest.packageManager)
    throw new Error(`Expected ${manifest.packageManager}.`);
  await workflow.run(["openssl", "version"], quiet);
  workflow.nextAction =
    "Start Docker Desktop or the local Docker daemon, then run bun run local:update again.";
  await localDocker(workflow);

  if (!local) {
    workflow.stage(
      "Fetch and fast-forward",
      "Check git status and the branch upstream. Resolve uncommitted changes or diverged history before retrying.",
    );
    if (await workflow.run(["git", "status", "--porcelain"], quiet)) {
      workflow.nextAction =
        "Run bun run local:update --local to apply your current files, or commit your changes before syncing.";
      throw new Error("The checkout has staged, unstaged, or untracked changes.");
    }
    const branch = await workflow.run(["git", "symbolic-ref", "--short", "HEAD"], quiet);
    const remote = await workflow.run(["git", "config", "--get", `branch.${branch}.remote`], quiet);
    await workflow.run(["git", "rev-parse", "--verify", "@{upstream}"], quiet);
    await workflow.run(["git", "fetch", "--", remote], { displayCommand: "git fetch" });
    if (await workflow.run(["git", "status", "--porcelain"], quiet)) {
      throw new Error("The checkout changed while fetching.");
    }
    await workflow.run(["git", "merge", "--ff-only", "@{upstream}"], {
      displayCommand: "git merge --ff-only @{upstream}",
    });
    workflow.log(`[INFO] Selected branch ${branch}.`);
  }
  const sha = await workflow.run(["git", "rev-parse", "HEAD"], quiet);
  workflow.state = `Checkout is at ${sha}. No development services or database were changed.`;

  workflow.stage(
    local ? "Snapshot the working tree" : "Prepare the selected revision",
    "Retry after checking access to the repository and available disk space.",
  );
  const releases = join(root, ".local", "releases");
  const directory = join(releases, `${sha}-${crypto.randomUUID()}`);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  unclaimedRelease = directory;
  if (local) {
    await copyCheckout(workflow, directory);
    workflow.log(`[INFO] Captured the working tree at base commit ${sha}.`);
  } else {
    archive = `${directory}.tar`;
    const archiveFd = openSync(archive, "wx", 0o600);
    try {
      await workflow.run(["git", "archive", "--format=tar", sha], {
        stdout: archiveFd,
        quiet: true,
      });
    } finally {
      closeSync(archiveFd);
    }
    await workflow.run(["tar", "-xf", archive, "-C", directory]);
    workflow.log(`[INFO] Captured commit ${sha}.`);
  }
  workflow.done();

  // Run the activation code from the snapshot while the launcher retains the lock.
  const activationStarted = performance.now();
  workflow.log(`[RUN] bun --no-env-file scripts/local-activate.ts${local ? " --local" : ""}`);
  const child = Bun.spawn(
    [
      bun,
      "--no-env-file",
      "scripts/local-activate.ts",
      root,
      sha,
      workflow.logPath,
      ...(local ? ["--local"] : []),
    ],
    {
      cwd: directory,
      env: { ...workflow.env, [inheritedUpdateLockEnv]: "1" },
      stdio: ["ignore", "inherit", "inherit", lockFd],
    },
  );
  unclaimedRelease = undefined;
  const stop = () => {
    interrupted = true;
    child.kill("SIGTERM");
  };
  const signals = ["SIGHUP", "SIGINT", "SIGTERM"] as const;
  for (const signal of signals) process.once(signal, stop);
  const exit = await child.exited;
  interrupted ||= Boolean(child.signalCode);
  for (const signal of signals) process.removeListener(signal, stop);
  const report: WorkflowReport | undefined = await Bun.file(join(lock, "activation-report.json"))
    .json()
    .catch(() => undefined);
  const steps = report?.steps ?? [];
  if (!report || (exit !== 0 && !steps.some(({ result }) => result === "FAIL"))) {
    steps.push({
      name: "Activate development environment",
      result: exit === 0 ? "PASS" : "FAIL",
      durationMs: performance.now() - activationStarted,
    });
  }
  workflow.addReport({
    steps,
    state: report?.state ?? "The activation process did not report the development state.",
    ready: report?.ready,
  });
  if (exit !== 0) {
    workflow.log(
      `[FAIL] Update did not finish. The checkout is at ${sha}. See ${workflow.logPath}.`,
    );
    process.exitCode = exit;
  }
} catch (error) {
  workflow.failure(error);
  process.exitCode = 1;
} finally {
  try {
    if (archive) await rm(archive, { force: true });
    if (unclaimedRelease) await rm(unclaimedRelease, { recursive: true, force: true });
    if (lockFd !== undefined && !interrupted) await rm(lock, { recursive: true, force: true });
  } catch (error) {
    workflow.failure(error);
    process.exitCode ||= 1;
  }
  try {
    workflow.printSummary(Number(process.exitCode ?? 0));
  } finally {
    // Close only this process's descriptor. A surviving child can still hold the lock.
    if (lockFd !== undefined) closeSync(lockFd);
  }
}
