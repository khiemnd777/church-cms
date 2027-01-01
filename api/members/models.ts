export { resourceCode } from "../resource-code";

import type { ObjectId } from "mongodb";
export type MemberType = "believer" | "visitor";
export type Participation = "active" | "long_absent" | "transferred" | "deceased";
export const memberships = ["not_baptized", "member", "excommunicated"] as const;
export type Membership = (typeof memberships)[number];
export interface Assignment {
  unitIds: ObjectId[];
}
export interface Baptism {
  status: "unknown" | "not_baptized" | "baptized";
  date: string | null;
  place: string | null;
}
export interface Visitor {
  firstVisit: string | null;
  believedOn: string | null;
  referrer: string | null;
  caregiverId: ObjectId | null;
}
export interface Member {
  _id: ObjectId;
  churchId: ObjectId;
  code: string;
  fullName: string;
  nameKey: string;
  nameTokens: string[];
  gender: "male" | "female" | "unknown";
  birthDate: string | null;
  phone: string | null;
  phoneKey: string | null;
  type: MemberType;
  membership: Membership | null;
  participation: Participation;
  familyId: ObjectId | null;
  assignment: Assignment;
  baptism: Baptism;
  visitor: Visitor | null;
  avatarId?: ObjectId;
  version: number;
  writeFence: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: ObjectId;
  updatedBy: ObjectId;
}
export interface MemberHistory {
  _id: ObjectId;
  churchId: ObjectId;
  memberId: ObjectId;
  event: string;
  effectiveOn: string;
  eventDate: string | null;
  reason: string | null;
  actorKind: "owner" | "church_user";
  actorId: ObjectId;
  occurredAt: Date;
  version: number;
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
  changedFields: string[];
}
export const normalized = (value: string) => value.normalize("NFC").trim().replace(/\s+/gu, " ");
export const searchName = (name: string) => normalized(name).toLowerCase();
export const phoneKey = (phone: string | null) => phone?.replace(/[^\d]/g, "") || null;
export function memberSnapshot(m: Member) {
  return {
    code: m.code,
    fullName: m.fullName,
    gender: m.gender,
    birthDate: m.birthDate,
    phone: m.phone,
    type: m.type,
    membership: m.membership,
    participation: m.participation,
    familyId: m.familyId?.toHexString() ?? null,
    assignment: { unitIds: m.assignment.unitIds.map((id) => id.toHexString()) },
    baptism: m.baptism,
    ...(m.avatarId ? { avatarId: m.avatarId.toHexString() } : {}),
    visitor: m.visitor
      ? { ...m.visitor, caregiverId: m.visitor.caregiverId?.toHexString() ?? null }
      : null,
  };
}
