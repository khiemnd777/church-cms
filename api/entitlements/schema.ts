import {
  featureNameLimit,
  packageLimit,
  packageNameLimit,
  packagePriceLimit,
  packageStates,
} from "./contracts";

export const featureCatalogDocumentId = "feature-display-names";
export const featureCatalogCollection = "entitlement_catalog";

export const entitlementCatalogSchema = {
  additionalProperties: false,
  required: ["_id", "version", "overrides"],
  properties: {
    _id: { enum: [featureCatalogDocumentId] },
    version: { bsonType: ["int", "long", "double"], minimum: 2, multipleOf: 1 },
    overrides: {
      bsonType: "array",
      items: {
        bsonType: "object",
        additionalProperties: false,
        required: ["featureId", "displayName"],
        properties: {
          featureId: { bsonType: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" },
          displayName: { bsonType: "string", minLength: 1, maxLength: featureNameLimit },
        },
      },
    },
  },
};

export const packageMatrixCollection = "entitlement_package_matrix";
export const packageMatrixDocumentId = "packages";
export const packageHistoryCollection = "entitlement_package_history";
export const packageIdPattern =
  "^(starter|go|pro|package-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$";

const integer = { bsonType: ["int", "long", "double"], multipleOf: 1 };
const packageEntry = {
  bsonType: "object",
  additionalProperties: false,
  required: ["id", "name", "priceVnd", "state", "featureIds"],
  properties: {
    id: { bsonType: "string", pattern: packageIdPattern },
    name: { bsonType: "string", minLength: 1, maxLength: packageNameLimit },
    priceVnd: { ...integer, minimum: 1, maximum: packagePriceLimit },
    state: { enum: packageStates },
    featureIds: {
      bsonType: "array",
      items: { bsonType: "string", pattern: "^[a-z][a-z0-9-]{0,79}$" },
      uniqueItems: true,
    },
  },
};

export const entitlementPackageMatrixSchema = {
  additionalProperties: false,
  required: ["_id", "version", "packages"],
  properties: {
    _id: { enum: [packageMatrixDocumentId] },
    version: { ...integer, minimum: 2 },
    packages: { bsonType: "array", minItems: 3, maxItems: packageLimit, items: packageEntry },
  },
};

export const entitlementPackageHistorySchema = {
  additionalProperties: false,
  required: ["_id", "actorId", "operationId", "occurredAt", "changes"],
  properties: {
    _id: { ...integer, minimum: 2 },
    actorId: { bsonType: "objectId" },
    operationId: { bsonType: "objectId" },
    occurredAt: { bsonType: "date" },
    changes: {
      bsonType: "array",
      minItems: 1,
      maxItems: packageLimit,
      items: {
        bsonType: "object",
        additionalProperties: false,
        required: ["after"],
        properties: { before: packageEntry, after: packageEntry },
      },
    },
  },
};

export const churchEntitlementCollection = "church_entitlement";
export const churchEntitlementHistoryCollection = "church_entitlement_history";

const assignmentPackageId = {
  anyOf: [{ bsonType: "null" }, { bsonType: "string", pattern: packageIdPattern }],
};

export const churchEntitlementSchema = {
  additionalProperties: false,
  required: ["_id", "packageId", "version"],
  properties: {
    _id: { bsonType: "objectId" },
    version: { ...integer, minimum: 2 },
    packageId: assignmentPackageId,
  },
};

export const churchEntitlementHistorySchema = {
  additionalProperties: false,
  required: ["_id", "churchId", "actorId", "version", "occurredAt", "before", "after"],
  properties: {
    _id: { bsonType: "objectId" },
    churchId: { bsonType: "objectId" },
    actorId: { bsonType: "objectId" },
    version: { ...integer, minimum: 2 },
    occurredAt: { bsonType: "date" },
    before: assignmentPackageId,
    after: assignmentPackageId,
  },
};
