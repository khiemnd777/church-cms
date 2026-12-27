import type { Role, Scope } from "../identity/accounts-model";

export const roleLabels: Record<Role, string> = {
  pastor: "Mục sư",
  secretary: "Thư ký Ban Chấp sự",
  treasurer: "Thủ quỹ",
  ministry_lead: "Trưởng ban",
  member: "Tín hữu",
};

export const scopeLabels: Record<Scope["kind"], string> = {
  church: "Toàn Hội Thánh",
  self: "Của mình",
  assigned_units: "Ban/Khu vực được giao",
};

export const statusLabels = { active: "Hoạt động", locked: "Đã khóa" };

export const accountColumns = [
  { id: "displayName", label: "Họ tên" },
  { id: "email", label: "Email" },
  { id: "role", label: "Vai trò" },
  { id: "scope", label: "Phạm vi" },
  { id: "units", label: "Ban/Khu vực được giao" },
  { id: "status", label: "Trạng thái" },
  { id: "subject", label: "Hồ sơ liên kết" },
] as const;
export type AccountColumn = (typeof accountColumns)[number]["id"];
export interface AccountUnit {
  id: string;
  label: string;
  kind: "area" | "age_ministry" | "service_ministry";
  status: "active" | "inactive";
}
export const unitLabels = {
  area: "Khu vực",
  age_ministry: "Ban sinh hoạt",
  service_ministry: "Ban phục vụ",
};

export interface AccountSheetRow {
  id: string;
  displayName: string;
  email: string;
  role: Role;
  scope: Scope["kind"];
  units: AccountUnit[];
  status: keyof typeof statusLabels;
  subject: string | null;
}
export interface AccountSheetPage {
  items: AccountSheetRow[];
  nextCursor: string | null;
}
export interface AccountInput {
  displayName: string;
  email: string;
  role: Role;
  scope: Scope;
}
export interface AccountFileRow {
  line: number;
  displayName: string;
  email: string;
  role: Role | null;
  units: { name: string; options: AccountUnit[] }[];
  issues: string[];
}
export function scopeForRole(role: Role, unitIds: string[]): Scope {
  if (role === "ministry_lead") return { kind: "assigned_units", unitIds };
  return { kind: role === "member" ? "self" : "church" };
}
export function accountCell(row: AccountSheetRow, column: AccountColumn) {
  switch (column) {
    case "role":
      return roleLabels[row.role];
    case "scope":
      return scopeLabels[row.scope];
    case "units":
      return row.units
        .map((u) => (u.status === "inactive" ? `${u.label} (Ngừng dùng)` : u.label))
        .join("\n");
    case "status":
      return statusLabels[row.status];
    case "subject":
      return row.subject ?? (row.role === "member" ? "Chưa liên kết" : "");
    default:
      return row[column];
  }
}
