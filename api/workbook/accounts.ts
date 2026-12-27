import type { Document, ObjectId } from "mongodb";
import { z } from "zod";
import type { OwnerGrant } from "../authorization/owner-grant";
import type { TenantGrant } from "../authorization/tenant-grant";
import { type FileFormat, limits } from "../data-exchange/contracts";
import { fileDigest, makeFile, parseFile } from "../data-exchange/files";
import { requireCondition } from "../errors";
import { objectId, parse } from "../http-validation";
import { type Accounts, accountCreateInput } from "../identity/accounts";
import type { Database } from "../infrastructure/database";
import { searchName } from "../members/models";
import { escaped } from "../members/queries";
import type { ChurchAccess } from "../tenancy/access";
import { TenantQueries } from "../tenant-queries";
import {
  type AccountFileRow,
  type AccountSheetPage,
  type AccountSheetRow,
  type AccountUnit,
  accountCell,
  accountColumns,
  roleLabels,
  scopeLabels,
  statusLabels,
} from "./account-columns";
import { importKey } from "./transfer";

const importColumns = [accountColumns[0], accountColumns[1], accountColumns[2], accountColumns[4]];
const unitKinds = ["area", "age_ministry", "service_ministry"];
const unitProjection = { _id: 0, id: { $toString: "$_id" }, label: "$name", kind: 1, status: 1 };
const importRow = z.strictObject({
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  line: z.number().int().min(1).max(limits.rows),
  account: accountCreateInput,
});
const labels = (field: string, choices: Record<string, string>) => ({
  $switch: {
    branches: Object.entries(choices).map(([key, label]) => ({
      case: { $eq: [field, key] },
      // biome-ignore lint/suspicious/noThenProperty: MongoDB $switch syntax
      then: label.toLowerCase(),
    })),
    default: "",
  },
});
const sortFields = {
  displayName: "$displayNameKey",
  email: "$emailKey",
  role: labels("$role", roleLabels),
  scope: labels("$scope.kind", scopeLabels),
  units: { $toLower: { $first: "$units.label" } },
  status: labels("$status", statusLabels),
  subject: { $toLower: "$subject" },
};
function linkedFields(churchId: ObjectId): Document[] {
  return [
    {
      $lookup: {
        from: "organization_units",
        let: {
          ids: {
            $map: {
              input: { $ifNull: ["$scope.unitIds", []] },
              in: { $convert: { input: "$$this", to: "objectId", onError: null } },
            },
          },
        },
        pipeline: [
          { $match: { churchId, kind: { $in: unitKinds }, $expr: { $in: ["$_id", "$$ids"] } } },
          { $sort: { nameKey: 1, _id: 1 } },
          { $project: unitProjection },
        ],
        as: "units",
      },
    },
    {
      $lookup: {
        from: "members",
        localField: "subjectMemberId",
        foreignField: "_id",
        pipeline: [{ $match: { churchId } }, { $project: { _id: 0, fullName: 1 } }],
        as: "linked",
      },
    },
    { $set: { subject: { $ifNull: [{ $first: "$linked.fullName" }, null] } } },
  ];
}

export class AccountWorkbook {
  private queries: TenantQueries;
  constructor(
    private db: Database,
    private access: ChurchAccess,
    private accounts: Accounts,
    key: string,
    now: () => Date,
  ) {
    this.queries = new TenantQueries(key, now, "account-workbook");
  }

  private tenant(g: OwnerGrant, churchId: ObjectId): TenantGrant {
    return {
      actorKind: "owner",
      actorId: g.actorId,
      churchId,
      canWrite: true,
      policyContext: "accounts",
      fence: async (tx) => {
        await g.fence(tx);
        await this.access.fence(churchId, tx, false);
      },
    };
  }
  async context(g: OwnerGrant, churchId: ObjectId) {
    const t = this.tenant(g, churchId);
    await this.db.readSnapshot(churchId.toHexString(), t.fence);
    const church = await this.access.byId(churchId);
    requireCondition(church, 404, "NOT_FOUND");
    return {
      church: {
        id: church.id.toHexString(),
        name: church.name,
        status: church.status,
        code: church.code,
      },
      principal: { principalKind: "owner", employeeId: g.actorId.toHexString() },
      capabilities: ["accounts:manage"],
    };
  }
  async list(
    g: OwnerGrant,
    churchId: ObjectId,
    q: URLSearchParams,
    max?: number,
  ): Promise<AccountSheetPage> {
    this.queries.allow(q, ["q", "id", "sort", "direction", ...(max ? [] : ["limit", "cursor"])]);
    const term = searchName(q.get("q") ?? "");
    const sort = q.get("sort") ?? "displayName";
    const column = accountColumns.find((c) => c.id === sort);
    const direction = q.get("direction") ?? "asc";
    requireCondition(
      term.length <= 100 && column && ["asc", "desc"].includes(direction),
      400,
      "INVALID_REQUEST",
    );
    const id = q.get("id");
    const t = this.tenant(g, churchId);
    const context = this.queries.context(t, "rows", [term, id, sort, direction]);
    const cursor = q.get("cursor");
    const after = cursor ? this.queries.decode(cursor, context) : null;
    const limit = max ?? this.queries.limit(q);
    const sign = direction === "asc" ? 1 : -1;
    const op = sign === 1 ? "$gt" : "$lt";
    return this.db.readSnapshot(churchId.toHexString(), async (tx) => {
      await t.fence(tx);
      const accounts = this.db.db.collection("accounts");
      const base = { churchId, ...(id ? { _id: objectId(id) } : {}) };
      const exact =
        term &&
        (await accounts.findOne(
          { ...base, emailKey: term },
          { session: tx, projection: { _id: 1 } },
        ));
      const prefix = { $regex: `^${escaped(term)}` };
      const filter = !term
        ? {}
        : exact
          ? { emailKey: term }
          : { $or: [{ displayNameKey: prefix }, { emailKey: prefix }] };
      const stages: Document[] = [
        { $match: { ...base, ...filter } },
        {
          $project: {
            displayName: 1,
            displayNameKey: 1,
            email: 1,
            emailKey: 1,
            role: 1,
            scope: 1,
            status: 1,
            subjectMemberId: 1,
          },
        },
      ];
      const linkedSort = column.id === "units" || column.id === "subject";
      if (linkedSort) stages.push(...linkedFields(churchId));
      stages.push({
        $set: { orderKey: { $substrCP: [{ $ifNull: [sortFields[column.id], ""] }, 0, 400] } },
      });
      if (after)
        stages.push({
          $match: {
            $or: [
              { orderKey: { [op]: after.key } },
              { orderKey: after.key, _id: { [op]: objectId(after.id) } },
            ],
          },
        });
      stages.push({ $sort: { orderKey: sign, _id: sign } }, { $limit: limit + 1 });
      if (!linkedSort) stages.push(...linkedFields(churchId));
      stages.push({
        $project: {
          _id: 0,
          id: { $toString: "$_id" },
          orderKey: 1,
          displayName: 1,
          email: 1,
          role: 1,
          scope: "$scope.kind",
          units: 1,
          status: 1,
          subject: 1,
        },
      });
      const rows = await accounts
        .aggregate<AccountSheetRow & { orderKey: string }>(stages, {
          session: tx,
          maxTimeMS: 5000,
        })
        .toArray();
      const more = rows.length > limit;
      if (more) rows.pop();
      const last = rows.at(-1);
      return {
        items: rows.map(({ orderKey, ...row }) => row),
        nextCursor: more && last ? this.queries.encode(context, last.orderKey, last.id) : null,
      };
    });
  }

  async options(g: OwnerGrant, churchId: ObjectId, q: URLSearchParams) {
    this.queries.allow(q, ["q", "limit", "cursor"]);
    const term = searchName(q.get("q") ?? "");
    requireCondition(term.length <= 100, 400, "INVALID_REQUEST");
    const t = this.tenant(g, churchId);
    const limit = this.queries.limit(q);
    const context = this.queries.context(t, "units", term);
    const token = q.get("cursor");
    const after = token ? this.queries.decode(token, context) : null;
    return this.db.readSnapshot(churchId.toHexString(), async (tx) => {
      await t.fence(tx);
      const filters = [
        ...(term ? [{ nameKey: { $regex: `^${escaped(term)}` } }] : []),
        ...(after
          ? [
              {
                $or: [
                  { nameKey: { $gt: after.key } },
                  { nameKey: after.key, _id: { $gt: objectId(after.id) } },
                ],
              },
            ]
          : []),
      ];
      const rows = await this.db.db
        .collection("organization_units")
        .aggregate<AccountUnit & { nameKey: string }>(
          [
            {
              $match: {
                churchId,
                kind: { $in: unitKinds },
                status: "active",
                ...(filters.length ? { $and: filters } : {}),
              },
            },
            { $sort: { nameKey: 1, _id: 1 } },
            { $limit: limit + 1 },
            { $project: { ...unitProjection, nameKey: 1 } },
          ],
          { session: tx, maxTimeMS: 3000 },
        )
        .toArray();
      const more = rows.length > limit;
      if (more) rows.pop();
      const last = rows.at(-1);
      return {
        items: rows.map(({ nameKey, ...row }) => row),
        nextCursor: more && last ? this.queries.encode(context, last.nameKey, last.id) : null,
      };
    });
  }

  async file(
    g: OwnerGrant,
    churchId: ObjectId,
    format: FileFormat,
    q: URLSearchParams,
    template: boolean,
  ) {
    if (template) {
      requireCondition(!q.size, 400, "INVALID_REQUEST");
      await this.db.readSnapshot(churchId.toHexString(), this.tenant(g, churchId).fence);
      return makeFile(
        importColumns.map((col) => col.label),
        [],
        format,
      );
    }
    const page = await this.list(g, churchId, q, limits.rows);
    requireCondition(!page.nextCursor, 413, "FILE_LIMIT");
    return makeFile(
      accountColumns.map((col) => col.label),
      page.items.map((item) => accountColumns.map((col) => accountCell(item, col.id))),
      format,
    );
  }

  async preview(g: OwnerGrant, churchId: ObjectId, format: FileFormat, bytes: Uint8Array) {
    const t = this.tenant(g, churchId);
    await this.db.readSnapshot(churchId.toHexString(), t.fence);
    const [file, ...other] = await parseFile(bytes, format);
    requireCondition(file && !other.length, 422, "FILE_HEADERS");
    const headers = file.headers.map(
      (name) =>
        importColumns.find((col) => name.trim() === col.label || name.trim() === col.id)?.id,
    );
    requireCondition(
      headers.every(Boolean) &&
        new Set(headers).size === headers.length &&
        ["displayName", "email", "role"].every((id) => headers.some((key) => key === id)),
      422,
      "FILE_HEADERS",
    );
    const rows = file.rows.map((values, index) => {
      const value = (key: (typeof importColumns)[number]["id"]) =>
        values[headers.indexOf(key)]?.trim() ?? "";
      const roleText = value("role");
      const role = Object.entries(roleLabels).find(
        ([key, label]) =>
          searchName(roleText) === key || searchName(roleText) === searchName(label),
      )?.[0] as AccountFileRow["role"] | undefined;
      return {
        line: index + 1,
        displayName: value("displayName"),
        email: value("email"),
        role: role ?? null,
        unitNames: value("units")
          .split(/\r?\n/u)
          .map((name) => name.trim())
          .filter(Boolean),
      };
    });
    const emailKeys = rows.map((row) => row.email.toLowerCase());
    const emailCounts = new Map<string, number>();
    for (const email of emailKeys) emailCounts.set(email, (emailCounts.get(email) ?? 0) + 1);
    const unitKeys = [...new Set(rows.flatMap((row) => row.unitNames.map(searchName)))];
    const preview = await this.db.readSnapshot(churchId.toHexString(), async (tx) => {
      await t.fence(tx);
      const existing = await this.db.db.collection("accounts").distinct(
        "emailKey",
        {
          churchId,
          emailKey: { $in: [...emailCounts.keys()] },
        },
        { session: tx, maxTimeMS: 3000 },
      );
      const units = await this.db.db
        .collection("organization_units")
        .aggregate<AccountUnit & { nameKey: string }>(
          [
            {
              $match: {
                churchId,
                kind: { $in: unitKinds },
                status: "active",
                nameKey: { $in: unitKeys },
              },
            },
            { $sort: { nameKey: 1, kind: 1, _id: 1 } },
            { $project: { ...unitProjection, nameKey: 1 } },
          ],
          { session: tx, maxTimeMS: 3000 },
        )
        .toArray();
      const byName = new Map<string, AccountUnit[]>();
      for (const { nameKey, ...unit } of units) {
        const entries = byName.get(nameKey) ?? [];
        entries.push(unit);
        byName.set(nameKey, entries);
      }
      const existingKeys = new Set(existing);
      return rows.map(({ unitNames, ...row }): AccountFileRow => {
        const issues: string[] = [];
        const key = row.email.toLowerCase();
        const choices = unitNames.map((name) => ({
          name,
          options: byName.get(searchName(name)) ?? [],
        }));
        if (existingKeys.has(key)) issues.push("Đã có tài khoản.");
        else if (key && (emailCounts.get(key) ?? 0) > 1) issues.push("Email trùng trong file.");
        const shape = accountCreateInput
          .pick({ displayName: true, email: true, role: true })
          .safeParse({ displayName: row.displayName, email: row.email, role: row.role });
        for (const issue of shape.error?.issues ?? []) {
          if (issue.path[0] === "email") issues.push("Kiểm tra email.");
          if (issue.path[0] === "displayName") issues.push("Kiểm tra họ tên.");
          if (issue.path[0] === "role") issues.push("Chọn vai trò hợp lệ.");
        }
        if (row.role === "ministry_lead" && (!choices.length || choices.length > 50))
          issues.push("Chọn từ 1 đến 50 ban hoặc khu vực.");
        if (row.role && row.role !== "ministry_lead" && choices.length)
          issues.push("Ban/Khu vực chỉ áp dụng cho Trưởng ban.");
        if (choices.some((choice) => !choice.options.length))
          issues.push("Có ban hoặc khu vực không tìm thấy.");
        return { ...row, units: choices, issues };
      });
    });
    return { digest: fileDigest(bytes), rows: preview };
  }

  createFromFile(g: OwnerGrant, churchId: ObjectId, raw: unknown, requestId: string) {
    const row = parse(importRow, raw);
    return this.accounts.create(
      g,
      churchId.toHexString(),
      row.account,
      importKey(row.digest, "users", row.line),
      requestId,
    );
  }
}
