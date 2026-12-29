export const workbookTables = [
  "cases",
  "entries",
  "needs",
  "suggestions",
  "rites",
  "marriage",
  "funeral",
  "families",
] as const;
export type WorkbookTable = (typeof workbookTables)[number];
export const workbookLabels: Record<WorkbookTable, string> = {
  cases: "Ca thăm viếng",
  entries: "Lần thăm",
  needs: "Nhu cầu",
  suggestions: "Gợi ý",
  rites: "Lễ nghi",
  marriage: "Hôn phối",
  funeral: "Tang lễ",
  families: "Gia đình",
};
export function workbookPermission(table: WorkbookTable) {
  switch (table) {
    case "families":
      return "families";
    case "cases":
    case "entries":
      return "visitation";
    case "needs":
    case "suggestions":
      return "care";
    default:
      return "rites";
  }
}
export const careTables: readonly WorkbookTable[] = ["cases", "entries", "needs", "suggestions"];
export const riteKinds = { baptism: "Báp-têm", dedication: "Dâng con", communion: "Tiệc Thánh" };
export const riteStates = {
  draft: "—",
  planned: "Dự kiến",
  recorded: "Đã cử hành",
  void: "Đã hủy",
};
export const announcementStates = {
  planned: "Dự kiến",
  announced: "Đã thông báo",
  cancelled: "Đã hủy",
};
export const caseNeeds = {
  absence: "Vắng sinh hoạt",
  illness: "Đau ốm",
  new_believer: "Tân tín hữu",
  bereavement: "Gia đình có tang",
  other: "Khác",
};
export const kindsOfNeed = {
  illness: caseNeeds.illness,
  new_believer: caseNeeds.new_believer,
  bereavement: caseNeeds.bereavement,
};
export const priorities = { normal: "Bình thường", high: "Ưu tiên" };
export const caseStates = { open: "Đang chăm sóc", completed: "Hoàn tất", cancelled: "Đã hủy" };
export const outcomes = { visited: "Đã gặp", not_met: "Chưa gặp", declined: "Từ chối" };
export const needStates = { open: "Đang cần", ended: "Đã kết thúc" };
export const suggestionKinds = { ...kindsOfNeed, absence: "Vắng 3 Chúa nhật" };
export const suggestionStates = {
  pending: "Cần xem",
  linked: "Đã có ca",
  dismissed: "Đã bỏ qua",
  expired: "Không còn áp dụng",
};
export type CellKind =
  | "text"
  | "date"
  | "appointment"
  | "number"
  | "select"
  | "target"
  | "case"
  | "area"
  | "member"
  | "members"
  | "person"
  | "people"
  | "announcements";
export interface SheetColumn {
  id: string;
  label: string;
  kind: CellKind;
  sortable?: boolean;
  options?: Record<string, string>;
  locked?: "existing" | "always";
  rites?: readonly string[];
}
const field = (
  id: string,
  label: string,
  kind: CellKind = "text",
  options?: Record<string, string>,
): SheetColumn => ({ id, label, kind, options });
const only = (value: SheetColumn, ...rites: string[]) => ({ ...value, rites });
const readonly = (value: SheetColumn, locked: "existing" | "always" = "always") => ({
  ...value,
  locked,
});
const target = field("target", "Người hoặc gia đình", "target");
const visitCase = field("visitCase", "Ca thăm viếng", "case");
const note = field("note", "Ghi chú");
const celebrant = field("officiant", "Người cử hành", "person");
const riteState = field("state", "Tình trạng buổi lễ", "select", riteStates);
export const workbookColumns: Record<WorkbookTable, SheetColumn[]> = {
  cases: [
    readonly(target, "existing"),
    field("need", "Nhu cầu", "select", caseNeeds),
    field("description", "Nội dung chăm sóc"),
    field("priority", "Mức ưu tiên", "select", priorities),
    field("appointment", "Ngày giờ hẹn", "appointment"),
    field("assignee", "Người phụ trách", "member"),
    field("state", "Tình trạng", "select", caseStates),
  ],
  entries: [
    readonly(visitCase, "existing"),
    readonly(target),
    field("date", "Ngày thăm", "date"),
    field("people", "Người đi thăm", "members"),
    field("outcome", "Kết quả", "select", outcomes),
    note,
  ],
  needs: [
    readonly(target, "existing"),
    readonly(field("need", "Nhu cầu", "select", kindsOfNeed), "existing"),
    field("date", "Ngày phát sinh", "date"),
    note,
    field("state", "Tình trạng", "select", needStates),
  ],
  suggestions: [
    readonly(target),
    readonly(field("need", "Lý do gợi ý", "select", suggestionKinds)),
    readonly(field("evidence", "Nguồn gợi ý")),
    readonly(field("state", "Tình trạng", "select", suggestionStates)),
    readonly(visitCase),
  ],
  rites: [
    readonly(field("kind", "Loại lễ", "select", riteKinds), "existing"),
    field("date", "Ngày lễ", "date"),
    riteState,
    only(field("person", "Người được Báp-têm", "person"), "baptism"),
    only(field("child", "Trẻ được dâng", "person"), "dedication"),
    only(field("father", "Cha", "people"), "dedication"),
    only(field("mother", "Mẹ", "people"), "dedication"),
    only(field("guardian", "Người giám hộ", "people"), "dedication"),
    celebrant,
    field("place", "Địa điểm"),
    only(field("count", "Số người dự Tiệc Thánh", "number"), "communion"),
    note,
  ],
  marriage: [
    field("groom", "Chú rể", "person"),
    field("bride", "Cô dâu", "person"),
    field("date", "Ngày thành hôn", "date"),
    celebrant,
    field("place", "Nơi cử hành"),
    field("announcements", "Thông báo lễ thành hôn", "announcements"),
    riteState,
    note,
  ],
  funeral: [
    field("person", "Người qua đời", "person"),
    field("deathOn", "Ngày qua đời", "date"),
    field("age", "Tuổi khi qua đời", "number"),
    field("date", "Ngày an táng", "date"),
    field("place", "Nơi an táng"),
    riteState,
    note,
  ],
  families: [
    field("name", "Tên gia đình"),
    field("area", "Khu vực", "area"),
    readonly(field("members", "Thành viên")),
    field("sinceYear", "Sinh hoạt từ năm", "number"),
    field("address", "Địa chỉ"),
    field("notes", "Ghi chú"),
  ],
};

export interface SheetRef {
  id: string;
  label: string;
  kind?: "member" | "family";
  version?: number;
  birthDate?: string | null;
  detail?: string;
}
export interface AnnouncementCell {
  date: string | null;
  state: string | null;
  note: string | null;
}
export type SheetValue = string | number | null | SheetRef | SheetRef[] | AnnouncementCell[];
export type SheetCells = Record<string, SheetValue>;
export interface SheetRow {
  id: string;
  version: number;
  label: string;
  cells: SheetCells;
  caseVersion?: number;
  availability?: "eligible" | "unknown" | "ineligible";
  keepsBaptismSubject?: boolean;
  readOnly?: boolean;
}
export interface SheetPage {
  items: SheetRow[];
  nextCursor: string | null;
}
export interface ImportSheetRow {
  line: number;
  cells: SheetCells;
  choices: Record<string, SheetRef[]>;
  issues: Record<string, string>;
}
export function isRef(value: unknown): value is SheetRef {
  return !!value && typeof value === "object" && "id" in value && "label" in value;
}
export function isAnnouncement(value: unknown): value is AnnouncementCell {
  return (
    !!value && typeof value === "object" && "date" in value && "state" in value && "note" in value
  );
}
export function valueText(value: SheetValue | undefined, column: SheetColumn): string {
  if (value == null || value === "") return "";
  if (isRef(value)) return value.label;
  if (Array.isArray(value))
    return value
      .map((item) =>
        isRef(item)
          ? item.label
          : [
              item.date ?? "",
              item.state
                ? (announcementStates[item.state as keyof typeof announcementStates] ?? item.state)
                : "",
              item.note ?? "",
            ]
              .filter(Boolean)
              .join(" · "),
      )
      .join("\n");
  return column.options?.[String(value)] ?? String(value);
}
