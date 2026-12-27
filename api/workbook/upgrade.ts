import type { Db } from "mongodb";

async function hasIndex(db: Db, collection: string, name: string) {
  return (
    (await db.listCollections({ name: collection }).hasNext()) &&
    (await db.collection(collection).listIndexes().toArray()).some((index) => index.name === name)
  );
}

export async function workbookCareUpgradeNeeded(db: Db) {
  return (
    (await hasIndex(db, "visitation_cases", "visitation_open_unique")) ||
    (await hasIndex(db, "rite_records", "rites_baptism_current")) ||
    !!(await db
      .collection("rite_records")
      .findOne({ "input.historical": { $exists: true } }, { projection: { _id: 1 } }))
  );
}

export async function upgradeWorkbookCare(db: Db) {
  await db
    .collection("rite_records")
    .updateMany({ "input.historical": { $exists: true } }, { $unset: { "input.historical": "" } });
  for (const [collection, index] of [
    ["visitation_cases", "visitation_open_unique"],
    ["rite_records", "rites_baptism_current"],
  ] as const) {
    if (await hasIndex(db, collection, index)) await db.collection(collection).dropIndex(index);
  }
}
