import type { ReactNode } from "react";
import type { WorkbookHeaderActions } from "./workbook-header";

export type WorshipSheet = "schedule" | "programs";
export const worshipLabels: Record<WorshipSheet, string> = {
  schedule: "Lịch giảng và sinh hoạt",
  programs: "Chương trình ban",
};
export type WorshipWorkbookFrame = {
  render: (locked: boolean, actions: WorkbookHeaderActions | null, content: ReactNode) => ReactNode;
  capabilities: string[];
  selected: { id?: string; q?: string; label: string } | null;
  clearSelection: () => void;
};
