import type { Db, Document } from "mongodb";

export const retiredProfileFields: Document = {
  $or: [
    { householdRole: { $exists: true } },
    { consent: { $exists: true } },
    { convertedOn: { $exists: true } },
    { "assignment.mode": { $exists: true } },
    { "assignment.asOfDate": { $exists: true } },
    { "visitor.stage": { $exists: true } },
    { membership: { $in: ["preparatory", "child"] } },
  ],
};

export async function workbookUpgradeNeeded(db: Db) {
  if (
    await db
      .collection("church_settings")
      .findOne({ defaultAssignmentMode: { $exists: true } }, { projection: { _id: 1 } })
  )
    return true;
  if (!(await db.listCollections({ name: "members" }).hasNext())) return false;
  const members = db.collection("members");
  return (
    !!(await members.findOne(retiredProfileFields, { projection: { _id: 1 } })) ||
    (await members.listIndexes().toArray()).some((index) => index.name === "family_head_unique")
  );
}

export async function upgradeWorkbookProfiles(db: Db) {
  const members = db.collection("members");
  await members.updateMany(retiredProfileFields, [
    {
      $set: {
        membership: {
          $cond: [
            { $in: ["$membership", ["preparatory", "child"]] },
            { $cond: [{ $eq: ["$baptism.status", "not_baptized"] }, "not_baptized", null] },
            "$membership",
          ],
        },
      },
    },
    {
      $unset: [
        "householdRole",
        "consent",
        "convertedOn",
        "assignment.mode",
        "assignment.asOfDate",
        "visitor.stage",
      ],
    },
  ]);
  if ((await members.listIndexes().toArray()).some((index) => index.name === "family_head_unique"))
    await members.dropIndex("family_head_unique");
  await db
    .collection("church_settings")
    .updateMany(
      { defaultAssignmentMode: { $exists: true } },
      { $unset: { defaultAssignmentMode: "" } },
    );
}
