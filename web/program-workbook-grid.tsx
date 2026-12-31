import { useEffect, useRef, useState } from "react";
import type { ProgramRow } from "../api/programs/validation";
import { isRef, type SheetColumn, type SheetRef, type SheetValue } from "../api/workbook/columns";
import { programColumns, programPersonLabel } from "../api/workbook/worship-columns";
import { Button, IconButton, Stack } from "./ui/components";
import { useWorkbookDraft, WorkbookDraftField } from "./workbook-draft";
import { type FindChoices, WorkbookField } from "./workbook-fields";
import {
  type WorkbookLayoutState,
  WorkbookSheetGrid,
  workbookTextCell,
} from "./workbook-sheet-grid";
import { useWorkbookEditorFocus, useWorkbookMobile } from "./workbook-viewport";

type Editor = { row: ProgramRow; column?: string; error?: string };
const modes = ["Chưa phân công", "Không áp dụng"] as const;

export function newProgramRow(): ProgramRow {
  return {
    id: crypto.randomUUID(),
    templateKey: null,
    title: "",
    detail: "",
    assignment: { mode: "unassigned" },
  };
}

export function appendProgramRows(
  rows: ProgramRow[],
  entries: { cells: Record<string, SheetValue> }[],
) {
  if (rows.length + entries.length > 50) throw new Error("Mỗi chương trình có tối đa 50 tiết mục.");
  return [
    ...rows,
    ...entries.map(({ cells }) => {
      const row = newProgramRow();
      return setCell(
        setCell(setCell(row, "title", cells.title), "detail", cells.detail),
        "assignment",
        cells.assignment,
      );
    }),
  ];
}

function setCell(row: ProgramRow, column: string, value: SheetValue | undefined): ProgramRow {
  if (column === "title" || column === "detail")
    return { ...row, [column]: typeof value === "string" ? value : "" };
  if (column !== "assignment") return row;
  return {
    ...row,
    assignment:
      isRef(value) && value.id
        ? { mode: "member", memberId: value.id }
        : { mode: value === "Không áp dụng" ? "not_applicable" : "unassigned" },
  };
}

export function ProgramWorkbookGrid({
  rows,
  people,
  layout,
  editable,
  locked,
  onChange,
  find,
  onEditing,
  newRow,
  onCloseNewRow,
}: {
  rows: ProgramRow[];
  people: readonly { id: string; fullName: string }[];
  layout: WorkbookLayoutState;
  editable: boolean;
  locked: boolean;
  onChange: (rows: ProgramRow[]) => void;
  find: FindChoices;
  onEditing: (editing: boolean) => void;
  newRow: ProgramRow | null;
  onCloseNewRow: () => void;
}) {
  const { draft, setDraft: setEdit, draftStore } = useWorkbookDraft<Editor>();
  const edit: Editor | null = draft ?? (newRow ? { row: newRow } : null);
  const [choices, setChoices] = useState<Map<string, string>>(() => new Map());
  const root = useRef<HTMLDivElement>(null);
  const mobile = useWorkbookMobile();
  const rememberEditorFocus = useWorkbookEditorFocus(root, mobile, !!edit, edit?.column);
  useEffect(() => {
    if (!newRow) return;
    const field = Array.from(
      root.current?.querySelectorAll<HTMLElement>('[data-workbook-editor="title"]') ?? [],
    ).find((element) => element.getClientRects().length);
    field?.scrollIntoView({ block: "nearest", inline: "nearest" });
    field?.focus({ preventScroll: true });
  }, [newRow]);
  function begin(row: ProgramRow, column?: string) {
    if (!editable || locked || edit) return;
    setEdit({ row, column });
    onEditing(true);
  }
  function cancel() {
    setEdit(null);
    if (newRow) onCloseNewRow();
    else onEditing(false);
  }
  function save(error?: string): undefined | false {
    const current = draftStore.read() ?? edit;
    if (!current || locked) return;
    if (error || !current.row.title.trim()) {
      setEdit({ ...current, error: error ?? "Nhập tên tiết mục." });
      return false;
    }
    onChange(
      newRow
        ? [...rows, current.row]
        : rows.map((row) => (row.id === current.row.id ? current.row : row)),
    );
    cancel();
  }
  function move(index: number, by: number) {
    const next = [...rows];
    const [row] = next.splice(index, 1);
    if (!row) return;
    next.splice(index + by, 0, row);
    onChange(next);
  }
  function text(row: ProgramRow, col: string) {
    if (col === "title" || col === "detail") return row[col];
    if (col === "assignment")
      return row.assignment.mode === "member"
        ? (choices.get(row.assignment.memberId) ?? programPersonLabel(row, people))
        : programPersonLabel(row, people);
    return String(
      (row.id === newRow?.id ? rows.length : rows.findIndex(({ id }) => id === row.id)) + 1,
    );
  }
  function editor(column: SheetColumn, draft: Editor) {
    const { row } = draft;
    function change(value: SheetValue) {
      if (isRef(value)) setChoices((old) => new Map(old).set(value.id, value.label));
      const update = (old: Editor | null) => {
        const current = old ?? draft;
        return { ...current, error: undefined, row: setCell(current.row, column.id, value) };
      };
      if (column.kind === "text" && !draft.error) draftStore.update(update);
      else setEdit(update);
    }
    if (column.id !== "assignment")
      return (
        <WorkbookDraftField
          store={draftStore}
          select={(current) => text((current ?? draft).row, column.id)}
        >
          {(value) => (
            <WorkbookField
              column={column}
              value={value}
              onChange={change}
              find={find}
              inline={!!draft.column}
              disabled={locked}
            />
          )}
        </WorkbookDraftField>
      );
    const current: SheetRef | null =
      row.assignment.mode === "member"
        ? { id: row.assignment.memberId, label: text(row, "assignment") }
        : null;
    return (
      <Stack space="compact">
        <div className="profile-workbook-row-actions">
          {modes.map((mode) => (
            <Button
              key={mode}
              variant={text(row, "assignment") === mode ? "primary" : undefined}
              disabled={locked}
              onClick={() => change(mode)}
            >
              {mode}
            </Button>
          ))}
        </div>
        <WorkbookField
          column={column}
          value={current}
          onChange={change}
          find={find}
          inline={!!draft.column}
          disabled={locked}
        />
      </Stack>
    );
  }
  const sort = layout.view.sort;
  const listed =
    sort === "position" && layout.view.direction === "asc"
      ? rows
      : [...rows].sort((a, b) => {
          const order =
            sort === "position"
              ? Number(text(a, sort)) - Number(text(b, sort))
              : text(a, sort).localeCompare(text(b, sort), "vi");
          return layout.view.direction === "desc" ? -order : order;
        });
  const column = programColumns.find((col) => col.id === edit?.column);
  return (
    <div ref={root} onFocusCapture={rememberEditorFocus}>
      <Stack space="content">
        <WorkbookSheetGrid
          label="Tiết mục chương trình"
          layout={layout}
          locked={locked || !!edit}
          onEdit={(id, field) => {
            const row = rows.find((item) => item.id === id);
            if (row) begin(row, field);
          }}
          inlineEdit={
            edit && column
              ? {
                  rowId: edit.row.id,
                  columnId: column.id,
                  label: column.label,
                  content: editor(column, edit),
                  error: edit.error,
                  locked,
                  onCancel: cancel,
                  onSave: save,
                }
              : undefined
          }
          rows={(newRow ? [...listed, newRow] : listed).map((row) => {
            const n = rows.indexOf(row);
            const rowEdit = edit?.row.id === row.id && (mobile || !edit.column) ? edit : null;
            return {
              id: row.id,
              title: row.title || "Tiết mục mới",
              editing: !!rowEdit,
              canEdit: (field) => editable && field !== "position",
              cell: (field, mobile) => {
                const col = programColumns.find((c) => c.id === field);
                return rowEdit &&
                  col &&
                  field !== "position" &&
                  (!rowEdit.column || rowEdit.column === field)
                  ? editor(col, rowEdit)
                  : workbookTextCell(text(row, field) || "—", mobile);
              },
              action: (mobile) => {
                if (!editable) return null;
                if (rowEdit)
                  return (
                    <div className="profile-workbook-row-actions">
                      <Button disabled={locked} onClick={cancel}>
                        Hủy
                      </Button>
                      <Button disabled={locked} onClick={() => save()}>
                        Lưu
                      </Button>
                    </div>
                  );
                return (
                  <div className="profile-workbook-row-actions">
                    {mobile && (
                      <IconButton
                        icon="pencil"
                        label={`Sửa ${row.title}`}
                        disabled={locked || !!edit}
                        onClick={() => begin(row)}
                      />
                    )}
                    <Button
                      aria-label={`Đưa tiết mục ${n + 1} lên`}
                      disabled={locked || !!edit || n === 0}
                      onClick={() => move(n, -1)}
                    >
                      ↑
                    </Button>
                    <Button
                      aria-label={`Đưa tiết mục ${n + 1} xuống`}
                      disabled={locked || !!edit || n === rows.length - 1}
                      onClick={() => move(n, 1)}
                    >
                      ↓
                    </Button>
                    <IconButton
                      icon="close"
                      label={`Bỏ tiết mục ${n + 1}`}
                      disabled={locked || !!edit || rows.length <= 1}
                      onClick={() => onChange(rows.filter(({ id }) => id !== row.id))}
                    />
                  </div>
                );
              },
            };
          })}
        />
        {edit?.error && (mobile || !edit.column) && (
          <p className="ui-field-error" role="alert">
            {edit.error}
          </p>
        )}
      </Stack>
    </div>
  );
}
