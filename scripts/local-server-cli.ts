import { closeSync } from "node:fs";
import {
  localServerReadiness,
  managedServer,
  serverLogPath,
  stopLocalServer,
} from "./local-server";
import { claimLocalStopLock } from "./local-update-lock";

const root = process.cwd();
const [command, ...args] = process.argv.slice(2);
const stopped = "No managed local server is running. Start it with bun run local:update --local.";

async function status() {
  const active = await managedServer(root);
  if (!active) {
    console.log(`STOPPED — ${stopped}`);
    return;
  }

  const { ready, origin, revision } = await localServerReadiness(root, active);
  if ((await managedServer(root))?.token !== active.token) {
    throw new Error("The managed server changed during the check. Run bun run local:status again.");
  }

  console.log(
    ready ? "READY — Local server is accepting requests." : "NOT READY — Local server is running.",
  );
  console.log(`PID: ${active.pid}\nURL: ${origin}\nRevision: ${revision}`);
  if (!ready) {
    console.error(
      "The HTTPS readiness check failed for this revision. Run bun run local:logs for details.",
    );
    process.exitCode = 1;
  }
}

async function logs() {
  const active = await managedServer(root);
  if (!active) throw new Error(stopped);

  const path = serverLogPath(root, active.token);
  if (!(await Bun.file(path).exists()))
    throw new Error(`The managed server log is missing: ${path}`);

  console.log(`Following ${path}\nPress Ctrl+C to exit the log viewer.`);
  const tail = Bun.spawn(["tail", "-n", "80", "-f", path], {
    stdin: "ignore",
    stdout: "inherit",
    stderr: "inherit",
  });
  process.exitCode = await tail.exited;
}

async function stop() {
  const fd = await claimLocalStopLock(root);
  try {
    if (fd !== undefined && (await stopLocalServer(root))) {
      console.log("STOPPED — The managed local Bun server stopped.");
    } else {
      console.log(`STOPPED — ${stopped}`);
    }
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

const commands = { status, logs, stop };
if (args.length || (command !== "status" && command !== "logs" && command !== "stop")) {
  console.error("Use bun run local:status, bun run local:logs, or bun run local:stop.");
  process.exitCode = 1;
} else {
  try {
    await commands[command]();
  } catch (error) {
    console.error(`[FAIL] ${error instanceof Error ? error.message : String(error)}`);
    if (command === "stop") {
      console.error(
        "Wait for any active update or stop to finish, then check bun run local:status before retrying.",
      );
    }
    process.exitCode = 1;
  }
}
