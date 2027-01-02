import { createApp } from "./app";
import { config } from "./config";
import { AppError } from "./errors";
import { defaultRequestBodyLimit, limitRequestBody } from "./http";
import { Identity } from "./identity/service";
import { Database } from "./infrastructure/database";
import { RateLimit } from "./infrastructure/rate-limit";
import { avatarUploadLimit, isAvatarUploadType } from "./members/avatar-contract";

function isAvatarImageUpload(req: Request) {
  return (
    req.method === "POST" &&
    isAvatarUploadType(req.headers.get("content-type")) &&
    /^\/api\/v1\/(?:owner\/)?churches\/[a-fA-F0-9]{24}\/members\/[a-fA-F0-9]{24}\/avatar$/.test(
      new URL(req.url).pathname,
    )
  );
}

const conf = config(),
  db = new Database(conf),
  rate = new RateLimit(conf.redisUrl, conf.csrfKey);
try {
  await db.client.connect();
  await rate.connect();
  await db.ready();
  await rate.ready();
} catch {
  console.error("Required local dependencies unavailable; run local setup/db:init.");
  process.exit(1);
}
const identity = new Identity(db, rate, conf);
await identity.initialize();
const app = createApp(identity, conf);
const localRevision = process.env.CHURCH_LOCAL_REVISION;
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: conf.port,
  tls: { cert: Bun.file(conf.cert), key: Bun.file(conf.key) },
  maxRequestBodySize: avatarUploadLimit,
  idleTimeout: 15,
  async fetch(req, server) {
    const ip = server.requestIP(req)?.address ?? "unknown";
    if (!isAvatarImageUpload(req)) {
      try {
        req = await limitRequestBody(req, defaultRequestBodyLimit);
      } catch (error) {
        if (error instanceof AppError && error.status === 413)
          return new Response(null, { status: 413 });
        throw error;
      }
    }
    const response = await app(req, { ip });
    if (localRevision && new URL(req.url).pathname === "/api/health/ready") {
      response.headers.set("X-Church-Local-Revision", localRevision);
    }
    return response;
  },
});
console.info(`Church CMS listening at ${conf.origin}`);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await server.stop();
  await db.client.close();
  rate.client.destroy();
  process.exit(0);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
