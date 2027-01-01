import { MongoServerError } from "mongodb";
import { z } from "zod";
import type { Audit } from "../audit/service";
import type { OwnerGrant } from "../authorization/owner-grant";
import { AppError, requireCondition } from "../errors";
import { parse, version } from "../http-validation";
import type { Database } from "../infrastructure/database";
import type { Operations } from "../operations/service";
import { featureCatalog } from "./catalog";
import { type FeatureCatalogView, featureNameLimit, normalizeEntitlementName } from "./contracts";
import { featureCatalogCollection, featureCatalogDocumentId } from "./schema";

interface NameOverride {
  featureId: string;
  displayName: string;
}

interface CatalogDocument {
  _id: typeof featureCatalogDocumentId;
  version: number;
  overrides: NameOverride[];
}

const renameFeature = z.strictObject({
  displayName: z
    .string()
    .max(512)
    .transform(normalizeEntitlementName)
    .pipe(
      z
        .string()
        .min(1)
        .max(featureNameLimit)
        .regex(/^[^\p{C}]+$/u),
    ),
});

function catalogView(document: CatalogDocument | null): FeatureCatalogView {
  const overrides = new Map(
    document?.overrides.map(({ featureId, displayName }) => [featureId, displayName]),
  );

  return {
    version: document?.version ?? 1,
    items: featureCatalog.map((definition) => ({
      id: definition.id,
      group: definition.group,
      description: definition.description,
      surface: definition.surface,
      scope: definition.scope,
      displayName: overrides.get(definition.id) ?? definition.defaultName,
    })),
  };
}

export class EntitlementCatalog {
  constructor(
    private readonly db: Database,
    private readonly operations: Operations,
    private readonly audit: Audit,
  ) {}

  private get collection() {
    return this.db.db.collection<CatalogDocument>(featureCatalogCollection);
  }

  async list() {
    const document = await this.collection.findOne({ _id: featureCatalogDocumentId });
    return catalogView(document);
  }

  async rename(
    grant: OwnerGrant,
    featureId: string,
    body: unknown,
    key: string | null,
    match: string | null,
    requestId: string,
  ) {
    const definition = featureCatalog.find((feature) => feature.id === featureId);
    requireCondition(definition, 404, "NOT_FOUND");
    const payload = parse(renameFeature, body);
    const expectedVersion = version(match);

    try {
      return await this.operations.execute(
        grant,
        "PATCH",
        `entitlement-catalog/${featureId}`,
        key,
        payload,
        expectedVersion,
        async (session, operationId) => {
          const document = await this.collection.findOne(
            { _id: featureCatalogDocumentId },
            { session },
          );
          const view = catalogView(document);
          requireCondition(view.version === expectedVersion, 412, "VERSION_CONFLICT");

          const nameKey = payload.displayName.toLocaleLowerCase("vi");
          if (
            view.items.some(
              (item) =>
                item.id !== featureId && item.displayName.toLocaleLowerCase("vi") === nameKey,
            )
          ) {
            throw new AppError(409, "FEATURE_NAME_EXISTS", {
              displayName: "Tên hiển thị này đã được dùng.",
            });
          }

          const currentName = view.items.find((item) => item.id === featureId)?.displayName;
          let updatedVersion = view.version;
          if (currentName !== payload.displayName) {
            updatedVersion++;
            const overrides = (document?.overrides ?? []).filter(
              (item) => item.featureId !== featureId,
            );
            if (payload.displayName !== definition.defaultName) {
              overrides.push({ featureId, displayName: payload.displayName });
            }

            const updated: CatalogDocument = {
              _id: featureCatalogDocumentId,
              version: updatedVersion,
              overrides,
            };
            if (document) {
              const write = await this.collection.replaceOne(
                { _id: document._id, version: expectedVersion },
                updated,
                { session },
              );
              requireCondition(write.matchedCount === 1, 412, "VERSION_CONFLICT");
            } else {
              await this.collection.insertOne(updated, { session });
            }

            await this.audit.record(
              "entitlement.feature_name_changed",
              requestId,
              grant.actorId,
              session,
              "success",
              undefined,
              {
                targetType: "entitlement_feature",
                operationId,
                changedFields: ["displayName"],
                safeSummary: `entitlement.feature_name_changed:${featureId}`,
              },
            );
          }

          return {
            safeResult: { featureId, version: updatedVersion },
            resourceRefs: [{ type: "entitlement_feature", id: featureId }],
          };
        },
        200,
        true,
      );
    } catch (error) {
      if (
        error instanceof MongoServerError &&
        error.code === 11000 &&
        error.keyValue?._id === featureCatalogDocumentId
      ) {
        throw new AppError(412, "VERSION_CONFLICT");
      }
      throw error;
    }
  }
}
