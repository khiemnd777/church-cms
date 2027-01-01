import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { ChurchEntitlementView } from "../api/entitlements/contracts";
import { workbookFeatures } from "../api/entitlements/feature-bindings";
import {
  careTables,
  isRef,
  type SheetCells,
  type SheetColumn,
  type SheetPage,
  type SheetRef,
  type SheetRow,
  type SheetValue,
  type WorkbookTable,
  workbookColumns,
  workbookLabels,
  workbookPermission,
} from "../api/workbook/columns";
import type { WorkbookWindowArea } from "../api/workbook/window-contract";
import { ApiError } from "./api";
import { canUseFeature } from "./entitlement-access";
import {
  authErrorCodes,
  type TenantIntent,
  type TenantRealm,
  tenantRequest,
  useTenantMutation,
} from "./tenant-mutation";
import {
  Button,
  Card,
  EmptyState,
  Feedback,
  Field,
  IconButton,
  Loading,
  Modal,
  PaginationControl,
  Select,
  Stack,
  Tabs,
  TextArea,
  useActionFeedback,
} from "./ui/components";
import { WorkbookCellText } from "./ui/components/workbook-cell-text";
import { type WorkbookCellPosition, WorkbookGrid } from "./ui/components/workbook-grid";
import { WorkbookRecordWindow } from "./ui/components/workbook-record-window";
import {
  type WorkbookCellIssues,
  workbookCellError,
  workbookCellKey,
} from "./workbook-cell-issues";
import { useWorkbookDraft, WorkbookDraftField } from "./workbook-draft";
import { WorkbookField, WorkbookValue, workbookGridValue } from "./workbook-fields";
import { WorkbookHeader } from "./workbook-header";
import { isConfirmedWorkbookCell, useWorkbookRowConfirmation } from "./workbook-row-confirmation";
import {
  readWorkbookSort,
  useWorkbookSort,
  type WorkbookOrder,
  workbookSortAccessLost,
  workbookSortQuery,
} from "./workbook-sort";
import { WorkbookTransfer } from "./workbook-transfer";
import { useWorkbookEditorFocus, useWorkbookMobile, workbookWindowArea } from "./workbook-viewport";

const defaults: Partial<Record<WorkbookTable, SheetCells>> = {
  cases: { priority: "normal", state: "open" },
  needs: { state: "open" },
  rites: { kind: "baptism", state: "draft" },
  marriage: { state: "draft" },
  funeral: { state: "draft" },
};

export interface OperationalView {
  sort: string;
  direction: "asc" | "desc";
  columns: SheetColumn[];
  pins: { rows: number; columns: number };
}

type Filter = { id?: string; q?: string; label: string };
interface Draft {
  row?: SheetRow;
  field?: string;
  cells: SheetCells;
}
function cellValueKey(value: SheetValue | undefined): string {
  function referenceKey(ref: SheetRef) {
    return ref.id ? [ref.id, ref.kind ?? null] : [null, ref.label, ref.birthDate ?? null];
  }

  if (isRef(value)) return JSON.stringify(referenceKey(value));
  if (Array.isArray(value))
    return JSON.stringify(
      value.map((item) =>
        isRef(item)
          ? referenceKey(item)
          : [item.date ?? null, item.state ?? null, item.note ?? null],
      ),
    );
  return JSON.stringify(value ?? null);
}
type Decision = "create_case" | "link_case" | "dismiss";

export function OperationalWorkbook({
  table,
  realm,
  churchId,
  base,
  capabilities,
  entitlement,
  principalKey,
  filter,
  setFilter,
  onPickTable,
  pending,
  onPending,
  onAuthError,
  onBack,
  onOpenFamily,
  search,
  workspace,
  searchResults,
  footer,
  tabsId,
  activeTab,
  view,
  onView,
  cellIssues,
}: {
  table: WorkbookTable;
  realm: TenantRealm;
  churchId: string;
  base: string;
  capabilities: string[];
  entitlement?: ChurchEntitlementView;
  principalKey: string;
  filter: Filter | null;
  setFilter: (filter: Filter | null) => void;
  onPickTable: (table: WorkbookTable) => void;
  pending: TenantIntent | null;
  onPending: (intent: TenantIntent | null) => void;
  onAuthError: (error: unknown) => void;
  onBack?: () => void;
  onOpenFamily?: (id?: string) => void;
  search: (disabled: boolean) => ReactNode;
  workspace?: (locked: boolean) => ReactNode;
  searchResults: ReactNode;
  footer: (locked: boolean) => ReactNode;
  tabsId: string;
  activeTab: string;
  view?: OperationalView;
  onView: (value: OperationalView) => void;
  cellIssues: WorkbookCellIssues<SheetValue>;
}) {
  const path = `${base}/workbook/${table}`;
  const family = table === "families";
  const label = careTables.includes(table) ? "Chăm sóc" : workbookLabels[table];
  const publish = useActionFeedback();
  const [page, setPage] = useState<SheetPage | null>(null);
  const [loadError, setLoadError] = useState("");
  const [version, setVersion] = useState(0);
  const [more, setMore] = useState(false);
  const { sort, direction, columns, pins }: OperationalView = view ?? {
    sort: workbookColumns[table][0]?.id ?? "",
    direction: "asc",
    columns: workbookColumns[table],
    pins: { rows: 0, columns: 0 },
  };
  const { draft, setDraft, draftStore } = useWorkbookDraft<Draft>();
  const inlineRow = draft?.row;
  const inlineField = draft?.field;
  const issueKey =
    inlineRow && inlineField ? workbookCellKey(path, inlineRow.id, inlineField) : null;
  const issue = issueKey ? cellIssues.issues[issueKey] : undefined;
  const [evaluating, setEvaluating] = useState(false);
  const [settings, setSettings] = useState(false);
  const [transfer, setTransfer] = useState<"import" | "export" | null>(null);
  const [decision, setDecision] = useState<{
    row: SheetRow;
    action: Decision;
    description: string;
    visitCase: SheetRef | null;
  } | null>(null);
  const [existingBaptism, setExistingBaptism] = useState("");
  const root = useRef<HTMLElement>(null);
  const selection = useRef<WorkbookCellPosition>(undefined);
  const mobile = useWorkbookMobile();
  const rememberEditorFocus = useWorkbookEditorFocus(root, mobile, !!draft, inlineField);
  const authError = useRef(onAuthError);
  useEffect(() => {
    authError.current = onAuthError;
  }, [onAuthError]);
  const paging = useRef<AbortController>(null);
  const focus = useRef("");
  const canRead = capabilities.includes(`${workbookPermission(table)}:read`);
  const canWrite = capabilities.includes(`${workbookPermission(table)}:manage`);
  const canManageSuggestions = canWrite && capabilities.includes("visitation:manage");
  const canImport = canWrite && table !== "suggestions" && capabilities.includes("data:import");
  const canExport = canRead && capabilities.includes("data:export");
  const query = new URLSearchParams({
    sort,
    direction,
    ...(filter?.id ? { id: filter.id } : {}),
    ...(filter?.q ? { q: filter.q } : {}),
  }).toString();
  const rows = page?.items ?? [];
  const confirmation = useWorkbookRowConfirmation<SheetRow, SheetPage>(
    JSON.stringify([realm, path, principalKey, canRead, canWrite, query, version, !!searchResults]),
    setPage,
  );
  const sorting = useWorkbookSort<SheetPage>(
    JSON.stringify([
      realm,
      path,
      principalKey,
      canRead,
      canWrite,
      filter,
      version,
      !!searchResults,
    ]),
  );

  function errorText(error: unknown) {
    if (error instanceof ApiError && authErrorCodes.includes(error.code)) onAuthError(error);
    return error instanceof Error ? error.message : "Không thể tải bảng.";
  }
  const refresh = () => setVersion((n) => n + 1);
  function reloadRows(error?: unknown) {
    if (error instanceof ApiError && authErrorCodes.includes(error.code)) onAuthError(error);
    setPage(null);
    refresh();
  }
  function stopPaging() {
    paging.current?.abort();
    paging.current = null;
    setMore(false);
  }
  const mutation = useTenantMutation({
    realm,
    churchId,
    principalKey,
    canWrite,
    pending,
    onPending,
    onAuthError,
    prefix: path,
    operationPath: `${path}/operations`,
    onError: (error) => {
      if (error.code === "RITE_BAPTISM_EXISTS") setExistingBaptism(error.resourceId ?? "");
    },
    onRejected: (error) => {
      return !!inlineField && rejectCell(workbookCellError(error, `cells.${inlineField}`));
    },
    onAccessLoss: (error) => {
      if (error.code === "FORBIDDEN") {
        setDraft(null);
        setDecision(null);
        refresh();
      }
    },
    onSuccess: (result, operation) => {
      if (!confirmation.isCurrent()) return;
      if (issueKey) cellIssues.clear(issueKey);
      setDecision(null);
      setDraft(null);
      const field = inlineField;
      const receipt = (result as { family?: { id: string; version: number } })?.family;
      if (
        family &&
        inlineRow &&
        (field === "address" || field === "notes") &&
        !filter &&
        !searchResults &&
        sort !== field &&
        page?.items.some((row) => row.id === inlineRow.id && row.version === inlineRow.version) &&
        isConfirmedWorkbookCell(operation, path, inlineRow, receipt)
      ) {
        confirmation.confirm(
          inlineRow,
          async (signal) => {
            const query = new URLSearchParams({ id: inlineRow.id, limit: "1" });
            const { data } = await tenantRequest<SheetPage>(realm, `${path}?${query}`, { signal });
            const row = data.items[0];
            const value = row?.cells[field];
            return typeof value === "string" || value === null ? row : undefined;
          },
          (loaded, confirmed) => ({
            ...loaded,
            cells: { ...loaded.cells, [field]: confirmed.cells[field] ?? null },
            version: confirmed.version,
          }),
          reloadRows,
        );
      } else reloadRows();
    },
  });
  const locked = !!pending || mutation.busy || cellIssues.restoring || confirmation.waiting;
  const sortLocked = evaluating || locked || !!draft || !!decision || !!transfer;
  const navigationLocked = sortLocked || sorting.pending;
  const pendingHere =
    pending?.churchId === churchId && pending.path.startsWith(path) ? pending : null;
  const draftId = draft?.row?.id ?? (draft ? "new" : null);

  // A different sort, search result or refresh invalidates previous pages.
  useEffect(() => {
    if (!canRead || !principalKey) return;
    if (sorting.consume({ sort, direction })) return;
    const controller = new AbortController();
    paging.current?.abort();
    paging.current = null;
    setMore(false);
    setLoadError("");
    setPage(null);
    void tenantRequest<SheetPage>(realm, `${path}?${query}`, { signal: controller.signal })
      .then((r) => {
        if (!controller.signal.aborted) setPage(r.data);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && authErrorCodes.includes(error.code))
          authError.current(error);
        setLoadError(error instanceof Error ? error.message : "Không thể tải bảng.");
      });
    return () => {
      controller.abort();
      paging.current?.abort();
    };
  }, [canRead, principalKey, realm, path, query, version]);

  useEffect(() => {
    if (!draftId || !focus.current) return;
    const editor = [
      ...(root.current?.querySelectorAll<HTMLElement>(
        `[data-workbook-editor="${focus.current}"]`,
      ) ?? []),
    ].find((element) => element.getClientRects().length);
    editor?.scrollIntoView({ block: "nearest", inline: "nearest" });
    editor?.focus();
    focus.current = "";
  }, [draftId]);

  const targetId = decision && isRef(decision.row.cells.target) ? decision.row.cells.target.id : "";
  const find = useCallback(
    async (field: string, q: string, signal: AbortSignal) =>
      (
        await tenantRequest<{ items: SheetRef[] }>(
          realm,
          `${path}/options?${new URLSearchParams({ field, q, ...(targetId ? { target: targetId } : {}) })}`,
          { signal },
        )
      ).data.items,
    [realm, path, targetId],
  );

  async function loadMore() {
    if (navigationLocked || !page?.nextCursor || paging.current) return;
    const controller = new AbortController();
    paging.current = controller;
    setMore(true);
    try {
      const params = new URLSearchParams(query);
      params.set("cursor", page.nextCursor);
      const result = await tenantRequest<SheetPage>(realm, `${path}?${params}`, {
        signal: controller.signal,
      });
      if (!controller.signal.aborted)
        setPage(
          (old) =>
            old && {
              ...result.data,
              items: [
                ...old.items,
                ...result.data.items.filter((r) => !old.items.some((row) => row.id === r.id)),
              ],
            },
        );
    } catch (e) {
      if (!controller.signal.aborted) setLoadError(errorText(e));
    } finally {
      if (paging.current === controller) {
        paging.current = null;
        setMore(false);
      }
    }
  }

  function clear() {
    mutation.setError("");
    setExistingBaptism("");
  }
  function begin(row?: SheetRow, focusId?: string, inline = false) {
    if (!canWrite || navigationLocked) return;
    clear();
    focus.current = inline
      ? ""
      : (focusId ??
        columns.find((c) => c.locked !== "always" && (!row || c.locked !== "existing"))?.id ??
        "");
    const next: Draft = {
      row,
      field: inline ? focusId : undefined,
      cells: { ...(row?.cells ?? defaults[table] ?? {}) },
    };
    if (row && next.field) {
      const failed = cellIssues.issues[workbookCellKey(path, row.id, next.field)];
      if (failed) {
        if (cellValueKey(row.cells[next.field]) !== failed.original)
          next.row = { ...row, version: failed.version };
        next.cells[next.field] = failed.value;
      }
    }
    setDraft(next);
  }
  function cancel() {
    if (locked) return;
    setDraft(null);
    clear();
  }
  function rejectCell(message: string) {
    const draft = draftStore.read();
    if (!draft || !inlineRow || !inlineField || !issueKey) return false;
    cellIssues.record(issueKey, {
      value: draft.cells[inlineField] ?? null,
      original: issue?.original ?? cellValueKey(inlineRow.cells[inlineField]),
      version: inlineRow.version,
      message,
    });
    setDraft(null);
    return true;
  }
  function revertCell(row: SheetRow, column: string) {
    if (!canWrite || locked) return;
    const key = workbookCellKey(path, row.id, column);
    void cellIssues.restore(
      key,
      async () => {
        const { data } = await tenantRequest<SheetPage>(realm, `${path}?id=${row.id}`);
        const latest = data.items.find((item) => item.id === row.id);
        setPage(
          (old) =>
            old && {
              ...old,
              items: latest
                ? old.items.map((item) => (item.id === row.id ? latest : item))
                : old.items.filter((item) => item.id !== row.id),
            },
        );
        if (issueKey === key) cancel();
      },
      errorText,
    );
  }
  function save() {
    const draft = draftStore.read();
    if (!draft || locked) return;
    const { row, cells, field } = draft;
    if (row && field && cellValueKey(row.cells[field]) === cellValueKey(cells[field])) {
      if (issueKey) cellIssues.clear(issueKey);
      cancel();
      return;
    }
    const writePath = row ? `${path}/${row.id}` : path;
    const payload = family
      ? field
        ? { [field]: cells[field] ?? null }
        : Object.fromEntries(Object.entries(cells).filter(([id]) => id !== "members"))
      : cells;
    stopPaging();
    void mutation.execute({
      realm,
      churchId,
      principalKey,
      path: writePath,
      method: row ? "PATCH" : "POST",
      body: { cells: payload },
      key: crypto.randomUUID(),
      createdAt: Date.now(),
      ...(row ? { version: row.version } : {}),
    });
  }
  // A duplicate linked baptism reports the existing row through the standard resource pointer.
  const openExistingBaptism = (id: string) => {
    setDraft(null);
    clear();
    setFilter({ id, label: "Báp-têm đã ghi nhận" });
  };
  function act(row: SheetRow, action: Decision) {
    if (!canManageSuggestions || locked) return;
    clear();
    setDecision({ row, action, description: "", visitCase: null });
  }
  function applyDecision() {
    if (!decision || locked) return;
    mutation.send(
      `${path}/${decision.row.id}`,
      "PATCH",
      {
        action: decision.action,
        description: decision.description || null,
        visitCase: decision.visitCase,
      },
      decision.row.version,
    );
  }
  async function evaluateSuggestions() {
    if (navigationLocked) return;
    clear();
    setEvaluating(true);
    try {
      let cursor: string | null = null;
      do {
        const reply: { data: { nextCursor: string | null } } = await tenantRequest(
          realm,
          `${base}/care/suggestions/evaluate`,
          {
            method: "POST",
            body: { cursor, limit: 25 },
            headers: { "Idempotency-Key": crypto.randomUUID() },
          },
        );
        cursor = reply.data.nextCursor;
      } while (cursor);
      publish("success", "Đã cập nhật gợi ý.");
    } catch (e) {
      mutation.fail(e, {});
    } finally {
      refresh();
      setEvaluating(false);
    }
  }
  function applySort(order: WorkbookOrder, area?: WorkbookWindowArea) {
    if (sortLocked || !canRead) return;
    if (!page?.items.length) {
      onView({ columns, pins, ...order });
      return;
    }
    stopPaging();
    setLoadError("");
    const viewport = area ?? workbookWindowArea(root.current);
    sorting.start(
      order,
      (signal, report) =>
        readWorkbookSort<SheetPage>(
          realm,
          `${path}?${workbookSortQuery(query, order)}`,
          page.items.length,
          viewport,
          report,
          { signal },
        ),
      (updated, next) => {
        setPage(updated);
        onView({ columns, pins, ...next });
      },
      (error) => {
        if (workbookSortAccessLost(error)) setPage(null);
        setLoadError(errorText(error));
      },
    );
  }
  function move(from: string, to: string) {
    const source = columns.findIndex((column) => column.id === from);
    const target = columns.findIndex((column) => column.id === to);
    if (source < 0 || target < 0 || source === target) return;
    const next = [...columns];
    const item = next.splice(source, 1)[0];
    if (item) {
      next.splice(target, 0, item);
      onView({ columns: next, pins, sort, direction });
    }
  }
  function canEdit(
    column: SheetColumn,
    row?: SheetRow,
    cells = row?.cells ?? defaults[table] ?? {},
  ) {
    return (
      canWrite &&
      !row?.readOnly &&
      table !== "suggestions" &&
      column.locked !== "always" &&
      (!row || column.locked !== "existing") &&
      (column.id !== "person" || !row?.keepsBaptismSubject) &&
      (!column.rites || column.rites.includes(String(cells.kind)))
    );
  }
  function editor(column: SheetColumn, current: Draft) {
    return (
      <div className="profile-workbook-cell">
        <WorkbookDraftField
          store={draftStore}
          select={(latest) => (latest ?? current).cells[column.id]}
        >
          {(value) => (
            <WorkbookField
              column={column}
              value={value}
              find={find}
              disabled={locked}
              invalid={current.field === column.id && !!issue}
              inline={current.field === column.id}
              onChange={(next) => {
                const change = (old: Draft | null) =>
                  old && { ...old, cells: { ...old.cells, [column.id]: next } };
                if (column.kind === "text" || column.kind === "announcements")
                  draftStore.update(change);
                else setDraft(change);
              }}
            />
          )}
        </WorkbookDraftField>
      </div>
    );
  }
  const cellColumn = columns.find((column) => column.id === draft?.field);
  function renderCell(
    column: SheetColumn,
    row: SheetRow | undefined,
    id: string,
    compact: "grid" | "record",
  ) {
    const active = id === draftId && (compact === "record" || !draft?.field) ? draft : null;
    if (
      active &&
      (!active.field || active.field === column.id) &&
      canEdit(column, row, active.cells)
    )
      return editor(column, active);
    const value = (active?.cells ?? row?.cells)?.[column.id];
    return compact === "grid" ? (
      workbookGridValue(column, value)
    ) : (
      <WorkbookValue column={column} value={value} compact="record" />
    );
  }
  function action(row: SheetRow | undefined, id: string, mobile = false) {
    if (draftId === id && (!draft?.field || mobile))
      return (
        <div className="profile-workbook-row-actions">
          <IconButton icon="check" label="Lưu dòng" disabled={locked} onClick={save} />
          <IconButton icon="close" label="Hủy sửa" disabled={locked} onClick={cancel} />
        </div>
      );
    if (table === "suggestions" && row && canManageSuggestions && row.cells.state === "pending")
      return (
        <div className="profile-workbook-actions">
          {row.availability === "eligible" && (
            <>
              <Button disabled={navigationLocked} onClick={() => act(row, "create_case")}>
                Tạo ca
              </Button>
              <Button disabled={navigationLocked} onClick={() => act(row, "link_case")}>
                Gắn với ca đã có
              </Button>
            </>
          )}
          <Button disabled={navigationLocked} onClick={() => act(row, "dismiss")}>
            Bỏ qua
          </Button>
        </div>
      );
    if (family && row)
      return (
        <div className="profile-workbook-row-actions">
          {canWrite && !row.readOnly && (
            <IconButton
              icon="pencil"
              label={`Sửa dòng ${row.label}`}
              disabled={navigationLocked}
              onClick={() => begin(row)}
            />
          )}
          {onOpenFamily && (
            <IconButton
              icon="file"
              label={`Mở gia đình ${row.label}`}
              disabled={navigationLocked}
              onClick={() => onOpenFamily(row.id)}
            />
          )}
        </div>
      );
    return row && table !== "suggestions" && canWrite ? (
      <IconButton
        icon="pencil"
        label={`Sửa dòng ${row.label}`}
        disabled={navigationLocked}
        onClick={() => begin(row)}
      />
    ) : (
      "—"
    );
  }

  const displayed = draft && !draft.row ? [...rows, undefined] : rows;
  const care = careTables.includes(table);
  return (
    <main
      className="profile-workbook workbook-operational"
      aria-labelledby="profile-workbook-heading"
      ref={root}
      onFocusCapture={rememberEditorFocus}
    >
      <WorkbookHeader
        workspace={workspace}
        title={label}
        backLabel={family ? "Về danh sách gia đình" : "Về danh sách thuộc viên"}
        onBack={family ? onOpenFamily && (() => onOpenFamily()) : onBack}
        locked={navigationLocked}
        search={search(navigationLocked)}
        actions={{
          add:
            canWrite && table !== "suggestions"
              ? { run: () => begin(), disabled: navigationLocked || !page }
              : undefined,
          importFile: canImport
            ? { run: () => setTransfer("import"), disabled: navigationLocked }
            : undefined,
          exportFile: canExport
            ? { run: () => setTransfer("export"), disabled: navigationLocked }
            : undefined,
          settings: { run: () => setSettings(true), disabled: navigationLocked },
        }}
      />
      <Stack
        className="profile-workbook-body"
        role="tabpanel"
        id={`${tabsId}-panel-${activeTab}`}
        aria-labelledby={`${tabsId}-tab-${activeTab}`}
      >
        {!draft && searchResults}
        {care && (
          <Tabs
            id="workbook-care"
            items={careTables
              .filter(
                (item) =>
                  capabilities.includes(`${workbookPermission(item)}:read`) &&
                  canUseFeature(entitlement, workbookFeatures[item]),
              )
              .map((item) => ({
                id: item,
                label: workbookLabels[item],
                disabled: navigationLocked,
              }))}
            value={table}
            onChange={(id) => onPickTable(id as WorkbookTable)}
          />
        )}
        <Stack
          space="content"
          {...(care
            ? {
                role: "tabpanel",
                id: `workbook-care-panel-${table}`,
                "aria-labelledby": `workbook-care-tab-${table}`,
              }
            : {})}
        >
          {table === "suggestions" && canWrite && (
            <Button disabled={navigationLocked} onClick={() => void evaluateSuggestions()}>
              {evaluating ? "Đang cập nhật…" : "Cập nhật gợi ý"}
            </Button>
          )}
          {filter && (
            <div className="profile-workbook-actions">
              <span>{filter.label}</span>
              <IconButton
                icon="close"
                label="Bỏ lọc bảng"
                disabled={navigationLocked}
                onClick={() => setFilter(null)}
              />
            </div>
          )}
          {(loadError || mutation.inlineError) && (
            <Feedback tone="error">{loadError || mutation.inlineError}</Feedback>
          )}
          {existingBaptism && (
            <Button onClick={() => openExistingBaptism(existingBaptism)}>
              Mở dòng Báp-têm đã ghi nhận
            </Button>
          )}
          {pendingHere && (
            <Button
              disabled={mutation.busy}
              onClick={() => void mutation.execute(pendingHere, true)}
            >
              Kiểm tra kết quả
            </Button>
          )}
          {!page && !loadError && canRead && <Loading />}
          {page && !rows.length && !draft && (
            <EmptyState message={filter ? "Không tìm thấy dòng phù hợp." : "Chưa có dòng nào."} />
          )}
          {canRead && page && (
            <>
              {!mobile ? (
                <div className="profile-workbook-desktop">
                  <WorkbookGrid
                    label={workbookLabels[table]}
                    columns={columns}
                    selection={selection}
                    rows={(sorting.preview?.rows ?? displayed).map((row) => {
                      if (!row && sorting.preview) return undefined;
                      const id = row?.id ?? "new";
                      return {
                        id,
                        action: () => action(row, id),
                        editing: draftId === id && !draft?.field,
                        cell: (field) => {
                          const column = columns.find((c) => c.id === field);
                          return column ? renderCell(column, row, id, "grid") : null;
                        },
                        canEdit: (field) =>
                          columns.some((c) => c.id === field && canEdit(c, row)) &&
                          !navigationLocked,
                        cellIssue: (field) => {
                          if (!row || (draftId === id && !draft?.field) || !canWrite) return;
                          const failed = cellIssues.issues[workbookCellKey(path, id, field)];
                          const column = columns.find((item) => item.id === field);
                          if (failed && column)
                            return {
                              content: workbookGridValue(column, failed.value),
                              message: failed.message,
                              onRevert: () => revertCell(row, field),
                            };
                        },
                      };
                    })}
                    sort={sorting.order?.sort ?? sort}
                    direction={sorting.order?.direction ?? direction}
                    pinRows={pins.rows}
                    pinColumns={pins.columns}
                    locked={navigationLocked}
                    sortPending={sorting.pending}
                    sortLocked={sortLocked}
                    placeholderHeight={sorting.rowHeight}
                    onViewportChange={sorting.showViewport}
                    onSort={(column, area) =>
                      applySort(sorting.next({ sort, direction }, column), area)
                    }
                    onMove={move}
                    onEdit={(id, field) => {
                      const row = rows.find((row) => row.id === id);
                      const column = columns.find((item) => item.id === field);
                      if (row && column && canEdit(column, row)) begin(row, field, true);
                    }}
                    inlineEdit={
                      inlineRow && cellColumn && draft
                        ? {
                            rowId: inlineRow.id,
                            columnId: cellColumn.id,
                            label: cellColumn.label,
                            content: editor(cellColumn, draft),
                            locked,
                            error: mutation.error || issue?.message,
                            onRevert: issue && (() => revertCell(inlineRow, cellColumn.id)),
                            onCancel: cancel,
                            onSave: (error) => {
                              if (error) rejectCell(error);
                              else save();
                              return undefined;
                            },
                          }
                        : undefined
                    }
                  />
                </div>
              ) : (
                <div className="profile-workbook-mobile">
                  <WorkbookRecordWindow
                    rows={sorting.preview?.rows ?? displayed}
                    pending={sorting.pending}
                    rowHeight={sorting.rowHeight}
                    onViewportChange={sorting.showViewport}
                    keep={draftId}
                    render={(row) => {
                      const id = row?.id ?? "new";
                      return (
                        <Card key={id} spacing="compact">
                          <div className="profile-workbook-mobile-heading">
                            <strong>
                              <WorkbookCellText value={row?.label ?? "Dòng mới"} />
                            </strong>
                            {action(row, id, true)}
                          </div>
                          <dl className="profile-workbook-mobile-data">
                            {columns.map((column) => (
                              <div key={column.id} className="profile-workbook-mobile-field">
                                <dt>{column.label}</dt>
                                <dd>{renderCell(column, row, id, "record")}</dd>
                              </div>
                            ))}
                          </dl>
                        </Card>
                      );
                    }}
                  />
                </div>
              )}
              {page.nextCursor && (
                <PaginationControl
                  disabled={navigationLocked}
                  loading={more}
                  onMore={() => void loadMore()}
                />
              )}
            </>
          )}
          {loadError && <Button onClick={refresh}>Tải lại bảng</Button>}
        </Stack>
      </Stack>
      {footer(navigationLocked)}
      {transfer && (
        <WorkbookTransfer
          table={table}
          realm={realm}
          path={path}
          query={query}
          mode={transfer}
          find={find}
          close={() => setTransfer(null)}
          refresh={refresh}
          errorText={errorText}
        />
      )}
      <Modal open={settings} title="Sắp xếp và ghim bảng" onClose={() => setSettings(false)}>
        <Stack space="content">
          <Field label="Cột sắp xếp">
            <Select
              value={sort}
              onChange={(e) => applySort({ sort: e.target.value, direction: "asc" })}
            >
              {columns.map((column) => (
                <option key={column.id} value={column.id}>
                  {column.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Thứ tự">
            <Select
              value={direction}
              onChange={(e) =>
                applySort({ sort, direction: e.target.value === "desc" ? "desc" : "asc" })
              }
            >
              <option value="asc">Tăng dần</option>
              <option value="desc">Giảm dần</option>
            </Select>
          </Field>
          <div className="profile-workbook-desktop">
            <Stack space="content">
              {(["rows", "columns"] as const).map((key) => (
                <Field
                  key={key}
                  label={key === "rows" ? "Số hàng đầu cần ghim" : "Số cột bên trái cần ghim"}
                >
                  <Select
                    value={pins[key]}
                    onChange={(event) =>
                      onView({
                        sort,
                        direction,
                        columns,
                        pins: { ...pins, [key]: Number(event.target.value) },
                      })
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
      {decision && (
        <Modal
          open
          title={
            { create_case: "Tạo ca", link_case: "Gắn với ca đã có", dismiss: "Bỏ qua gợi ý" }[
              decision.action
            ]
          }
          locked={locked}
          onClose={() => setDecision(null)}
        >
          <Stack space="content">
            <strong>{decision.row.label}</strong>
            {decision.action === "create_case" && (
              <Field label="Nội dung chăm sóc">
                <TextArea
                  value={decision.description}
                  maxLength={2000}
                  onChange={(event) =>
                    setDecision({ ...decision, description: event.target.value })
                  }
                />
              </Field>
            )}
            {decision.action === "link_case" && (
              <WorkbookField
                column={{ id: "visitCase", label: "Ca thăm viếng", kind: "case" }}
                find={find}
                value={decision.visitCase}
                disabled={locked}
                onChange={(value) =>
                  setDecision({ ...decision, visitCase: isRef(value) ? value : null })
                }
              />
            )}
            {mutation.inlineError && <Feedback tone="error">{mutation.inlineError}</Feedback>}
            {pendingHere && (
              <Button
                disabled={mutation.busy}
                onClick={() => void mutation.execute(pendingHere, true)}
              >
                Kiểm tra kết quả
              </Button>
            )}
            <Button
              variant="primary"
              disabled={locked || (decision.action === "link_case" && !decision.visitCase)}
              onClick={applyDecision}
            >
              Xác nhận
            </Button>
          </Stack>
        </Modal>
      )}
    </main>
  );
}
