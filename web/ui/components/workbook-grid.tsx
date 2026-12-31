import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { WorkbookWindowArea } from "../../../api/workbook/window-contract";
import { workbookBufferedArea, workbookRowLayout, workbookSlots } from "../../workbook-row-layout";
import {
  registerWorkbookViewport,
  type WorkbookScroll,
  workbookScroll,
} from "../../workbook-viewport";
import { Icon } from "../icons";
import { Button, IconButton } from "./index";
import { useWorkbookCanvas } from "./workbook-canvas";
import { WorkbookCellText } from "./workbook-cell-text";
import {
  type WorkbookInlineEdit,
  WorkbookInlineEditor,
  WorkbookRimAction,
} from "./workbook-inline-editor";
import { workbookTextLine } from "./workbook-text";
import "./workbook-grid.css";

export interface WorkbookColumn {
  id: string;
  label: string;
  sortable?: boolean;
}
export type WorkbookCellPosition = { row: string; column: string };
interface GridRow {
  id: string;
  action: () => ReactNode;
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
  selection,
  sortPending,
  sortLocked,
  placeholderHeight,
  onViewportChange,
}: {
  label: string;
  columns: WorkbookColumn[];
  rows: (GridRow | undefined)[];
  sort: string;
  direction: "asc" | "desc";
  pinRows: number;
  pinColumns: number;
  locked: boolean;
  onSort: (column: string, area?: WorkbookWindowArea) => void;
  onMove: (from: string, to: string) => void;
  onEdit: (row: string, column: string) => void;
  inlineEdit?: WorkbookInlineEdit;
  selection?: RefObject<WorkbookCellPosition | undefined>;
  sortPending?: boolean;
  sortLocked?: boolean;
  placeholderHeight?: number;
  onViewportChange?: (area: WorkbookWindowArea) => void;
}) {
  const table = useRef<HTMLTableElement>(null);
  const { canvas, enabled: painted } = useWorkbookCanvas(table);
  const scroll = useRef<WorkbookScroll>({ top: 0, at: 0, travel: 0, speed: 0 });
  const [range, setRange] = useState({ first: 0, last: 24 });
  const dragged = useRef<string | null>(null);
  const requestedFocus = useRef<WorkbookCellPosition | null>(null);
  const [anchor, setAnchor] = useState<HTMLTableCellElement>();
  const [selected, setSelected] = useState(() => selection?.current);
  const [offsets, setOffsets] = useState({ head: 0, left: [0] });
  const [sizes, setSizes] = useState(() => ({
    estimate: 49,
    measured: false,
    heights: new Map<string, number>(),
  }));
  const pinnedColumns = pinColumns + 1;
  const rowHeight = placeholderHeight || sizes.estimate;
  const positions = useMemo(() => {
    const byId = new Map<string, number>();
    const editing: number[] = [];
    for (const [index, row] of rows.entries()) {
      if (!row) continue;
      byId.set(row.id, index);
      if (row.editing) editing.push(index);
    }
    return { byId, editing, first: byId.values().next().value as number | undefined };
  }, [rows]);
  const layout = useMemo(
    () => workbookRowLayout(rows, rowHeight, sizes.heights),
    [rows, rowHeight, sizes.heights],
  );
  const editRow = inlineEdit ? (positions.byId.get(inlineEdit.rowId) ?? -1) : -1;
  const activeRow = (selected && positions.byId.get(selected.row)) ?? positions.first ?? -1;
  const activeColumn = columns.some((column) => column.id === selected?.column)
    ? selected?.column
    : columns[0]?.id;

  function cellAt(rowIndex: number, columnIndex: number) {
    return table.current?.tBodies[0]?.querySelector<HTMLTableRowElement>(
      `[data-workbook-index="${rowIndex}"]`,
    )?.cells[columnIndex + 1];
  }

  function readWindow() {
    const container = table.current?.parentElement;
    if (!container) return;
    const motion = scroll.current;
    const top = container.scrollTop;
    const bottom = top + container.clientHeight - offsets.head;
    return workbookBufferedArea(
      layout,
      top,
      bottom,
      motion.travel,
      performance.now() - motion.at < 250 ? motion.speed : 0,
      pinRows,
    );
  }
  const readArea = useRef(readWindow);
  const viewportChanged = useRef(onViewportChange);
  useLayoutEffect(() => {
    readArea.current = readWindow;
    viewportChanged.current = onViewportChange;
  });

  useLayoutEffect(() => {
    const container = table.current?.parentElement;
    if (!container) return;
    const unregister = registerWorkbookViewport(container, () => readArea.current());
    let frame = 0;
    function measure() {
      frame = 0;
      if (!container) return;
      const top = container.scrollTop;
      const first = Math.max(0, Math.floor((layout.indexAt(top) - 4) / 8) * 8);
      const last = Math.min(
        rows.length,
        Math.ceil((layout.indexAt(top + container.clientHeight) + 5) / 8) * 8,
      );
      setRange((old) => (old.first === first && old.last === last ? old : { first, last }));
      const viewport = readArea.current();
      if (viewport) viewportChanged.current?.(viewport);
    }
    function update() {
      if (!frame) frame = requestAnimationFrame(measure);
    }
    container.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(container);
    measure();
    return () => {
      unregister();
      container.removeEventListener("scroll", update);
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [layout, rows.length]);

  useLayoutEffect(() => {
    const head = table.current?.tHead?.rows[0];
    if (!head) return;
    function measure() {
      if (!head) return;
      const height = head.getBoundingClientRect().height;
      const left = [0];
      for (const cell of head.cells)
        left.push((left.at(-1) ?? 0) + cell.getBoundingClientRect().width);
      setOffsets((old) =>
        old.head === height &&
        left.length === old.left.length &&
        left.every((value, i) => value === old.left[i])
          ? old
          : { head: height, left },
      );
    }
    const observer = new ResizeObserver(measure);
    observer.observe(head);
    for (const cell of head.cells) observer.observe(cell);
    measure();
    return () => observer.disconnect();
  }, [columns]);

  useLayoutEffect(() => {
    const body = table.current?.tBodies[0];
    if (!body) return;
    const observer = new ResizeObserver((entries) => {
      const changes = entries.flatMap(({ target, borderBoxSize }) => {
        const element = target as HTMLTableRowElement;
        const row = rows[Number(element.dataset.workbookIndex)];
        if (!row) return [];
        const height = borderBoxSize[0]?.blockSize ?? element.getBoundingClientRect().height;
        return height > 0 ? [{ id: row.id, height, editing: row.editing }] : [];
      });
      if (!changes.length) return;
      setSizes((old) => {
        const regular = old.measured ? undefined : changes.find((row) => !row.editing);
        const estimate = regular?.height ?? old.estimate;
        const expected = placeholderHeight || estimate;
        const heights = new Map(old.heights);
        let changed = Boolean(regular);
        for (const { id, height } of changes) {
          const measured = Math.abs(expected - height) > 0.5 ? height : undefined;
          if (heights.get(id) === measured) continue;
          if (measured === undefined) heights.delete(id);
          else heights.set(id, measured);
          changed = true;
        }
        return changed ? { estimate, heights, measured: old.measured || !!regular } : old;
      });
    });
    for (const element of body.querySelectorAll("tr[data-workbook-index]"))
      observer.observe(element);
    return () => observer.disconnect();
  }, [rows, range, activeRow, editRow, placeholderHeight, pinRows]);

  const previousLayout = useRef({ rows, layout });
  useLayoutEffect(() => {
    const previous = previousLayout.current;
    previousLayout.current = { rows, layout };
    const scroller = table.current?.parentElement;
    if (!scroller || rows !== previous.rows || layout === previous.layout) return;
    const index = previous.layout.indexAt(scroller.scrollTop);
    scroller.scrollTop += layout.offset(index) - previous.layout.offset(index);
  }, [rows, layout]);

  useLayoutEffect(() => {
    const columnIndex = columns.findIndex((column) => column.id === inlineEdit?.columnId);
    const cell = columnIndex >= 0 ? cellAt(editRow, columnIndex) : undefined;
    setAnchor(cell);
    if (cell && inlineEdit && !table.current?.parentElement?.contains(document.activeElement)) {
      cell.scrollIntoView({ block: "nearest", inline: "nearest" });
      select(inlineEdit.rowId, inlineEdit.columnId);
    }
  }, [columns, editRow, inlineEdit?.rowId, inlineEdit?.columnId, selection]);

  useLayoutEffect(() => {
    const target = requestedFocus.current;
    if (!target || selected !== target) return;
    requestedFocus.current = null;
    const row = positions.byId.get(target.row);
    if (row !== undefined)
      cellAt(
        row,
        columns.findIndex((column) => column.id === target.column),
      )?.focus();
  }, [columns, positions, selected]);

  function select(row: string, column: string) {
    const next = { row, column };
    if (selection) selection.current = next;
    setSelected((old) => (old?.row === row && old.column === column ? old : next));
  }

  function position(row: number, column: number): CSSProperties | undefined {
    const top = row === 0 ? 0 : row <= pinRows ? offsets.head + layout.offset(row - 1) : undefined;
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

  function activate(row: GridRow, column: string) {
    if (locked || !row.canEdit(column)) return;
    onEdit(row.id, column);
  }

  function moveFocus(e: KeyboardEvent, rowIndex: number, columnIndex: number, row: GridRow) {
    if (e.target !== e.currentTarget || inlineEdit || e.nativeEvent.isComposing) return;
    const column = columns[columnIndex];
    if (!column) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (!e.repeat) activate(row, column.id);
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
    const targetRow = Math.max(0, Math.min(nextRow, rows.length - 1));
    const targetColumn = Math.max(0, Math.min(nextColumn, columns.length - 1));
    const target = cellAt(targetRow, targetColumn);
    if (target) {
      target.focus();
      return;
    }
    const targetRecord = rows[targetRow];
    const columnId = columns[targetColumn]?.id;
    if (targetRecord && columnId) {
      // The selected row is mounted even when it falls outside the visible window.
      requestedFocus.current = { row: targetRecord.id, column: columnId };
      setSelected(requestedFocus.current);
    }
  }

  return (
    <div
      className="tbl-wrap workbook-grid-scroll"
      data-workbook-sorting={sortPending || undefined}
      onScroll={(event) => {
        scroll.current = workbookScroll(
          scroll.current,
          event.currentTarget.scrollTop,
          performance.now(),
        );
      }}
      style={{
        scrollPaddingBlockStart: offsets.head + layout.offset(pinRows),
        scrollPaddingInlineStart: offsets.left[pinnedColumns],
        overflowAnchor: "none",
      }}
    >
      {/* The native table layout hosts the WAI-ARIA interactive grid and its managed cell focus. */}
      <div className="workbook-canvas-origin" aria-hidden="true" hidden={!painted}>
        <canvas ref={canvas} />
      </div>
      <table
        ref={table}
        {...{ role: "grid" }}
        aria-label={label}
        aria-busy={sortPending || undefined}
        aria-rowcount={rows.length + 1}
        aria-colcount={columns.length + 1}
        data-workbook-pinned-rows={pinRows}
        data-workbook-pinned-columns={pinnedColumns}
        data-workbook-renderer={painted ? "canvas" : "html"}
        className="workbook-grid"
      >
        <thead>
          <tr>
            <th
              scope="col"
              aria-label="Thao tác"
              className="workbook-grid-actions"
              data-pin-edge={pinColumns === 0 || undefined}
              style={position(0, 0)}
            >
              {sortPending && <output className="workbook-sort-status">Đang sắp xếp…</output>}
            </th>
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
                      disabled={sortLocked ?? locked}
                      onClick={() => onSort(column.id, readWindow())}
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
          {Array.from(
            workbookSlots(rows.length, range.first, range.last, pinRows, [
              activeRow,
              editRow,
              ...positions.editing,
            ]),
            (slot) => {
              const rowIndex = "index" in slot ? slot.index : slot.first;
              const row = "index" in slot ? rows[rowIndex] : undefined;
              if (!row) {
                const last = "last" in slot ? slot.last : rowIndex + 1;
                return (
                  // biome-ignore lint/a11y/noAriaHiddenOnFocusable: this layout-only row has no focusable cells or controls.
                  <tr
                    key={`space-${rowIndex}`}
                    aria-hidden="true"
                    className="workbook-grid-spacer"
                    data-workbook-placeholder={"index" in slot ? "loading" : "offscreen"}
                  >
                    <td
                      colSpan={columns.length + 1}
                      style={{ blockSize: layout.offset(last) - layout.offset(rowIndex) }}
                    />
                  </tr>
                );
              }
              return (
                <tr
                  key={row.id}
                  aria-rowindex={rowIndex + 2}
                  data-workbook-index={rowIndex}
                  data-editing={row.editing || undefined}
                >
                  <td
                    className="workbook-grid-actions"
                    data-pin-edge={pinColumns === 0 || undefined}
                    style={position(rowIndex + 1, 0)}
                  >
                    {row.action()}
                  </td>
                  {columns.map((column, columnIndex) => {
                    const issue = row.cellIssue?.(column.id);
                    const value = issue?.content ?? row.cell(column.id);
                    const text = typeof value === "string" ? workbookTextLine(value) : undefined;
                    const display =
                      text === undefined ? (
                        value
                      ) : painted ? (
                        <span className="workbook-canvas-text">{text}</span>
                      ) : (
                        <WorkbookCellText value={text} />
                      );
                    return (
                      // biome-ignore lint/a11y/useAriaPropsSupportedByRole: td in the ancestor ARIA grid has the implicit gridcell role
                      <td
                        key={column.id}
                        data-column={column.id}
                        data-workbook-text={painted ? text : undefined}
                        data-pin-edge={columnIndex === pinColumns - 1 || undefined}
                        data-cell-error={!!issue || undefined}
                        aria-invalid={!!issue || undefined}
                        title={issue?.message}
                        aria-readonly={!row.canEdit(column.id)}
                        aria-selected={selected?.row === row.id && selected.column === column.id}
                        tabIndex={
                          !inlineEdit && activeRow === rowIndex && activeColumn === column.id
                            ? 0
                            : -1
                        }
                        style={position(rowIndex + 1, columnIndex + 1)}
                        onFocus={() => select(row.id, column.id)}
                        onCopy={(event) => {
                          if (text === undefined || document.getSelection()?.toString()) return;
                          if (event.target !== event.currentTarget) return;
                          event.clipboardData.setData("text/plain", text);
                          event.preventDefault();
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
                          activate(row, column.id);
                        }}
                        onKeyDown={(e) => moveFocus(e, rowIndex, columnIndex, row)}
                      >
                        {issue ? (
                          <>
                            {display}
                            <span className="sr-only">{issue.message}</span>
                            {!locked && (
                              <span className="workbook-cell-revert">
                                <WorkbookRimAction
                                  icon="undo"
                                  label={`Hoàn tác ô ${column.label}`}
                                  tooltip="Hoàn tác"
                                  onClick={(event) => {
                                    event.currentTarget
                                      .closest("td")
                                      ?.focus({ preventScroll: true });
                                    issue.onRevert();
                                  }}
                                />
                              </span>
                            )}
                          </>
                        ) : (
                          display
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            },
          )}
        </tbody>
      </table>
      {inlineEdit && anchor && <WorkbookInlineEditor anchor={anchor} edit={inlineEdit} />}
    </div>
  );
}
