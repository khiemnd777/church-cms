import { type ReactNode, useState } from "react";
import type { SheetColumn } from "../api/workbook/columns";
import { Card, Field, Modal, Select, Stack } from "./ui/components";
import { WorkbookCellText } from "./ui/components/workbook-cell-text";
import { WorkbookGrid } from "./ui/components/workbook-grid";
import type { WorkbookInlineEdit } from "./ui/components/workbook-inline-editor";

export type WorkbookLayout = {
  columns: string[];
  sort: string;
  direction: "asc" | "desc";
  rows: number;
  pinned: number;
};
export const defaultWorkbookLayout = (
  sort: string,
  direction: WorkbookLayout["direction"] = "asc",
): WorkbookLayout => ({
  columns: [],
  sort,
  direction,
  rows: 0,
  pinned: 0,
});

export function useWorkbookLayout(
  columns: readonly SheetColumn[],
  sort: string,
  direction?: WorkbookLayout["direction"],
) {
  const [view, setView] = useState(() => defaultWorkbookLayout(sort, direction));
  const [settings, setSettings] = useState(false);
  const ordered = view.columns.length
    ? view.columns.flatMap((id) => columns.filter((column) => column.id === id))
    : [...columns];
  const changeSort = (id: string) =>
    setView((value) => ({
      ...value,
      sort: id,
      direction: value.sort === id && value.direction === "asc" ? "desc" : "asc",
    }));
  function move(from: string, to: string) {
    const next = ordered.map(({ id }) => id);
    const start = next.indexOf(from),
      end = next.indexOf(to);
    if (start < 0 || end < 0 || start === end) return;
    next.splice(start, 1);
    next.splice(end, 0, from);
    setView((value) => ({ ...value, columns: next }));
  }
  return {
    ordered,
    view,
    move,
    changeSort,
    openSettings: () => setSettings(true),
    settingsDialog: (
      <Modal open={settings} title="Sắp xếp và ghim bảng" onClose={() => setSettings(false)}>
        <Stack space="content">
          <Field label="Cột sắp xếp">
            <Select
              value={view.sort}
              onChange={(e) =>
                setView((value) => ({ ...value, sort: e.target.value, direction: "asc" }))
              }
            >
              {ordered
                .filter((column) => column.sortable !== false)
                .map((column) => (
                  <option key={column.id} value={column.id}>
                    {column.label}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Thứ tự">
            <Select
              value={view.direction}
              onChange={(e) =>
                setView((value) => ({
                  ...value,
                  direction: e.target.value === "desc" ? "desc" : "asc",
                }))
              }
            >
              <option value="asc">Tăng dần</option>
              <option value="desc">Giảm dần</option>
            </Select>
          </Field>
          <div className="profile-workbook-desktop">
            <Stack space="content">
              {(["rows", "pinned"] as const).map((key) => (
                <Field
                  key={key}
                  label={key === "rows" ? "Số hàng đầu cần ghim" : "Số cột bên trái cần ghim"}
                >
                  <Select
                    value={view[key]}
                    onChange={(e) =>
                      setView((value) => ({ ...value, [key]: Number(e.target.value) }))
                    }
                  >
                    {[0, 1, 2, 3].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </Stack>
          </div>
        </Stack>
      </Modal>
    ),
  };
}

export type WorkbookLayoutState = ReturnType<typeof useWorkbookLayout>;
export type WorkbookGridRow = {
  id: string;
  title: string;
  action: (mobile: boolean) => ReactNode;
  cell: (column: string, mobile: boolean) => ReactNode;
  canEdit?: (column: string) => boolean;
  editing?: boolean;
};

export function WorkbookSheetGrid({
  label,
  layout,
  rows,
  locked,
  onEdit,
  inlineEdit,
}: {
  label: string;
  layout: WorkbookLayoutState;
  rows: WorkbookGridRow[];
  locked: boolean;
  onEdit: (id: string, column: string) => void;
  inlineEdit?: WorkbookInlineEdit;
}) {
  return (
    <>
      <div className="profile-workbook-desktop">
        <WorkbookGrid
          label={label}
          columns={layout.ordered}
          sort={layout.view.sort}
          direction={layout.view.direction}
          pinRows={layout.view.rows}
          pinColumns={layout.view.pinned}
          locked={locked}
          onSort={layout.changeSort}
          onMove={layout.move}
          onEdit={onEdit}
          inlineEdit={inlineEdit}
          rows={rows.map((row) => ({
            id: row.id,
            editing: !!row.editing,
            action: row.action(false),
            cell: (column) => row.cell(column, false),
            canEdit: (column) => Boolean(row.canEdit?.(column) && !locked),
          }))}
        />
      </div>
      <div className="profile-workbook-mobile">
        <Stack space="content">
          {rows.map((row) => (
            <Card key={row.id} spacing={row.editing ? "content" : "compact"}>
              <div className="profile-workbook-mobile-heading">
                <strong>
                  <WorkbookCellText value={row.title} />
                </strong>
                {row.action(true)}
              </div>
              <dl className="profile-workbook-mobile-data">
                {layout.ordered.map((column) => (
                  <div className="profile-workbook-mobile-field" key={column.id}>
                    <dt>{column.label}</dt>
                    <dd>{row.cell(column.id, true)}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          ))}
        </Stack>
      </div>
    </>
  );
}
