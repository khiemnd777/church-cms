import { type Config, config } from "../api/config";
import {
  Database,
  initialize,
  pendingLocalUpgrades,
  verifyLocalSchema,
} from "../api/infrastructure/database";

export const rehearsalDatabase = "church_cms_rehearsal";
export const rehearsalMongoUrl =
  "mongodb://127.0.0.1:28119/?replicaSet=church-local&directConnection=true";

export async function updateSchema(conf: Config) {
  const db = new Database(conf);
  try {
    await db.client.connect();
    const pending = await pendingLocalUpgrades(db.db);
    const upgrades = Object.entries(pending)
      .filter(([, needed]) => needed)
      .map(([name]) => name);
    console.info(`Pending data upgrades: ${upgrades.join(", ") || "none"}.`);

    await initialize(db.db, pending);
    await verifyLocalSchema(db.db);
    await db.ready();
    console.info(
      `Verified database validators, documents and indexes. Applied upgrades: ${upgrades.join(", ") || "none"}.`,
    );
    return { hasOwner: !!(await db.owners.findOne({}, { projection: { _id: 1 } })) };
  } finally {
    await db.client.close();
  }
}

if (import.meta.main) {
  const conf = config();
  if (
    process.argv.slice(2).join(" ") !== "--rehearsal" ||
    conf.database !== rehearsalDatabase ||
    conf.mongoUrl !== rehearsalMongoUrl
  ) {
    throw new Error("Explicit rehearsal mode and the dedicated rehearsal database are required.");
  }
  await updateSchema(conf);
}
