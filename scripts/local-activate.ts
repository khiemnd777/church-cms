import { closeSync, openSync } from "node:fs";
import { mkdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { runCi } from "./ci";
import { prepareDev } from "./local-dev-config";
import {
  assertAppPortAvailable,
  managedServer,
  startLocalServer,
  stopLocalServer,
} from "./local-server";
import { attachUpdateLock, checkInterruptedMaintenance } from "./local-update-lock";
import { bun, compose, localDocker, mongoPrimary, publishedPort, Workflow } from "./local-workflow";

const [, , root, sha, logPath, mode] = process.argv;
const local = mode === "--local";
const directory = process.cwd();
if (
  !root ||
  !sha ||
  !/^[a-f0-9]{40}$/.test(sha) ||
  !logPath ||
  (mode !== undefined && !local) ||
  !directory.startsWith(`${join(root, ".local", "releases", sha)}-`) ||
  !(await Bun.file(join(root, ".local", "update.lock", "owner.json")).exists())
) {
  throw new Error("Use bun run local:update to prepare the development environment.");
}

const revision = local ? `${sha}-local-${basename(directory).slice(sha.length + 1)}` : sha;
const workflow = new Workflow(logPath);
workflow.state = `Checkout is at ${sha}. No development services or database were changed.`;
const quiet = { quiet: true };
const maintenancePath = join(root, ".local", "maintenance.json");
let keepRelease = false;
let lockFd: number | undefined;

try {
  workflow.stage(
    "Prepare development configuration",
    "Check the local settings and TLS guidance in README.md.",
  );
  lockFd = attachUpdateLock(root);
  workflow.updateLockFd = lockFd;
  await checkInterruptedMaintenance(root, workflow);
  const manifest = await Bun.file("package.json").json();
  if (`bun@${Bun.version}` !== manifest.packageManager)
    throw new Error(`The selected revision requires ${manifest.packageManager}.`);
  await localDocker(workflow);
  const dev = await prepareDev(root, workflow);
  const active = await managedServer(root);
  if (!active) assertAppPortAvailable(dev.appPort);
  if (active) {
    workflow.state =
      "The previous dev server was left running. Database maintenance has not started.";
  }
  workflow.log(
    `[INFO] Development target: ${dev.project}, database ${dev.database}, ${dev.origin}.`,
  );

  if (local) {
    workflow.stage(
      "Typecheck and build the working-tree snapshot",
      "Fix the install, typecheck or build error and rerun bun run local:update --local.",
    );
    await workflow.run([bun, "--no-env-file", "install", "--frozen-lockfile", "--ignore-scripts"], {
      cwd: directory,
      displayCommand: "bun install --frozen-lockfile --ignore-scripts",
    });
    for (const check of ["typecheck", "build"]) {
      await workflow.run([bun, "--no-env-file", "run", check], {
        cwd: directory,
        displayCommand: `bun run ${check}`,
      });
    }
  } else {
    workflow.stage(
      "Run CI and prepare application build",
      "Resolve the failing CI operation and retry.",
    );
    await runCi(workflow, directory);
  }

  workflow.stage(
    "Verify development target and back up database",
    "Check the Docker project, active writers and backup output before retrying.",
  );
  const head = await workflow.run(["git", "rev-parse", "HEAD"], { cwd: root, quiet: true });
  if (
    head !== sha ||
    (!local && (await workflow.run(["git", "status", "--porcelain"], { cwd: root, quiet: true })))
  ) {
    throw new Error("The checkout changed while preparing the application build.");
  }
  // The active server uses its own dependencies. Refresh the checkout for IDEs and dev commands.
  await workflow.run([bun, "--no-env-file", "install", "--frozen-lockfile", "--ignore-scripts"], {
    cwd: root,
    displayCommand: "bun install --frozen-lockfile --ignore-scripts",
  });

  const runCompose = compose(workflow, root, dev.project, dev.env, join(directory, "compose.yaml"));
  const owners = await workflow.run(
    [
      "docker",
      "ps",
      "-a",
      "--filter",
      `label=com.docker.compose.project=${dev.project}`,
      "--format",
      '{{.Label "com.docker.compose.project.working_dir"}}',
    ],
    quiet,
  );
  for (const owner of owners.split("\n").filter(Boolean)) {
    if ((await realpath(owner)) !== (await realpath(root))) {
      throw new Error("The selected Compose project belongs to another checkout.");
    }
  }
  const mongoContainer = await runCompose(["ps", "-aq", "mongo"], quiet);
  const volume = await workflow.run(
    [
      "docker",
      "volume",
      "ls",
      "--format",
      "{{.Name}}",
      "--filter",
      `label=com.docker.compose.project=${dev.project}`,
    ],
    quiet,
  );
  if (!mongoContainer && volume) {
    throw new Error(
      "A project volume exists without an identifiable MongoDB container. Verify its ownership before proceeding.",
    );
  }
  const config = JSON.parse(await runCompose(["config", "--format", "json"], quiet));
  if (mongoContainer) {
    const currentImage = await workflow.run(
      ["docker", "inspect", "--format", "{{.Config.Image}}", mongoContainer],
      quiet,
    );
    if (
      currentImage !== config.services.mongo.image &&
      (!/^mongo:\d+\.\d+\.\d+$/.test(currentImage) ||
        currentImage.split(".")[0] !== String(config.services.mongo.image).split(".")[0])
    ) {
      throw new Error("The MongoDB image change requires a supported manual upgrade plan.");
    }
  }
  if (!(await managedServer(root))) assertAppPortAvailable(dev.appPort);
  const prior = await managedServer(root);
  workflow.state = `Checkout is at ${sha}. The managed dev server may have stopped. No migration has run.`;
  await stopLocalServer(root);
  assertAppPortAvailable(dev.appPort);

  let backup: string | null = null;
  if (mongoContainer) {
    // Start the existing container as-is so the backup uses the old MongoDB image.
    await runCompose(["start", "--wait", "--wait-timeout", "120", "mongo"]);
    await mongoPrimary(runCompose);
    if ((await publishedPort(runCompose, "mongo", 27017)) !== dev.mongoPort) {
      throw new Error("The running MongoDB port does not match MONGO_URL.");
    }
    const backups = join(root, ".local", "backups");
    await mkdir(backups, { recursive: true, mode: 0o700 });
    backup = join(backups, `${Date.now()}-${crypto.randomUUID()}.archive.gz`);
    const fd = openSync(backup, "wx", 0o600);
    try {
      await runCompose(
        [
          "exec",
          "-T",
          "mongo",
          "mongodump",
          "--host",
          "127.0.0.1:27017",
          "--db",
          dev.database,
          "--archive",
          "--gzip",
        ],
        { stdout: fd },
      );
    } finally {
      closeSync(fd);
    }
    if (!(await stat(backup)).size) throw new Error("MongoDB produced an empty backup.");
    await runCompose(
      [
        "exec",
        "-T",
        "mongo",
        "mongorestore",
        "--host",
        "127.0.0.1:27017",
        "--archive",
        "--gzip",
        "--dryRun",
        "--nsInclude",
        `${dev.database}.*`,
      ],
      { stdin: Bun.file(backup) },
    );
    workflow.log(`[INFO] Backup archive verified: ${backup}`);
  }

  workflow.stage(
    "Reconcile local containers",
    "Review the Compose error and preserve the database volume and backup.",
  );
  await runCompose(["up", "-d", "--wait", "--wait-timeout", "120"]);
  await mongoPrimary(runCompose);
  if (
    (await publishedPort(runCompose, "mongo", 27017)) !== dev.mongoPort ||
    (await publishedPort(runCompose, "redis", 6379)) !== dev.redisPort
  ) {
    throw new Error("Published ports do not match the validated development configuration.");
  }

  workflow.stage(
    "Apply and verify database migrations",
    "Review the migration error and the interrupted maintenance procedure in the local runbook.",
  );
  await writeFile(
    maintenancePath,
    JSON.stringify(
      { sha, revision, project: dev.project, database: dev.database, backup, log: logPath },
      null,
      2,
    ),
    { flag: "wx", mode: 0o600 },
  );
  keepRelease = true;
  workflow.state = `Checkout is at ${sha}. Dev server is stopped. Database maintenance was started. Backup: ${backup ?? "fresh database"}.`;
  const migration = await workflow.run([bun, "--no-env-file", "scripts/local-db-update.ts"], {
    cwd: directory,
    env: dev.env,
    displayCommand: "bun --no-env-file scripts/local-db-update.ts",
  });
  await rm(maintenancePath);

  workflow.stage(
    "Restart and verify the local server",
    `Review the dev server log, resolve the startup error and rerun bun run local:update${local ? " --local" : ""}.`,
  );
  workflow.state = `Database passed migration and schema checks for ${revision}. Dev server readiness is pending.`;
  await startLocalServer(workflow, root, directory, sha, dev.env, dev.tls.ca, revision);
  workflow.ready = { url: `${dev.origin}/owner/login`, revision };
  workflow.state = "The dev server is running and HTTPS readiness was verified.";
  workflow.done();
  workflow.log(`[READY] ${dev.origin}/owner/login at ${revision}. Log: ${logPath}`);
  if (migration.includes("No synthetic Owner account exists.")) {
    workflow.log(
      '[INFO] To sign in, create a synthetic Owner in an interactive terminal: bun run owner create owner@example.test "Test Owner"',
    );
  }
  if (prior) {
    const previousDirectory = join(prior.entry, "..", "..");
    const relative = previousDirectory.slice(join(root, ".local", "releases").length + 1);
    if (/^[a-f0-9]{40}-[-a-f0-9]{36}$/.test(relative) && previousDirectory !== directory) {
      await rm(previousDirectory, { recursive: true, force: true }).catch(() => {
        workflow.log(`[WARN] Could not remove the superseded local build at ${previousDirectory}.`);
      });
    }
  }
} catch (error) {
  workflow.failure(error);
  process.exitCode = 1;
} finally {
  try {
    if (!keepRelease) await rm(directory, { recursive: true, force: true });
  } catch (error) {
    workflow.failure(error);
    process.exitCode ||= 1;
  }
  try {
    await writeFile(
      join(root, ".local", "update.lock", "activation-report.json"),
      JSON.stringify(workflow.getReport()),
      { mode: 0o600, flag: "wx" },
    ).catch((error: Error) => {
      workflow.log(`[WARN] Could not save activation results. ${error.message}`);
    });
  } finally {
    if (lockFd !== undefined) closeSync(lockFd);
  }
}
