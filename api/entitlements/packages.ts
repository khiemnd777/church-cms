import { type ClientSession, MongoServerError, type ObjectId } from "mongodb";
import { z } from "zod";
import type { Audit } from "../audit/service";
import type { OwnerGrant } from "../authorization/owner-grant";
import { AppError, requireCondition } from "../errors";
import { parse, version } from "../http-validation";
import type { Database } from "../infrastructure/database";
import type { Operations } from "../operations/service";
import { featureCatalog } from "./catalog";
import {
  type EntitlementPackage,
  type EntitlementPackageView,
  normalizeEntitlementName,
  packageLimit,
  packageNameLimit,
  packagePriceLimit,
  packageStates,
} from "./contracts";
import {
  packageHistoryCollection,
  packageIdPattern,
  packageMatrixCollection,
  packageMatrixDocumentId,
} from "./schema";

type PackageDocument = EntitlementPackageView & { _id: typeof packageMatrixDocumentId };
type PackageChange = { before?: EntitlementPackage; after: EntitlementPackage };
type PackageRevision = {
  _id: number;
  actorId: ObjectId;
  operationId: ObjectId;
  occurredAt: Date;
  changes: PackageChange[];
};

const eligibleFeatures = featureCatalog
  .filter((feature) => feature.scope === "church")
  .map(({ id }) => id);
const eligibleIds = new Set(eligibleFeatures);
const packageInput = z.strictObject({
  id: z.string().regex(new RegExp(packageIdPattern)),
  name: z
    .string()
    .max(160)
    .transform(normalizeEntitlementName)
    .pipe(
      z
        .string()
        .min(1)
        .max(packageNameLimit)
        .regex(/^[^\p{C}]+$/u),
    ),
  priceVnd: z.number().int().min(1).max(packagePriceLimit),
  state: z.enum(packageStates),
  featureIds: z.array(z.string().max(80)).max(eligibleFeatures.length),
});
const matrixInput = z.strictObject({ packages: z.array(packageInput).min(3).max(packageLimit) });

function initialMatrix(): EntitlementPackageView {
  return {
    version: 1,
    packages: [
      { id: "starter", name: "Starter", priceVnd: 795_000, state: "ready", featureIds: [] },
      { id: "go", name: "Go", priceVnd: 1_150_000, state: "draft", featureIds: [] },
      { id: "pro", name: "Pro", priceVnd: 1_790_000, state: "draft", featureIds: [] },
    ],
  };
}

function normalizeMatrix(input: EntitlementPackage[]) {
  const ids = new Set<string>();
  const names = new Set<string>();

  return input.map((item) => {
    const nameKey = item.name.toLocaleLowerCase("vi");
    requireCondition(!ids.has(item.id), 422, "PACKAGE_MATRIX_INVALID");
    requireCondition(!names.has(nameKey), 409, "PACKAGE_NAME_EXISTS");
    ids.add(item.id);
    names.add(nameKey);

    const features = new Set(item.featureIds);
    requireCondition(
      features.size === item.featureIds.length &&
        item.featureIds.every((id) => eligibleIds.has(id)),
      422,
      "PACKAGE_FEATURE_INVALID",
    );
    return { ...item, featureIds: eligibleFeatures.filter((id) => features.has(id)) };
  });
}

function packageChanges(current: EntitlementPackage[], proposed: EntitlementPackage[]) {
  const byId = new Map(proposed.map((item) => [item.id, item]));
  const changes: PackageChange[] = [];

  const packages = current.map((before) => {
    const after = byId.get(before.id);
    requireCondition(
      after && after.name === before.name && after.state === before.state,
      422,
      "PACKAGE_MATRIX_INVALID",
    );
    byId.delete(before.id);
    if (
      after.priceVnd !== before.priceVnd ||
      after.featureIds.length !== before.featureIds.length ||
      after.featureIds.some((id, index) => id !== before.featureIds[index])
    ) {
      changes.push({ before, after });
    }
    return after;
  });

  for (const after of byId.values()) {
    packages.push(after);
    changes.push({ after });
  }
  return { packages, changes };
}

export class EntitlementPackages {
  constructor(
    private readonly db: Database,
    private readonly operations: Operations,
    private readonly audit: Audit,
    private readonly now: () => Date,
  ) {}

  private get collection() {
    return this.db.db.collection<PackageDocument>(packageMatrixCollection);
  }

  async list(session?: ClientSession): Promise<EntitlementPackageView> {
    const saved = await this.collection.findOne({ _id: packageMatrixDocumentId }, { session });
    return saved ? { version: saved.version, packages: saved.packages } : initialMatrix();
  }

  async save(
    grant: OwnerGrant,
    body: unknown,
    key: string | null,
    match: string | null,
    requestId: string,
  ) {
    const proposed = normalizeMatrix(parse(matrixInput, body).packages);
    const expectedVersion = version(match);

    try {
      return await this.operations.execute(
        grant,
        "PATCH",
        "entitlement-packages/matrix",
        key,
        { packages: proposed },
        expectedVersion,
        async (session, operationId) => {
          const saved = await this.collection.findOne(
            { _id: packageMatrixDocumentId },
            { session },
          );
          const current = saved ?? initialMatrix();
          requireCondition(current.version === expectedVersion, 412, "VERSION_CONFLICT");
          const { packages, changes } = packageChanges(current.packages, proposed);
          if (!changes.length)
            return { safeResult: { version: current.version }, resourceRefs: [] };

          const nextVersion = current.version + 1;
          const updated = { _id: packageMatrixDocumentId, version: nextVersion, packages } as const;
          if (saved) {
            const write = await this.collection.replaceOne(
              { _id: saved._id, version: expectedVersion },
              updated,
              { session },
            );
            requireCondition(write.matchedCount === 1, 412, "VERSION_CONFLICT");
          } else {
            await this.collection.insertOne(updated, { session });
          }

          await this.db.db.collection<PackageRevision>(packageHistoryCollection).insertOne(
            {
              _id: nextVersion,
              actorId: grant.actorId,
              operationId,
              occurredAt: this.now(),
              changes,
            },
            { session },
          );
          const changedFields = [
            ...(changes.some(({ before }) => !before) ? ["packages"] : []),
            ...(changes.some(({ before, after }) => before && before.priceVnd !== after.priceVnd)
              ? ["priceVnd"]
              : []),
            ...(changes.some(({ before, after }) =>
              before
                ? before.featureIds.length !== after.featureIds.length ||
                  after.featureIds.some((id, index) => id !== before.featureIds[index])
                : after.featureIds.length > 0,
            )
              ? ["featureIds"]
              : []),
          ];
          await this.audit.record(
            "entitlement.packages_changed",
            requestId,
            grant.actorId,
            session,
            "success",
            undefined,
            {
              targetType: "entitlement_package_matrix",
              operationId,
              changedFields,
              safeSummary: "entitlement.packages_changed",
            },
          );

          return {
            safeResult: { version: nextVersion },
            resourceRefs: changes.map(({ after }) => ({
              type: "entitlement_package",
              id: after.id,
            })),
          };
        },
        200,
        true,
      );
    } catch (error) {
      if (
        error instanceof MongoServerError &&
        error.code === 11000 &&
        error.keyValue?._id === packageMatrixDocumentId
      ) {
        throw new AppError(412, "VERSION_CONFLICT");
      }
      throw error;
    }
  }
}
