import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "../icons";
import { Button, IconButton } from "./index";
import {
  type WorkbookInlineEdit,
  WorkbookInlineEditor,
  WorkbookRimAction,
} from "./workbook-inline-editor";
import "./workbook-grid.css";

export interface WorkbookColumn {
  id: string;
  label: string;
  sortable?: boolean;
}
interface GridRow {
  id: string;
  action: ReactNode;
  editing: boolean;
  cell: (column: string) => ReactNode;
  canEdit: (column: string) => boolean;
  cellIssue?: (
    column: string,
  ) => { content: ReactNode; message: string; onRevert: () => void } | undefined;
}

export function WorkbookGrid({
  label,
  columns,
  rows,
  sort,
  direction,
  pinRows,
  pinColumns,
  locked,
  onSort,
  onMove,
  onEdit,
  inlineEdit,
}: {
  label: string;
  columns: WorkbookColumn[];
  rows: GridRow[];
  sort: string;
  direction: "asc" | "desc";
  pinRows: number;
  pinColumns: number;
  locked: boolean;
  onSort: (column: string) => void;
  onMove: (from: string, to: string) => void;
  onEdit: (row: string, column: string) => void;
  inlineEdit?: WorkbookInlineEdit;
}) {
  const table = useRef<HTMLTableElement>(null);
  const dragged = useRef<string | null>(null);
  const anchor = useRef<HTMLTableCellElement>(null);
  const [selected, setSelected] = useState<{ row: string; column: string }>();
  const [offsets, setOffsets] = useState({ top: [0], left: [0] });
  const pinnedColumns = pinColumns + 1;
  const activeRow = rows.some((row) => row.id === selected?.row) ? selected?.row : rows[0]?.id;
  const activeColumn = columns.some((column) => column.id === selected?.column)
    ? selected?.column
    : columns[0]?.id;

  useLayoutEffect(() => {
    const head = table.current?.tHead?.rows[0];
    const pinned = Array.from(table.current?.tBodies[0]?.rows ?? []).slice(0, pinRows);
    if (!head) return;
    function measure() {
      if (!head) return;
      const top = [0, head.getBoundingClientRect().height];
      const left = [0];
      for (const row of pinned) top.push((top.at(-1) ?? 0) + row.getBoundingClientRect().height);
      for (const cell of head.cells)
        left.push((left.at(-1) ?? 0) + cell.getBoundingClientRect().width);
      setOffsets({ top, left });
    }
    const observer = new ResizeObserver(measure);
    observer.observe(head);
    for (const cell of head.cells) observer.observe(cell);
    for (const row of pinned) observer.observe(row);
    measure();
    return () => observer.disconnect();
  }, [columns, rows.length, pinRows]);

  function position(row: number, column: number): CSSProperties | undefined {
    const top = row <= pinRows ? offsets.top[row] : undefined;
    const left = column < pinnedColumns ? offsets.left[column] : undefined;
    if (top === undefined && left === undefined) return;
    const layer =
      row === 0 ? (left === undefined ? 4 : 5) : top !== undefined && left !== undefined ? 3 : 2;
    return {
      position: "sticky",
      top,
      left,
      zIndex: `var(--workbook-grid-layer, ${layer})`,
    };
  }

  function activate(cell: HTMLTableCellElement, row: GridRow, column: string) {
    if (locked || !row.canEdit(column)) return;
    anchor.current = cell;
    onEdit(row.id, column);
  }

  function moveFocus(e: KeyboardEvent, rowIndex: number, columnIndex: number, row: GridRow) {
    if (e.target !== e.currentTarget || inlineEdit || e.nativeEvent.isComposing) return;
    const column = columns[columnIndex];
    if (!column) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) activate(e.currentTarget as HTMLTableCellElement, row, column.id);
      return;
    }
    let nextRow = rowIndex;
    let nextColumn = columnIndex;
    switch (e.key) {
      case "ArrowUp":
        nextRow--;
        break;
      case "ArrowDown":
        nextRow++;
        break;
      case "ArrowLeft":
        nextColumn--;
        break;
      case "ArrowRight":
        nextColumn++;
        break;
      case "Home":
        nextColumn = 0;
        break;
      case "End":
        nextColumn = columns.length - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    const body = table.current?.tBodies[0];
    const cell =
      body?.rows[Math.max(0, Math.min(nextRow, rows.length - 1))]?.cells[
        1 + Math.max(0, Math.min(nextColumn, columns.length - 1))
      ];
    cell?.focus();
  }

  return (
    <div
      className="tbl-wrap workbook-grid-scroll"
      style={{
        scrollPaddingBlockStart: offsets.top[pinRows + 1] ?? offsets.top[1],
        scrollPaddingInlineStart: offsets.left[pinnedColumns],
      }}
    >
      {/* The native table layout hosts the WAI-ARIA interactive grid and its managed cell focus. */}
      {/* biome-ignore lint/a11y/useSemanticElements lint/a11y/noNoninteractiveElementToInteractiveRole: native table hosts the composite grid */}
      <table ref={table} role="grid" aria-label={label} className="workbook-grid">
        <thead>
          <tr>
            <th
              scope="col"
              aria-label="Thao tác"
              className="workbook-grid-actions"
              data-pin-edge={pinColumns === 0 || undefined}
              style={position(0, 0)}
            />
            {columns.map((column, index) => (
              <th
                key={column.id}
                data-column={column.id}
                data-pin-edge={index === pinColumns - 1 || undefined}
                scope="col"
                aria-sort={
                  sort === column.id
                    ? direction === "asc"
                      ? "ascending"
                      : "descending"
                    : undefined
                }
                style={position(0, index + 1)}
                onDragOver={(e) => {
                  if (dragged.current) e.preventDefault();
                }}
                onDrop={(e) => {
                  if (!dragged.current) return;
                  e.preventDefault();
                  onMove(dragged.current, column.id);
                  dragged.current = null;
                }}
              >
                <div className="workbook-column-actions">
                  {column.sortable === false ? (
                    <span>{column.label}</span>
                  ) : (
                    <Button
                      variant="link"
                      className="workbook-column-sort"
                      disabled={locked}
                      onClick={() => onSort(column.id)}
                    >
                      {column.label}
                      {sort === column.id && <Icon name={direction === "asc" ? "up" : "down"} />}
                    </Button>
                  )}
                  <IconButton
                    className="workbook-quiet-action workbook-column-grip"
                    icon="grip"
                    draggable={!locked}
                    disabled={locked}
                    label={`Di chuyển cột ${column.label} (Alt + mũi tên)`}
                    onDragStart={(e) => {
                      dragged.current = column.id;
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", column.id);
                    }}
                    onDragEnd={() => {
                      dragged.current = null;
                    }}
                    onKeyDown={(e) => {
                      if (!e.altKey || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
                      e.preventDefault();
                      const target = columns[index + (e.key === "ArrowLeft" ? -1 : 1)];
                      if (target) onMove(column.id, target.id);
                    }}
                  />
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={row.id} data-editing={row.editing || undefined}>
              <td
                className="workbook-grid-actions"
                data-pin-edge={pinColumns === 0 || undefined}
                style={position(rowIndex + 1, 0)}
              >
                {row.action}
              </td>
              {columns.map((column, columnIndex) => {
                const issue = row.cellIssue?.(column.id);
                return (
                  // biome-ignore lint/a11y/useAriaPropsSupportedByRole: td in the ancestor ARIA grid has the implicit gridcell role
                  <td
                    key={column.id}
                    data-column={column.id}
                    data-pin-edge={columnIndex === pinColumns - 1 || undefined}
                    data-cell-error={!!issue || undefined}
                    aria-invalid={!!issue || undefined}
                    title={issue?.message}
                    aria-readonly={!row.canEdit(column.id)}
                    aria-selected={selected?.row === row.id && selected.column === column.id}
                    tabIndex={
                      !inlineEdit && activeRow === row.id && activeColumn === column.id ? 0 : -1
                    }
                    style={position(rowIndex + 1, columnIndex + 1)}
                    onFocus={() => {
                      setSelected({ row: row.id, column: column.id });
                    }}
                    onClick={(e) => {
                      if ((e.target as Element).closest("input,textarea,select,button,label"))
                        return;
                      e.currentTarget.focus();
                    }}
                    onDoubleClick={(e) => {
                      if ((e.target as Element).closest("input,textarea,select,button,label"))
                        return;
                      e.preventDefault();
                      activate(e.currentTarget, row, column.id);
                    }}
                    onKeyDown={(e) => moveFocus(e, rowIndex, columnIndex, row)}
                  >
                    {issue ? (
                      <>
                        {issue.content}
                        <span className="sr-only">{issue.message}</span>
                        {!locked && (
                          <span className="workbook-cell-revert">
                            <WorkbookRimAction
                              icon="undo"
                              label={`Hoàn tác ô ${column.label}`}
                              tooltip="Hoàn tác"
                              onClick={(event) => {
                                event.currentTarget.closest("td")?.focus({ preventScroll: true });
                                issue.onRevert();
                              }}
                            />
                          </span>
                        )}
                      </>
                    ) : (
                      row.cell(column.id)
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {inlineEdit && anchor.current && (
        <WorkbookInlineEditor anchor={anchor.current} edit={inlineEdit} />
      )}
    </div>
  );
}
