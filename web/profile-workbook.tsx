import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { profileFeature, workbookFeatures } from "../api/entitlements/feature-bindings";
import {
  avatarSourceLimit,
  avatarZoom,
  avatarZoomHeader,
  parseAvatarZoom,
} from "../api/members/avatar-contract";
import type { MemberSheetSort } from "../api/members/sheet-sort";
import type { AccountSheetPage } from "../api/workbook/account-columns";
import {
  careTables,
  type SheetPage,
  type SheetValue,
  type WorkbookTable,
  workbookLabels,
  workbookPermission,
  workbookTables,
} from "../api/workbook/columns";
import type { WorkbookWindowArea } from "../api/workbook/window-contract";
import { type AccountFilter, AccountWorkbook, accountWorkbookDefault } from "./account-workbook";
import type { ResumeReset } from "./accounts-api";
import { ApiError, requestWorkbookStream } from "./api";
import { ChurchEntitlementSummary } from "./church-entitlement";
import type { SettingsContext } from "./church-settings";
import { DataExchangePanel } from "./data-exchange";
import { canUseFeature } from "./entitlement-access";
import type { ExpenseContext } from "./expenses-api";
import { canReadFinance, FinanceWorkbook } from "./finance-workbook";
import type { FamilyPage, MemberMutation, MemberPage } from "./members-api";
import { type OperationalView, OperationalWorkbook } from "./operational-workbook";
import type { UnitDto, UnitPage } from "./organization-api";
import { PrayersView } from "./prayers";
import type { PrayerWorkbookPage } from "./prayers-api";
import {
  type ColumnOrder,
  cellLabel,
  getColumn,
  initialColumnOrder,
  ministryLabels,
  ProfileCellInput,
  type ProfileChoice,
  type ProfileColumnId,
  ProfileLookup,
  type ProfileRow,
  type ProfileSheet,
  profileSheetLabels,
  profileSheetTabs,
  type RowValues,
  rowValues,
} from "./profile-sheet-fields";
import { ProgramsView } from "./programs";
import type { ProgramPage } from "./programs-api";
import { SchedulingView } from "./scheduling";
import { type SchedulePage, scheduleDate } from "./scheduling-api";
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
  TextInput,
  useActionFeedback,
} from "./ui/components";
import { AvatarField, AvatarThumbnail } from "./ui/components/avatar-field";
import { WorkbookCellText } from "./ui/components/workbook-cell-text";
import { type WorkbookCellPosition, WorkbookGrid } from "./ui/components/workbook-grid";
import { WorkbookRecordWindow } from "./ui/components/workbook-record-window";
import { Icon } from "./ui/icons";
import { useWorkbookCellIssues, workbookCellError, workbookCellKey } from "./workbook-cell-issues";
import { useWorkbookDraft, WorkbookDraftField } from "./workbook-draft";
import { WorkbookHeader, type WorkbookHeaderActions } from "./workbook-header";
import { isConfirmedWorkbookCell, useWorkbookRowConfirmation } from "./workbook-row-confirmation";
import {
  readWorkbookSort,
  useWorkbookSort,
  type WorkbookOrder,
  workbookSortAccessLost,
  workbookSortQuery,
} from "./workbook-sort";
import { useWorkbookEditorFocus, useWorkbookMobile, workbookWindowArea } from "./workbook-viewport";
import { type WorshipSheet, worshipLabels } from "./worship-workbook";
import "./profile-workbook.css";

type LinkedSheet = WorshipSheet | "prayers" | "finance";
const linkedLabels = { ...worshipLabels, prayers: "Cầu thay", finance: "Tài chính" };
const linkedSheets = ["schedule", "programs", "prayers", "finance"] as const;

interface Context extends SettingsContext {
  expense?: ExpenseContext;
}
function canReadProfile(context: Context, sheet: ProfileSheet) {
  return (
    context.capabilities.includes("members:read") &&
    canUseFeature(context.entitlement, profileFeature(sheet) ?? "")
  );
}

function canReadTable(context: Context, table: WorkbookTable) {
  return (
    context.capabilities.includes(`${workbookPermission(table)}:read`) &&
    canUseFeature(context.entitlement, workbookFeatures[table])
  );
}

function canReadLinked(context: Context, sheet: LinkedSheet) {
  return sheet === "finance"
    ? canReadFinance(context)
    : context.capabilities.includes(`${sheet}:read`);
}
interface Props {
  realm: TenantRealm;
  churchId: string;
  pending: TenantIntent | null;
  onPending: (intent: TenantIntent | null) => void;
  onAuthError: (error: unknown) => void;
  workspace?: (churchName: string | undefined, locked: boolean) => ReactNode;
  onBack?: () => void;
  onMember?: (id: string) => void;
  onFamily?: (id?: string) => void;
  initialSheet?: string | null;
  initialProfileSearch?: string | null;
  initialFinanceSheet?: string | null;
  onFinance?: (sheet: string) => void;
  onWorship?: () => void;
  onPrayers?: () => void;
  initialUsers?: boolean;
  onAccounts?: () => void;
  onRecentAuth?: (request: ResumeReset) => void;
  resumeReset?: ResumeReset | null;
  onResumeHandled?: () => void;
}
interface Draft {
  row?: ProfileRow;
  field?: MemberSheetSort;
  values: RowValues;
  family:
    | (ProfileChoice & { areaId: string | null; areaName: string | null; newName?: string })
    | null;
  ageMinistries: ProfileChoice[];
  serviceMinistries: ProfileChoice[];
  caregiver: ProfileChoice | null;
}
type ProfileDraftCell =
  | { value: string }
  | Pick<Draft, "family">
  | Pick<Draft, "ageMinistries">
  | Pick<Draft, "serviceMinistries">
  | Pick<Draft, "caregiver">;

function profileDraftCell(draft: Draft, field: MemberSheetSort): ProfileDraftCell {
  switch (field) {
    case "family":
      return { family: draft.family };
    case "ageMinistries":
      return { ageMinistries: draft.ageMinistries };
    case "serviceMinistries":
      return { serviceMinistries: draft.serviceMinistries };
    case "caregiver":
      return { caregiver: draft.caregiver };
    default:
      return { value: draft.values[field] };
  }
}

function profileCellKey(cell: ProfileDraftCell): string {
  if ("family" in cell) return cell.family?.id ?? "";
  if ("caregiver" in cell) return cell.caregiver?.id ?? "";
  if ("value" in cell) return cell.value;
  const units = "ageMinistries" in cell ? cell.ageMinistries : cell.serviceMinistries;
  return JSON.stringify(units.map((unit) => unit.id).sort());
}

function profileCellLabel(field: MemberSheetSort, cell: ProfileDraftCell): string {
  if ("family" in cell) return cell.family?.label ?? "—";
  if ("caregiver" in cell) return cell.caregiver?.label ?? "—";
  if ("value" in cell) return cell.value.trim() ? cellLabel(getColumn(field), cell.value) : "—";
  const units = "ageMinistries" in cell ? cell.ageMinistries : cell.serviceMinistries;
  return units.map((unit) => unit.label).join(", ") || "—";
}
const sheetTypes = ["believer", "visitor"] as const;
const tabsId = "profile-workbook-sheets";
const newId = "new";
const avatarColumn = { id: "avatar", label: "Ảnh đại diện", sortable: false } as const;
const profileFields: Partial<Record<MemberSheetSort, string>> = {
  firstVisit: "visitor.firstVisit",
  believedOn: "visitor.believedOn",
  referrer: "visitor.referrer",
  caregiver: "visitor.caregiverId",
  baptismStatus: "baptism.status",
  baptismDate: "baptism.date",
  baptismPlace: "baptism.place",
};
const profileFieldPath = (field: MemberSheetSort) => profileFields[field] ?? field;
const createDraft = (row?: ProfileRow): Draft => ({
  row,
  values: rowValues(row),
  family: row?.family.id
    ? {
        id: row.family.id,
        label: row.family.name ?? "Gia đình chưa đặt tên",
        areaId: row.family.areaId,
        areaName: row.family.areaName,
      }
    : null,
  ageMinistries: ministryLabels(row, "age_ministry"),
  serviceMinistries: ministryLabels(row, "service_ministry"),
  caregiver: row?.visitor?.caregiverId
    ? { id: row.visitor.caregiverId, label: row.caregiverName ?? "Người chăm sóc" }
    : null,
});
type Ministry = "age_ministry" | "service_ministry";
const ministryCell = (kind: Ministry) =>
  kind === "age_ministry" ? "ageMinistries" : "serviceMinistries";

export function ProfileWorkbook({
  realm,
  churchId,
  pending,
  onPending,
  onAuthError,
  workspace,
  onBack,
  onMember,
  onFamily,
  initialSheet,
  initialProfileSearch,
  initialFinanceSheet,
  onFinance,
  onWorship,
  onPrayers,
  initialUsers,
  onAccounts,
  onRecentAuth,
  resumeReset,
  onResumeHandled,
}: Props) {
  const base = `${realm === "owner" ? "owner/" : ""}churches/${churchId}`,
    path = `${base}/members`;
  const publish = useActionFeedback();
  const [ctx, setCtx] = useState<Context | null>(null);
  const [showEntitlement, setShowEntitlement] = useState(initialSheet === "entitlement");
  const [contextRefresh, setContextRefresh] = useState(0);
  const role = ctx?.principal.role;
  const managedEntitlement =
    ctx?.entitlement && ctx.entitlement.mode !== "legacy" ? ctx.entitlement : undefined;
  const [contextError, setContextError] = useState("");
  const [page, setPage] = useState<MemberPage | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [sheet, setSheet] = useState<ProfileSheet>(
    initialSheet === "visitor" ? "visitor" : "believer",
  );
  const [operational, setOperational] = useState<WorkbookTable | null>(
    () =>
      workbookTables.find((table) => pending?.path.startsWith(`${base}/workbook/${table}`)) ??
      workbookTables.find((table) => table === initialSheet) ??
      null,
  );
  const accountPath = `${base}/account-workbook`;
  const [linkedSheet, setLinkedSheet] = useState<LinkedSheet | null>(() => {
    if (pending?.resource?.kind === "prayer_request" && pending.churchId === churchId)
      return "prayers";
    if (pending?.path.startsWith(`${base}/programs/`)) return "programs";
    if (pending?.path.startsWith(`${base}/scheduling/`)) return "schedule";
    if (realm === "church" && pending?.path.startsWith(`${base}/finance/`)) return "finance";
    return linkedSheets.find((sheet) => sheet === initialSheet) ?? null;
  });
  const [linkedFilter, setLinkedFilter] = useState<{
    id?: string;
    q?: string;
    label: string;
  } | null>(null);
  const [users, setUsers] = useState(
    () =>
      realm === "owner" &&
      (initialUsers ||
        !!resumeReset ||
        !!pending?.path.startsWith(`${base}/accounts`) ||
        pending?.path === `${accountPath}/import-row`),
  );
  const [accountFilter, setAccountFilter] = useState<AccountFilter | null>(null);
  const [accountView, setAccountView] = useState(accountWorkbookDefault);
  const [operationalViews, setOperationalViews] = useState<
    Partial<Record<WorkbookTable, OperationalView>>
  >({});
  const [operationFilter, setOperationFilter] = useState<{
    id?: string;
    q?: string;
    label: string;
  } | null>(null);
  const [sort, setSort] = useState<MemberSheetSort>("fullName");
  const [direction, setDirection] = useState<"asc" | "desc">("asc");
  const [order, setOrder] = useState<ColumnOrder>(initialColumnOrder);
  const [pins, setPins] = useState({
    believer: { rows: 0, columns: 0 },
    visitor: { rows: 0, columns: 0 },
  });
  const [lookup, setLookup] = useState("");
  const [results, setResults] = useState<null | {
    term: string;
    pages?: Partial<Record<ProfileSheet, MemberPage>>;
    operational: Partial<Record<WorkbookTable, SheetPage>>;
    accounts?: AccountSheetPage;
    schedule?: SchedulePage;
    programs?: ProgramPage;
    prayers?: PrayerWorkbookPage;
  }>(null);
  const [searchError, setSearchError] = useState("");
  const [sheetFilter, setSheetFilter] = useState<{ query: string; label: string } | null>(() => {
    const query = initialProfileSearch?.trim().slice(0, 100);
    return query ? { query, label: query } : null;
  });
  const { draft, setDraft, draftStore } = useWorkbookDraft<Draft>();
  const [avatarEdit, setAvatarEdit] = useState<{
    row: ProfileRow;
    file?: File;
    source?: "loading" | "legacy" | { blob: Blob; zoom: number };
    zoom: number;
    error?: string;
    conflict?: boolean;
  } | null>(null);
  const avatarUpload = useRef<AbortController | null>(null);
  const avatarSourceRead = useRef<AbortController | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const cellIssues = useWorkbookCellIssues<ProfileDraftCell>();
  const operationalCellIssues = useWorkbookCellIssues<SheetValue>();
  const inlineRow = draft?.row;
  const inlineField = draft?.field;
  const issueKey =
    inlineRow && inlineField ? workbookCellKey(path, inlineRow.id, inlineField) : null;
  const issue = issueKey ? cellIssues.issues[issueKey] : undefined;
  const [localError, setLocalError] = useState("");
  const [settings, setSettings] = useState(false);
  const [reconcile, setReconcile] = useState(false);
  const [exchange, setExchange] = useState<"import" | "export" | null>(null);
  const paging = useRef<AbortController>(null);
  const editorRoot = useRef<HTMLElement>(null);
  const focusEditor = useRef<MemberSheetSort | null>(null);
  const selection = useRef<WorkbookCellPosition>(undefined);
  const mobile = useWorkbookMobile();
  const rememberEditorFocus = useWorkbookEditorFocus(editorRoot, mobile, !!draft, inlineField);
  const canRead = !!ctx && canReadProfile(ctx, sheet),
    canWrite = canRead && !!ctx?.capabilities.includes("members:manage"),
    principalKey = ctx
      ? `${ctx.principal.principalKind}:${ctx.principal.employeeId ?? ctx.principal.accountId}`
      : "";
  const orgPath = `${base}/organization`;
  const unitPath = `${orgPath}/units`;
  const pendingUnit = pending?.path === unitPath;
  const filters = {
    type: sheet,
    participation: "all",
    sort,
    direction,
    ...(sheetFilter ? { q: sheetFilter.query } : {}),
  };
  const query = new URLSearchParams(filters).toString();
  const searchTerm = lookup.trim();
  const identity = JSON.stringify([
    realm,
    path,
    principalKey,
    ctx?.principal.version,
    ctx?.policyVersion,
    canRead,
    canWrite,
  ]);
  const confirmation = useWorkbookRowConfirmation<ProfileRow, MemberPage>(
    JSON.stringify([identity, query, refresh, operational, users, linkedSheet, searchTerm]),
    setPage,
  );
  const sorting = useWorkbookSort<MemberPage, MemberSheetSort>(
    JSON.stringify([
      identity,
      sheet,
      sheetFilter,
      refresh,
      operational,
      users,
      linkedSheet,
      searchTerm,
    ]),
  );
  const mutation = useTenantMutation({
    realm,
    churchId,
    principalKey,
    canWrite,
    pending,
    onPending,
    onAuthError,
    operationPath: pendingUnit ? `${orgPath}/operations` : `${path}/operations`,
    prefix: path,
    acceptPath: (value) =>
      (value === unitPath && !!ctx?.capabilities.includes("organization:manage")) ||
      value === path ||
      (value.startsWith(`${path}/`) && /^[a-f0-9]{24}$/.test(value.slice(path.length + 1))),
    onRejected: (error, intent) => {
      if (Object.hasOwn(intent.body, "avatarUploadId") && avatarEdit) {
        setAvatarEdit({
          ...avatarEdit,
          conflict: error.code === "VERSION_CONFLICT",
          error:
            error.code === "VERSION_CONFLICT"
              ? "Hồ sơ đã thay đổi. Hủy và mở lại ô ảnh để kiểm tra trước khi lưu."
              : error.message,
        });
        return true;
      }
      return (
        intent.path !== unitPath &&
        !!inlineField &&
        rejectCell(workbookCellError(error, profileFieldPath(inlineField)))
      );
    },
    onAccessLoss: (error) => {
      if (error.code === "FORBIDDEN") {
        setAvatarEdit(null);
        setDraft(null);
        setRefresh((n) => n + 1);
      }
    },
    onSuccess: (result, operation) => {
      if (!confirmation.isCurrent()) return;
      const unit = (result as { unit?: UnitDto })?.unit;
      if (unit?.kind === "age_ministry" || unit?.kind === "service_ministry") {
        const field = ministryCell(unit.kind);
        setDraft(
          (old) =>
            old &&
            (old[field].some((u) => u.id === unit.id)
              ? old
              : {
                  ...old,
                  [field]: [...old[field], { id: unit.id, label: unit.name }],
                }),
        );
        return;
      }
      const member = (result as MemberMutation)?.member;
      const body = operation.intent.body as Record<string, unknown>;
      if (typeof body.avatarUploadId === "string") {
        const row = avatarEdit?.row ?? page?.items.find((item) => item.id === member?.id);
        setAvatarEdit(null);
        if (row && isConfirmedWorkbookCell(operation, path, row, member)) {
          confirmation.confirm(
            row,
            async (signal) => {
              const { data } = await tenantRequest<ProfileRow>(realm, `${path}/${row.id}`, {
                signal,
              });
              return data?.avatarId === body.avatarUploadId ? data : undefined;
            },
            (loaded, confirmed) => ({
              ...loaded,
              avatarId: confirmed.avatarId,
              version: confirmed.version,
              updatedAt: confirmed.updatedAt,
            }),
            reloadMembers,
          );
        } else reloadMembers();
        return;
      }
      if (!member?.id) {
        setLocalError("Chưa đọc được mã hồ sơ đã lưu. Hãy tải lại bảng để đối soát.");
        setDraft(null);
        reloadMembers();
        return;
      }
      if (issueKey) cellIssues.clear(issueKey);
      setDraft(null);
      const field = inlineField;
      if (
        inlineRow &&
        (field === "phone" || field === "gender") &&
        !sheetFilter &&
        !searchTerm &&
        sort !== field &&
        body &&
        Object.keys(body).length === 1 &&
        Object.hasOwn(body, field) &&
        page?.items.some((row) => row.id === inlineRow.id && row.version === inlineRow.version) &&
        isConfirmedWorkbookCell(operation, path, inlineRow, member)
      ) {
        confirmation.confirm(
          inlineRow,
          async (signal) => {
            const { data } = await tenantRequest<ProfileRow>(realm, `${path}/${inlineRow.id}`, {
              signal,
            });
            const value = data?.[field];
            return typeof value === "string" || (field === "phone" && value === null)
              ? data
              : undefined;
          },
          (loaded, confirmed) => ({
            ...loaded,
            [field]: confirmed[field],
            version: confirmed.version,
          }),
          reloadMembers,
        );
      } else reloadMembers();
    },
  });
  const canReadAccounts = realm === "owner" && !!ctx?.capabilities.includes("accounts:manage");
  const pendingRow =
    (pending?.path.startsWith(path) || pendingUnit) && pending?.churchId === churchId
      ? pending
      : null;
  const pendingExchange =
    pending?.churchId === churchId && pending.path.startsWith(`${base}/data-exchange/`)
      ? pending.path.startsWith(`${base}/data-exchange/exports`)
        ? "export"
        : "import"
      : null;
  const exchangeMode = exchange ?? pendingExchange;
  const locked =
    !!pending || mutation.busy || avatarUploading || cellIssues.restoring || confirmation.waiting;
  const navigationLocked = locked || !!draft || !!avatarEdit || sorting.pending;
  const fullProfileExchange =
    !managedEntitlement ||
    (canUseFeature(managedEntitlement, "believers") &&
      canUseFeature(managedEntitlement, "visitors"));
  const canImport = fullProfileExchange && !!ctx?.capabilities.includes("data:import");
  const canExport = fullProfileExchange && !!ctx?.capabilities.includes("data:export");
  const columnIds = order[sheet];
  const profileColumns = useMemo(() => columnIds.filter((id) => id !== "avatar"), [columnIds]);
  const visibleColumns = useMemo(
    () => columnIds.map((id) => (id === "avatar" ? avatarColumn : getColumn(id))),
    [columnIds],
  );
  const rows = page?.items ?? [];
  const activeDraft = draft?.row?.id ?? (draft ? newId : null);

  function readError(error: unknown) {
    if (error instanceof ApiError && authErrorCodes.includes(error.code)) onAuthError(error);
    return error instanceof Error ? error.message : "Không thể kết nối. Hãy tải lại.";
  }
  function reloadMembers(error?: unknown) {
    if (error instanceof ApiError && authErrorCodes.includes(error.code)) onAuthError(error);
    setPage(null);
    setRefresh((n) => n + 1);
  }

  function stopPaging() {
    paging.current?.abort();
    paging.current = null;
    setLoadingMore(false);
  }

  useEffect(() => {
    if (realm !== "church") return;
    const refreshContext = () => setContextRefresh((value) => value + 1);
    window.addEventListener("focus", refreshContext);
    return () => window.removeEventListener("focus", refreshContext);
  }, [realm]);

  useEffect(() => {
    const abort = new AbortController();
    setContextError("");
    void tenantRequest<Context>(realm, `${base}/context`, { signal: abort.signal })
      .catch(async (error) => {
        if (realm === "owner" && error instanceof ApiError && error.code === "CHURCH_SUSPENDED") {
          return tenantRequest<Context>(realm, `${accountPath}/context`, { signal: abort.signal });
        }
        throw error;
      })
      .then((r) => {
        if (abort.signal.aborted) return;
        setCtx(r.data);
        const firstProfile = sheetTypes.find((type) => canReadProfile(r.data, type));
        const hasMembers = !!firstProfile;
        if (firstProfile)
          setSheet((selected) => (canReadProfile(r.data, selected) ? selected : firstProfile));
        const first = workbookTables.find((table) => canReadTable(r.data, table));
        const hasAccounts = realm === "owner" && r.data.capabilities.includes("accounts:manage");
        const firstLinkedSheet = linkedSheets.find((item) => canReadLinked(r.data, item));
        setLinkedSheet((selected) =>
          selected && canReadLinked(r.data, selected)
            ? selected
            : !hasMembers && !first && !hasAccounts
              ? (firstLinkedSheet ?? null)
              : null,
        );
        setOperational((selected) =>
          selected && canReadTable(r.data, selected)
            ? selected
            : hasMembers
              ? null
              : (first ?? null),
        );
        if (!hasMembers && !first && hasAccounts) setUsers(true);
        if (!hasMembers && !first && !hasAccounts && !firstLinkedSheet) {
          if (r.data.entitlement?.mode === "legacy" || !r.data.entitlement)
            setContextError("Bạn không có quyền xem các bảng Hội Thánh.");
          else setShowEntitlement(true);
        }
      })
      .catch((error) => {
        if (!abort.signal.aborted) setContextError(readError(error));
      });
    return () => abort.abort();
  }, [realm, base, accountPath, contextRefresh]);

  useEffect(() => {
    if (!canRead || !principalKey || operational || users || showEntitlement) return;
    if (sorting.consume({ sort, direction })) return;
    const abort = new AbortController();
    paging.current?.abort();
    paging.current = null;
    setLoadingMore(false);
    setPage(null);
    setLoadError("");
    void tenantRequest<MemberPage>(realm, `${path}?${query}`, { signal: abort.signal })
      .then((r) => {
        if (!abort.signal.aborted) setPage(r.data);
      })
      .catch((error) => {
        if (!abort.signal.aborted) setLoadError(readError(error));
      });
    return () => {
      abort.abort();
      paging.current?.abort();
    };
  }, [canRead, principalKey, realm, path, query, refresh, operational, users, showEntitlement]);

  const prayerSheetOpen = linkedSheet === "prayers";
  const financeSheetOpen = linkedSheet === "finance";
  useEffect(() => {
    setSearchError("");
    setResults(null);
    if (!searchTerm || !ctx || prayerSheetOpen || financeSheetOpen) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: searchTerm, limit: "8" });
      const profiles = Promise.all(
        sheetTypes
          .filter((type) => canReadProfile(ctx, type))
          .map(
            async (type) =>
              [
                type,
                (
                  await tenantRequest<MemberPage>(
                    realm,
                    `${path}?${new URLSearchParams({ ...Object.fromEntries(params), type, participation: "all" })}`,
                    { signal: abort.signal },
                  )
                ).data,
              ] as const,
          ),
      );
      const sheets = Promise.all(
        workbookTables
          .filter((table) => canReadTable(ctx, table))
          .map(
            async (table) =>
              [
                table,
                (
                  await tenantRequest<SheetPage>(realm, `${base}/workbook/${table}?${params}`, {
                    signal: abort.signal,
                  })
                ).data,
              ] as const,
          ),
      );
      const accounts = canReadAccounts
        ? tenantRequest<AccountSheetPage>(realm, `${accountPath}?${params}`, {
            signal: abort.signal,
          }).then((r) => r.data)
        : Promise.resolve(undefined);
      const schedule = ctx.capabilities.includes("schedule:read")
        ? tenantRequest<SchedulePage>(realm, `${base}/scheduling/occurrences?${params}`, {
            signal: abort.signal,
          }).then((r) => r.data)
        : Promise.resolve(undefined);
      const programs = ctx.capabilities.includes("programs:read")
        ? tenantRequest<ProgramPage>(realm, `${base}/programs/drafts?${params}`, {
            signal: abort.signal,
          }).then((r) => r.data)
        : Promise.resolve(undefined);
      const prayers = ctx.capabilities.includes("prayers:read")
        ? tenantRequest<PrayerWorkbookPage>(realm, `${base}/care/prayers/workbook`, {
            method: "POST",
            body: { view: "shared-search", q: searchTerm, limit: 8 },
            signal: abort.signal,
          }).then((r) => r.data)
        : Promise.resolve(undefined);
      void Promise.all([profiles, sheets, accounts, schedule, programs, prayers])
        .then(([profiles, pages, accounts, schedule, programs, prayers]) => {
          if (!abort.signal.aborted)
            setResults({
              term: searchTerm,
              pages: Object.fromEntries(profiles),
              operational: Object.fromEntries(pages),
              accounts,
              schedule,
              programs,
              prayers,
            });
        })
        .catch((error) => {
          if (!abort.signal.aborted) setSearchError(readError(error));
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [
    canRead,
    canReadAccounts,
    ctx,
    realm,
    base,
    path,
    accountPath,
    searchTerm,
    refresh,
    prayerSheetOpen,
    financeSheetOpen,
  ]);

  useEffect(() => {
    if (!activeDraft || !focusEditor.current) return;
    const active = Array.from(
      editorRoot.current?.querySelectorAll<HTMLElement>(
        `[data-workbook-editor="${focusEditor.current}"]`,
      ) ?? [],
    ).find((element) => element.getClientRects().length);
    active?.focus();
    focusEditor.current = null;
  }, [activeDraft]);

  async function loadMore() {
    if (navigationLocked || !page?.nextCursor || paging.current) return;
    const request = new AbortController();
    paging.current = request;
    setLoadingMore(true);
    setLoadError("");
    try {
      const params = new URLSearchParams(query);
      params.set("cursor", page.nextCursor);
      const reply = await tenantRequest<MemberPage>(realm, `${path}?${params}`, {
        signal: request.signal,
      });
      if (!request.signal.aborted)
        setPage(
          (old) =>
            old && {
              ...reply.data,
              items: [
                ...old.items,
                ...reply.data.items.filter((row) => !old.items.some((item) => item.id === row.id)),
              ],
            },
        );
    } catch (error) {
      if (!request.signal.aborted) setLoadError(readError(error));
    } finally {
      if (paging.current === request) {
        paging.current = null;
        setLoadingMore(false);
      }
    }
  }

  function clearError() {
    setLocalError("");
    mutation.setError("");
    mutation.setFields({});
  }

  useEffect(() => {
    setAvatarEdit(null);
    setAvatarUploading(false);
    return () => {
      avatarUpload.current?.abort();
      avatarUpload.current = null;
      avatarSourceRead.current?.abort();
      avatarSourceRead.current = null;
    };
  }, [realm, path, principalKey, canWrite]);

  function avatarSrc(row: ProfileRow) {
    return row.avatarId ? `/api/v1/${path}/${row.id}/avatar?v=${row.avatarId}` : undefined;
  }

  async function beginAvatar(row: ProfileRow) {
    if (!canWrite || navigationLocked) return;
    clearError();
    setAvatarEdit({
      row,
      zoom: avatarZoom.initial,
      source: row.avatarId ? "loading" : undefined,
    });
    if (!row.avatarId) return;
    const request = new AbortController();
    avatarSourceRead.current = request;
    try {
      const response = await requestWorkbookStream(
        realm,
        `${path}/${row.id}/avatar?v=${row.avatarId}&edit=1`,
        { signal: request.signal },
      );
      if (request.signal.aborted) return;
      if (response.status === 204) {
        setAvatarEdit({ row, zoom: avatarZoom.initial, source: "legacy" });
        return;
      }
      const header = response.headers.get(avatarZoomHeader);
      const zoom = header === null ? undefined : parseAvatarZoom(header);
      const blob = await response.blob();
      if (request.signal.aborted) return;
      if (zoom === undefined || !blob.size || blob.size > avatarSourceLimit)
        throw new Error("Không đọc được ảnh và mức zoom đã lưu. Vui lòng chọn lại ảnh.");
      setAvatarEdit({ row, zoom, source: { blob, zoom } });
    } catch (error) {
      if (request.signal.aborted) return;
      if (
        error instanceof ApiError &&
        (authErrorCodes.includes(error.code) || error.code === "FORBIDDEN")
      ) {
        setAvatarEdit(null);
        mutation.fail(error);
      } else {
        const conflict = error instanceof ApiError && error.code === "NOT_FOUND";
        setAvatarEdit({
          row,
          zoom: avatarZoom.initial,
          conflict,
          error: conflict
            ? "Ảnh đại diện đã thay đổi. Hủy và mở lại ô để tải ảnh hiện hành."
            : readError(error),
        });
      }
    } finally {
      if (avatarSourceRead.current === request) avatarSourceRead.current = null;
    }
  }

  function cancelAvatar() {
    if (locked) return;
    avatarSourceRead.current?.abort();
    avatarSourceRead.current = null;
    if (avatarEdit?.conflict) reloadMembers();
    setAvatarEdit(null);
  }

  async function saveAvatar() {
    if (!canWrite || locked || !avatarEdit || avatarEdit.conflict || avatarUpload.current) return;
    const { row, file, source, zoom } = avatarEdit;
    if (!file && (!row.avatarId || typeof source !== "object" || source.zoom === zoom)) return;
    const request = new AbortController();
    avatarUpload.current = request;
    setAvatarUploading(true);
    setAvatarEdit({ ...avatarEdit, error: undefined });
    stopPaging();
    try {
      const { data } = await tenantRequest<{ id: string }>(realm, `${path}/${row.id}/avatar`, {
        method: "POST",
        ...(file
          ? {
              rawBody: file,
              headers: { "Content-Type": file.type, [avatarZoomHeader]: String(zoom) },
            }
          : { body: { sourceAvatarId: row.avatarId, zoom } }),
        signal: request.signal,
      });
      if (!request.signal.aborted)
        mutation.send(`${path}/${row.id}`, "PATCH", { avatarUploadId: data.id }, row.version);
    } catch (error) {
      if (request.signal.aborted) return;
      if (
        error instanceof ApiError &&
        (authErrorCodes.includes(error.code) || error.code === "FORBIDDEN")
      ) {
        setAvatarEdit(null);
        mutation.fail(error);
      } else {
        const conflict =
          error instanceof ApiError && ["VERSION_CONFLICT", "NOT_FOUND"].includes(error.code);
        setAvatarEdit({
          ...avatarEdit,
          conflict,
          error: conflict
            ? "Ảnh đại diện đã thay đổi. Hủy và mở lại ô để tải ảnh hiện hành."
            : readError(error),
        });
      }
    } finally {
      if (avatarUpload.current === request) {
        avatarUpload.current = null;
        setAvatarUploading(false);
      }
    }
  }

  function begin(row?: ProfileRow, field: MemberSheetSort = "fullName", inline = false) {
    if (!canWrite || locked || draft) return;
    clearError();
    focusEditor.current = inline ? null : field;
    const next = createDraft(row);
    if (row && inline) {
      next.field = field;
      const failed = cellIssues.issues[workbookCellKey(path, row.id, field)];
      if (failed) {
        if (profileCellKey(profileDraftCell(next, field)) !== failed.original)
          next.row = { ...row, version: failed.version };
        if ("value" in failed.value) next.values[field] = failed.value.value;
        else Object.assign(next, failed.value);
      }
    }
    setDraft(next);
  }

  function cancel() {
    if (locked) return;
    clearError();
    setDraft(null);
  }

  function rejectCell(message: string) {
    const draft = draftStore.read();
    const row = inlineRow;
    const field = inlineField;
    if (!draft || !issueKey || !row || !field) return false;
    cellIssues.record(issueKey, {
      value: profileDraftCell(draft, field),
      original: issue?.original ?? profileCellKey(profileDraftCell(createDraft(row), field)),
      version: row.version,
      message,
    });
    setDraft(null);
    return true;
  }

  function revertCell(row: ProfileRow, field: MemberSheetSort) {
    if (locked || !canWrite) return;
    const key = workbookCellKey(path, row.id, field);
    void cellIssues.restore(
      key,
      async () => {
        const { data } = await tenantRequest<ProfileRow>(realm, `${path}/${row.id}`);
        setPage(
          (old) =>
            old && { ...old, items: old.items.map((item) => (item.id === row.id ? data : item)) },
        );
        if (issueKey === key) cancel();
      },
      readError,
    );
  }

  function chooseSheet(next: ProfileSheet, filter = "", label = filter) {
    if (navigationLocked) return;
    setUsers(false);
    leaveLinkedSheet();
    setOperational(null);
    setSheet(next);
    setSort("fullName");
    setDirection("asc");
    setSheetFilter(filter ? { query: filter, label } : null);
    setLookup("");
  }

  function applySort(order: WorkbookOrder<MemberSheetSort>, area?: WorkbookWindowArea) {
    if (locked || draft || !canRead) return;
    if (!page?.items.length) {
      setSort(order.sort);
      setDirection(order.direction);
      return;
    }
    stopPaging();
    setLoadError("");
    const viewport = area ?? workbookWindowArea(editorRoot.current);
    sorting.start(
      order,
      (signal, report) =>
        readWorkbookSort<MemberPage>(
          realm,
          `${path}?${workbookSortQuery(query, order)}`,
          page.items.length,
          viewport,
          report,
          { signal },
        ),
      (updated, next) => {
        setPage(updated);
        setSort(next.sort);
        setDirection(next.direction);
      },
      (error) => {
        if (workbookSortAccessLost(error)) setPage(null);
        setLoadError(readError(error));
      },
    );
  }

  function changeSort(column: MemberSheetSort, area?: WorkbookWindowArea) {
    applySort(sorting.next({ sort, direction }, column), area);
  }

  function moveColumn(from: string, to: string) {
    if (locked || from === to) return;
    const next = [...columnIds];
    const fromIndex = next.indexOf(from as ProfileColumnId),
      toIndex = next.indexOf(to as ProfileColumnId);
    if (fromIndex < 0 || toIndex < 0) return;
    const column = next[fromIndex];
    if (!column) return;
    next.splice(fromIndex, 1);
    next.splice(toIndex, 0, column);
    setOrder((old) => ({ ...old, [sheet]: next }));
  }

  const familySearch = useCallback(
    async (q: string, signal: AbortSignal) => {
      const r = await tenantRequest<FamilyPage>(
        realm,
        `${base}/families?${new URLSearchParams({ q, limit: "12" })}`,
        { signal },
      );
      return r.data.items.map((f) => ({
        ...f,
        label: f.name ?? (f.people.join(", ") || "Gia đình chưa đặt tên"),
      }));
    },
    [realm, base],
  );
  const loadUnits = useCallback(
    async (kind: Ministry | "area", q: string, signal: AbortSignal) => {
      const params = new URLSearchParams({ kind, q, limit: "12", status: "all" });
      const r = await tenantRequest<{ units: UnitPage }>(realm, `${path}/options?${params}`, {
        signal,
      });
      return r.data.units.items.map((u) => ({
        id: u.id,
        label: u.name,
        inactive: u.status !== "active",
      }));
    },
    [realm, path],
  );
  const ageUnits = useCallback(
    (q: string, signal: AbortSignal) => loadUnits("age_ministry", q, signal),
    [loadUnits],
  );
  const serviceUnits = useCallback(
    (q: string, signal: AbortSignal) => loadUnits("service_ministry", q, signal),
    [loadUnits],
  );
  const areaUnits = useCallback(
    (q: string, signal: AbortSignal) => loadUnits("area", q, signal),
    [loadUnits],
  );
  const peopleSearch = useCallback(
    async (q: string, signal: AbortSignal) => {
      const r = await tenantRequest<MemberPage>(
        realm,
        `${path}?${new URLSearchParams({ q, limit: "12", participation: "all" })}`,
        { signal },
      );
      return r.data.items.map((p) => ({ id: p.id, label: p.fullName }));
    },
    [realm, path],
  );

  function save() {
    const draft = draftStore.read();
    if (!draft || !canWrite || locked) return;
    const { row, values } = draft;
    const original = rowValues(row);
    clearError();
    if (!values.fullName.trim()) {
      if (!rejectCell("Nhập họ và tên.")) mutation.setFields({ fullName: "Nhập họ và tên." });
      return;
    }
    const edit = {
      fullName: values.fullName,
      gender: values.gender,
      phone: values.phone.trim() || null,
      birthDate: values.birthDate || null,
      participation: values.participation,
      ...(sheet === "believer" ? { membership: values.membership || null } : {}),
    };
    const fields: Record<string, unknown> = Object.fromEntries(
      Object.entries(edit).filter(
        ([key]) => values[key as MemberSheetSort] !== original[key as MemberSheetSort],
      ),
    );
    const family = draft.family;
    if (family?.newName || (family?.id ?? null) !== (row?.family.id ?? null))
      fields.family = family?.newName
        ? { kind: "new", name: family.newName, areaId: family.areaId }
        : family
          ? { kind: "existing", id: family.id }
          : null;
    const selectedIds = [...draft.ageMinistries, ...draft.serviceMinistries].map((u) => u.id);
    const priorIds = row?.assignment.unitIds ?? [];
    if (selectedIds.length !== priorIds.length || selectedIds.some((id) => !priorIds.includes(id)))
      fields.assignment = { unitIds: selectedIds };
    if (
      ["firstVisit", "believedOn", "referrer"].some(
        (key) => values[key as MemberSheetSort] !== original[key as MemberSheetSort],
      ) ||
      (draft.caregiver?.id ?? null) !== (row?.visitor?.caregiverId ?? null)
    ) {
      fields.visitor = {
        firstVisit: values.firstVisit || null,
        ...(sheet === "believer" ? { believedOn: values.believedOn || null } : {}),
        referrer: values.referrer.trim() || null,
        caregiverId: draft.caregiver?.id ?? null,
      };
    }
    if (
      sheet === "believer" &&
      ["baptismStatus", "baptismDate", "baptismPlace"].some(
        (key) => values[key as MemberSheetSort] !== original[key as MemberSheetSort],
      )
    )
      fields.baptism = {
        status: values.baptismStatus,
        date: values.baptismDate || null,
        place: values.baptismPlace.trim() || null,
      };
    if (row && !Object.keys(fields).length) {
      if (issueKey) cellIssues.clear(issueKey);
      cancel();
      return;
    }
    stopPaging();
    mutation.send(
      row ? `${path}/${row.id}` : path,
      row ? "PATCH" : "POST",
      row ? fields : { ...edit, ...fields, type: sheet },
      row?.version,
    );
  }

  function renderCell(id: MemberSheetSort, current: Draft) {
    const column = getColumn(id);
    const shared = { column, disabled: locked, inline: !!current.field };
    const key = profileFieldPath(id);
    const error =
      mutation.fields[key] || mutation.fields[`${key}.name`] || mutation.fields[`${key}.id`];
    let editor: React.ReactNode;
    if (id === "family")
      editor = (
        <ProfileLookup
          {...shared}
          selected={current.family ? [current.family] : []}
          load={familySearch}
          onSelect={(family) => setDraft((old) => old && { ...old, family })}
          onRemove={() => setDraft((old) => old && { ...old, family: null })}
          onAdd={(name) =>
            setDraft(
              (old) =>
                old && {
                  ...old,
                  family: {
                    id: "new",
                    label: name,
                    newName: name,
                    areaId: null,
                    areaName: null,
                  },
                },
            )
          }
        />
      );
    else if (id === "area" && current.family?.newName) {
      const family = current.family;
      editor = (
        <ProfileLookup
          {...shared}
          load={areaUnits}
          selected={family.areaId ? [{ id: family.areaId, label: family.areaName ?? "" }] : []}
          onSelect={({ id, label, inactive }) => {
            if (!inactive)
              setDraft(
                (old) => old && { ...old, family: { ...family, areaId: id, areaName: label } },
              );
          }}
          onRemove={() =>
            setDraft(
              (old) => old && { ...old, family: { ...family, areaId: null, areaName: null } },
            )
          }
        />
      );
    } else if (id === "area") return current.family?.areaName || "—";
    else if (id === "ageMinistries" || id === "serviceMinistries")
      editor = (
        <ProfileLookup
          {...shared}
          selected={current[id]}
          load={id === "ageMinistries" ? ageUnits : serviceUnits}
          onSelect={({ id: unitId, label, inactive }) => {
            if (!inactive)
              setDraft((old) => old && { ...old, [id]: [...old[id], { id: unitId, label }] });
          }}
          onRemove={(unitId) =>
            setDraft((old) => old && { ...old, [id]: old[id].filter((u) => u.id !== unitId) })
          }
          onAdd={
            ctx?.capabilities.includes("organization:manage")
              ? (name) => {
                  mutation.send(unitPath, "POST", {
                    name,
                    kind: id === "ageMinistries" ? "age_ministry" : "service_ministry",
                  });
                }
              : undefined
          }
        />
      );
    else if (id === "caregiver")
      editor = (
        <ProfileLookup
          {...shared}
          selected={current.caregiver ? [current.caregiver] : []}
          load={peopleSearch}
          onSelect={(caregiver) => setDraft((old) => old && { ...old, caregiver })}
          onRemove={() => setDraft((old) => old && { ...old, caregiver: null })}
        />
      );
    else {
      const renderInput = (value: string) => (
        <ProfileCellInput
          {...shared}
          value={value}
          error={error ?? (current.field === id ? issue?.message : undefined)}
          onChange={(value) => {
            const change = (old: Draft | null) =>
              old && { ...old, values: { ...old.values, [id]: value } };
            if (column.options || column.type === "date") setDraft(change);
            else draftStore.update(change);
            if (mutation.fields[key]) mutation.setFields((old) => ({ ...old, [key]: "" }));
          }}
        />
      );
      editor = (
        <WorkbookDraftField
          store={draftStore}
          select={(latest) => latest?.values[id] ?? current.values[id]}
        >
          {renderInput}
        </WorkbookDraftField>
      );
    }
    return (
      <Stack space="compact" className="profile-workbook-cell">
        {editor}
        {error && <small className="ui-field-error">{error}</small>}
      </Stack>
    );
  }

  function profileActions(row: ProfileRow) {
    return (
      <div className="profile-workbook-row-actions">
        {canWrite && (
          <IconButton
            className="workbook-quiet-action"
            label={`Sửa dòng ${row.fullName}`}
            icon="pencil"
            disabled={navigationLocked}
            onClick={() => begin(row)}
          />
        )}
        {onMember && (
          <IconButton
            className="workbook-quiet-action"
            label={`Mở hồ sơ ${row.fullName}`}
            icon="file"
            disabled={navigationLocked}
            onClick={() => onMember(row.id)}
          />
        )}
      </div>
    );
  }

  const avatarPending =
    !!pendingRow && Object.hasOwn(pendingRow.body, "avatarUploadId") && !mutation.busy;
  const savedAvatar = typeof avatarEdit?.source === "object" ? avatarEdit.source : undefined;
  const avatarContent = avatarEdit && (
    <AvatarField
      name={avatarEdit.row.fullName}
      src={avatarSrc(avatarEdit.row)}
      image={avatarEdit.file ?? savedAvatar?.blob}
      zoom={avatarEdit.zoom}
      error={avatarEdit.error}
      conflict={!!avatarEdit.conflict}
      locked={locked || !canWrite}
      busy={avatarUploading || mutation.busy}
      loading={avatarEdit.source === "loading"}
      legacy={avatarEdit.source === "legacy" && !avatarEdit.file}
      changed={!!avatarEdit.file || (!!savedAvatar && savedAvatar.zoom !== avatarEdit.zoom)}
      onChange={(file) =>
        setAvatarEdit({
          ...avatarEdit,
          file,
          error: undefined,
          zoom: file ? avatarZoom.initial : (savedAvatar?.zoom ?? avatarZoom.initial),
        })
      }
      onZoom={(zoom) => setAvatarEdit({ ...avatarEdit, zoom })}
      onSave={() => void saveAvatar()}
      onCancel={cancelAvatar}
    />
  );

  const editActions = (
    <div className="profile-workbook-row-actions">
      <Button disabled={locked} onClick={cancel}>
        Hủy
      </Button>
      <Button variant="primary" disabled={locked} onClick={() => void save()}>
        Lưu
      </Button>
    </div>
  );

  const activeTab =
    showEntitlement && managedEntitlement
      ? "entitlement"
      : (linkedSheet ??
        (users && canReadAccounts
          ? "users"
          : operational
            ? careTables.includes(operational)
              ? "care"
              : operational
            : sheet));
  const capabilities = ctx?.capabilities ?? [];
  const firstCare = careTables.find((type) => ctx && canReadTable(ctx, type));
  const workspaceHeader = workspace && ((locked: boolean) => workspace(ctx?.church.name, locked));
  const tabItems = [
    ...sheetTypes
      .filter((type) => !ctx || canReadProfile(ctx, type))
      .map((type) => ({ id: type, label: profileSheetTabs[type] })),
    ...(firstCare ? [{ id: "care", label: "Chăm sóc" }] : []),
    ...(["rites", "marriage", "funeral"] as const)
      .filter((table) => ctx && canReadTable(ctx, table))
      .map((table) => ({ id: table, label: workbookLabels[table] })),
    ...(canReadAccounts ? [{ id: "users", label: "Users" }] : []),
    ...(capabilities.includes("families:read") ? [{ id: "families", label: "Gia đình" }] : []),
    ...linkedSheets
      .filter((item) => ctx && canReadLinked(ctx, item))
      .map((item) => ({ id: item, label: linkedLabels[item] })),
    ...(managedEntitlement ? [{ id: "entitlement", label: "Gói tính năng" }] : []),
  ];
  function chooseUsers(filter: AccountFilter | null = null) {
    setUsers(true);
    leaveLinkedSheet();
    setOperational(null);
    setAccountFilter(filter);
    setLookup("");
  }
  function chooseOperational(table: WorkbookTable, filter: typeof operationFilter = null) {
    setUsers(false);
    leaveLinkedSheet();
    setOperational(table);
    setOperationFilter(filter);
    setLookup("");
  }
  function leaveLinkedSheet() {
    if (!linkedSheet) return;
    setLinkedSheet(null);
    setLinkedFilter(null);
    const url = new URL(location.href);
    url.searchParams.delete("sheet");
    history.replaceState(null, "", url);
  }
  function chooseLinkedSheet(sheet: LinkedSheet, filter: typeof linkedFilter = null) {
    setUsers(false);
    setOperational(null);
    setLinkedSheet(sheet);
    setLinkedFilter(filter);
    setLookup("");
    const url = new URL(location.href);
    for (const key of [
      "occurrenceId",
      "view",
      "programId",
      "programUnit",
      "programOccurrence",
      "programRevision",
    ])
      url.searchParams.delete(key);
    url.searchParams.set("sheet", sheet);
    history.replaceState(null, "", url);
  }
  const footer = (disabled: boolean) => (
    <nav className="profile-workbook-footer workbook-footer" aria-label="Các sheet">
      <Tabs
        id={tabsId}
        items={tabItems.map((item) => ({ ...item, disabled }))}
        value={activeTab}
        onChange={(id) => {
          setShowEntitlement(id === "entitlement");
          if (id === "entitlement") return;
          if (id === "believer" || id === "visitor") chooseSheet(id);
          else if (id === "users") chooseUsers();
          else if (id === "schedule" || id === "programs" || id === "prayers" || id === "finance")
            chooseLinkedSheet(id);
          else if (id === "care") {
            if (firstCare) chooseOperational(firstCare);
          } else chooseOperational(id as WorkbookTable);
        }}
      />
    </nav>
  );
  const searchInput = (disabled: boolean) => (
    <div className="profile-workbook-search workbook-search">
      <Icon name="search" />
      <TextInput
        type="search"
        maxLength={100}
        aria-label="Tìm trong các sheet"
        placeholder={
          linkedSheet
            ? "Tìm trong các sheet…"
            : canReadAccounts
              ? "Tìm tên, số điện thoại, email…"
              : "Tìm tên, số điện thoại…"
        }
        value={lookup}
        disabled={disabled || !ctx}
        onChange={(event) => setLookup(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setLookup("");
        }}
      />
    </div>
  );
  const hits = results?.term === searchTerm ? results : null;
  const resultView =
    searchTerm &&
    ctx &&
    (searchError ? (
      <Feedback tone="error">{searchError}</Feedback>
    ) : !hits ? (
      <Loading />
    ) : (
      <div className="profile-workbook-search-results">
        {hits.pages &&
          sheetTypes.map((type) => {
            const result = hits.pages?.[type];
            if (!result?.items.length) return null;
            return (
              <Card key={type} spacing="compact" aria-label={profileSheetLabels[type]}>
                <strong>{profileSheetLabels[type]}</strong>
                {result.items.map((row) => (
                  <Button
                    key={row.id}
                    variant="link"
                    onClick={() => chooseSheet(type, row.code, row.fullName)}
                  >
                    {row.fullName}
                  </Button>
                ))}
                {result.nextCursor && (
                  <Button onClick={() => chooseSheet(type, searchTerm)}>Xem tất cả kết quả</Button>
                )}
              </Card>
            );
          })}
        {workbookTables.map((table) => {
          const result = hits.operational[table];
          if (!result?.items.length) return null;
          return (
            <Card key={table} spacing="compact" aria-label={workbookLabels[table]}>
              <strong>{workbookLabels[table]}</strong>
              {result.items.map((row) => (
                <Button
                  key={row.id}
                  variant="link"
                  onClick={() => chooseOperational(table, { id: row.id, label: row.label })}
                >
                  {row.label}
                </Button>
              ))}
              {result.nextCursor && (
                <Button
                  onClick={() => chooseOperational(table, { q: searchTerm, label: searchTerm })}
                >
                  Xem tất cả kết quả
                </Button>
              )}
            </Card>
          );
        })}
        {!!hits.accounts?.items.length && (
          <Card spacing="compact" aria-label="Tài khoản">
            <strong>Tài khoản</strong>
            {hits.accounts.items.map((row) => (
              <Button
                key={row.id}
                variant="link"
                onClick={() => chooseUsers({ id: row.id, label: row.displayName })}
              >
                {row.displayName} · {row.email}
              </Button>
            ))}
            {hits.accounts.nextCursor && (
              <Button onClick={() => chooseUsers({ q: searchTerm, label: searchTerm })}>
                Xem tất cả kết quả
              </Button>
            )}
          </Card>
        )}
        {(["schedule", "programs"] as const).map((item) => {
          const page = hits[item];
          const rows =
            item === "schedule"
              ? hits.schedule?.items.map((row) => ({
                  id: row.id,
                  label: `${row.input.label} · ${scheduleDate(row.startAt)}`,
                }))
              : hits.programs?.items.map((row) => ({
                  id: row.id,
                  label: `${row.snapshot.unitName} · ${row.snapshot.label}`,
                }));
          return rows?.length ? (
            <Card key={item} spacing="compact" aria-label={worshipLabels[item]}>
              <strong>{worshipLabels[item]}</strong>
              {rows.map((row) => (
                <Button key={row.id} variant="link" onClick={() => chooseLinkedSheet(item, row)}>
                  {row.label}
                </Button>
              ))}
              {page?.nextCursor && (
                <Button
                  onClick={() => chooseLinkedSheet(item, { q: searchTerm, label: searchTerm })}
                >
                  Xem tất cả kết quả
                </Button>
              )}
            </Card>
          ) : null;
        })}
        {!!hits.prayers?.items.length && (
          <Card spacing="compact" aria-label="Cầu thay">
            <strong>Cầu thay</strong>
            {hits.prayers.items.map((row) => (
              <Button
                key={row.id}
                variant="link"
                onClick={() => chooseLinkedSheet("prayers", { id: row.id, label: "" })}
              >
                <WorkbookCellText value={row.content} />
              </Button>
            ))}
            {hits.prayers.nextCursor && (
              <Button
                onClick={() => chooseLinkedSheet("prayers", { q: searchTerm, label: searchTerm })}
              >
                Xem tất cả kết quả
              </Button>
            )}
          </Card>
        )}
        {!Object.values(hits.pages ?? {}).some((page) => page.items.length) &&
          !Object.values(hits.operational).some((page) => page?.items.length) &&
          !hits.accounts?.items.length &&
          !hits.schedule?.items.length &&
          !hits.programs?.items.length &&
          !hits.prayers?.items.length && <EmptyState message="Không tìm thấy kết quả." />}
      </div>
    ));
  if (showEntitlement && managedEntitlement && role) {
    return (
      <main className="excel-like-entry profile-workbook">
        {workspaceHeader?.(locked)}
        <Stack
          className="profile-workbook-body"
          role="tabpanel"
          id={`${tabsId}-panel-entitlement`}
          aria-labelledby={`${tabsId}-tab-entitlement`}
        >
          <ChurchEntitlementSummary entitlement={managedEntitlement} role={role} />
        </Stack>
        {footer(navigationLocked)}
      </main>
    );
  }
  if (linkedSheet && ctx && canReadLinked(ctx, linkedSheet)) {
    const label = linkedLabels[linkedSheet];
    const render = (
      locked: boolean,
      actions: WorkbookHeaderActions | null,
      content: ReactNode,
      search: ReactNode = searchInput(locked),
    ) => (
      <main
        className="profile-workbook workbook-operational"
        aria-labelledby="profile-workbook-heading"
      >
        <WorkbookHeader
          workspace={workspaceHeader}
          title={label}
          backLabel={
            financeSheetOpen
              ? "Về Tài chính"
              : prayerSheetOpen
                ? "Về Chăm sóc và Cầu thay"
                : "Về Thờ phượng và Lịch giảng"
          }
          onBack={
            financeSheetOpen
              ? onFinance && (() => onFinance(initialFinanceSheet ?? ""))
              : prayerSheetOpen
                ? onPrayers
                : onWorship
          }
          locked={locked}
          search={search}
          actions={actions ?? undefined}
        />
        <Stack
          className="profile-workbook-body"
          role="tabpanel"
          id={`${tabsId}-panel-${linkedSheet}`}
          aria-labelledby={`${tabsId}-tab-${linkedSheet}`}
        >
          {!locked && !prayerSheetOpen && !financeSheetOpen && resultView}
          {content}
        </Stack>
        {footer(locked)}
      </main>
    );
    const props = {
      realm,
      churchId,
      pending,
      onPending,
      onAuthError,
      workbook: {
        capabilities,
        render,
        selected: linkedFilter,
        clearSelection: () => setLinkedFilter(null),
      },
    };
    if (linkedSheet === "finance")
      return (
        <FinanceWorkbook
          context={ctx}
          churchId={churchId}
          initial={initialFinanceSheet}
          pending={pending}
          onPending={onPending}
          onAuthError={onAuthError}
          render={render}
        />
      );
    if (linkedSheet === "prayers")
      return (
        <PrayersView
          realm={realm}
          churchId={churchId}
          pending={pending}
          onPending={onPending}
          onAuthError={onAuthError}
          workbook={{
            initial: linkedFilter,
            render: (locked, actions, search, content) => render(locked, actions, content, search),
          }}
        />
      );
    return linkedSheet === "schedule" ? (
      <SchedulingView {...props} onTitle={() => {}} />
    ) : (
      <ProgramsView {...props} />
    );
  }
  if (users && canReadAccounts && ctx && onAccounts && onRecentAuth && onResumeHandled)
    return (
      <AccountWorkbook
        workspace={workspaceHeader}
        church={ctx.church}
        principalKey={principalKey}
        filter={accountFilter}
        clearFilter={() => setAccountFilter(null)}
        view={accountView}
        onView={setAccountView}
        pending={pending}
        onPending={onPending}
        onAuthError={onAuthError}
        onBack={onAccounts}
        onRecentAuth={(request) => {
          history.replaceState(null, "", `${location.pathname}?sheet=users`);
          onRecentAuth(request);
        }}
        resumeReset={resumeReset ?? null}
        onResumeHandled={onResumeHandled}
        search={searchInput}
        searchResults={resultView}
        footer={footer}
        tabsId={tabsId}
      />
    );
  if (operational && ctx && canReadTable(ctx, operational))
    return (
      <OperationalWorkbook
        workspace={workspaceHeader}
        key={operational}
        table={operational}
        realm={realm}
        churchId={churchId}
        base={base}
        capabilities={ctx.capabilities}
        entitlement={ctx.entitlement}
        principalKey={principalKey}
        filter={operationFilter}
        setFilter={setOperationFilter}
        onPickTable={chooseOperational}
        pending={pending}
        onPending={onPending}
        onBack={onBack}
        onOpenFamily={onFamily}
        onAuthError={onAuthError}
        search={searchInput}
        searchResults={resultView}
        footer={footer}
        tabsId={tabsId}
        activeTab={activeTab}
        view={operationalViews[operational]}
        cellIssues={operationalCellIssues}
        onView={(view) => setOperationalViews((old) => ({ ...old, [operational]: view }))}
      />
    );

  const displayedRows = draft && !draft.row ? [...rows, undefined] : rows;
  return (
    <main
      className="profile-workbook"
      aria-labelledby="profile-workbook-heading"
      ref={editorRoot}
      onFocusCapture={rememberEditorFocus}
    >
      <WorkbookHeader
        workspace={workspaceHeader}
        title={profileSheetLabels[sheet]}
        backLabel="Về danh sách thuộc viên"
        onBack={onBack}
        locked={navigationLocked}
        search={searchInput(navigationLocked)}
        actions={{
          add: canWrite ? { run: () => begin(), disabled: navigationLocked || !page } : undefined,
          importFile: canImport
            ? { run: () => setExchange("import"), disabled: navigationLocked }
            : undefined,
          exportFile: canExport
            ? { run: () => setExchange("export"), disabled: navigationLocked }
            : undefined,
          settings: { run: () => setSettings(true), disabled: navigationLocked || !canRead },
        }}
      />
      <Stack
        className="profile-workbook-body"
        role="tabpanel"
        id={`${tabsId}-panel-${sheet}`}
        aria-labelledby={`${tabsId}-tab-${sheet}`}
      >
        {contextError && <Feedback tone="error">{contextError}</Feedback>}
        {!ctx && !contextError && <Loading />}
        {[localError || mutation.inlineError, loadError].filter(Boolean).map((error) => (
          <Feedback key={error} tone="error">
            {error}
          </Feedback>
        ))}
        {pendingRow && (
          <Stack space="compact">
            <Feedback tone="warning">
              Thao tác chưa được đối soát. Hãy kiểm tra kết quả trước khi rời bảng.
            </Feedback>
            <Button
              disabled={mutation.busy || !canWrite || pendingRow.principalKey !== principalKey}
              onClick={() => void mutation.execute(pendingRow, true)}
            >
              Kiểm tra kết quả
            </Button>
            <Button disabled={mutation.busy} onClick={() => setReconcile(true)}>
              Về bảng để đối soát
            </Button>
          </Stack>
        )}
        {!draft && resultView}
        {canRead && (
          <Stack space="content">
            {sheetFilter && (
              <div className="profile-workbook-actions">
                <span>{sheetFilter.label}</span>
                <IconButton
                  icon="close"
                  label="Bỏ lọc hồ sơ"
                  disabled={navigationLocked}
                  onClick={() => setSheetFilter(null)}
                />
              </div>
            )}
            {!page && !loadError && <Loading />}
            {page && !rows.length && !draft && (
              <EmptyState message={sheetFilter ? "Không tìm thấy hồ sơ." : "Chưa có hồ sơ."} />
            )}
            {!mobile && (page || !loadError) && (
              <div className="profile-workbook-desktop">
                <WorkbookGrid
                  label={profileSheetLabels[sheet]}
                  columns={visibleColumns}
                  selection={selection}
                  sort={sorting.order?.sort ?? sort}
                  direction={sorting.order?.direction ?? direction}
                  pinRows={pins[sheet].rows}
                  pinColumns={pins[sheet].columns}
                  locked={navigationLocked}
                  sortPending={sorting.pending}
                  sortLocked={!page || locked || !!draft || !!avatarEdit}
                  placeholderHeight={sorting.rowHeight}
                  onViewportChange={sorting.showViewport}
                  onSort={(id, area) => changeSort(id as MemberSheetSort, area)}
                  onMove={moveColumn}
                  onEdit={(rowId, column) => {
                    const row = rows.find((r) => r.id === rowId);
                    if (!row || column === "age") return;
                    if (column === "avatar") {
                      void beginAvatar(row);
                      return;
                    }
                    const field = column as MemberSheetSort;
                    begin(row, field, true);
                  }}
                  inlineEdit={
                    avatarEdit && !avatarPending
                      ? {
                          rowId: avatarEdit.row.id,
                          columnId: avatarColumn.id,
                          label: avatarColumn.label,
                          saveMode: "explicit",
                          content: avatarContent,
                          locked,
                          onCancel: cancelAvatar,
                        }
                      : inlineRow && inlineField && draft
                        ? {
                            rowId: inlineRow.id,
                            columnId: inlineField,
                            label: getColumn(inlineField).label,
                            content:
                              inlineField === "family" ? (
                                <Stack space="compact">
                                  {renderCell(inlineField, draft)}
                                  {draft.family?.newName && renderCell("area", draft)}
                                </Stack>
                              ) : (
                                renderCell(inlineField, draft)
                              ),
                            locked,
                            error: localError || mutation.error || issue?.message,
                            onRevert: issue && (() => revertCell(inlineRow, inlineField)),
                            onCancel: cancel,
                            onSave: (error) => {
                              if (error) rejectCell(error);
                              else save();
                              return undefined;
                            },
                          }
                        : undefined
                  }
                  rows={(sorting.preview?.rows ?? displayedRows).map((row) => {
                    if (!row && sorting.preview) return undefined;
                    const id = row?.id ?? newId;
                    const active = activeDraft === id && !draft?.field ? draft : null;
                    let values = active?.values;
                    return {
                      id,
                      action: () => (active ? editActions : row && profileActions(row)),
                      editing: !!active,
                      canEdit: (column) =>
                        !!row &&
                        canWrite &&
                        column !== "age" &&
                        column !== "area" &&
                        !navigationLocked,
                      cellIssue: (column) => {
                        if (!row || active || !canWrite || column === "avatar") return;
                        const failed = cellIssues.issues[workbookCellKey(path, id, column)];
                        if (failed)
                          return {
                            content: profileCellLabel(column as MemberSheetSort, failed.value),
                            message: failed.message,
                            onRevert: () => revertCell(row, column as MemberSheetSort),
                          };
                      },
                      cell: (key) => {
                        if (key === "avatar")
                          return row ? (
                            <AvatarThumbnail name={row.fullName} src={avatarSrc(row)} />
                          ) : (
                            "—"
                          );
                        const id = key as MemberSheetSort,
                          column = getColumn(id);
                        if (active && column.id !== "age") return renderCell(id, active);
                        values ??= rowValues(row);
                        return cellLabel(column, values[id]);
                      },
                    };
                  })}
                />
              </div>
            )}
            {mobile && page && (
              <div className="profile-workbook-mobile">
                <WorkbookRecordWindow
                  className="workbook-record-list"
                  rows={sorting.preview?.rows ?? displayedRows}
                  pending={sorting.pending}
                  rowHeight={sorting.rowHeight}
                  onViewportChange={sorting.showViewport}
                  keep={activeDraft ?? avatarEdit?.row.id}
                  render={(row) => {
                    const id = row?.id ?? newId;
                    const active = activeDraft === id ? draft : null;
                    const values = active?.values ?? rowValues(row);
                    return (
                      <section
                        className="workbook-record"
                        data-editing={!!active || undefined}
                        key={id}
                        aria-label={row?.fullName ?? "Dòng hồ sơ mới"}
                      >
                        <Stack space={active ? "content" : "compact"}>
                          <div className="profile-workbook-mobile-heading">
                            {row &&
                              (canWrite ? (
                                <Button
                                  variant="link"
                                  aria-label={`Sửa ảnh đại diện của ${row.fullName}`}
                                  disabled={navigationLocked}
                                  onClick={() => void beginAvatar(row)}
                                >
                                  <AvatarThumbnail name={row.fullName} src={avatarSrc(row)} />
                                </Button>
                              ) : (
                                <AvatarThumbnail name={row.fullName} src={avatarSrc(row)} />
                              ))}
                            <strong>
                              {active ? (
                                (row?.fullName ?? "Dòng mới")
                              ) : (
                                <WorkbookCellText value={row?.fullName ?? "Dòng mới"} />
                              )}
                            </strong>
                            {!active && row && profileActions(row)}
                          </div>
                          <dl className="profile-workbook-mobile-data">
                            {profileColumns.map((key) => {
                              const column = getColumn(key);
                              return (
                                <div key={key} className="profile-workbook-mobile-field">
                                  <dt>{column.label}</dt>
                                  <dd>
                                    {active &&
                                    column.id !== "age" &&
                                    (!active.field ||
                                      active.field === key ||
                                      (active.field === "family" &&
                                        key === "area" &&
                                        active.family?.newName)) ? (
                                      renderCell(key, active)
                                    ) : (
                                      <WorkbookCellText value={cellLabel(column, values[key])} />
                                    )}
                                  </dd>
                                </div>
                              );
                            })}
                          </dl>
                          {active && editActions}
                        </Stack>
                      </section>
                    );
                  }}
                />
              </div>
            )}
            {draft && !locked && (localError || mutation.inlineError) && (
              <Button
                onClick={() => {
                  cancel();
                  setRefresh((n) => n + 1);
                }}
              >
                Hủy bản nháp và tải lại
              </Button>
            )}
            {page?.nextCursor && (
              <PaginationControl
                disabled={navigationLocked}
                loading={loadingMore}
                onMore={() => void loadMore()}
              />
            )}
            {loadError && <Button onClick={() => setRefresh((n) => n + 1)}>Tải lại bảng</Button>}
          </Stack>
        )}
      </Stack>
      {footer(navigationLocked)}
      <Modal
        open={!!avatarEdit && mobile && !avatarPending}
        title="Ảnh đại diện"
        onClose={cancelAvatar}
        locked={locked}
      >
        {mobile && !avatarPending && avatarContent}
      </Modal>
      <Modal open={settings} title="Sắp xếp và ghim bảng" onClose={() => setSettings(false)}>
        <Stack space="content">
          <Field label="Cột sắp xếp">
            <Select
              value={sort}
              onChange={(e) =>
                applySort({ sort: e.target.value as MemberSheetSort, direction: "asc" })
              }
            >
              {profileColumns.map((id) => (
                <option key={id} value={id}>
                  {getColumn(id).label}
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
                    value={pins[sheet][key]}
                    onChange={(e) => {
                      const count = Number(e.target.value);
                      setPins((old) => ({ ...old, [sheet]: { ...old[sheet], [key]: count } }));
                    }}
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

      <Modal
        open={reconcile}
        title="Đối soát trước thao tác mới"
        locked={mutation.busy}
        onClose={() => setReconcile(false)}
      >
        <Stack space="content">
          <p>
            Chưa xác định kết quả thao tác trước. Kiểm tra bảng và hồ sơ hiện tại trước khi gửi lại.
          </p>
          <Button
            disabled={mutation.busy}
            onClick={() => {
              onPending(null);
              setReconcile(false);
              setDraft(null);
              setRefresh((n) => n + 1);
              mutation.setError("");
              publish("warning", "Đối soát hồ sơ trong bảng trước khi tạo thao tác mới.");
            }}
          >
            Về bảng để đối soát
          </Button>
        </Stack>
      </Modal>
      <Modal
        open={!!exchangeMode && !!ctx}
        title={exchangeMode === "export" ? "Xuất dữ liệu hồ sơ" : "Nhập dữ liệu hồ sơ"}
        locked={!!pending}
        onClose={() => setExchange(null)}
      >
        {ctx && exchangeMode && (
          <DataExchangePanel
            key={exchangeMode}
            realm={realm}
            churchId={churchId}
            principalKey={principalKey}
            capabilities={ctx.capabilities}
            filters={filters}
            filterSummary={`${profileSheetLabels[sheet]}${sheetFilter ? ` · ${sheetFilter.label}` : ""}`}
            embeddedMode={exchangeMode}
            profile={sheet}
            initialColumns={profileColumns.map((id) => (id === "family" ? "familyName" : id))}
            pending={pending}
            onPending={onPending}
            onAuthError={onAuthError}
            onChanged={() => setRefresh((n) => n + 1)}
          />
        )}
      </Modal>
    </main>
  );
}
