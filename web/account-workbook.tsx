import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  type AccountColumn,
  type AccountInput,
  type AccountSheetPage,
  type AccountSheetRow,
  accountCell,
  accountColumns,
  roleLabels,
  scopeForRole,
  scopeLabels,
} from "../api/workbook/account-columns";
import type { WorkbookWindowArea } from "../api/workbook/window-contract";
import type { ChurchRef } from "./access-context";
import { AccountManagement, type WorkbookAccountTarget } from "./account-management";
import { AccountCredential, AccountUnitPicker } from "./account-workbook-fields";
import { type AccountImportCommand, AccountWorkbookTransfer } from "./account-workbook-transfer";
import type { AccountMutation, CredentialInfo, ResumeReset, Role } from "./accounts-api";
import { ApiError, type Intent, ownerRequest } from "./api";
import { authErrorCodes, type TenantIntent, useTenantMutation } from "./tenant-mutation";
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
} from "./ui/components";
import { WorkbookCellText, WorkbookTextEditor } from "./ui/components/workbook-cell-text";
import { type WorkbookCellPosition, WorkbookGrid } from "./ui/components/workbook-grid";
import { WorkbookRecordWindow } from "./ui/components/workbook-record-window";
import { WorkbookHeader } from "./workbook-header";
import {
  readWorkbookSort,
  useWorkbookSort,
  type WorkbookOrder,
  workbookSortAccessLost,
  workbookSortQuery,
} from "./workbook-sort";
import { useWorkbookEditorFocus, useWorkbookMobile, workbookWindowArea } from "./workbook-viewport";

export interface AccountWorkbookView {
  sort: AccountColumn;
  direction: "asc" | "desc";
  columns: AccountColumn[];
  pins: { rows: number; columns: number };
}
export const accountWorkbookDefault: AccountWorkbookView = {
  sort: "displayName",
  direction: "asc",
  columns: accountColumns.map((column) => column.id),
  pins: { rows: 0, columns: 0 },
};
export type AccountFilter = { id?: string; q?: string; label: string };
const uncertain = [
  "NETWORK_ERROR",
  "OUTCOME_UNKNOWN",
  "OPERATION_IN_PROGRESS",
  "DEPENDENCY_UNAVAILABLE",
];

export function AccountWorkbook({
  church,
  principalKey,
  filter,
  clearFilter,
  view,
  onView,
  pending,
  onPending,
  onAuthError,
  onBack,
  onRecentAuth,
  resumeReset,
  onResumeHandled,
  search,
  workspace,
  searchResults,
  footer,
  tabsId,
}: {
  church: ChurchRef;
  principalKey: string;
  filter: AccountFilter | null;
  clearFilter: () => void;
  view: AccountWorkbookView;
  onView: (view: AccountWorkbookView) => void;
  pending: TenantIntent | null;
  onPending: (intent: TenantIntent | null) => void;
  onAuthError: (error: unknown) => void;
  onBack: () => void;
  onRecentAuth: (r: ResumeReset) => void;
  resumeReset: ResumeReset | null;
  onResumeHandled: () => void;
  search: (disabled: boolean) => ReactNode;
  workspace?: (locked: boolean) => ReactNode;
  searchResults: ReactNode;
  footer: (locked: boolean) => ReactNode;
  tabsId: string;
}) {
  const { id: churchId } = church;
  const accounts = `owner/churches/${churchId}/accounts`,
    path = `owner/churches/${churchId}/account-workbook`;
  const importPath = `${path}/import-row`;
  const [page, setPage] = useState<AccountSheetPage | null>(null);
  const [loadError, setLoadError] = useState("");
  const [more, setMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState<{
    email: string;
    displayName: string;
    role: Role | "";
    units: string[];
  } | null>(null);
  const [target, setTarget] = useState<WorkbookAccountTarget | null>(null);
  const [resuming, setResuming] = useState(!!resumeReset);
  const [settings, setSettings] = useState(false);
  const [transfer, setTransfer] = useState<"import" | "export" | null>(null);
  const [credential, setCredential] = useState<{
    email: string;
    credential: CredentialInfo;
  } | null>(null);
  const [reconcile, setReconcile] = useState(false);
  const root = useRef<HTMLElement>(null);
  const selection = useRef<WorkbookCellPosition>(undefined);
  const mobile = useWorkbookMobile();
  const rememberEditorFocus = useWorkbookEditorFocus(root, mobile, !!draft);
  const paging = useRef<AbortController>(null);
  const auth = useRef(onAuthError);
  useEffect(() => {
    auth.current = onAuthError;
  }, [onAuthError]);
  const sort = view.sort;
  const query = new URLSearchParams({
    sort,
    direction: view.direction,
    ...(filter?.id ? { id: filter.id } : {}),
    ...(filter?.q ? { q: filter.q } : {}),
  }).toString();
  const sorting = useWorkbookSort<AccountSheetPage, AccountColumn>(
    JSON.stringify([path, principalKey, filter, revision]),
  );
  const rows = page?.items ?? [];
  const ordered = view.columns
    .map((id) => accountColumns.find((c) => c.id === id))
    .filter((column) => column !== undefined);
  const reload = () => setRevision((n) => n + 1);
  const here =
    pending?.realm === "owner" &&
    pending.churchId === churchId &&
    pending.principalKey === principalKey
      ? pending
      : null;
  const embeddedIntent = here?.path.startsWith(`${accounts}/`) ? here : null;
  const sheetIntent = here?.path === accounts || here?.path === importPath ? here : null;
  const pendingLine =
    transfer === "import" && sheetIntent?.path === importPath
      ? (sheetIntent.body as AccountImportCommand).line
      : null;

  function report(e: unknown) {
    if (e instanceof ApiError && authErrorCodes.includes(e.code)) auth.current(e);
    return e instanceof Error ? e.message : "Không thể hoàn tất thao tác.";
  }
  const mutation = useTenantMutation({
    realm: "owner",
    churchId,
    principalKey,
    canWrite: true,
    pending,
    onPending,
    onAuthError,
    operationPath: "owner/operations",
    prefix: accounts,
    acceptPath: (value) => value === accounts || value === importPath,
    successMessage: (data) =>
      (data as AccountMutation).temporaryCredential
        ? "Đã lưu."
        : "Đã tạo tài khoản. Dùng Cấp lại mật khẩu tạm khi cần.",
    onSuccess: (data) => {
      const saved = data as AccountMutation;
      setDraft(null);
      if (saved.temporaryCredential)
        setCredential({ email: saved.account.email, credential: saved.temporaryCredential });
      if (filter?.id) clearFilter();
      reload();
    },
  });
  const sleeping = !!pending || mutation.busy;
  const sortLocked = sleeping || !!draft || !!target || resuming || !!credential || !!transfer;
  const locked = sortLocked || settings || sorting.pending;

  useEffect(() => {
    if (sorting.consume({ sort, direction: view.direction })) return;
    const abort = new AbortController();
    paging.current?.abort();
    paging.current = null;
    setPage(null);
    setMore(false);
    setLoadError("");
    void ownerRequest<AccountSheetPage>(`${path}?${query}`, { signal: abort.signal })
      .then(({ data }) => {
        if (!abort.signal.aborted) setPage(data);
      })
      .catch((e: unknown) => {
        if (!abort.signal.aborted) setLoadError(report(e));
      });
    return () => {
      abort.abort();
      paging.current?.abort();
    };
  }, [path, query, revision]);

  useEffect(() => {
    if (!draft) return;
    const active = Array.from(
      root.current?.querySelectorAll<HTMLTextAreaElement>("[data-account-name]") ?? [],
    ).find((element) => element.getClientRects().length);
    active?.focus();
  }, [!!draft]);

  async function loadMore() {
    if (sorting.pending || !page?.nextCursor || paging.current) return;
    const abort = new AbortController();
    paging.current = abort;
    setMore(true);
    try {
      const params = new URLSearchParams(query);
      params.set("cursor", page.nextCursor);
      const { data } = await ownerRequest<AccountSheetPage>(`${path}?${params}`, {
        signal: abort.signal,
      });
      if (!abort.signal.aborted)
        setPage(
          (old) =>
            old && {
              ...data,
              items: [
                ...old.items,
                ...data.items.filter((row) => !old.items.some((item) => item.id === row.id)),
              ],
            },
        );
    } catch (e) {
      if (!abort.signal.aborted) setLoadError(report(e));
    } finally {
      if (paging.current === abort) {
        paging.current = null;
        setMore(false);
      }
    }
  }
  function applySort(order: WorkbookOrder<AccountColumn>, area?: WorkbookWindowArea) {
    if (sortLocked) return;
    if (!page?.items.length) {
      onView({ ...view, ...order });
      return;
    }
    paging.current?.abort();
    paging.current = null;
    setMore(false);
    setLoadError("");
    const viewport = area ?? workbookWindowArea(root.current);
    sorting.start(
      order,
      (signal, show) =>
        readWorkbookSort<AccountSheetPage>(
          "owner",
          `${path}?${workbookSortQuery(query, order)}`,
          page.items.length,
          viewport,
          show,
          { signal },
        ),
      (updated, next) => {
        setPage(updated);
        onView({ ...view, ...next });
      },
      (error) => {
        if (workbookSortAccessLost(error)) setPage(null);
        setLoadError(report(error));
      },
    );
  }
  function begin() {
    if (locked) return;
    mutation.setError("");
    setDraft({ email: "", displayName: "", role: "", units: [] });
  }
  function create() {
    if (!draft?.role || sleeping) return;
    const input: AccountInput = {
      displayName: draft.displayName.trim(),
      email: draft.email.trim(),
      role: draft.role,
      scope: scopeForRole(draft.role, draft.units),
    };
    mutation.send(accounts, "POST", input);
  }
  function wrap(intent: Intent): TenantIntent {
    return { ...intent, realm: "owner", churchId, principalKey };
  }
  async function applyImport(body: AccountImportCommand) {
    const prior = sheetIntent?.path === importPath ? sheetIntent : null;
    const matching = prior && JSON.stringify(body) === JSON.stringify(prior.body);
    if (prior && (!matching || Date.now() - prior.createdAt >= 24 * 60 * 60_000))
      throw new ApiError("IDEMPOTENCY_EXPIRED", "Đối chiếu tài khoản đã tạo trước khi tiếp tục.");
    const intent =
      prior ??
      wrap({
        path: importPath,
        key: crypto.randomUUID(),
        method: "POST",
        body,
        createdAt: Date.now(),
      });
    onPending(intent);
    try {
      const r = await ownerRequest<AccountMutation>(importPath, {
        method: "POST",
        body: intent.body,
      });
      onPending(null);
      reload();
      return r.data;
    } catch (e) {
      if (
        e instanceof ApiError &&
        (uncertain.includes(e.code) || authErrorCodes.includes(e.code))
      ) {
        onPending({ ...intent, ...(e.operationId ? { operationId: e.operationId } : {}) });
      } else onPending(null);
      throw e;
    }
  }
  function move(from: string, to: string) {
    const columns = [...view.columns];
    const start = columns.indexOf(from as AccountColumn);
    const end = columns.indexOf(to as AccountColumn);
    if (start < 0 || end < 0 || start === end) return;
    const item = columns.splice(start, 1)[0];
    if (item) {
      columns.splice(end, 0, item);
      onView({ ...view, columns });
    }
  }
  function open(row: AccountSheetRow, mode: WorkbookAccountTarget["mode"]) {
    if (!locked) setTarget({ id: row.id, mode, units: row.units });
  }
  function update(values: Partial<NonNullable<typeof draft>>) {
    setDraft((old) => old && { ...old, ...values });
  }
  function cell(id: AccountColumn, row?: AccountSheetRow, mobile = false) {
    if (row) return <WorkbookCellText value={accountCell(row, id) || "—"} />;
    if (!draft) return "—";
    if (id === "displayName")
      return (
        <WorkbookTextEditor
          aria-label="Họ tên"
          data-account-name
          data-workbook-editor="displayName"
          singleLine
          maxLength={160}
          disabled={sleeping}
          value={draft.displayName}
          onChange={(displayName) => update({ displayName })}
        />
      );
    if (id === "email")
      return (
        <WorkbookTextEditor
          aria-label="Email"
          data-workbook-editor="email"
          inputMode="email"
          singleLine
          maxLength={254}
          disabled={sleeping}
          value={draft.email}
          onChange={(email) => update({ email })}
        />
      );
    if (id === "role")
      return (
        <Select
          aria-label="Vai trò"
          value={draft.role}
          disabled={sleeping}
          onChange={(e) => update({ role: e.target.value as Role | "", units: [] })}
        >
          <option value="">Chọn vai trò</option>
          {Object.entries(roleLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      );
    if (id === "scope")
      return draft.role ? scopeLabels[scopeForRole(draft.role, draft.units).kind] : "—";
    if (id === "units" && draft.role === "ministry_lead")
      return (
        <AccountUnitPicker
          key={mobile ? "mobile" : "desktop"}
          path={path}
          ids={draft.units}
          onChange={(units) => update({ units })}
          disabled={sleeping}
        />
      );
    return id === "status" ? "Hoạt động" : "—";
  }
  function actions(row?: AccountSheetRow) {
    if (row)
      return (
        <div className="profile-workbook-row-actions">
          <IconButton
            icon="pencil"
            label={`Sửa dòng ${row.displayName}`}
            disabled={locked}
            onClick={() => open(row, "permissions")}
          />
          <IconButton
            icon="more"
            label={`Quản lý ${row.displayName}`}
            disabled={locked}
            onClick={() => open(row, "manage")}
          />
        </div>
      );
    return (
      <div className="profile-workbook-row-actions">
        <Button
          disabled={sleeping}
          onClick={() => {
            setDraft(null);
            mutation.setError("");
          }}
        >
          Hủy
        </Button>
        <Button
          variant="primary"
          disabled={
            sleeping ||
            !draft?.email.trim() ||
            !draft.displayName.trim() ||
            !draft.role ||
            (draft.role === "ministry_lead" && !draft.units.length)
          }
          onClick={create}
        >
          Lưu
        </Button>
      </div>
    );
  }
  const displayed = draft ? [...rows, undefined] : rows;
  return (
    <main
      className="profile-workbook workbook-operational"
      aria-labelledby="profile-workbook-heading"
      ref={root}
      onFocusCapture={rememberEditorFocus}
    >
      <WorkbookHeader
        workspace={workspace}
        title="Tài khoản"
        backLabel="Về quản lý tài khoản"
        onBack={onBack}
        locked={locked}
        search={search(locked)}
        actions={{
          add: { run: begin, disabled: locked || !page },
          importFile: { run: () => setTransfer("import"), disabled: locked },
          exportFile: { run: () => setTransfer("export"), disabled: locked },
          settings: { run: () => setSettings(true), disabled: locked },
        }}
      />
      <Stack
        className="profile-workbook-body"
        role="tabpanel"
        id={`${tabsId}-panel-users`}
        aria-labelledby={`${tabsId}-tab-users`}
      >
        {!locked && searchResults}
        {church.status === "suspended" && (
          <Feedback tone="warning">Hội Thánh đang tạm ngưng đăng nhập.</Feedback>
        )}
        {filter && (
          <div className="profile-workbook-actions">
            <span>{filter.label}</span>
            <IconButton
              icon="close"
              label="Bỏ lọc tài khoản"
              disabled={locked}
              onClick={clearFilter}
            />
          </div>
        )}
        {(loadError || mutation.inlineError) && (
          <Feedback tone="error">{loadError || mutation.inlineError}</Feedback>
        )}
        {sheetIntent && !transfer && (
          <Stack space="compact">
            <Feedback tone="warning">Thao tác đang chờ đối soát.</Feedback>
            <div className="profile-workbook-actions">
              <Button
                disabled={mutation.busy}
                onClick={() => void mutation.execute(sheetIntent, true)}
              >
                Kiểm tra kết quả
              </Button>
              <Button disabled={mutation.busy} onClick={() => setReconcile(true)}>
                Về bảng để đối soát
              </Button>
            </div>
          </Stack>
        )}
        {pending && !here && (
          <Feedback tone="warning">Thao tác đang chờ người đã gửi đối soát.</Feedback>
        )}
        {!page && !loadError && <Loading />}
        {page && !rows.length && !draft && (
          <EmptyState
            message={filter ? "Không tìm thấy tài khoản phù hợp." : "Chưa có tài khoản."}
          />
        )}
        {page && (
          <>
            {!mobile ? (
              <div className="profile-workbook-desktop">
                <WorkbookGrid
                  label="Tài khoản"
                  columns={ordered}
                  selection={selection}
                  rows={(sorting.preview?.rows ?? displayed).map((row) =>
                    !row && sorting.preview
                      ? undefined
                      : {
                          id: row?.id ?? "new",
                          action: () => actions(row),
                          editing: !row,
                          cell: (id) =>
                            row ? (
                              accountCell(row, id as AccountColumn) || "—"
                            ) : (
                              <div className="profile-workbook-cell">
                                {cell(id as AccountColumn)}
                              </div>
                            ),
                          canEdit: (id) => !!row && !locked && (id === "role" || id === "units"),
                        },
                  )}
                  sort={sorting.order?.sort ?? sort}
                  direction={sorting.order?.direction ?? view.direction}
                  pinRows={view.pins.rows}
                  pinColumns={view.pins.columns}
                  locked={locked}
                  sortPending={sorting.pending}
                  sortLocked={sortLocked || settings}
                  placeholderHeight={sorting.rowHeight}
                  onViewportChange={sorting.showViewport}
                  onSort={(id, area) =>
                    applySort(
                      sorting.next({ sort, direction: view.direction }, id as AccountColumn),
                      area,
                    )
                  }
                  onMove={move}
                  onEdit={(id) => {
                    const row = rows.find((item) => item.id === id);
                    if (row) open(row, "permissions");
                  }}
                />
              </div>
            ) : (
              <div className="profile-workbook-mobile">
                <WorkbookRecordWindow
                  rows={sorting.preview?.rows ?? displayed}
                  pending={sorting.pending}
                  rowHeight={sorting.rowHeight}
                  onViewportChange={sorting.showViewport}
                  render={(row) => (
                    <Card key={row?.id ?? "new"} spacing="compact">
                      <div className="profile-workbook-mobile-heading">
                        <strong>
                          <WorkbookCellText value={row?.displayName ?? "Tài khoản mới"} />
                        </strong>
                        {actions(row)}
                      </div>
                      <dl className="profile-workbook-mobile-data">
                        {ordered.map((column) => (
                          <div className="profile-workbook-mobile-field" key={column.id}>
                            <dt>{column.label}</dt>
                            <dd className="profile-workbook-cell">{cell(column.id, row, true)}</dd>
                          </div>
                        ))}
                      </dl>
                    </Card>
                  )}
                />
              </div>
            )}
            {page.nextCursor && (
              <PaginationControl
                disabled={sorting.pending}
                loading={more}
                onMore={() => void loadMore()}
              />
            )}
          </>
        )}
        {loadError && <Button onClick={reload}>Tải lại bảng</Button>}
      </Stack>
      {footer(locked)}
      <AccountManagement
        churchId={churchId}
        onTitle={() => {}}
        onChurch={() => {}}
        onAuthError={onAuthError}
        onReturn={onBack}
        onRecentAuth={onRecentAuth}
        resumeReset={resumeReset}
        onResumeHandled={onResumeHandled}
        embedded={{
          church,
          target,
          resume: embeddedIntent,
          onIntent: (intent) => onPending(intent ? wrap(intent) : null),
          onClose: () => {
            setTarget(null);
            setResuming(false);
          },
          onChanged: reload,
        }}
      />
      {transfer && (
        <AccountWorkbookTransfer
          mode={transfer}
          path={path}
          query={query}
          churchName={church.name}
          onClose={() => setTransfer(null)}
          onError={report}
          onApply={applyImport}
          pendingLine={pendingLine}
        />
      )}
      {credential && (
        <Modal open title="Thông tin đăng nhập" onClose={() => setCredential(null)}>
          <AccountCredential {...credential} close={() => setCredential(null)} />
        </Modal>
      )}
      <Modal open={settings} title="Sắp xếp và ghim bảng" onClose={() => setSettings(false)}>
        <Stack space="content">
          <Field label="Cột sắp xếp">
            <Select
              value={sort}
              onChange={(e) =>
                applySort({ sort: e.target.value as AccountColumn, direction: "asc" })
              }
            >
              {ordered.map((column) => (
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
                    value={view.pins[key]}
                    onChange={(e) =>
                      onView({ ...view, pins: { ...view.pins, [key]: Number(e.target.value) } })
                    }
                  >
                    {[0, 1, 2, 3].map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </Stack>
          </div>
        </Stack>
      </Modal>
      <Modal
        open={reconcile}
        title="Đối soát trước thao tác mới"
        onClose={() => setReconcile(false)}
      >
        <Stack space="content">
          <Feedback tone="warning">
            Kiểm tra tài khoản đã tạo trong danh sách trước khi gửi thao tác mới.
          </Feedback>
          <Button
            onClick={() => {
              setReconcile(false);
              setDraft(null);
              onPending(null);
              reload();
            }}
          >
            Về bảng tài khoản
          </Button>
        </Stack>
      </Modal>
    </main>
  );
}
