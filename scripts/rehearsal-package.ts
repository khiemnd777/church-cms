import { closeSync, createReadStream, openSync } from "node:fs";
import { cp, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { runCi } from "./ci";
import { localDocker, newLog, Workflow } from "./local-workflow";

const root = process.cwd();
const workflow = new Workflow(newLog(root, "rehearsal-package"));
const [outputDirectory, revision = "HEAD", ...extra] = process.argv.slice(2);
let scratch: string | undefined;

try {
  workflow.stage("Select the release commit", "Pass an output directory and a Git commit.");
  if (!outputDirectory || extra.length) {
    throw new Error("Usage: bun run rehearsal:package <output-directory> [revision]");
  }
  const sha = await workflow.run(
    ["git", "rev-parse", "--verify", "--end-of-options", `${revision}^{commit}`],
    {
      quiet: true,
    },
  );
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("A full Git commit SHA is required.");

  const output = resolve(root, outputDirectory);
  await mkdir(output, { recursive: true });
  scratch = await mkdtemp(join(output, ".rehearsal-"));
  const source = join(scratch, "source");
  const payload = join(scratch, "payload");
  await mkdir(source);
  await mkdir(join(payload, "scripts"), { recursive: true });
  const sourceArchive = join(scratch, "source.tar");
  const fd = openSync(sourceArchive, "wx", 0o600);
  try {
    await workflow.run(["git", "archive", "--format=tar", sha], { quiet: true, stdout: fd });
  } finally {
    closeSync(fd);
  }
  await workflow.run(["tar", "-xf", sourceArchive, "-C", source]);
  workflow.log(`[INFO] Selected commit ${sha}.`);

  workflow.stage(
    "Run shared CI and build",
    "Fix the failed CI check and package the corrected commit.",
  );
  const manifest = await Bun.file(join(source, "package.json")).json();
  if (manifest.packageManager !== `bun@${Bun.version}`) {
    throw new Error(
      `Use the Bun version pinned by the selected commit (${manifest.packageManager}).`,
    );
  }
  await localDocker(workflow);
  await runCi(workflow, source);

  workflow.stage(
    "Package the tested build",
    "Check the build output and access to the output directory.",
  );
  for (const name of ["api", "dist", "package.json", "bun.lock", "scripts/schema-update.ts"]) {
    await cp(join(source, name), join(payload, name), { recursive: true });
  }
  await writeFile(join(payload, "revision"), `${sha}\n`);
  const archive = join(scratch, `church-cms-${sha}.tar.gz`);
  await workflow.run([
    "tar",
    "-czf",
    archive,
    "-C",
    payload,
    "api",
    "dist",
    "package.json",
    "bun.lock",
    "scripts",
    "revision",
  ]);
  const digest = new Bun.CryptoHasher("sha256");
  for await (const chunk of createReadStream(archive)) digest.update(chunk);
  const target = join(output, basename(archive));
  await rename(archive, target);
  await writeFile(`${target}.sha256`, `${digest.digest("hex")}\n`, { mode: 0o600 });
  workflow.done();
  workflow.log(`[READY] Release artifact: ${target}`);
} catch (error) {
  workflow.failure(error);
  process.exitCode = 1;
} finally {
  if (scratch) await rm(scratch, { recursive: true, force: true });
  workflow.printSummary(Number(process.exitCode ?? 0));
}
