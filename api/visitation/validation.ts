import { z } from "zod";
import { daySchema, idSchema } from "../members/validation";

const id = idSchema.transform((v) => v.toLowerCase());
const text = (max: number) => z.string().normalize("NFC").trim().min(1).max(max);
export const reasonCodes = ["absence", "illness", "new_believer", "bereavement", "other"] as const;
const state = z.enum(["open", "completed", "cancelled"]);
export const fieldsInput = z.strictObject({
  reasonCode: z.enum(reasonCodes).nullable().default(null),
  description: text(2000).nullable().default(null),
  priority: z.enum(["normal", "high"]).default("normal"),
  plannedOn: daySchema.nullable().default(null),
  plannedTime: z
    .string()
    .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
    .optional(),
  assigneeId: id.nullable().default(null),
});
export const targetInput = z.strictObject({ kind: z.enum(["member", "family"]), id });
export const entryInput = z.strictObject({
  visitedOn: daySchema.nullable().default(null),
  participantIds: z
    .array(id)
    .max(10)
    .transform((ids) => [...new Set(ids)])
    .default([]),
  outcome: z.enum(["visited", "not_met", "declined"]).nullable().default(null),
  note: text(2000).nullable().default(null),
});
const common = {
  reason: text(500).nullable(),
  preview: z.string().max(100).nullable(),
  confirmed: z.boolean(),
};
export const commandInput = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("create"),
    target: targetInput,
    fields: fieldsInput,
    state: state.optional(),
    ...common,
  }),
  z.strictObject({
    action: z.literal("update"),
    fields: fieldsInput,
    state: state.optional(),
    ...common,
  }),
  z.strictObject({ action: z.literal("record"), entry: entryInput, ...common }),
  z.strictObject({
    action: z.literal("correct"),
    entryId: id,
    entryVersion: z.number().int().min(1),
    entry: entryInput,
    ...common,
  }),
  z.strictObject({ action: z.literal("complete"), ...common }),
  z.strictObject({ action: z.literal("cancel"), ...common }),
]);
export type VisitCommand = z.infer<typeof commandInput>;
export type VisitFields = z.infer<typeof fieldsInput>;
export type VisitEntryInput = z.infer<typeof entryInput>;
export type VisitTarget = z.infer<typeof targetInput>;
