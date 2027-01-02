import { copyFile, lstat, mkdir, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Workflow } from "./local-workflow";

export async function copyCheckout(workflow: Workflow, directory: string) {
  const root = await realpath(process.cwd());
  const files = await workflow.run(
    ["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"],
    { cwd: root, quiet: true },
  );
  for (const file of new Set(files.split("\0").filter(Boolean))) {
    if (/(^|\/)(?:\.env(?:\.|$)|\.npmrc$|\.git$|node_modules$|dist$|output$|\.local$)/.test(file)) {
      continue;
    }
    const source = join(root, file);
    const info = await lstat(source).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
    });
    // A tracked directory can have been replaced with a symlink in the working tree.
    if (!info?.isFile() || (await realpath(source)) !== source) continue;

    const destination = join(directory, file);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(source, destination);
  }
}
