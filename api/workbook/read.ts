import type { ClientSession, Document } from "mongodb";
import type { TenantGrant } from "../authorization/tenant-grant";
import { requireCondition } from "../errors";
import type { FamilyApplication } from "../families/application";
import { familyAreaStages, familyMemberStages } from "../families/workbook";
import { objectId } from "../http-validation";
import type { Database } from "../infrastructure/database";
import { searchName } from "../members/models";
import { escaped } from "../members/queries";
import { TenantQueries } from "../tenant-queries";
import {
  type CellKind,
  isRef,
  type SheetPage,
  type SheetRef,
  type SheetRow,
  type WorkbookTable,
  workbookColumns,
} from "./columns";

const dbTables: Record<WorkbookTable, string> = {
  cases: "visitation_cases",
  entries: "visitation_entries",
  needs: "care_signals",
  suggestions: "care_alerts",
  rites: "rite_records",
  marriage: "rite_records",
  funeral: "rite_records",
  families: "families",
};
const memberKinds = new Set<CellKind>(["person", "people", "member", "members", "target"]);
type Expr = Document | string | number | null;
const text = (value: Expr) => ({ $ifNull: [value, ""] });
const targetName = (base: string) => ({
  $cond: [
    { $and: [{ $eq: [`${base}.kind`, "family"] }, { $eq: [`${base}.name`, `${base}.code`] }] },
    "Gia đình chưa đặt tên",
    `${base}.name`,
  ],
});
const target = (base: string) => ({
  id: `${base}.id`,
  label: targetName(base),
  kind: `${base}.kind`,
});
const member = (base: string) => ({
  $cond: [
    { $ifNull: [`${base}.id`, false] },
    { id: `${base}.id`, label: `${base}.fullName`, kind: { $literal: "member" } },
    null,
  ],
});
const appointment = (base = "$") => ({
  $cond: [
    { $ifNull: [`${base}plannedOn`, false] },
    {
      $concat: [
        `${base}plannedOn`,
        {
          $cond: [
            { $ifNull: [`${base}plannedTime`, false] },
            { $concat: ["T", `${base}plannedTime`] },
            "",
          ],
        },
      ],
    },
    null,
  ],
});
const caseLabel = (base = "$") => ({
  $concat: [
    text(targetName(`${base}targetSnapshot`)),
    {
      $cond: [
        { $ifNull: [`${base}plannedOn`, false] },
        { $concat: [" · ", `${base}plannedOn`] },
        "",
      ],
    },
    {
      $cond: [
        { $ifNull: [`${base}description`, false] },
        { $concat: [" · ", { $substrCP: [`${base}description`, 0, 150] }] },
        "",
      ],
    },
  ],
});
const caseRef = (base: string) => ({
  $cond: [
    { $ifNull: [`${base}._id`, false] },
    { id: { $toString: `${base}._id` }, label: caseLabel(`${base}.`), version: `${base}.version` },
    null,
  ],
});
const joinCase = (churchId: TenantGrant["churchId"]): Document[] => [
  {
    $lookup: {
      from: "visitation_cases",
      let: { id: "$caseId" },
      pipeline: [{ $match: { churchId, $expr: { $eq: ["$_id", "$$id"] } } }, { $limit: 1 }],
      as: "relatedCase",
    },
  },
  { $set: { relatedCase: { $first: "$relatedCase" } } },
];
function snapshotRef(index: Expr) {
  return {
    $let: {
      vars: { p: { $arrayElemAt: ["$people", index] } },
      in: {
        id: text("$$p.memberId"),
        label: "$$p.fullName",
        birthDate: "$$p.birthDate",
      },
    },
  };
}
const payload = "$input.payload.";
function parents(role: string) {
  return {
    $map: {
      input: {
        $filter: {
          input: { $range: [0, { $size: { $ifNull: [`${payload}parents`, []] } }] },
          as: "index",
          cond: { $eq: [{ $arrayElemAt: [`${payload}parents.role`, "$$index"] }, role] },
        },
      },
      as: "index",
      in: snapshotRef({ $add: ["$$index", 1] }),
    },
  };
}
function riteProjection(table: WorkbookTable): Document {
  const officiantIndex = {
    $switch: {
      branches: [
        {
          case: { $eq: ["$kind", "dedication"] },
          // biome-ignore lint/suspicious/noThenProperty: MongoDB $switch branch syntax
          then: { $add: [1, { $size: `${payload}parents` }] },
        },
        {
          case: { $eq: ["$kind", "marriage"] },
          // biome-ignore lint/suspicious/noThenProperty: MongoDB $switch branch syntax
          then: {
            $add: [
              { $cond: [{ $ifNull: [`${payload}groom`, false] }, 1, 0] },
              { $cond: [{ $ifNull: [`${payload}bride`, false] }, 1, 0] },
            ],
          },
        },
        {
          case: { $eq: ["$kind", "baptism"] },
          // biome-ignore lint/suspicious/noThenProperty: MongoDB $switch branch syntax
          then: 1,
        },
      ],
      default: 0,
    },
  };
  const cells: Document = {
    date: "$input.date",
    state: "$state",
    place: `${payload}place`,
    note: "$input.note",
  };
  if (table !== "funeral")
    cells.officiant = {
      $cond: [{ $ifNull: [`${payload}officiant`, false] }, snapshotRef(officiantIndex), null],
    };
  if (table === "rites") {
    cells.kind = "$kind";
    cells.person = { $cond: [{ $eq: ["$kind", "baptism"] }, snapshotRef(0), null] };
    cells.child = { $cond: [{ $eq: ["$kind", "dedication"] }, snapshotRef(0), null] };
    for (const role of ["father", "mother", "guardian"]) cells[role] = parents(role);
    cells.count = `${payload}count`;
  } else if (table === "marriage") {
    cells.groom = { $cond: [{ $ifNull: [`${payload}groom`, false] }, snapshotRef(0), null] };
    cells.bride = {
      $cond: [
        { $ifNull: [`${payload}bride`, false] },
        snapshotRef({
          $cond: [{ $ifNull: [`${payload}groom`, false] }, 1, 0],
        }),
        null,
      ],
    };
    cells.announcements = `${payload}announcements`;
  } else {
    cells.person = snapshotRef(0);
    cells.deathOn = `${payload}deathOn`;
    cells.age = `${payload}age`;
  }
  return {
    label: { $ifNull: [{ $first: "$people.fullName" }, "$kind"] },
    keepsBaptismSubject: {
      $and: [{ $ifNull: ["$recordedAt", false] }, { $ifNull: ["$subjectMemberId", false] }],
    },
    cells,
  };
}
const evidenceLabel = {
  $switch: {
    branches: [
      {
        case: { $eq: ["$$event.type", "attendance"] },
        // biome-ignore lint/suspicious/noThenProperty: MongoDB $switch branch syntax
        then: "Điểm danh Chúa nhật",
      },
      {
        case: { $eq: ["$$event.type", "belief"] },
        // biome-ignore lint/suspicious/noThenProperty: MongoDB $switch branch syntax
        then: "Ngày tin Chúa",
      },
    ],
    default: "Nhu cầu chăm sóc",
  },
};
function rowProjection(table: WorkbookTable): Document {
  switch (table) {
    case "families":
      return {
        label: { $ifNull: ["$name", "Gia đình chưa đặt tên"] },
        readOnly: { $ne: ["$status", "active"] },
        areaId: 1,
        cells: { name: "$name", sinceYear: "$sinceYear", address: "$address", notes: "$notes" },
      };
    case "cases":
      return {
        label: targetName("$targetSnapshot"),
        cells: {
          target: target("$targetSnapshot"),
          need: "$reasonCode",
          description: "$description",
          priority: "$priority",
          appointment: appointment(),
          assignee: member("$assigneeSnapshot"),
          state: "$state",
        },
      };
    case "entries":
      return {
        label: targetName("$targetSnapshot"),
        caseVersion: "$relatedCase.version",
        cells: {
          visitCase: caseRef("$relatedCase"),
          target: target("$targetSnapshot"),
          date: "$visitedOn",
          people: {
            $map: {
              input: "$participants",
              as: "p",
              in: {
                id: "$$p.id",
                label: "$$p.fullName",
                kind: { $literal: "member" },
              },
            },
          },
          outcome: "$outcome",
          note: "$note",
        },
      };
    case "needs":
      return {
        label: targetName("$targetSnapshot"),
        cells: {
          target: target("$targetSnapshot"),
          need: "$kind",
          date: "$occurredOn",
          note: "$summary",
          state: "$state",
        },
      };
    case "suggestions":
      return {
        label: targetName("$targetSnapshot"),
        availability: "$availability",
        cells: {
          target: target("$targetSnapshot"),
          need: "$kind",
          state: "$state",
          visitCase: caseRef("$relatedCase"),
          evidence: {
            $reduce: {
              input: "$evidence",
              initialValue: "",
              in: {
                $let: {
                  vars: { event: "$$this" },
                  in: {
                    $concat: [
                      "$$value",
                      { $cond: [{ $eq: ["$$value", ""] }, "", "\n"] },
                      evidenceLabel,
                      {
                        $cond: [
                          { $ifNull: ["$$event.day", false] },
                          { $concat: [" · ", "$$event.day"] },
                          "",
                        ],
                      },
                      {
                        $cond: [
                          { $ifNull: ["$$event.summary", false] },
                          { $concat: [" · ", "$$event.summary"] },
                          "",
                        ],
                      },
                    ],
                  },
                },
              },
            },
          },
        },
      };
    default:
      return riteProjection(table);
  }
}
function criteria(table: WorkbookTable, g: TenantGrant, q: URLSearchParams): Document {
  const query = searchName(q.get("q") ?? "");
  const id = q.get("id");
  requireCondition(query.length <= 100, 400, "INVALID_REQUEST");
  const regex = query ? { $regex: escaped(query), $options: "i" } : null;
  const kind =
    table === "rites"
      ? { $in: ["baptism", "dedication", "communion"] }
      : table === "marriage" || table === "funeral"
        ? table
        : null;
  return {
    churchId: g.churchId,
    ...(kind ? { kind } : {}),
    ...(id ? { _id: objectId(id) } : {}),
    ...(regex
      ? {
          $or: (kind
            ? ["people.fullName", "input.payload.place"]
            : [
                "targetSnapshot.name",
                ...(table === "cases" ? ["assigneeSnapshot.fullName"] : []),
                ...(table === "entries" ? ["participants.fullName"] : []),
              ]
          ).map((f) => ({ [f]: regex })),
        }
      : {}),
  };
}
function orderValue(column: (typeof workbookColumns)[WorkbookTable][number]) {
  const value = `$cells.${column.id}`;
  if (column.kind === "number") {
    return {
      $cond: [
        { $isNumber: value },
        {
          $substrCP: [
            { $concat: ["0000000000000000", { $toString: value }] },
            { $strLenCP: { $toString: value } },
            16,
          ],
        },
        "",
      ],
    };
  }
  let key: Expr = value;
  if (["person", "member", "target", "case", "area"].includes(column.kind)) key = `${value}.label`;
  if (["people", "members"].includes(column.kind)) key = { $first: `${value}.label` };
  if (column.kind === "announcements") key = { $first: `${value}.date` };
  return { $substrCP: [{ $toLower: text(key) }, 0, 400] };
}

export class WorkbookRead {
  private query: TenantQueries;
  constructor(
    private db: Database,
    key: string,
    now: () => Date,
    private families: FamilyApplication,
  ) {
    this.query = new TenantQueries(key, now, "workbook-care");
  }
  async page(
    g: TenantGrant,
    table: WorkbookTable,
    q: URLSearchParams,
    exportLimit?: number,
  ): Promise<SheetPage> {
    this.query.allow(q, [
      "q",
      "id",
      "sort",
      "direction",
      ...(exportLimit ? [] : ["cursor", "limit"]),
    ]);
    const requested = q.get("sort");
    const column = requested
      ? workbookColumns[table].find((c) => c.id === requested)
      : workbookColumns[table][0];
    const direction = q.get("direction") ?? "asc";
    requireCondition(
      column && (direction === "asc" || direction === "desc"),
      400,
      "INVALID_REQUEST",
    );
    const sign = direction === "asc" ? 1 : -1;
    const limit = exportLimit ?? this.query.limit(q);
    const context = this.query.context(g, table, [q.get("q"), q.get("id"), column.id, direction]);
    const family = table === "families";
    const id = q.get("id");
    const term = family ? searchName(q.get("q") ?? "") : "";
    requireCondition(term.length <= 100, 400, "INVALID_REQUEST");
    const stages: Document[] = [
      {
        $match: family
          ? { churchId: g.churchId, ...(id ? { _id: objectId(id) } : { status: "active" }) }
          : criteria(table, g, q),
      },
      ...(family ? this.families.workbookSearch(g, term) : []),
      ...(table === "entries" || table === "suggestions" ? joinCase(g.churchId) : []),
      { $project: { id: { $toString: "$_id" }, version: 1, ...rowProjection(table) } },
      ...(family && column.id === "area" ? familyAreaStages(g.churchId) : []),
      ...(family && column.id === "members" ? familyMemberStages(g.churchId) : []),
      { $set: { orderKey: orderValue(column) } },
    ];
    if (q.has("cursor")) {
      const c = this.query.decode(q.get("cursor") as string, context);
      const compare = sign === 1 ? "$gt" : "$lt";
      stages.push({
        $match: {
          $or: [
            { orderKey: { [compare]: c.key } },
            { orderKey: c.key, _id: { [compare]: objectId(c.id) } },
          ],
        },
      });
    }
    stages.push({ $sort: { orderKey: sign, _id: sign } }, { $limit: limit + 1 });
    if (family) {
      if (column.id !== "area") stages.push(...familyAreaStages(g.churchId));
      if (column.id !== "members") stages.push(...familyMemberStages(g.churchId));
      stages.push({ $unset: "areaId" });
    }
    return this.db.readSnapshot(g.churchId.toHexString(), async (tx) => {
      await g.fence(tx);
      const rows = await this.db.db
        .collection(dbTables[table])
        .aggregate<SheetRow & { orderKey: string; _id: unknown }>(stages, {
          session: tx,
          maxTimeMS: 10000,
        })
        .toArray();
      const more = rows.length > limit;
      if (more) rows.pop();
      const last = rows.at(-1);
      return {
        items: rows.map(({ _id, orderKey, ...row }) => row),
        nextCursor: more && last ? this.query.encode(context, last.orderKey, last.id) : null,
      };
    });
  }
  async options(
    g: TenantGrant,
    table: WorkbookTable,
    field: string,
    query: string,
    exact = false,
    targetId?: string,
    session?: ClientSession,
  ): Promise<SheetRef[]> {
    const column = workbookColumns[table].find((c) => c.id === field);
    const value = searchName(query);
    requireCondition(
      value.length <= 250 &&
        (column?.kind === "case" ||
          column?.kind === "area" ||
          (column && memberKinds.has(column.kind))),
      400,
      "INVALID_REQUEST",
    );
    const run = async (tx: ClientSession): Promise<SheetRef[]> => {
      const regex = value
        ? { $regex: `^${escaped(value)}${exact ? "$" : ""}`, $options: "i" }
        : null;
      if (column.kind === "area") {
        return this.db.db
          .collection("organization_units")
          .aggregate<SheetRef>(
            [
              {
                $match: {
                  churchId: g.churchId,
                  kind: "area",
                  status: "active",
                  ...(regex ? { nameKey: regex } : {}),
                },
              },
              { $sort: { nameKey: 1, _id: 1 } },
              { $limit: 25 },
              { $project: { _id: 0, id: { $toString: "$_id" }, label: "$name" } },
            ],
            { session: tx, maxTimeMS: 8000 },
          )
          .toArray();
      }
      if (column.kind === "case") {
        const rows = await this.db.db
          .collection("visitation_cases")
          .aggregate<SheetRef>(
            [
              {
                $match: {
                  churchId: g.churchId,
                  ...(targetId ? { targetId: objectId(targetId) } : {}),
                  ...(!exact && regex ? { targetNameKey: regex } : {}),
                },
              },
              {
                $project: {
                  id: { $toString: "$_id" },
                  label: caseLabel(),
                  version: 1,
                  targetNameKey: 1,
                },
              },
              ...(exact && regex
                ? [{ $match: { $or: [{ label: regex }, { targetNameKey: regex }] } }]
                : []),
              { $sort: { label: 1, _id: 1 } },
              { $limit: 50 },
              { $unset: ["_id", "targetNameKey"] },
            ],
            { session: tx, maxTimeMS: 8000 },
          )
          .toArray();
        return rows;
      }
      const people = await this.db.db
        .collection("members")
        .aggregate<SheetRef>(
          [
            {
              $match: {
                churchId: g.churchId,
                ...(regex ? { [exact ? "nameKey" : "nameTokens"]: regex } : {}),
              },
            },
            { $sort: { nameKey: 1, _id: 1 } },
            { $limit: 25 },
            {
              $project: {
                _id: 0,
                id: { $toString: "$_id" },
                label: "$fullName",
                kind: { $literal: "member" },
                birthDate: "$birthDate",
              },
            },
          ],
          { session: tx, maxTimeMS: 8000 },
        )
        .toArray();
      if (column.kind !== "target") return people;
      const families = await this.db.db
        .collection("families")
        .aggregate<SheetRef>(
          [
            {
              $match: { churchId: g.churchId, status: "active", ...(regex ? { name: regex } : {}) },
            },
            { $sort: { name: 1, _id: 1 } },
            { $limit: 25 },
            {
              $project: {
                _id: 0,
                id: { $toString: "$_id" },
                label: { $ifNull: ["$name", "Gia đình chưa đặt tên"] },
                kind: { $literal: "family" },
              },
            },
          ],
          { session: tx, maxTimeMS: 8000 },
        )
        .toArray();
      return [...people, ...families];
    };
    if (session) return run(session);
    return this.db.readSnapshot(g.churchId.toHexString(), async (tx) => {
      await g.fence(tx);
      return run(tx);
    });
  }
  async row(g: TenantGrant, table: WorkbookTable, id: string) {
    const page = await this.page(g, table, new URLSearchParams({ id, limit: "1" }));
    const row = page.items[0];
    requireCondition(row, 404, "NOT_FOUND");
    return row;
  }
}

export function relatedId(row: SheetRow, field: string) {
  const ref = row.cells[field];
  return isRef(ref) ? ref.id : null;
}
