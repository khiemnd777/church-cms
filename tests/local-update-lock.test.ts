import { expect, test } from "bun:test";
import { closeSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checkInterruptedMaintenance,
  claimLocalStopLock,
  claimUpdateLock,
  inheritedUpdateLockEnv,
} from "../scripts/local-update-lock";
import { bun, newLog, Workflow } from "../scripts/local-workflow";

test("a surviving worker keeps the update locked, then a stale owner is recovered", async () => {
  const root = await mkdtemp(join(tmpdir(), "church-local-lock-"));
  const workflow = new Workflow(newLog(root, "local-update"));
  const lock = join(root, ".local", "update.lock");
  const ready = join(root, "worker-ready");
  const release = join(root, "worker-release");
  const daemonRelease = join(root, "daemon-release");
  const daemonDone = join(root, "daemon-done");
  let fd: number | undefined;
  let worker: Bun.Subprocess | undefined;

  try {
    fd = await claimUpdateLock(root, lock, workflow);
    const module = new URL("../scripts/local-update-lock.ts", import.meta.url).href;
    const daemonSource = `
      const deadline = Date.now() + 8000;
      while (!(await Bun.file(${JSON.stringify(daemonRelease)}).exists()) && Date.now() < deadline) {
        await Bun.sleep(20);
      }
      await Bun.write(${JSON.stringify(daemonDone)}, "done");
    `;
    const source = `
      import { spawn } from "node:child_process";
      import { attachUpdateLock, inheritedUpdateLockEnv } from ${JSON.stringify(module)};
      const fd = attachUpdateLock(${JSON.stringify(root)});
      const grandchild = Bun.spawn([process.execPath, "--no-env-file", "-e", ${JSON.stringify(
        `import { attachUpdateLock } from ${JSON.stringify(module)}; attachUpdateLock(${JSON.stringify(root)});`,
      )}], {
        env: { ...process.env, [inheritedUpdateLockEnv]: "1" },
        stdio: ["ignore", "ignore", "inherit", fd],
      });
      if (await grandchild.exited !== 0) throw new Error("The workflow subprocess lost the guard.");
      const daemon = spawn(process.execPath, ["--no-env-file", "-e", ${JSON.stringify(daemonSource)}], {
        detached: true, stdio: "ignore",
      });
      daemon.unref();
      await Bun.write(${JSON.stringify(ready)}, String(daemon.pid));
      while (!(await Bun.file(${JSON.stringify(release)}).exists())) await Bun.sleep(20);
    `;
    worker = Bun.spawn([bun, "--no-env-file", "-e", source], {
      env: { ...workflow.env, [inheritedUpdateLockEnv]: "1" },
      stdio: ["ignore", "ignore", "inherit", fd],
    });
    const deadline = performance.now() + 3000;
    while (!(await Bun.file(ready).exists()) && performance.now() < deadline) {
      await Bun.sleep(20);
    }
    expect(await Bun.file(ready).exists()).toBe(true);

    closeSync(fd);
    fd = undefined;
    await expect(claimUpdateLock(root, lock, workflow)).rejects.toThrow("still holds");
    await expect(claimLocalStopLock(root)).rejects.toThrow("already running");

    await writeFile(release, "release");
    expect(await worker.exited).toBe(0);
    const daemonPid = Number(await Bun.file(ready).text());
    expect(daemonPid).toBeGreaterThan(1);
    expect(() => process.kill(daemonPid, 0)).not.toThrow();
    const marker = join(root, ".local", "maintenance.json");
    await writeFile(marker, '{"backup":"synthetic.archive.gz"}');

    fd = await claimUpdateLock(root, lock, workflow);
    await expect(checkInterruptedMaintenance(root, workflow)).rejects.toThrow(
      "An earlier database update did not complete",
    );
    expect(await Bun.file(marker).text()).toBe('{"backup":"synthetic.archive.gz"}');
  } finally {
    await writeFile(daemonRelease, "release");
    if (worker && worker.exitCode === null && worker.signalCode === null) worker.kill();
    if (worker) await worker.exited;
    if (fd !== undefined) closeSync(fd);
    if (await Bun.file(ready).exists()) {
      const deadline = performance.now() + 1000;
      while (!(await Bun.file(daemonDone).exists()) && performance.now() < deadline) {
        await Bun.sleep(20);
      }
    }
    await rm(root, { recursive: true, force: true });
  }
}, 10000);
