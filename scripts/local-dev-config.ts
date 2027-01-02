import { lstat, realpath, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { localTls } from "./local-tls";
import type { Workflow } from "./local-workflow";

const loopback = ["localhost", "127.0.0.1"];
const defaults = {
  APP_ORIGIN: "https://localhost:3443",
  APP_PORT: "3443",
  MONGO_URL: "mongodb://127.0.0.1:27119/?replicaSet=church-local&directConnection=true",
  MONGO_DB: "church_cms_local",
  REDIS_URL: "redis://127.0.0.1:6391",
  TLS_CA: ".local/root-ca.pem",
  TLS_CERT: ".local/localhost.pem",
  TLS_KEY: ".local/localhost-key.pem",
};

function portValue(port: string, key: string) {
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) {
    throw new Error(`${key} must specify a valid TCP port.`);
  }
  return port;
}

function localUrl(value: string, protocol: string, key: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${key} is not a valid URL.`);
  }
  if (
    url.protocol !== protocol ||
    !loopback.includes(url.hostname) ||
    url.username ||
    url.password
  ) {
    throw new Error(
      `${key} must identify the credential-free loopback service in the dev Compose project.`,
    );
  }
  return url;
}

export function localAppOrigin(value: string) {
  const url = localUrl(value, "https:", "APP_ORIGIN");
  if (url.origin !== value) throw new Error("APP_ORIGIN must be an exact HTTPS origin.");
  return url;
}

export async function readLocalServerEndpoint(root: string) {
  const saved = parseEnv(await Bun.file(join(root, ".env")).text());
  return {
    origin: saved.APP_ORIGIN ?? defaults.APP_ORIGIN,
    ca: resolve(root, saved.TLS_CA ?? defaults.TLS_CA),
  };
}

async function freshDevDefaults(root: string, workflow: Workflow) {
  const owner = await workflow.run(
    [
      "docker",
      "ps",
      "-a",
      "--filter",
      "label=com.docker.compose.project=church-cms-local",
      "--format",
      '{{.Label "com.docker.compose.project.working_dir"}}',
    ],
    { quiet: true },
  );
  const directory = await realpath(root);
  if (!owner || owner.split("\n").every((entry) => entry === directory)) return {};

  // A fresh clone must not inherit another checkout's volumes or occupied ports.
  const listeners = [];
  try {
    for (let index = 0; index < 3; index++) {
      listeners.push(Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } }));
    }
    const [app, mongo, redis] = listeners;
    if (!app?.port || !mongo?.port || !redis?.port)
      throw new Error("Could not allocate local dev ports.");
    const projectId = new Bun.CryptoHasher("sha256").update(directory).digest("hex").slice(0, 12);
    return {
      CHURCH_LOCAL_COMPOSE_PROJECT: `church-cms-dev-${projectId}`,
      APP_ORIGIN: `https://localhost:${app.port}`,
      APP_PORT: String(app.port),
      MONGO_URL: `mongodb://127.0.0.1:${mongo.port}/?replicaSet=church-local&directConnection=true`,
      REDIS_URL: `redis://127.0.0.1:${redis.port}`,
    };
  } finally {
    for (const listener of listeners) listener.stop(true);
  }
}

export async function prepareDev(root: string, workflow: Workflow) {
  const path = join(root, ".env");
  const before = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (before && !before.isFile()) throw new Error(".env must be a regular file in the checkout.");
  const original = before ? await Bun.file(path).text() : "";
  const saved = parseEnv(original);
  const fresh = before ? {} : await freshDevDefaults(root, workflow);
  const config = {
    ...defaults,
    ...fresh,
    CSRF_KEY: crypto.randomUUID() + crypto.randomUUID(),
    ...saved,
  };
  workflow.secrets.add(config.CSRF_KEY);

  const origin = localAppOrigin(config.APP_ORIGIN);
  const appPort = portValue(config.APP_PORT, "APP_PORT");
  if ((origin.port || "443") !== appPort) {
    throw new Error("APP_ORIGIN must be an exact HTTPS origin on APP_PORT.");
  }
  const mongo = localUrl(config.MONGO_URL, "mongodb:", "MONGO_URL");
  const redis = localUrl(config.REDIS_URL, "redis:", "REDIS_URL");
  const mongoPort = portValue(mongo.port, "MONGO_URL");
  const redisPort = portValue(redis.port, "REDIS_URL");
  const project =
    saved.CHURCH_LOCAL_COMPOSE_PROJECT ?? fresh.CHURCH_LOCAL_COMPOSE_PROJECT ?? "church-cms-local";
  if (
    !/^church-cms-(?:local|dev-[a-z0-9][a-z0-9-]*)$/.test(project) ||
    !/^church_cms_local(?:_[a-z0-9_]+)?$/.test(config.MONGO_DB) ||
    !["", "/"].includes(mongo.pathname) ||
    mongo.hash ||
    mongo.searchParams.get("replicaSet") !== "church-local" ||
    mongo.searchParams.get("directConnection") !== "true" ||
    [...mongo.searchParams.keys()].some(
      (key) => !["replicaSet", "directConnection"].includes(key),
    ) ||
    !["", "/", "/0"].includes(redis.pathname) ||
    redis.search ||
    redis.hash
  ) {
    throw new Error(
      "MongoDB, Redis and the Compose project must use the supported local dev settings.",
    );
  }
  if (
    (saved.CHURCH_MONGO_PORT && saved.CHURCH_MONGO_PORT !== mongoPort) ||
    (saved.CHURCH_REDIS_PORT && saved.CHURCH_REDIS_PORT !== redisPort) ||
    new Set([appPort, mongoPort, redisPort]).size !== 3
  ) {
    throw new Error("Dev ports must be distinct and agree with the Compose port settings.");
  }
  if (config.CSRF_KEY.length < 64) throw new Error("CSRF_KEY is missing or too short.");

  const tls = {
    ca: resolve(root, config.TLS_CA),
    cert: resolve(root, config.TLS_CERT),
    key: resolve(root, config.TLS_KEY),
  };
  if (
    config.TLS_CA === defaults.TLS_CA &&
    config.TLS_CERT === defaults.TLS_CERT &&
    config.TLS_KEY === defaults.TLS_KEY
  )
    await localTls(join(root, ".local"));
  for (const file of Object.values(tls)) {
    if (!(await Bun.file(file).exists()))
      throw new Error("A configured local TLS file is missing.");
  }
  await workflow.run(["openssl", "verify", "-CAfile", tls.ca, tls.cert], { quiet: true });

  const desired = {
    ...config,
    CHURCH_MONGO_PORT: mongoPort,
    CHURCH_REDIS_PORT: redisPort,
    CHURCH_LOCAL_COMPOSE_PROJECT: project,
  };
  const additions = Object.entries(desired).filter(([key]) => saved[key] === undefined);
  if (additions.length) {
    const temporary = join(root, ".local", `dev-env-${crypto.randomUUID()}`);
    const appended = additions.map(([key, value]) => `${key}=${value}\n`).join("");
    await writeFile(
      temporary,
      original + (original && !original.endsWith("\n") ? "\n" : "") + appended,
      { mode: 0o600, flag: "wx" },
    );
    if (((await Bun.file(path).exists()) ? await Bun.file(path).text() : "") !== original) {
      throw new Error(".env changed while the update was preparing it.");
    }
    await rename(temporary, path);
  }

  return {
    project,
    tls,
    origin: config.APP_ORIGIN,
    database: config.MONGO_DB,
    appPort: Number(appPort),
    mongoPort: Number(mongoPort),
    redisPort: Number(redisPort),
    env: {
      ...workflow.env,
      APP_ORIGIN: config.APP_ORIGIN,
      APP_PORT: appPort,
      MONGO_URL: `mongodb://127.0.0.1:${mongoPort}/?replicaSet=church-local&directConnection=true`,
      MONGO_DB: config.MONGO_DB,
      REDIS_URL: `redis://127.0.0.1:${redisPort}`,
      CSRF_KEY: config.CSRF_KEY,
      TLS_CERT: tls.cert,
      TLS_KEY: tls.key,
      CHURCH_MONGO_PORT: mongoPort,
      CHURCH_REDIS_PORT: redisPort,
      CHURCH_LOCAL_COMPOSE_PROJECT: project,
    },
  };
}
