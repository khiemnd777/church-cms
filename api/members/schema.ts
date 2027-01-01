const oid = { bsonType: "objectId" },
  date = { bsonType: "date" },
  integer = { bsonType: ["int", "long", "double"], minimum: 0, multipleOf: 1 },
  nullableId = { bsonType: ["objectId", "null"] },
  nullableText = { bsonType: ["string", "null"] };
const day = { bsonType: "string", pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$" },
  nullableDay = { ...day, bsonType: ["string", "null"] };

import { avatarZoom } from "./avatar-contract";

const actor = { enum: ["owner", "church_user"] };
export const memberSchemas = {
  members: {
    required: [
      "_id",
      "churchId",
      "code",
      "fullName",
      "nameKey",
      "nameTokens",
      "gender",
      "birthDate",
      "phone",
      "phoneKey",
      "type",
      "membership",
      "participation",
      "familyId",
      "assignment",
      "baptism",
      "visitor",
      "version",
      "writeFence",
      "createdAt",
      "updatedAt",
      "createdBy",
      "updatedBy",
    ],
    additionalProperties: false,
    properties: {
      _id: oid,
      churchId: oid,
      code: { bsonType: "string" },
      fullName: { bsonType: "string", minLength: 1, maxLength: 200 },
      nameKey: { bsonType: "string" },
      nameTokens: { bsonType: "array", maxItems: 100, items: { bsonType: "string" } },
      gender: { enum: ["male", "female", "unknown"] },
      birthDate: nullableDay,
      phone: nullableText,
      phoneKey: nullableText,
      type: { enum: ["believer", "visitor"] },
      membership: { enum: ["not_baptized", "member", "excommunicated", null] },
      participation: { enum: ["active", "long_absent", "transferred", "deceased"] },
      familyId: nullableId,
      assignment: {
        bsonType: "object",
        additionalProperties: false,
        required: ["unitIds"],
        properties: {
          unitIds: { bsonType: "array", maxItems: 50, uniqueItems: true, items: oid },
        },
      },
      baptism: {
        bsonType: "object",
        additionalProperties: false,
        required: ["status", "date", "place"],
        properties: {
          status: { enum: ["unknown", "not_baptized", "baptized"] },
          date: nullableDay,
          place: nullableText,
        },
      },
      visitor: {
        bsonType: ["object", "null"],
        additionalProperties: false,
        required: ["firstVisit", "believedOn", "referrer", "caregiverId"],
        properties: {
          firstVisit: nullableDay,
          believedOn: nullableDay,
          referrer: nullableText,
          caregiverId: nullableId,
        },
      },
      avatarId: oid,
      version: { ...integer, minimum: 1 },
      writeFence: integer,
      createdAt: date,
      updatedAt: date,
      createdBy: oid,
      updatedBy: oid,
    },
    oneOf: [
      {
        properties: {
          type: { enum: ["visitor"] },
          membership: { enum: [null] },
        },
      },
      {
        properties: {
          type: { enum: ["believer"] },
        },
      },
    ],
  },
  member_avatars: {
    bsonType: "object",
    additionalProperties: false,
    required: ["_id", "churchId", "memberId", "actorId", "bytes", "type", "hash"],
    properties: {
      _id: oid,
      churchId: oid,
      memberId: oid,
      actorId: oid,
      bytes: { bsonType: "binData" },
      type: { enum: ["image/webp"] },
      hash: { bsonType: "string", pattern: "^[a-f0-9]{64}$" },
      edit: {
        bsonType: "object",
        additionalProperties: false,
        required: ["bytes", "hash", "zoom"],
        properties: {
          bytes: { bsonType: "binData" },
          hash: { bsonType: "string", pattern: "^[a-f0-9]{64}$" },
          zoom: { ...integer, minimum: avatarZoom.min, maximum: avatarZoom.max },
        },
      },
      expiresAt: date,
    },
  },
  member_history: {
    required: [
      "_id",
      "churchId",
      "memberId",
      "event",
      "effectiveOn",
      "eventDate",
      "reason",
      "actorKind",
      "actorId",
      "occurredAt",
      "version",
      "before",
      "after",
      "changedFields",
    ],
    additionalProperties: false,
    properties: {
      _id: oid,
      churchId: oid,
      memberId: oid,
      event: { bsonType: "string" },
      effectiveOn: day,
      eventDate: nullableDay,
      reason: nullableText,
      actorKind: actor,
      actorId: oid,
      occurredAt: date,
      version: { ...integer, minimum: 1 },
      before: { bsonType: ["object", "null"] },
      after: { bsonType: "object" },
      changedFields: { bsonType: "array", items: { bsonType: "string" } },
    },
  },
};
export const memberIndexes: Record<
  string,
  {
    key: Record<string, 1 | -1>;
    name: string;
    unique?: boolean;
    expireAfterSeconds?: number;
    partialFilterExpression?: Record<string, unknown>;
  }[]
> = {
  members: [
    {
      key: { churchId: 1, "baptism.status": 1, nameKey: 1, _id: 1 },
      name: "members_rites_baptism_page",
    },
    { key: { churchId: 1, code: 1 }, name: "member_code_unique", unique: true },
    { key: { churchId: 1, nameKey: 1, _id: 1 }, name: "member_name" },
    {
      key: { churchId: 1, participation: 1, type: 1, nameKey: 1, _id: 1 },
      name: "member_state_type_name",
    },
    { key: { churchId: 1, nameTokens: 1 }, name: "member_search_tokens" },
    { key: { churchId: 1, phoneKey: 1 }, name: "member_phone" },
    { key: { churchId: 1, familyId: 1, nameKey: 1, _id: 1 }, name: "member_family" },
    { key: { churchId: 1, "assignment.unitIds": 1, nameKey: 1, _id: 1 }, name: "member_units" },
    { key: { churchId: 1, birthDate: 1 }, name: "member_birthdate" },
  ],
  member_avatars: [{ key: { expiresAt: 1 }, name: "member_avatar_expiry", expireAfterSeconds: 0 }],
  member_history: [
    { key: { churchId: 1, memberId: 1, occurredAt: -1, _id: -1 }, name: "member_history_time" },
    { key: { churchId: 1, memberId: 1, version: 1 }, name: "member_history_version", unique: true },
  ],
};
