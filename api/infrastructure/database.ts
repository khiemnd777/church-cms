import { BSON, type ClientSession, type Db, Decimal128, MongoClient, MongoError } from "mongodb";
import { attendanceIndexes, attendanceSchemas } from "../attendance/schema";
import { cardIndexes, cardSchemas } from "../cards/schema";
import { careIndexes, careSchemas } from "../care/schema";
import { certificateIndexes, certificateSchemas } from "../certificates/schema";
import type { Config } from "../config";
import { exchangeIndexes, exchangeSchemas } from "../data-exchange/schema";
import {
  churchEntitlementCollection,
  churchEntitlementHistoryCollection,
  churchEntitlementHistorySchema,
  churchEntitlementSchema,
  entitlementCatalogSchema,
  entitlementPackageHistorySchema,
  entitlementPackageMatrixSchema,
  featureCatalogCollection,
  packageHistoryCollection,
  packageMatrixCollection,
} from "../entitlements/schema";
import { AppError } from "../errors";
import { familyHistorySchema, familyIndexes, familySchema } from "../families/schema";
import { expenseIndexes, expenseSchemas } from "../finance/expenses-schema";
import { paymentIndexes, paymentSchemas } from "../finance/payments-schema";
import { periodIndexes, periodSchemas } from "../finance/periods-schema";
import { financeIndexes, financeSchemas } from "../finance/schema";
import { transactionIndexes, transactionSchemas } from "../finance/transactions-schema";
import type { AuditEvent, Credential, Owner, Session } from "../identity/models";
import { memberIndexes, memberSchemas } from "../members/schema";
import { upgradeWorkbookProfiles, workbookUpgradeNeeded } from "../members/workbook-upgrade";
import { organizationSchemas } from "../organization/schema";
import { prayerIndexes, prayerSchemas } from "../prayers/schema";
import { classIndexes, classSchemas } from "../prep-classes/schema";
import { programIndexes, programSchemas } from "../programs/schema";
import { reportIndexes, reportSchemas } from "../reporting/schema";
import { riteIndexes, riteSchemas } from "../rites/schema";
import { scheduleIndexes, scheduleSchemas } from "../scheduling/schema";
import { visitationIndexes, visitationSchemas } from "../visitation/schema";
import { upgradeWorkbookCare, workbookCareUpgradeNeeded } from "../workbook/upgrade";
export class Database {
  readonly client: MongoClient;
  readonly db: Db;
  constructor(c: Config) {
    this.client = new MongoClient(c.mongoUrl, {
      serverSelectionTimeoutMS: 2000,
      connectTimeoutMS: 2000,
      socketTimeoutMS: 5000,
      maxPoolSize: 15,
    });
    this.db = this.client.db(c.database);
  }
  get owners() {
    return this.db.collection<Owner>("owners");
  }
  get credentials() {
    return this.db.collection<Credential>("credentials");
  }
  get sessions() {
    return this.db.collection<Session>("sessions");
  }
  get audits() {
    return this.db.collection<AuditEvent>("audit_events");
  }
  readSnapshotRetries = 0;
  private readonly snapshotQueues = new Map<string, { tail: Promise<void>; size: number }>();
  // Serialize local readers sharing a church fence to avoid repeatedly computing
  // expensive snapshots that cannot commit. Mongo fences still arbitrate other
  // processes and writers; authorization runs after admission, inside each attempt.
  async readSnapshot<T>(scope: string, body: (session: ClientSession) => Promise<T>): Promise<T> {
    const queue = this.snapshotQueues.get(scope) ?? { tail: Promise.resolve(), size: 0 };
    if (queue.size >= 32) throw new AppError(503, "DEPENDENCY_UNAVAILABLE");
    this.snapshotQueues.set(scope, queue);
    queue.size++;
    const previous = queue.tail;
    let release!: () => void;
    const slot = new Promise<void>((resolve) => {
      release = resolve;
    });
    queue.tail = previous.then(() => slot);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        previous,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new AppError(503, "DEPENDENCY_UNAVAILABLE")), 10000);
        }),
      ]);
      if (timer) clearTimeout(timer);
      return await this.transaction(body, { snapshotRead: true });
    } finally {
      if (timer) clearTimeout(timer);
      // An expired waiting slot must not release its successor before the prior
      // reader finishes. Gates never reject, including on auth/query failures.
      void previous.then(() => {
        release();
        queue.size--;
        if (!queue.size) this.snapshotQueues.delete(scope);
      });
    }
  }
  async transaction<T>(
    body: (session: ClientSession) => Promise<T>,
    options: { snapshotRead?: boolean } = {},
  ): Promise<T> {
    const session = this.client.startSession(),
      started = performance.now(),
      attempts = options.snapshotRead ? 40 : 3;
    try {
      for (let attempt = 0; attempt < attempts; attempt++) {
        session.startTransaction({
          readConcern: { level: "snapshot" },
          writeConcern: { w: "majority", wtimeoutMS: 5000 },
          maxCommitTimeMS: 5000,
        });
        try {
          const result = await body(session);
          for (let commit = 0; commit < 3; commit++) {
            try {
              await session.commitTransaction();
              return result;
            } catch (error) {
              if (
                error instanceof MongoError &&
                error.hasErrorLabel("UnknownTransactionCommitResult")
              ) {
                if (commit === 2) throw new AppError(503, "OUTCOME_UNKNOWN");
                continue;
              }
              throw error;
            }
          }
        } catch (error) {
          if (error instanceof AppError && error.code === "OUTCOME_UNKNOWN") throw error;
          if (session.inTransaction()) await session.abortTransaction();
          if (
            error instanceof MongoError &&
            error.hasErrorLabel("TransientTransactionError") &&
            attempt < attempts - 1 &&
            (!options.snapshotRead || performance.now() - started < 10000)
          ) {
            if (options.snapshotRead) this.readSnapshotRetries++;
            await Bun.sleep(
              options.snapshotRead
                ? Math.min(200, 20 * 2 ** Math.min(attempt, 4)) * (0.5 + Math.random())
                : 10 + Math.random() * 30,
            );
            continue;
          }
          throw error;
        }
      }
      throw new AppError(503, "DEPENDENCY_UNAVAILABLE");
    } finally {
      await session.endSession();
    }
  }
  async ready() {
    await this.db.command({ ping: 1 });
    const hello = await this.db.admin().command({ hello: 1 });
    if (!hello.setName) throw new Error("replica set required");
    await this.transaction(async (session) => {
      await this.db
        .collection("platform_guard")
        .findOne({ _id: "owner-registry" as never }, { session });
    });
    await checkIndexes(this.db);
  }
}
const oid = { bsonType: "objectId" };
const date = { bsonType: "date" };
const integer = { bsonType: ["int", "long", "double"] };
const common = {
  _id: oid,
  version: integer,
  writeFence: integer,
  createdAt: date,
  updatedAt: date,
};
const definitions = {
  [churchEntitlementCollection]: churchEntitlementSchema,
  [churchEntitlementHistoryCollection]: churchEntitlementHistorySchema,
  [featureCatalogCollection]: entitlementCatalogSchema,
  [packageMatrixCollection]: entitlementPackageMatrixSchema,
  [packageHistoryCollection]: entitlementPackageHistorySchema,
  ...financeSchemas,
  ...expenseSchemas,
  ...paymentSchemas,
  ...periodSchemas,
  ...transactionSchemas,
  ...prayerSchemas,
  ...careSchemas,
  ...visitationSchemas,
  ...programSchemas,
  ...scheduleSchemas,
  ...attendanceSchemas,
  ...cardSchemas,
  ...classSchemas,
  ...riteSchemas,
  ...certificateSchemas,
  ...reportSchemas,
  account_subject_history: {
    additionalProperties: false,
    required: [
      "_id",
      "churchId",
      "accountId",
      "actorId",
      "before",
      "after",
      "reason",
      "at",
      "operationId",
    ],
    properties: {
      _id: oid,
      churchId: oid,
      accountId: oid,
      actorId: oid,
      operationId: oid,
      before: { bsonType: ["objectId", "null"] },
      after: { bsonType: ["objectId", "null"] },
      reason: { bsonType: "string", minLength: 1, maxLength: 200 },
      at: date,
    },
  },
  ...exchangeSchemas,
  ...organizationSchemas,
  ...memberSchemas,
  families: familySchema,
  family_history: familyHistorySchema,
  churches: {
    required: [
      "_id",
      "code",
      "name",
      "nameKey",
      "province",
      "status",
      "version",
      "writeFence",
      "createdAt",
      "updatedAt",
    ],
    properties: {
      ...common,
      code: { bsonType: "string", pattern: "^HT-[A-Z2-9]{10}$" },
      name: { bsonType: "string", minLength: 1, maxLength: 160 },
      nameKey: { bsonType: "string", minLength: 1, maxLength: 320 },
      province: { bsonType: "string", minLength: 1, maxLength: 160 },
      district: { bsonType: "string", maxLength: 160 },
      address: { bsonType: "string", maxLength: 500 },
      contact: {
        bsonType: "object",
        additionalProperties: false,
        properties: {
          name: { bsonType: "string", maxLength: 160 },
          phone: { bsonType: "string", maxLength: 32 },
          email: { bsonType: "string", maxLength: 254 },
        },
      },
      createdBy: oid,
      updatedBy: oid,
      version: { ...integer, minimum: 1 },
      status: { enum: ["active", "suspended"] },
    },
  },
  accounts: {
    required: [
      "_id",
      "churchId",
      "email",
      "emailKey",
      "displayName",
      "displayNameKey",
      "role",
      "scope",
      "status",
      "authEpoch",
      "version",
      "writeFence",
      "createdAt",
      "updatedAt",
    ],
    properties: {
      ...common,
      churchId: oid,
      email: { bsonType: "string" },
      emailKey: { bsonType: "string" },
      role: { enum: ["pastor", "secretary", "treasurer", "ministry_lead", "member"] },
      scope: {
        bsonType: "object",
        required: ["kind"],
        additionalProperties: false,
        properties: {
          kind: { enum: ["church", "self", "assigned_units"] },
          unitIds: {
            bsonType: "array",
            minItems: 1,
            maxItems: 50,
            uniqueItems: true,
            items: { bsonType: "string", pattern: "^[a-f0-9]{24}$" },
          },
        },
        oneOf: [
          { properties: { kind: { enum: ["church", "self"] } }, not: { required: ["unitIds"] } },
          { required: ["unitIds"], properties: { kind: { enum: ["assigned_units"] } } },
        ],
      },
      subjectMemberId: oid,
      subjectMemberVersion: { ...integer, minimum: 1 },
      status: { enum: ["active", "locked"] },
      authEpoch: integer,
    },
    oneOf: [
      {
        properties: {
          role: { enum: ["pastor", "secretary", "treasurer"] },
          scope: { properties: { kind: { enum: ["church"] } } },
        },
      },
      {
        properties: {
          role: { enum: ["member"] },
          scope: { properties: { kind: { enum: ["self"] } } },
        },
      },
      {
        properties: {
          role: { enum: ["ministry_lead"] },
          scope: { properties: { kind: { enum: ["assigned_units"] } } },
        },
      },
    ],
    not: {
      anyOf: [
        { required: ["platformRole"] },
        { required: ["memberships"] },
        { required: ["churchIds"] },
      ],
    },
  },
  owners: {
    required: [
      "_id",
      "email",
      "emailKey",
      "displayName",
      "status",
      "authEpoch",
      "version",
      "writeFence",
      "createdAt",
      "updatedAt",
    ],
    properties: {
      ...common,
      email: { bsonType: "string" },
      emailKey: { bsonType: "string" },
      displayName: { bsonType: "string" },
      status: { enum: ["active", "locked"] },
      authEpoch: integer,
    },
    not: {
      anyOf: [
        { required: ["churchId"] },
        { required: ["memberships"] },
        { required: ["platformRole"] },
      ],
    },
  },
  credentials: {
    required: [
      "_id",
      "principalKind",
      "principalId",
      "churchId",
      "passwordHash",
      "kind",
      "credentialVersion",
      "writeFence",
      "updatedAt",
    ],
    properties: {
      ...common,
      principalKind: { enum: ["owner", "church_user"] },
      principalId: oid,
      churchId: { bsonType: ["objectId", "null"] },
      passwordHash: { bsonType: "string" },
      kind: { enum: ["temporary", "permanent"] },
      temporaryExpiresAt: date,
      credentialVersion: integer,
    },
    oneOf: [
      { properties: { principalKind: { enum: ["owner"] }, churchId: { bsonType: "null" } } },
      { properties: { principalKind: { enum: ["church_user"] }, churchId: oid } },
    ],
    anyOf: [
      { properties: { kind: { enum: ["permanent"] } } },
      { required: ["temporaryExpiresAt"], properties: { kind: { enum: ["temporary"] } } },
    ],
  },
  sessions: {
    required: [
      "_id",
      "tokenHash",
      "realm",
      "churchId",
      "kind",
      "csrfTokenHash",
      "csrfKeyVersion",
      "createdAt",
      "lastActivityAt",
      "absoluteExpiresAt",
      "writeFence",
    ],
    properties: {
      ...common,
      tokenHash: { bsonType: "string" },
      realm: { enum: ["owner", "church"] },
      principalId: oid,
      churchId: { bsonType: ["objectId", "null"] },
      kind: { enum: ["bootstrap", "password_change", "full"] },
      authEpoch: integer,
      credentialVersion: integer,
      csrfTokenHash: { bsonType: "string" },
      csrfKeyVersion: integer,
      lastActivityAt: date,
      lastPasswordVerifiedAt: date,
      absoluteExpiresAt: date,
      revokedAt: date,
    },
    oneOf: [
      { properties: { kind: { enum: ["bootstrap"] } }, not: { required: ["principalId"] } },
      {
        required: ["principalId", "authEpoch", "credentialVersion"],
        properties: {
          kind: { enum: ["password_change", "full"] },
          realm: { enum: ["owner"] },
          churchId: { bsonType: "null" },
        },
      },
      {
        required: ["principalId", "authEpoch", "credentialVersion", "churchId"],
        properties: {
          kind: { enum: ["password_change", "full"] },
          realm: { enum: ["church"] },
          churchId: oid,
        },
      },
    ],
  },
  audit_events: {
    required: [
      "_id",
      "occurredAt",
      "actorKind",
      "actorChurchId",
      "targetChurchId",
      "eventType",
      "targetType",
      "outcome",
      "changedFields",
      "safeSummary",
      "requestId",
    ],
    properties: {
      audience: { enum: ["general", "pastoral"] },
      _id: oid,
      occurredAt: date,
      actorKind: { enum: ["owner", "church_user", "system", "anonymous"] },
      actorId: oid,
      actorChurchId: { bsonType: ["objectId", "null"] },
      targetChurchId: { bsonType: ["objectId", "null"] },
      eventType: { bsonType: "string" },
      targetType: { bsonType: "string" },
      outcome: { enum: ["success", "denied", "failure"] },
      changedFields: { bsonType: "array", items: { bsonType: "string" } },
      safeSummary: { bsonType: "string" },
      requestId: { bsonType: "string" },
    },
  },
  idempotency_operations: {
    required: [
      "_id",
      "method",
      "routeKey",
      "keyHash",
      "payloadHash",
      "status",
      "resourceRefs",
      "safeResult",
      "createdAt",
      "expiresAt",
    ],
    oneOf: [
      {
        required: ["ownerId"],
        not: {
          anyOf: [
            { required: ["schemaVersion"] },
            { required: ["actorKind"] },
            { required: ["actorId"] },
            { required: ["churchId"] },
          ],
        },
      },
      {
        required: ["schemaVersion", "actorKind", "actorId", "churchId"],
        not: { required: ["ownerId"] },
      },
    ],
    properties: {
      _id: oid,
      ownerId: oid,
      schemaVersion: { enum: [2] },
      actorKind: { enum: ["owner", "church_user"] },
      actorId: oid,
      churchId: oid,
      method: { bsonType: "string" },
      routeKey: { bsonType: "string" },
      keyHash: { bsonType: "string" },
      payloadHash: { bsonType: "string" },
      status: { enum: ["completed"] },
      createdAt: date,
      expiresAt: date,
    },
  },
  platform_guard: {
    required: ["_id", "activeOwnerCount", "version"],
    properties: {
      _id: { enum: ["owner-registry"] },
      activeOwnerCount: { ...integer, minimum: 0 },
      version: integer,
    },
  },
};
const indexes: Record<
  string,
  {
    key: Record<string, 1 | -1>;
    name: string;
    unique?: boolean;
    expireAfterSeconds?: number;
    partialFilterExpression?: Record<string, unknown>;
  }[]
> = {
  [churchEntitlementCollection]: [],
  [churchEntitlementHistoryCollection]: [
    { key: { churchId: 1, version: -1 }, unique: true, name: "church_entitlement_history_version" },
  ],
  [featureCatalogCollection]: [],
  [packageMatrixCollection]: [],
  [packageHistoryCollection]: [],
  ...financeIndexes,
  ...expenseIndexes,
  ...paymentIndexes,
  ...periodIndexes,
  ...transactionIndexes,
  ...prayerIndexes,
  ...careIndexes,
  ...visitationIndexes,
  ...programIndexes,
  ...scheduleIndexes,
  ...attendanceIndexes,
  ...cardIndexes,
  ...classIndexes,
  ...riteIndexes,
  ...certificateIndexes,
  ...reportIndexes,
  ...memberIndexes,
  ...exchangeIndexes,
  ...familyIndexes,
  church_settings: [],
  organization_terms: [{ key: { churchId: 1, startOn: 1, _id: 1 }, name: "term_period" }],
  organization_history: [
    {
      key: { churchId: 1, targetId: 1, occurredAt: -1, _id: -1 },
      name: "organization_history_page",
    },
  ],
  organization_units: [
    { key: { churchId: 1, namespace: 1, nameKey: 1 }, name: "unit_name_unique", unique: true },
    {
      key: { churchId: 1, systemKey: 1 },
      name: "system_unit_unique",
      unique: true,
      partialFilterExpression: { systemKey: { $exists: true } },
    },
    { key: { churchId: 1, kind: 1, status: 1, nameKey: 1, _id: 1 }, name: "unit_kind_status_name" },
    { key: { churchId: 1, nameKey: 1, _id: 1 }, name: "unit_name" },
  ],
  churches: [
    { key: { code: 1 }, name: "code_unique", unique: true },
    { key: { status: 1, nameKey: 1, _id: 1 }, name: "status_name" },
    { key: { nameKey: 1, _id: 1 }, name: "name" },
  ],
  account_subject_history: [
    { key: { churchId: 1, accountId: 1, at: -1, _id: -1 }, name: "account_subject_history_page" },
  ],
  accounts: [
    {
      key: { churchId: 1, subjectMemberId: 1 },
      name: "church_subject_unique",
      unique: true,
      partialFilterExpression: { subjectMemberId: { $type: "objectId" } },
    },
    { key: { churchId: 1, emailKey: 1 }, name: "church_email_unique", unique: true },
    { key: { churchId: 1, displayNameKey: 1, _id: 1 }, name: "church_name" },
    { key: { churchId: 1, status: 1, role: 1, _id: 1 }, name: "church_status_role" },
  ],
  owners: [{ key: { emailKey: 1 }, name: "email_unique", unique: true }],
  credentials: [
    { key: { principalKind: 1, principalId: 1 }, name: "principal_unique", unique: true },
    { key: { churchId: 1, principalId: 1 }, name: "church_principal" },
  ],
  sessions: [
    { key: { tokenHash: 1 }, name: "token_unique", unique: true },
    { key: { realm: 1, principalId: 1, churchId: 1 }, name: "realm_principal" },
    { key: { absoluteExpiresAt: 1 }, name: "session_expiry", expireAfterSeconds: 0 },
  ],
  audit_events: [
    { key: { targetChurchId: 1, occurredAt: -1, _id: -1 }, name: "tenant_time" },
    { key: { occurredAt: -1, _id: -1 }, name: "time" },
  ],
  idempotency_operations: [
    {
      key: { ownerId: 1, method: 1, routeKey: 1, keyHash: 1 },
      name: "operation_unique",
      unique: true,
      partialFilterExpression: { ownerId: { $exists: true } },
    },
    {
      key: { actorKind: 1, actorId: 1, churchId: 1, method: 1, routeKey: 1, keyHash: 1 },
      name: "operation_v2_unique",
      unique: true,
      partialFilterExpression: { schemaVersion: 2 },
    },
    { key: { expiresAt: 1 }, name: "operation_expiry", expireAfterSeconds: 0 },
  ],
};
export async function pendingLocalUpgrades(db: Db) {
  const operationsExist = await db.listCollections({ name: "idempotency_operations" }).hasNext();
  const operations = operationsExist
    ? await db.collection("idempotency_operations").listIndexes().toArray()
    : [];
  const familiesExist = await db.listCollections({ name: "families" }).hasNext();

  return {
    upgradeOperationsV2: operations.some(
      (index) => index.name === "operation_unique" && !index.partialFilterExpression,
    ),
    upgradeWorkbookProfiles: await workbookUpgradeNeeded(db),
    upgradeWorkbookCare: await workbookCareUpgradeNeeded(db),
    upgradeFamiliesP23:
      familiesExist && !!(await db.collection("families").findOne({ status: { $exists: false } })),
  };
}

type LocalUpgrades = Awaited<ReturnType<typeof pendingLocalUpgrades>>;
const upgradeHints: Record<keyof LocalUpgrades, string> = {
  upgradeOperationsV2:
    "Stop local HTTP writers; rerun db:init --upgrade-operations-v2 after reviewing the local runbook",
  upgradeWorkbookProfiles:
    "Stop local writers; review the runbook and use db:init --upgrade-workbook-profiles",
  upgradeWorkbookCare:
    "Stop local writers; review the runbook and use db:init --upgrade-workbook-care",
  upgradeFamiliesP23: "Stop local writers; review runbook then db:init --upgrade-families-p23",
};

export async function initialize(db: Db, options: Partial<LocalUpgrades> = {}) {
  const upgrades = await pendingLocalUpgrades(db);
  for (const key of Object.keys(upgradeHints) as (keyof LocalUpgrades)[]) {
    if (upgrades[key] && !options[key]) {
      throw new Error(upgradeHints[key]);
    }
  }
  if (upgrades.upgradeFamiliesP23) {
    // Transitional validator permits old records only during explicit, resumable maintenance.
    await db.command({
      collMod: "families",
      validator: {
        $jsonSchema: {
          bsonType: "object",
          ...familySchema,
          required: familySchema.required.filter(
            (k) => !["name", "address", "notes", "sinceYear", "status", "mergedIntoId"].includes(k),
          ),
        },
      },
      validationLevel: "strict",
      validationAction: "error",
    });
    await db.collection("families").updateMany(
      { status: { $exists: false } },
      {
        $set: {
          name: null,
          address: null,
          notes: null,
          sinceYear: null,
          status: "active",
          mergedIntoId: null,
        },
      },
    );
  }
  for (const [name, validator] of Object.entries(collectionValidators)) {
    const collection = await db.listCollections({ name }, { nameOnly: false }).next();
    if (!collection) {
      await db.createCollection(name, {
        validator,
        validationLevel: "strict",
        validationAction: "error",
      });
    } else if (!validCollectionOptions(collection.options, validator)) {
      await db.command({
        collMod: name,
        validator,
        validationLevel: "strict",
        validationAction: "error",
      });
    }
  }
  if (upgrades.upgradeWorkbookProfiles) await upgradeWorkbookProfiles(db);
  if (upgrades.upgradeWorkbookCare) await upgradeWorkbookCare(db);
  if (upgrades.upgradeOperationsV2) {
    // Retain all v1 rows and their TTL. This index changes only with writers stopped.
    const v2 = indexes.idempotency_operations?.find((i) => i.name === "operation_v2_unique");
    if (v2) await db.collection("idempotency_operations").createIndexes([v2]);
    await db.collection("idempotency_operations").dropIndex("operation_unique");
  }
  for (const [name, specs] of Object.entries(indexes))
    if (specs.length) await db.collection(name).createIndexes(specs);
  await db
    .collection("platform_guard")
    .updateOne(
      { _id: "owner-registry" as never },
      { $setOnInsert: { activeOwnerCount: 0, version: 1 } },
      { upsert: true },
    );
}

const collectionValidators = Object.fromEntries(
  Object.entries(definitions).map(([name, schema]) => {
    const validator = {
      $jsonSchema: { bsonType: "object", ...schema },
      ...(name === "finance_expense_proposals"
        ? {
            $expr: {
              $and: [
                { $gte: ["$amount", Decimal128.fromString("1")] },
                { $lte: ["$amount", Decimal128.fromString("999999999999999999")] },
                { $eq: ["$amount", { $trunc: "$amount" }] },
                {
                  $cond: [
                    { $eq: ["$state", "pending"] },
                    {
                      $and: [
                        { $eq: ["$decision", null] },
                        { $eq: ["$version", 1] },
                        { $eq: [{ $type: "$payment" }, "missing"] },
                      ],
                    },
                    {
                      $and: [
                        { $ne: ["$decision", null] },
                        {
                          $eq: [
                            "$version",
                            {
                              $cond: [
                                { $eq: ["$state", "paid"] },
                                3,
                                { $cond: [{ $eq: ["$state", "payment_voided"] }, 4, 2] },
                              ],
                            },
                          ],
                        },
                        { $ne: ["$decision.actorId", "$createdBy"] },
                        {
                          $or: [
                            { $eq: [{ $type: "$approvalBand" }, "missing"] },
                            { $eq: ["$decision.actorRole", "$approverRole"] },
                          ],
                        },
                        {
                          $eq: [
                            "$decision.action",
                            {
                              $cond: [
                                { $in: ["$state", ["paid", "payment_voided"]] },
                                "approved",
                                "$state",
                              ],
                            },
                          ],
                        },
                        {
                          $cond: [
                            { $in: ["$state", ["paid", "payment_voided"]] },
                            {
                              $and: [
                                { $eq: [{ $type: "$payment.id" }, "objectId"] },
                                { $eq: [{ $type: "$payment.code" }, "string"] },
                                { $eq: [{ $type: "$payment.businessDate" }, "string"] },
                                {
                                  $eq: [
                                    { $type: "$payment.voidedAt" },
                                    {
                                      $cond: [
                                        { $eq: ["$state", "payment_voided"] },
                                        "date",
                                        "missing",
                                      ],
                                    },
                                  ],
                                },
                              ],
                            },
                            { $eq: [{ $type: "$payment" }, "missing"] },
                          ],
                        },
                        { $eq: ["$decision.contentHash", "$contentHash"] },
                        { $eq: ["$decision.proposalVersion", 1] },
                        {
                          $cond: [
                            { $eq: ["$state", "rejected"] },
                            { $gt: [{ $strLenCP: { $ifNull: ["$decision.reason", ""] } }, 0] },
                            true,
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          }
        : {}),
      ...(name === "finance_payments"
        ? {
            $expr: {
              $and: [
                { $gte: ["$amount", Decimal128.fromString("1")] },
                { $lte: ["$amount", Decimal128.fromString("999999999999999999")] },
                { $eq: ["$amount", { $trunc: "$amount" }] },
                { $eq: ["$period", { $substrBytes: ["$businessDate", 0, 7] }] },
                { $eq: ["$decision.action", "approved"] },
                { $eq: ["$decision.contentHash", "$contentHash"] },
                {
                  $cond: [
                    { $eq: [{ $ifNull: ["$state", "posted"] }, "voided"] },
                    {
                      $and: [
                        { $eq: ["$version", 2] },
                        { $eq: [{ $type: "$voidedAt" }, "date"] },
                        { $eq: [{ $type: "$voidedBy" }, "objectId"] },
                        { $eq: [{ $type: "$voidHash" }, "string"] },
                        { $eq: [{ $type: "$voidedName" }, "string"] },
                        { $gt: [{ $strLenCP: { $ifNull: ["$voidReason", ""] } }, 0] },
                      ],
                    },
                    {
                      $and: [
                        { $eq: ["$version", 1] },
                        { $eq: [{ $type: "$voidedAt" }, "missing"] },
                        { $eq: [{ $type: "$voidedBy" }, "missing"] },
                        { $eq: [{ $type: "$voidHash" }, "missing"] },
                        { $eq: [{ $type: "$voidReason" }, "missing"] },
                        { $eq: [{ $type: "$voidedName" }, "missing"] },
                      ],
                    },
                  ],
                },
                { $eq: ["$decision.proposalVersion", 1] },
              ],
            },
          }
        : {}),
      ...(name === "finance_receipts"
        ? {
            $expr: {
              $and: [
                { $gte: ["$total", Decimal128.fromString("1")] },
                { $lte: ["$total", Decimal128.fromString("999999999999999999")] },
                { $eq: ["$total", { $trunc: "$total" }] },
                { $eq: ["$period", { $substrBytes: ["$businessDate", 0, 7] }] },
                {
                  $cond: [
                    { $eq: ["$mode", "aggregate"] },
                    { $eq: [{ $size: "$lines" }, 0] },
                    {
                      $and: [
                        { $gt: [{ $size: "$lines" }, 0] },
                        { $eq: ["$total", { $sum: "$lines.amount" }] },
                        {
                          $allElementsTrue: {
                            $map: {
                              input: "$lines",
                              as: "l",
                              in: {
                                $and: [
                                  { $gte: ["$$l.amount", Decimal128.fromString("1")] },
                                  {
                                    $lte: [
                                      "$$l.amount",
                                      Decimal128.fromString("999999999999999999"),
                                    ],
                                  },
                                  { $eq: ["$$l.amount", { $trunc: "$$l.amount" }] },
                                ],
                              },
                            },
                          },
                        },
                      ],
                    },
                  ],
                },
                {
                  $cond: [
                    { $eq: ["$state", "posted"] },
                    { $and: [{ $eq: ["$voidReason", null] }, { $eq: ["$voidedAt", null] }] },
                    { $and: [{ $ne: ["$voidReason", null] }, { $ne: ["$voidedAt", null] }] },
                  ],
                },
              ],
            },
          }
        : {}),
      ...(name === "finance_ledger"
        ? {
            $expr: {
              $and: [
                { $eq: ["$amount", { $trunc: "$amount" }] },
                { $gte: [{ $abs: "$amount" }, Decimal128.fromString("1")] },
                { $lte: [{ $abs: "$amount" }, Decimal128.fromString("999999999999999999")] },
                {
                  $cond: [
                    { $in: ["$kind", ["receipt", "payment_void"]] },
                    { $gt: ["$amount", Decimal128.fromString("0")] },
                    { $lt: ["$amount", Decimal128.fromString("0")] },
                  ],
                },
                { $eq: ["$period", { $substrBytes: ["$businessDate", 0, 7] }] },
              ],
            },
          }
        : {}),
      ...(name === "schedule_occurrences"
        ? {
            $expr: {
              $and: [
                { $lt: ["$startAt", "$endAt"] },
                { $lte: [{ $subtract: ["$endAt", "$startAt"] }, 86400000] },
              ],
            },
          }
        : {}),
      ...(name === "attendance_sessions"
        ? {
            $expr: {
              $and: [
                { $lte: ["$presentCount", "$includedCount"] },
                { $lte: ["$includedCount", "$rowCount"] },
              ],
            },
          }
        : {}),
    };
    return [name, validator];
  }),
);

function validCollectionOptions(
  options:
    | { validator?: unknown; validationLevel?: unknown; validationAction?: unknown }
    | undefined,
  validator: object,
) {
  return (
    options?.validationLevel === "strict" &&
    options.validationAction === "error" &&
    BSON.EJSON.stringify(options.validator) === BSON.EJSON.stringify(validator)
  );
}

export async function verifyLocalSchema(db: Db) {
  const entries = await db.listCollections({}, { nameOnly: false }).toArray();
  const collections = new Map(entries.map((info) => [info.name, info]));
  for (const [name, validator] of Object.entries(collectionValidators)) {
    if (!validCollectionOptions(collections.get(name)?.options, validator)) {
      throw new Error(`Missing or incompatible validator for ${name}.`);
    }
    if (await db.collection(name).findOne({ $nor: [validator] }, { projection: { _id: 1 } })) {
      throw new Error(`Existing documents in ${name} require a supported migration.`);
    }
  }
  const remaining = Object.entries(await pendingLocalUpgrades(db)).filter(([, pending]) => pending);
  if (remaining.length)
    throw new Error(`Unapplied migrations: ${remaining.map(([name]) => name).join(", ")}.`);
  await checkIndexes(db);
}

async function checkIndexes(db: Db) {
  for (const [name, specs] of Object.entries(indexes)) {
    const actual = await db.collection(name).listIndexes().toArray();
    for (const spec of specs) {
      const found = actual.find((i) => i.name === spec.name);
      if (
        !found ||
        JSON.stringify(found.key) !== JSON.stringify(spec.key) ||
        !!found.unique !== !!spec.unique ||
        found.expireAfterSeconds !== spec.expireAfterSeconds ||
        JSON.stringify(found.partialFilterExpression ?? null) !==
          JSON.stringify(spec.partialFilterExpression ?? null)
      )
        throw new Error("required index missing");
    }
  }
}
