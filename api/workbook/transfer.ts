import { createHash } from "node:crypto";
import { type FileFormat, limits } from "../data-exchange/contracts";
import { csvRows, fileDigest, makeFile, parseFile } from "../data-exchange/files";
import { requireCondition } from "../errors";
import type { FamilyApplication } from "../families/application";
import { familyFields } from "../families/validation";
import { validDay } from "../members/dates";
import { searchName } from "../members/models";
import {
  announcementStates,
  type ImportSheetRow,
  isRef,
  type SheetColumn,
  type SheetRef,
  type SheetValue,
  valueText,
  type WorkbookTable,
  workbookColumns,
} from "./columns";
import type { WorkbookRead } from "./read";
import type { WorkbookGrant } from "./service";

function date(input: string, time: boolean) {
  const parts = /^(\d{2})\/(\d{2})\/(\d{4})(.*)$/.exec(input);
  const iso = (parts ? `${parts[3]}-${parts[2]}-${parts[1]}${parts[4]}` : input).replace(" ", "T");
  requireCondition(
    validDay(iso) ||
      (time && validDay(iso.slice(0, 10)) && /^T(?:[01]\d|2[0-3]):[0-5]\d$/.test(iso.slice(10))),
    422,
    "FILE_DATE",
  );
  return iso;
}

function choice(input: string, options: Record<string, string>) {
  const value = Object.keys(options).find(
    (key) => key === input || searchName(options[key] ?? "") === searchName(input),
  );
  requireCondition(value, 422, "VALIDATION_FAILED");
  return value;
}

function encodeRows(rows: string[][]) {
  return rows
    .map((row) => row.map((part) => `"${part.replaceAll('"', '""')}"`).join(","))
    .join("\n");
}

function serialize(value: SheetValue | undefined, column: SheetColumn) {
  if (Array.isArray(value) && column.kind === "announcements")
    return encodeRows(
      value.flatMap((record) =>
        isRef(record)
          ? []
          : [
              [
                record.date ?? "",
                record.state
                  ? (announcementStates[record.state as keyof typeof announcementStates] ??
                    record.state)
                  : "",
                record.note ?? "",
              ],
            ],
      ),
    );
  if (Array.isArray(value)) return encodeRows(value.filter(isRef).map((person) => [person.label]));
  return valueText(value, column);
}

export function importKey(
  digest: string,
  table: WorkbookTable | "users" | "schedule",
  line: number,
) {
  const key = createHash("sha256")
    .update(JSON.stringify([digest, table, line]))
    .digest("hex");
  return `${key.slice(0, 8)}-${key.slice(8, 12)}-4${key.slice(13, 16)}-8${key.slice(17, 20)}-${key.slice(20, 32)}`;
}

export class WorkbookTransfer {
  constructor(
    private read: WorkbookRead,
    private families: FamilyApplication,
  ) {}
  async file(
    g: WorkbookGrant,
    table: WorkbookTable,
    format: FileFormat,
    q: URLSearchParams,
    template: boolean,
  ) {
    const columns = workbookColumns[table].filter(
      (column) => !template || column.locked !== "always",
    );
    if (template)
      return makeFile(
        columns.map((c) => c.label),
        [],
        format,
      );
    const page = await this.read.page(g, table, q, limits.rows);
    requireCondition(!page.nextCursor, 413, "FILE_LIMIT");
    return makeFile(
      columns.map((column) => column.label),
      page.items.map((row) => columns.map((column) => serialize(row.cells[column.id], column))),
      format,
    );
  }
  async preview(g: WorkbookGrant, table: WorkbookTable, format: FileFormat, bytes: Uint8Array) {
    const files = await parseFile(bytes, format, true);
    const file = files[0];
    requireCondition(files.length === 1 && file, 422, "FILE_HEADERS");
    const all = workbookColumns[table];
    const mapped = file.headers.map((header) =>
      all.find((column) => header.trim() === column.label || header.trim() === column.id),
    );
    requireCondition(
      mapped.every(Boolean) &&
        new Set(mapped).size === mapped.length &&
        mapped.some((col) => col?.locked !== "always"),
      422,
      "FILE_HEADERS",
    );
    const encoder = new TextEncoder();
    const cache = new Map<string, SheetRef[]>();
    const rows: ImportSheetRow[] = [];
    for (const [index, row] of file.rows.entries()) {
      const item: ImportSheetRow = { line: index + 1, cells: {}, choices: {}, issues: {} };
      for (const [position, column] of mapped.entries()) {
        const raw = row[position]?.trim();
        if (!raw || !column || column.locked === "always") continue;
        const id = column.id;
        try {
          if (column.kind === "select") item.cells[id] = choice(raw, column.options ?? {});
          else if (column.kind === "date" || column.kind === "appointment")
            item.cells[id] = date(raw, column.kind === "appointment");
          else if (column.kind === "number") {
            requireCondition(
              /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)),
              422,
              "VALIDATION_FAILED",
            );
            item.cells[id] = Number(raw);
          } else if (column.kind === "announcements") {
            item.cells[id] = csvRows(encoder.encode(raw), 100).map(([on, state, note, extra]) => {
              requireCondition(extra === undefined, 422, "VALIDATION_FAILED");
              return {
                date: on ? date(on, false) : null,
                state: state ? choice(state, announcementStates) : null,
                note: note || null,
              };
            });
          } else if (
            ["person", "people", "member", "members", "target", "case", "area"].includes(
              column.kind,
            )
          ) {
            const multiple = column.kind === "people" || column.kind === "members";
            const allowExternal = column.kind === "people" || column.kind === "person";
            const names = multiple
              ? csvRows(encoder.encode(raw), 20)
                  .map(([name]) => name ?? "")
                  .filter(Boolean)
              : [raw];
            const values: SheetRef[] = [];
            for (const name of names) {
              const key = JSON.stringify([id, name]);
              let refs = cache.get(key);
              if (!refs) {
                refs = await this.read.options(g, table, id, name, true);
                cache.set(key, refs);
              }
              if (refs.length === 1 && refs[0]) values.push(refs[0]);
              else if (refs.length === 0 && allowExternal) values.push({ id: "", label: name });
              else {
                item.issues[id] = refs.length
                  ? "Có nhiều kết quả. Chọn kết quả phù hợp."
                  : "Chọn kết quả phù hợp trong Hội Thánh.";
                item.choices[id] = [...(item.choices[id] ?? []), ...refs];
              }
            }
            item.cells[id] = multiple ? values : (values[0] ?? null);
          } else item.cells[id] = raw;
        } catch (e) {
          if (
            !(e instanceof Error) ||
            ![
              "FILE_DATE",
              "FILE_INVALID",
              "FILE_LIMIT",
              "VALIDATION_FAILED",
              "INVALID_REQUEST",
            ].includes(e.message)
          )
            throw e;
          item.issues[id] = "Kiểm tra lại giá trị trong cột này.";
        }
      }
      if (table === "families") {
        for (const field of ["name", "address", "notes", "sinceYear"] as const) {
          const value = item.cells[field];
          if (value == null) continue;
          if (!familyFields[field].safeParse(value).success) {
            item.issues[field] = "Kiểm tra lại giá trị trong cột này.";
          } else if (field === "sinceYear" && typeof value === "number") {
            try {
              this.families.checkWorkbookYear(value);
            } catch (error) {
              if (!(error instanceof Error) || error.message !== "VALIDATION_FAILED") throw error;
              item.issues[field] = "Năm sinh hoạt không thể sau năm hiện tại.";
            }
          }
        }
        if (
          !Object.values(item.cells).some((value) => value != null) &&
          !Object.keys(item.issues).length
        )
          item.issues.name = "Nhập ít nhất một thông tin của gia đình.";
      }
      rows.push(item);
    }
    return { digest: fileDigest(bytes), rows };
  }
}
