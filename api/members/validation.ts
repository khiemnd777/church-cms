import { z } from "zod";
import { avatarZoom } from "./avatar-contract";
import { validDay } from "./dates";
import { memberships, normalized } from "./models";

const text = (max: number) => z.string().transform(normalized).pipe(z.string().min(1).max(max));
export const idSchema = z.string().regex(/^[a-f0-9]{24}$/i);
export const daySchema = z.string().refine(validDay, "Ngày không hợp lệ.");
export const avatarReframe = z.strictObject({
  sourceAvatarId: idSchema,
  zoom: z.number().int().min(avatarZoom.min).max(avatarZoom.max),
});
const optionalText = (max: number) => text(max).nullable();
export const baptismSchema = z.strictObject({
  status: z.enum(["unknown", "not_baptized", "baptized"]),
  date: daySchema.nullable(),
  place: optionalText(200),
});
const contactFields = {
  firstVisit: daySchema.nullable().default(null),
  believedOn: daySchema.nullable().default(null),
  referrer: optionalText(200).default(null),
  caregiverId: idSchema.nullable().default(null),
};

const assignmentSchema = z.strictObject({ unitIds: z.array(idSchema).max(50) });
const familySchema = z
  .discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("existing"), id: idSchema }),
    z.strictObject({
      kind: z.literal("new"),
      name: optionalText(200).default(null),
      areaId: idSchema.nullable().default(null),
    }),
  ])
  .nullable();

const participation = z.enum(["active", "long_absent", "transferred", "deceased"]);
const profile = {
  fullName: text(200),
  gender: z.enum(["male", "female", "unknown"]),
  birthDate: daySchema.nullable(),
  phone: optionalText(40),
  membership: z.enum(memberships).nullable(),
  participation,
  family: familySchema,
  assignment: assignmentSchema,
  baptism: baptismSchema,
};
export const createMember = z.strictObject({
  ...profile,
  gender: profile.gender.default("unknown"),
  birthDate: profile.birthDate.default(null),
  phone: profile.phone.default(null),
  membership: profile.membership.default(null),
  participation: participation.default("active"),
  family: familySchema.default(null),
  assignment: assignmentSchema.default({ unitIds: [] }),
  baptism: baptismSchema.default({ status: "unknown", date: null, place: null }),
  visitor: z.strictObject(contactFields).nullable().default(null),
  type: z.enum(["believer", "visitor"]),
});
export const updateMember = z
  .strictObject(profile)
  .partial()
  .extend({
    avatarUploadId: idSchema.optional(),
    visitor: z
      .strictObject({
        firstVisit: daySchema.nullable().optional(),
        believedOn: daySchema.nullable().optional(),
        referrer: optionalText(200).optional(),
        caregiverId: idSchema.nullable().optional(),
      })
      .optional(),
  })
  .refine((value) =>
    value.avatarUploadId ? Object.keys(value).length === 1 : Object.keys(value).length > 0,
  );
export const convertMember = z.strictObject({
  believedOn: daySchema.nullable().default(null),
});
export const participationMember = z.strictObject({
  status: participation,
  eventDate: daySchema.nullable().default(null),
  reason: optionalText(500).default(null),
});

/** Earlier clients may still send retired keys while a deployment is rolling out. */
export function profileWriteInput(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const profile = { ...(raw as Record<string, unknown>) };
  for (const retired of ["householdRole", "consent", "assignmentContext"]) delete profile[retired];
  if (
    profile.assignment &&
    typeof profile.assignment === "object" &&
    !Array.isArray(profile.assignment)
  ) {
    const assignment = { ...(profile.assignment as Record<string, unknown>) };
    const priorServices = assignment.serviceUnitIds;
    if (Array.isArray(priorServices) && Array.isArray(assignment.unitIds))
      assignment.unitIds = [...assignment.unitIds, ...priorServices];
    for (const retired of ["mode", "asOfDate", "serviceUnitIds"]) delete assignment[retired];
    profile.assignment = assignment;
  }
  if (profile.visitor && typeof profile.visitor === "object" && !Array.isArray(profile.visitor)) {
    const visitor = { ...(profile.visitor as Record<string, unknown>) };
    delete visitor.stage;
    profile.visitor = visitor;
  }
  if ("assignmentContext" in raw || "householdRole" in raw) {
    if (profile.membership === "preparatory") profile.membership = "not_baptized";
    if (profile.membership === "child") profile.membership = null;
  }
  return profile;
}
