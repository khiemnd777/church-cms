import { expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { config } from "../../api/config";
import {
  Database,
  initialize,
  pendingLocalUpgrades,
  verifyLocalSchema,
} from "../../api/infrastructure/database";

test("local activation advances known legacy data and rejects unrecognized schema drift", async () => {
  const database = new Database({
    ...config(),
    database: `church_cms_test_local_schema_${crypto.randomUUID().replaceAll("-", "")}`,
  });
  const db = database.db;
  try {
    await database.client.connect();
    await initialize(db);
    const family = {
      _id: new ObjectId(),
      churchId: new ObjectId(),
      code: "GD-SYNTHETIC",
      areaId: null,
      version: 1,
      writeFence: 0,
      createdAt: new Date("2020-01-01T00:00:00Z"),
      updatedAt: new Date("2020-01-01T00:00:00Z"),
      createdBy: new ObjectId(),
    };
    await db.command({ collMod: "families", validator: {} });
    await db.collection("families").insertOne(family);
    await db.collection("idempotency_operations").dropIndex("operation_unique");
    await db
      .collection("idempotency_operations")
      .createIndex(
        { ownerId: 1, method: 1, routeKey: 1, keyHash: 1 },
        { name: "operation_unique", unique: true },
      );
    await expect(verifyLocalSchema(db)).rejects.toThrow("validator for families");

    const pending = await pendingLocalUpgrades(db);
    expect(pending.upgradeFamiliesP23).toBe(true);
    expect(pending.upgradeOperationsV2).toBe(true);
    await initialize(db, pending);
    await verifyLocalSchema(db);
    expect(await db.collection("families").findOne({ _id: family._id })).toMatchObject({
      code: family.code,
      createdAt: family.createdAt,
      status: "active",
      sinceYear: null,
    });
    const remaining = await pendingLocalUpgrades(db);
    expect(Object.values(remaining)).not.toContain(true);
    await initialize(db, remaining);
    await verifyLocalSchema(db);

    await db
      .collection("families")
      .updateOne(
        { _id: family._id },
        { $set: { unsupportedLegacyField: true } },
        { bypassDocumentValidation: true },
      );
    await expect(verifyLocalSchema(db)).rejects.toThrow("families require a supported migration");
  } finally {
    await db.dropDatabase();
    await database.client.close();
  }
}, 30000);
