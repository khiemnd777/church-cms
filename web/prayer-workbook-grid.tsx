import type { ComponentProps } from "react";
import type { prayerWorkbookSort } from "../api/prayers/workbook";
import type { SheetColumn } from "../api/workbook/columns";
import {
  type PrayerWorkbookRow,
  prayerCategories,
  prayerDate,
  prayerStates,
  prayerVisibility,
} from "./prayers-api";
import { IconButton } from "./ui/components";
import {
  type WorkbookLayoutState,
  WorkbookSheetGrid,
  workbookTextCell,
} from "./workbook-sheet-grid";

export const prayerColumns = [
  { id: "content", label: "Nội dung cầu thay", kind: "text" },
  { id: "sender", label: "Người gửi", kind: "text" },
  { id: "category", label: "Danh mục", kind: "text" },
  { id: "receivedOn", label: "Ngày nhận", kind: "date" },
  { id: "state", label: "Tình trạng", kind: "text" },
  { id: "visibility", label: "Phạm vi xem", kind: "text" },
] as const satisfies readonly (SheetColumn & { id: keyof typeof prayerWorkbookSort })[];

export function PrayerWorkbookGrid({
  rows,
  layout,
  locked,
  open,
  ...sorting
}: {
  rows: (PrayerWorkbookRow | undefined)[];
  layout: WorkbookLayoutState;
  locked: boolean;
  open: (id: string) => void;
} & Pick<
  ComponentProps<typeof WorkbookSheetGrid>,
  | "sortPending"
  | "sortLocked"
  | "displayOrder"
  | "placeholderHeight"
  | "viewportRoot"
  | "onViewportChange"
>) {
  return (
    <WorkbookSheetGrid
      {...sorting}
      label="Lời cầu thay"
      layout={layout}
      locked={locked}
      onEdit={open}
      rows={rows.map((row) => {
        if (!row) return undefined;
        const values: Record<string, string> = {
          content: row.content,
          sender: row.requesterSnapshot.name ?? "Chưa ghi tên",
          category: prayerCategories[row.category],
          receivedOn: prayerDate(row.receivedOn),
          state: prayerStates[row.state],
          visibility: prayerVisibility[row.visibility],
        };
        return {
          id: row.id,
          title: row.requesterSnapshot.name ?? prayerCategories[row.category],
          cell: (column, mobile) => workbookTextCell(values[column] ?? "—", mobile),
          action: () => (
            <div className="profile-workbook-row-actions">
              <IconButton
                icon="search"
                label="Mở lời cầu thay"
                disabled={locked}
                onClick={() => open(row.id)}
              />
            </div>
          ),
        };
      })}
    />
  );
}
