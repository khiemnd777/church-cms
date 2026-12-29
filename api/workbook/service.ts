import { z } from "zod";
import type { CareGrant } from "../care/models";
import type { Care } from "../care/service";
import { requireCondition } from "../errors";
import type { FamilyApplication } from "../families/application";
import { parse, version } from "../http-validation";
import { idSchema } from "../members/validation";
import type { RiteGrant } from "../rites/models";
import type { Rites } from "../rites/service";
import type { PersonInput } from "../rites/validation";
import type { Visitation } from "../visitation/service";
import {
  isRef,
  type SheetCells,
  type SheetRef,
  type WorkbookTable,
  workbookColumns,
} from "./columns";
import type { WorkbookRead } from "./read";

const reference = z.strictObject({
  id: z.union([idSchema, z.literal("")]),
  label: z.string().max(400),
  kind: z.enum(["member", "family"]).optional(),
  version: z.number().int().positive().optional(),
  birthDate: z.string().nullable().optional(),
  detail: z.string().max(400).optional(),
});
const announcement = z.strictObject({
  date: z.string().nullable(),
  state: z.string().nullable(),
  note: z.string().nullable(),
});
const cell = z
  .union([
    z.string().max(4096),
    z.number().int().nonnegative().safe(),
    reference,
    z.array(reference).max(20),
    z.array(announcement).max(100),
  ])
  .nullable();
const rowInput = z.strictObject({
  cells: z.record(z.string(), cell),
});
const suggestionInput = z.strictObject({
  action: z.enum(["create_case", "link_case", "dismiss"]),
  visitCase: reference.nullable().default(null),
  description: z.string().max(2000).nullable().default(null),
});
const asText = (v: unknown) => (typeof v === "string" ? v.trim() || null : null);
const asRef = (v: unknown) => (isRef(v) && v.id ? v : null);
const asList = (v: unknown) => (Array.isArray(v) ? v.filter(isRef) : []);
const common = { reason: null, preview: null, confirmed: false };
const person = (v: unknown): PersonInput | null => {
  if (isRef(v) && v.id) return { source: "member", memberId: v.id };
  const fullName = asText(isRef(v) ? v.label : v);
  return fullName
    ? { source: "external", fullName, birthDate: isRef(v) ? (v.birthDate ?? null) : null }
    : null;
};

function caseFields(c: SheetCells) {
  const appointment = asText(c.appointment);
  requireCondition(
    !appointment || /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2})?$/.test(appointment),
    422,
    "VALIDATION_FAILED",
  );
  const [plannedOn, plannedTime] = appointment?.split("T") ?? [];
  return {
    description: asText(c.description),
    priority: asText(c.priority) ?? "normal",
    plannedOn: plannedOn ?? null,
    plannedTime: plannedTime ?? null,
    assigneeId: asRef(c.assignee)?.id ?? null,
  };
}

function ritePayload(table: WorkbookTable, c: SheetCells) {
  const place = asText(c.place);
  const officiant = person(c.officiant);
  if (table === "marriage")
    return {
      kind: "marriage",
      groom: person(c.groom),
      bride: person(c.bride),
      place,
      officiant,
      announcements: c.announcements ?? [],
    };
  if (table === "funeral")
    return {
      kind: "funeral",
      person: person(c.person),
      place,
      deathOn: asText(c.deathOn),
      age: c.age ?? null,
    };
  if (c.kind === "baptism") return { kind: c.kind, person: person(c.person), place, officiant };
  if (c.kind === "dedication")
    return {
      kind: c.kind,
      child: person(c.child),
      place,
      officiant,
      parents: ["father", "mother", "guardian"].flatMap((role) =>
        asList(c[role]).map((relative) => ({ role, person: person(relative) })),
      ),
    };
  requireCondition(c.kind === "communion", 422, "VALIDATION_FAILED");
  return { kind: c.kind, place, officiant, count: c.count ?? null };
}

export type WorkbookGrant = CareGrant & RiteGrant;

export class Workbook {
  constructor(
    readonly read: WorkbookRead,
    private visits: Visitation,
    private care: Care,
    private rites: Rites,
    private families: FamilyApplication,
  ) {}
  operation(g: WorkbookGrant, table: WorkbookTable, id: string) {
    if (table === "families") return this.families.operation(g, id);
    if (table === "cases" || table === "entries") return this.visits.operation(g, id);
    if (table === "needs" || table === "suggestions") return this.care.operation(g, id);
    return this.rites.operation(g, id);
  }

  async save(
    g: WorkbookGrant,
    table: WorkbookTable,
    id: string | null,
    input: unknown,
    key: string | null,
    match: string | null,
    requestId: string,
  ) {
    if (table === "suggestions") {
      requireCondition(id, 405, "METHOD_NOT_ALLOWED");
      const b = parse(suggestionInput, input);
      if (b.action === "dismiss")
        return this.care.decide(
          g,
          id,
          { ...common, action: "dismiss" },
          key,
          match,
          requestId,
          true,
        );
      if (b.action === "link_case")
        requireCondition(b.visitCase?.id && b.visitCase.version, 422, "CARE_LINK_CHANGED");
      return this.care.decide(
        g,
        id,
        {
          ...common,
          action: "convert",
          mode: b.action === "link_case" ? "link" : "create",
          caseId: b.visitCase?.id ?? null,
          caseVersion: b.visitCase?.version ?? null,
          fields: {
            description: b.description,
            plannedOn: null,
            assigneeId: null,
            priority: "normal",
          },
        },
        key,
        match,
        requestId,
        true,
      );
    }
    const { cells: c } = parse(rowInput, input);
    requireCondition(
      Object.keys(c).every((id) => workbookColumns[table].some((column) => column.id === id)),
      422,
      "VALIDATION_FAILED",
    );
    if (table === "families") {
      const fields = Object.fromEntries(
        Object.entries(c).map(([field, value]) => [
          field === "area" ? "areaId" : field,
          field === "area" && isRef(value) ? value.id : value,
        ]),
      );
      return id
        ? this.families.patch(g, id, fields, key, match, requestId)
        : this.families.create(
            g,
            { name: null, areaId: null, sinceYear: null, address: null, notes: null, ...fields },
            key,
            requestId,
          );
    }
    const prior = id ? await this.read.row(g, table, id) : null;
    if (table === "entries") {
      const v = (prior?.cells.visitCase ?? c.visitCase) as SheetRef | null;
      const supplied = asRef(c.visitCase);
      requireCondition(
        v?.id && supplied?.id === v.id && supplied.version,
        422,
        "VALIDATION_FAILED",
      );
      const entry = {
        visitedOn: asText(c.date),
        participantIds: asList(c.people).map(({ id }) => id),
        outcome: asText(c.outcome),
        note: asText(c.note),
      };
      const operation = id
        ? {
            action: "correct",
            entryId: id,
            entryVersion: version(match),
          }
        : { action: "record" };
      return this.visits.save(
        g,
        v.id,
        { ...common, ...operation, entry },
        key,
        `"${supplied.version}"`,
        requestId,
        true,
      );
    }
    if (table === "cases" || table === "needs") {
      const ref = asRef(c.target);
      const target = ref ? { id: ref.id, kind: ref.kind } : null;
      requireCondition(id || target?.kind, 422, "VALIDATION_FAILED");
      if (table === "cases") {
        const fields = { ...caseFields(c), reasonCode: asText(c.need) };
        return this.visits.save(
          g,
          id,
          {
            ...common,
            ...(id ? { action: "update" } : { action: "create", target }),
            fields,
            state: asText(c.state) ?? undefined,
          },
          key,
          match,
          requestId,
          true,
        );
      }
      const fields = { occurredOn: asText(c.date), summary: asText(c.note) };
      return this.care.saveSignal(
        g,
        id,
        {
          ...common,
          ...(id ? { action: "correct" } : { action: "create", target, kind: c.need }),
          fields,
          state: asText(c.state) ?? undefined,
        },
        key,
        match,
        requestId,
        true,
      );
    }
    const payload = ritePayload(table, c);
    const state = asText(c.state) ?? "draft";
    const date = asText(c.date);
    return this.rites.save(
      g,
      id,
      {
        record: { payload, date, note: asText(c.note) },
        state,
        reason: null,
        preview: null,
        baptismAfter:
          payload.kind === "baptism" && payload.person?.source === "member" && state === "recorded"
            ? { status: "baptized", date, place: payload.place }
            : null,
      },
      key,
      match,
      requestId,
      true,
    );
  }
}
