import type { FileFormat } from "../data-exchange/contracts";
import { limits } from "../data-exchange/contracts";
import { fileDigest, makeFile, parseFile } from "../data-exchange/files";
import { AppError, requireCondition } from "../errors";
import { validDay } from "../members/dates";
import { searchName } from "../members/models";
import type { ProgramGrant } from "../programs/models";
import type { Programs } from "../programs/service";
import type { ScheduleGrant } from "../scheduling/models";
import type { Scheduling } from "../scheduling/service";
import { scheduleInput, times } from "../scheduling/validation";
import { type ImportSheetRow, isRef, type SheetCells, type SheetColumn } from "./columns";
import { importKey } from "./transfer";
import { programColumns, programPersonLabel, scheduleFileColumns } from "./worship-columns";

const writable = (columns: readonly SheetColumn[]) =>
  columns.filter((column) => column.locked !== "always");
const states = { draft: "Bản nháp", scheduled: "Đã xếp lịch", cancelled: "Đã hủy" };

export function workbookFormat(value: string | null, status = 400): FileFormat {
  requireCondition(
    value === "csv" || value === "xlsx",
    status,
    status === 415 ? "FILE_INVALID" : "INVALID_REQUEST",
  );
  return value;
}

export function workbookFileQuery(query: URLSearchParams) {
  const params = new URLSearchParams(query);
  requireCondition(params.getAll("format").length <= 1, 400, "INVALID_REQUEST");
  const format = workbookFormat(params.get("format") ?? "csv");
  params.delete("format");
  return { format, params };
}

export function workbookDownload(
  headers: Headers,
  bytes: Uint8Array,
  format: FileFormat,
  name: string,
) {
  headers.set(
    "Content-Type",
    format === "csv"
      ? "text/csv; charset=utf-8"
      : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  headers.set("Content-Disposition", `attachment; filename="${name}.${format}"`);
  return new Response(new Uint8Array(bytes), { headers });
}

async function readRows(
  bytes: Uint8Array,
  format: FileFormat,
  columns: readonly SheetColumn[],
  required: string[],
) {
  const [sheet, extra] = await parseFile(bytes, format, true);
  requireCondition(sheet && !extra, 422, "FILE_HEADERS");
  const mapped = sheet.headers.map((label) =>
    columns.find((column) => column.label === label.trim()),
  );
  requireCondition(
    mapped.every(Boolean) &&
      new Set(mapped).size === mapped.length &&
      required.every((field) => mapped.some((column) => column?.id === field)),
    422,
    "FILE_HEADERS",
  );
  return sheet.rows.map(
    (row, index): ImportSheetRow => ({
      line: index + 1,
      cells: Object.fromEntries(
        mapped.flatMap((column, i) =>
          column && column.locked !== "always" && row[i]?.trim()
            ? [[column.id, row[i]?.trim()]]
            : [],
        ),
      ),
      issues: {},
      choices: {},
    }),
  );
}

function appointment(input: unknown) {
  if (typeof input !== "string") return null;
  const parts = /^(\d{2})\/(\d{2})\/(\d{4}) (.*)$/.exec(input);
  const iso = parts ? `${parts[3]}-${parts[2]}-${parts[1]}T${parts[4]}` : input.replace(" ", "T");
  const [day, time] = iso.split("T");
  return day && time && validDay(day) && /^\d{2}:\d{2}$/.test(time) && iso.length === 16
    ? { day, time }
    : null;
}

function draftInput(cells: SheetCells) {
  const start = appointment(cells.startAt),
    end = appointment(cells.endAt);
  const unit = isRef(cells.unit) && cells.unit.id ? cells.unit.id : null;
  return {
    label: cells.label,
    kind: unit ? "activity" : "worship",
    scope: unit ? "unit" : "church",
    unitId: unit,
    day: start?.day,
    startTime: start?.time,
    endDay: end?.day,
    endTime: end?.time,
    location: cells.location ?? null,
    scripture: cells.scripture ?? null,
    theme: cells.theme ?? null,
    speaker: null,
    leaderId: null,
    choirId: null,
    communion: cells.communion === "Có",
    repeat: { kind: "once" },
  };
}

export async function scheduleFile(
  schedules: Scheduling,
  grant: ScheduleGrant,
  format: FileFormat,
  q: URLSearchParams,
  template: boolean,
) {
  if (template)
    return makeFile(
      writable(scheduleFileColumns).map((column) => column.label),
      [],
      format,
    );
  const page = await schedules.list(grant, q, limits.rows);
  requireCondition(!page.nextCursor, 413, "FILE_LIMIT");
  return makeFile(
    scheduleFileColumns.map((column) => column.label),
    page.items.map((row) => [
      row.input.label,
      `${row.input.day} ${row.input.startTime}`,
      `${row.input.endDay} ${row.input.endTime}`,
      row.speakerName ?? "",
      row.input.theme ?? "",
      states[row.state],
      row.input.scripture ?? "",
      row.leaderName ?? "",
      row.choirName ?? "",
      row.input.location ?? "",
      row.input.communion ? "Có" : "Không",
      row.unitName ?? "",
    ]),
    format,
  );
}

export async function previewScheduleFile(
  schedules: Scheduling,
  grant: ScheduleGrant,
  bytes: Uint8Array,
  format: FileFormat,
  now: Date,
) {
  const rows = await readRows(bytes, format, scheduleFileColumns, ["label", "startAt", "endAt"]);
  const units = new Map<string, Awaited<ReturnType<Scheduling["units"]>>["items"]>();
  for (const row of rows) {
    const unit = typeof row.cells.unit === "string" ? row.cells.unit : "";
    if (unit) {
      if (unit.length <= 200 && !units.has(unit)) {
        const page = await schedules.units(grant, new URLSearchParams({ q: unit, limit: "100" }));
        units.set(
          unit,
          page.items.filter(({ name }) => searchName(name) === searchName(unit)),
        );
      }
      const choices = units.get(unit) ?? [];
      const match = choices.length === 1 ? choices[0] : null;
      row.cells.unit = match ? { id: match.id, label: match.name } : null;
      if (!match) {
        row.issues.unit = "Chọn ban sinh hoạt phù hợp trong Hội Thánh.";
        row.choices.unit = choices.map(({ id, name }) => ({ id, label: name }));
      }
    }
    for (const field of ["startAt", "endAt"] as const) {
      const stamp = appointment(row.cells[field]);
      if (stamp) row.cells[field] = `${stamp.day}T${stamp.time}`;
      else row.issues[field] = "Nhập ngày và giờ của buổi.";
    }
    if (typeof row.cells.communion === "string" && !["Có", "Không"].includes(row.cells.communion))
      row.issues.communion = "Chọn Có hoặc Không.";
    const checked = scheduleInput.safeParse(draftInput(row.cells));
    if (!checked.success) {
      for (const issue of checked.error.issues) {
        const field = String(issue.path[0]);
        const mapped =
          { day: "startAt", startTime: "startAt", endDay: "endAt", endTime: "endAt" }[field] ??
          field;
        row.issues[mapped] ??= "Kiểm tra lại giá trị trong cột này.";
      }
    } else {
      try {
        if (times(checked.data).start <= now)
          row.issues.startAt = "Chọn thời gian bắt đầu trong tương lai.";
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== "SCHEDULE_TIME_INVALID") throw error;
        row.issues.endAt = "Kết thúc phải sau bắt đầu và trong vòng 24 giờ.";
      }
    }
  }
  return { digest: fileDigest(bytes), rows };
}

export async function importScheduleRow(
  schedules: Scheduling,
  grant: ScheduleGrant,
  raw: unknown,
  requestId: string,
) {
  const row = raw as { digest?: string; line?: number; cells?: SheetCells } | null;
  requireCondition(
    row &&
      typeof row.digest === "string" &&
      /^[a-f0-9]{64}$/.test(row.digest) &&
      typeof row.line === "number" &&
      Number.isInteger(row.line) &&
      row.line > 0 &&
      row.line <= limits.rows &&
      row.cells &&
      !Array.isArray(row.cells) &&
      typeof row.cells === "object",
    422,
    "VALIDATION_FAILED",
  );
  requireCondition(
    Object.entries(row.cells).every(
      ([field, value]) =>
        writable(scheduleFileColumns).some((column) => column.id === field) &&
        (value == null ||
          (field === "unit"
            ? isRef(value) && typeof value.id === "string" && /^[a-f0-9]{24}$/i.test(value.id)
            : typeof value === "string")),
    ) &&
      (row.cells.communion == null || ["Có", "Không"].includes(String(row.cells.communion))),
    422,
    "VALIDATION_FAILED",
  );
  return schedules.addWorkbookDraft(
    grant,
    draftInput(row.cells),
    importKey(row.digest, "schedule", row.line),
    requestId,
  );
}

async function editableProgram(programs: Programs, grant: ProgramGrant, id: string) {
  const doc = await programs.get(grant, id);
  requireCondition(
    grant.canManagePrograms && doc.state === "draft" && doc.current.editable,
    403,
    "FORBIDDEN",
  );
  return doc;
}

export async function programTemplate(
  programs: Programs,
  grant: ProgramGrant,
  id: string,
  format: FileFormat,
) {
  await editableProgram(programs, grant, id);
  return makeFile(
    writable(programColumns).map((column) => column.label),
    [],
    format,
  );
}

export async function programFile(
  programs: Programs,
  grant: ProgramGrant,
  id: string,
  format: FileFormat,
  version: number,
  revision: number | null,
) {
  const { record } = await programs.printable(grant, id, revision, version);
  return makeFile(
    programColumns.map((column) => column.label),
    record.rows.map((row, n) => [
      String(n + 1),
      row.title,
      programPersonLabel(row, record.people),
      row.detail,
    ]),
    format,
  );
}

export async function previewProgramFile(
  programs: Programs,
  grant: ProgramGrant,
  id: string,
  bytes: Uint8Array,
  format: FileFormat,
) {
  const doc = await editableProgram(programs, grant, id);
  const rows = await readRows(bytes, format, programColumns, ["title"]);
  requireCondition(rows.length + doc.rows.length <= 50, 413, "FILE_LIMIT");
  const people = new Map<string, Awaited<ReturnType<Programs["people"]>>["items"]>();
  for (const row of rows) {
    if (
      typeof row.cells.title !== "string" ||
      !row.cells.title.length ||
      row.cells.title.length > 200
    )
      row.issues.title = "Nhập tên tiết mục, tối đa 200 ký tự.";
    if (typeof row.cells.detail === "string" && row.cells.detail.length > 1000)
      row.issues.detail = "Nội dung tối đa 1.000 ký tự.";
    const name = typeof row.cells.assignment === "string" ? row.cells.assignment : "";
    if (!name || name === "Chưa phân công" || name === "Không áp dụng") continue;
    if (name.length <= 100 && !people.has(name)) {
      const response = await programs.people(
        grant,
        new URLSearchParams({
          unitId: doc.unitId,
          occurrenceId: doc.occurrenceId,
          q: name,
          limit: "100",
        }),
      );
      people.set(
        name,
        response.items.filter(({ fullName }) => searchName(fullName) === searchName(name)),
      );
    }
    const options = people.get(name) ?? [];
    if (options.length === 1 && options[0])
      row.cells.assignment = { id: options[0].id, label: options[0].fullName };
    else {
      row.cells.assignment = null;
      row.issues.assignment = options.length
        ? "Có nhiều người cùng tên. Chọn người phụ trách."
        : "Chọn người phụ trách trong ban.";
      row.choices.assignment = options.map(({ id, fullName }) => ({ id, label: fullName }));
    }
  }
  return { digest: fileDigest(bytes), rows };
}
