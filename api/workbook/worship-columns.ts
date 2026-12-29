import type { SheetColumn } from "./columns";

export const scheduleColumns = [
  { id: "label", label: "Buổi", kind: "text" },
  { id: "startAt", label: "Bắt đầu", kind: "appointment" },
  { id: "endAt", label: "Kết thúc", kind: "appointment" },
  { id: "speaker", label: "Người giảng", kind: "text" },
  { id: "theme", label: "Chủ đề", kind: "text" },
  { id: "state", label: "Tình trạng", kind: "text" },
  { id: "scripture", label: "Kinh Thánh", kind: "text" },
  { id: "leader", label: "Người hướng dẫn", kind: "text" },
  { id: "choir", label: "Ban hát", kind: "text" },
  { id: "location", label: "Địa điểm", kind: "text" },
  { id: "communion", label: "Dự kiến Tiệc Thánh", kind: "text" },
] as const satisfies readonly SheetColumn[];

export const scheduleFileColumns: SheetColumn[] = [
  ...scheduleColumns.map((column) => ({
    ...column,
    ...(["speaker", "leader", "choir", "state"].includes(column.id)
      ? { locked: "always" as const }
      : {}),
  })),
  { id: "unit", label: "Ban", kind: "area" },
];

export const programColumns = [
  { id: "position", label: "Thứ tự", kind: "number", locked: "always" },
  { id: "title", label: "Tiết mục", kind: "text" },
  { id: "assignment", label: "Người phụ trách", kind: "member" },
  { id: "detail", label: "Nội dung", kind: "text" },
] as const satisfies readonly SheetColumn[];

export function programPersonLabel(
  row: { assignment: { mode: string; memberId?: string } },
  people: readonly { id: string; fullName: string }[],
) {
  if (row.assignment.mode === "not_applicable") return "Không áp dụng";
  if (row.assignment.mode === "unassigned") return "Chưa phân công";
  return people.find(({ id }) => id === row.assignment.memberId)?.fullName ?? "Chưa xác định";
}
