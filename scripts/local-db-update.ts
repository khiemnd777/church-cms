import { config } from "../api/config";
import { updateSchema } from "./schema-update";

const conf = config();
if (
  new URL(conf.mongoUrl).hostname !== "127.0.0.1" ||
  !/^church_cms_local(?:_[a-z0-9_]+)?$/.test(conf.database)
) {
  throw new Error("A validated local dev database is required.");
}

try {
  const { hasOwner } = await updateSchema(conf);
  if (!hasOwner) console.info("No synthetic Owner account exists.");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Database update failed.");
  process.exitCode = 1;
}
