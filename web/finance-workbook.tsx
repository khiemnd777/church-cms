import { type ReactNode, useEffect, useId, useState } from "react";
import type { Payments } from "../api/finance/payments";
import type { FinanceSummary } from "../api/finance/reporting";
import { ledgerLabels } from "../api/finance/workbook-query";
import type { SheetColumn } from "../api/workbook/columns";
import { ApiError, churchRequest } from "./api";
import type { SettingsContext } from "./church-settings";
import { canUseFeature } from "./entitlement-access";
import { ExpensesView } from "./expenses";
import { type ExpenseContext, type ExpensePage, expenseStates } from "./expenses-api";
import { FinanceConfiguration } from "./finance";
import type { FundDto } from "./finance-api";
import { FinanceIncomeView, FinanceSourcePicker } from "./finance-income";
import {
  type IncomePage,
  type IncomeRow,
  type LedgerRow,
  vnd,
  vnToday,
} from "./finance-income-api";
import { PaymentDetail } from "./finance-payments";
import { PeriodPanel } from "./finance-periods";
import { authErrorCodes, type TenantIntent } from "./tenant-mutation";
import {
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  Feedback,
  Field,
  Loading,
  Select,
  Stack,
  Tabs,
  TextInput,
  Toolbar,
} from "./ui/components";
import { Icon } from "./ui/icons";
import type { WorkbookHeaderActions } from "./workbook-header";
import { useWorkbookLayout, WorkbookSheetGrid } from "./workbook-sheet-grid";
import { useWorkbookSort, type WorkbookOrder, workbookSortAccessLost } from "./workbook-sort";

type Payment = Awaited<ReturnType<Payments["list"]>>["items"][number];
type Month = FinanceSummary["months"][number];
type FinanceSheet = "funds" | "receipts" | "expense-proposals" | "payments" | "ledger" | "periods";
type AccountContext = SettingsContext & { expense?: ExpenseContext };
type Render = (
  locked: boolean,
  actions: WorkbookHeaderActions,
  content: ReactNode,
  search: ReactNode,
) => ReactNode;
type Common = {
  churchId: string;
  pending: TenantIntent | null;
  onPending: (value: TenantIntent | null) => void;
  onAuthError: (error: unknown) => void;
};
type Controls = {
  add?: () => void;
  locked: boolean;
  readLocked: boolean;
  enabled: boolean;
  refresh: number;
};
type Page<T> = { items: T[]; nextCursor: string | null; totals?: IncomePage<LedgerRow> };

const labels = {
  funds: "Quỹ",
  receipts: "Thu và dâng hiến",
  "expense-proposals": "Đề xuất chi",
  payments: "Phiếu chi",
  ledger: "Sổ thu chi",
  periods: "Kỳ sổ",
} satisfies Record<FinanceSheet, string>;

const permissions = {
  funds: "finance:funds:read",
  receipts: "finance:receipts:read",
  payments: "finance:payments:read",
  ledger: "finance:summary:read",
  periods: "finance:periods:read",
} as const;

function sheets(context: AccountContext): FinanceSheet[] {
  return (Object.keys(labels) as FinanceSheet[]).filter((id) =>
    id === "expense-proposals"
      ? context.expense?.canReadAll || context.expense?.canReadOwn || context.expense?.canDecide
      : canUseFeature(context.entitlement, id) && context.capabilities.includes(permissions[id]),
  );
}
export function canReadFinance(context: AccountContext) {
  return context.principal.principalKind === "church_user" && sheets(context).length > 0;
}

function columns(
  first: [string, string],
  ...fields: [string, string][]
): [SheetColumn, ...SheetColumn[]] {
  return [
    { id: first[0], label: first[1], kind: "text" },
    ...fields.map(([id, label]): SheetColumn => ({ id, label, kind: "text", sortable: false })),
  ];
}
const fundColumns = columns(["name", "Tên quỹ"], ["state", "Tình trạng"]);
const receiptColumns = columns(
  ["date", "Ngày thu"],
  ["fund", "Quỹ"],
  ["purpose", "Diễn giải"],
  ["mode", "Hình thức thu"],
  ["amount", "Số tiền"],
  ["state", "Tình trạng"],
);
const expenseColumns = columns(
  ["date", "Ngày gửi"],
  ["sender", "Người gửi"],
  ["fund", "Quỹ"],
  ["purpose", "Nội dung chi"],
  ["amount", "Số tiền"],
  ["state", "Tình trạng"],
);
const paymentColumns = columns(
  ["date", "Ngày chi"],
  ["fund", "Quỹ"],
  ["purpose", "Nội dung chi"],
  ["amount", "Số tiền"],
  ["sender", "Người lập"],
  ["state", "Tình trạng"],
);
const ledgerColumns = columns(
  ["date", "Ngày ghi sổ"],
  ["fund", "Quỹ"],
  ["kind", "Loại bút toán"],
  ["amount", "Số tiền"],
);
const periodColumns = columns(["period", "Kỳ"], ["state", "Tình trạng"], ["income", "Thu ròng"]);
const periodLabels = { closed: "Đã khóa", open: "Đang mở", future: "Chưa tới kỳ" };
const pageSize = "30";

function status(label: string, tone: "good" | "muted" | "primary" = "muted") {
  return <Badge tone={tone}>{label}</Badge>;
}

function openingControls(pending: TenantIntent | null, refresh: number): Controls {
  return { locked: !!pending, readLocked: !!pending, enabled: true, refresh };
}

function FinanceSheetPanel<T extends { id: string }>({
  sheet,
  base,
  controls,
  fields,
  render,
  describe,
  actions,
  expense,
  canSelectFund,
  onAuthError,
}: {
  sheet: FinanceSheet;
  base: string;
  controls: Controls;
  fields: readonly [SheetColumn, ...SheetColumn[]];
  render: Render;
  describe: (row: T) => { title: string; cells: Record<string, ReactNode> };
  actions?: (row: T, locked: boolean) => ReactNode;
  expense?: ExpenseContext;
  canSelectFund?: boolean;
  onAuthError: (error: unknown) => void;
}) {
  const layout = useWorkbookLayout(
    fields,
    fields[0].id,
    sheet === "funds" ? "asc" : "desc",
    applySort,
  );
  const [lookup, setLookup] = useState("");
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState(() => vnToday().slice(0, 7));
  const [fund, setFund] = useState<{ id: string; label: string } | null>(null);
  const [choosingFund, setChoosingFund] = useState(false);
  const [scope, setScope] = useState("");
  const [navigation, setNavigation] = useState<{ key: string; stack: string[] }>({
    key: "",
    stack: [],
  });
  const [view, setView] = useState<{ key: string; page?: Page<T>; error?: string } | null>(null);
  const match = search.trim();
  const { direction } = layout.view;
  const periodRequired = sheet !== "funds";
  const params = new URLSearchParams();
  if (periodRequired) params.set("period", period);
  if (fund) params.set("fundId", fund.id);
  if (sheet !== "periods") {
    params.set("match", match);
    params.set("direction", direction);
    params.set("limit", pageSize);
    if (scope) params.set("scope", scope);
    if (sheet === "funds") params.set("status", "all");
  }
  const navigationKey = `${params}:${controls.refresh}`;
  const stack = navigation.key === navigationKey ? navigation.stack : [];
  if (stack.length) params.set("cursor", stack.at(-1) as string);
  const path = `${base}/${sheet === "periods" ? "summary" : sheet}?${params}`;
  const requestKey = `${path}:${controls.refresh}`;
  const validPeriod = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(period);
  const enabled = controls.enabled && (!periodRequired || validPeriod);
  const [sortError, setSortError] = useState("");
  const sorting = useWorkbookSort<Page<T>>(
    JSON.stringify([base, sheet, period, fund?.id, scope, match, enabled, controls.refresh]),
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(lookup), 250);
    return () => window.clearTimeout(timer);
  }, [lookup]);
  useEffect(() => {
    if (!enabled) return;
    if (!stack.length && sorting.consume(layout.view)) return;
    const abort = new AbortController();
    void churchRequest<Page<T> | FinanceSummary>(path, { signal: abort.signal })
      .then(({ data }) => {
        if (abort.signal.aborted) return;
        if ("months" in data) {
          const items = data.months.map((month) => ({ ...month, id: month.period }));
          setView({ key: requestKey, page: { items: items as unknown as T[], nextCursor: null } });
        } else {
          setView({
            key: requestKey,
            page: {
              ...data,
              totals: sheet === "ledger" ? (data as unknown as IncomePage<LedgerRow>) : undefined,
            },
          });
        }
      })
      .catch((error) => {
        if (abort.signal.aborted) return;
        setView({
          key: requestKey,
          error: error instanceof Error ? error.message : "Không tải được bảng.",
        });
        if (
          error instanceof ApiError &&
          [...authErrorCodes, "FORBIDDEN", "CHURCH_SUSPENDED"].includes(error.code)
        ) {
          onAuthError(error);
        }
      });
    return () => abort.abort();
  }, [enabled, path, requestKey, sheet, onAuthError]);

  const current = enabled && view?.key === requestKey ? view : null;
  const page = current?.page;
  const totals = page?.totals;
  function applySort(choice: { sort: string; direction?: WorkbookOrder["direction"] }) {
    if (!enabled || controls.readLocked) return;
    const order = choice.direction
      ? { sort: choice.sort, direction: choice.direction }
      : sorting.next(layout.view, choice.sort);
    if (sheet === "periods" || !page) {
      layout.setOrder(order);
      return;
    }
    const target = new URLSearchParams(params);
    target.set("direction", order.direction);
    target.delete("cursor");
    const targetPath = `${base}/${sheet}?${target}`;
    setSortError("");
    sorting.start(
      order,
      async (signal) => {
        const { data } = await churchRequest<Page<T>>(targetPath, { signal });
        return {
          ...data,
          totals: sheet === "ledger" ? (data as unknown as IncomePage<LedgerRow>) : undefined,
        };
      },
      (updated, next) => {
        setView({ key: `${targetPath}:${controls.refresh}`, page: updated });
        setNavigation({ key: `${target}:${controls.refresh}`, stack: [] });
        layout.setOrder(next);
      },
      (error) => {
        setSortError(error instanceof Error ? error.message : "Không sắp xếp được bảng.");
        if (workbookSortAccessLost(error)) {
          setView({ key: requestKey });
          onAuthError(error);
        }
      },
    );
  }
  const months = (sheet === "periods" ? (page?.items ?? []) : []).filter((row) => {
    const month = row as unknown as Month;
    return (
      month.period.includes(match) ||
      periodLabels[month.state].toLowerCase().includes(match.toLowerCase())
    );
  });
  const visible =
    sheet === "periods" && page
      ? direction === "desc"
        ? months.slice().reverse()
        : months
      : (page?.items ?? []);
  const { add } = controls;
  const locked = controls.locked || sorting.pending;
  const readLocked = controls.readLocked || sorting.pending;
  const searchInput = (
    <div className="profile-workbook-search workbook-search">
      <Icon name="search" />
      <TextInput
        type="search"
        aria-label="Tìm trong Tài chính"
        placeholder="Tìm trong Tài chính…"
        maxLength={100}
        disabled={readLocked || !controls.enabled}
        value={lookup}
        onChange={(event) => setLookup(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setLookup("");
          if (event.key === "Enter") setSearch(lookup);
        }}
      />
    </div>
  );
  return render(
    locked,
    {
      add: add ? { run: add, disabled: locked } : undefined,
      settings: { run: layout.openSettings, disabled: readLocked },
    },
    <>
      {periodRequired && (
        <Toolbar>
          <Field label={sheet === "periods" ? "Năm" : "Kỳ"}>
            {sheet === "periods" ? (
              <TextInput
                type="number"
                min={1}
                max={9999}
                inputMode="numeric"
                value={period.split("-")[0]}
                disabled={readLocked}
                onChange={(event) => setPeriod(`${event.target.value}-01`)}
              />
            ) : (
              <TextInput
                type="month"
                value={period}
                disabled={readLocked}
                onChange={(event) => setPeriod(event.target.value)}
              />
            )}
          </Field>
          {canSelectFund && (
            <>
              <Button disabled={readLocked} onClick={() => setChoosingFund(true)}>
                {fund?.label ?? "Tất cả quỹ"}
              </Button>
              {fund && (
                <Button disabled={readLocked} onClick={() => setFund(null)}>
                  Bỏ chọn quỹ
                </Button>
              )}
            </>
          )}
          {expense &&
            [expense.canReadAll, expense.canReadOwn, expense.canDecide].filter(Boolean).length >
              1 && (
              <Field label="Phạm vi">
                <Select
                  disabled={readLocked}
                  value={
                    scope || (expense.canReadAll ? "all" : expense.canReadOwn ? "mine" : "review")
                  }
                  onChange={(event) => setScope(event.target.value)}
                >
                  {expense.canReadAll && <option value="all">Có quyền xem</option>}
                  {expense.canReadOwn && <option value="mine">Đề xuất của tôi</option>}
                  {expense.canDecide && <option value="review">Chờ tôi duyệt</option>}
                </Select>
              </Field>
            )}
        </Toolbar>
      )}
      {totals && (
        <Card spacing="compact" aria-label="Tổng sổ theo kỳ và quỹ">
          <div className="finance-actions">
            <span>
              Đầu kỳ <strong>{vnd(totals.openingBalance)}</strong>
            </span>
            <span>
              Thu ròng <strong>{vnd(totals.netIncome)}</strong>
            </span>
            <span>
              Chi ròng <strong>{vnd(totals.netExpense)}</strong>
            </span>
            <span>
              Cuối kỳ <strong>{vnd(totals.closingBalance)}</strong>
            </span>
          </div>
        </Card>
      )}
      {(current?.error || sortError) && (
        <Feedback tone="error">{current?.error || sortError}</Feedback>
      )}
      {periodRequired && !validPeriod && (
        <Feedback>
          {sheet === "periods" ? "Nhập năm gồm 4 chữ số." : "Chọn kỳ để xem bảng."}
        </Feedback>
      )}
      {enabled && !current && <Loading />}
      {page &&
        (visible.length ? (
          <WorkbookSheetGrid
            label={labels[sheet]}
            layout={layout}
            locked={readLocked}
            sortLocked={controls.readLocked}
            sortPending={sorting.pending}
            rows={visible.map((row) => {
              const { title, cells } = describe(row);
              return {
                id: row.id,
                title,
                cell: (column) => cells[column],
                action: () => actions?.(row, readLocked),
              };
            })}
            onEdit={() => {}}
          />
        ) : (
          <EmptyState message="Không có dòng phù hợp." />
        ))}
      {page && (stack.length > 0 || page.nextCursor) && (
        <nav className="finance-actions" aria-label={`Phân trang ${labels[sheet]}`}>
          <Button
            disabled={readLocked || !stack.length}
            onClick={() => setNavigation({ key: navigationKey, stack: stack.slice(0, -1) })}
          >
            Trước
          </Button>
          <Button
            disabled={readLocked || !page.nextCursor}
            onClick={() => {
              if (page.nextCursor)
                setNavigation({ key: navigationKey, stack: [...stack, page.nextCursor] });
            }}
          >
            Tiếp
          </Button>
        </nav>
      )}
      {choosingFund && (
        <FinanceSourcePicker
          base={base}
          kind="funds"
          workbook
          includeInactive
          onPick={(row) => {
            setFund(row);
            setChoosingFund(false);
          }}
          onClose={() => setChoosingFund(false)}
          fail={onAuthError}
        />
      )}
      {layout.settingsDialog}
    </>,
    searchInput,
  );
}

export function FinanceWorkbook({
  context,
  initial,
  render,
  ...common
}: Common & { context: AccountContext; initial?: string | null; render: Render }) {
  const available = sheets(context);
  const tabsId = useId();
  const [chosen, setChosen] = useState(() => {
    const resource = common.pending?.resource;
    if (resource?.kind === "finance-income") return "receipts";
    if (resource?.kind === "expense") return "expense-proposals";
    if (resource?.kind === "payment-void") return "payments";
    if (resource?.kind === "finance-periods") return "periods";
    return available.find((id) => id === initial) ?? available[0];
  });
  const [selected, setSelected] = useState<string | null>(() => {
    const resource = common.pending?.resource;
    if (resource?.kind === "payment-void") return resource.paymentId;
    if (resource?.kind === "finance-periods") return resource.period;
    return null;
  });
  const [refresh, setRefresh] = useState(0);
  const sheet = available.find((id) => id === chosen) ?? available[0];
  if (!sheet) return null;
  const base = `churches/${common.churchId}/finance`;
  const canReadFunds = available.includes("funds");
  const changed = () => setRefresh((n) => n + 1);
  const currentRender: Render = (locked, actions, content, search) =>
    render(
      locked,
      actions,
      <>
        <Tabs
          id={tabsId}
          items={available.map((id) => ({ id, label: labels[id], disabled: locked }))}
          value={sheet}
          onChange={(id) => {
            const target = available.find((option) => option === id);
            if (!target) return;
            setChosen(target);
            setSelected(null);
          }}
        />
        <Stack
          space="content"
          role="tabpanel"
          id={`${tabsId}-panel-${sheet}`}
          aria-labelledby={`${tabsId}-tab-${sheet}`}
        >
          {content}
        </Stack>
      </>,
      search,
    );
  const shared = { base, sheet, render: currentRender, onAuthError: common.onAuthError };
  const open = (id: string, locked: boolean, run: (id: string) => void, title = "Xem") => (
    <Button variant="link" disabled={locked} onClick={() => run(id)}>
      {title}
    </Button>
  );

  switch (sheet) {
    case "funds":
      return (
        <FinanceConfiguration
          {...common}
          context={context}
          workbook={(controls) => (
            <FinanceSheetPanel<FundDto>
              key={sheet}
              {...shared}
              controls={controls}
              fields={fundColumns}
              describe={(row) => ({
                title: row.name,
                cells: {
                  name: row.name,
                  state:
                    row.status === "active" ? status("Đang dùng", "good") : status("Ngừng dùng"),
                },
              })}
              actions={(row, locked) =>
                controls.open && (
                  <div className="profile-workbook-actions">
                    <Button
                      variant="link"
                      disabled={locked}
                      onClick={() => controls.open?.(row, false)}
                    >
                      Đổi tên
                    </Button>
                    <Button
                      variant="link"
                      disabled={locked}
                      onClick={() => controls.open?.(row, true)}
                    >
                      {row.status === "active" ? "Ngừng dùng" : "Khôi phục"}
                    </Button>
                  </div>
                )
              }
            />
          )}
        />
      );
    case "receipts":
      return (
        <FinanceIncomeView
          {...common}
          workbook={(controls) => (
            <FinanceSheetPanel<IncomeRow>
              key={sheet}
              {...shared}
              controls={controls}
              fields={receiptColumns}
              canSelectFund={canReadFunds}
              describe={(row) => ({
                title: row.purpose,
                cells: {
                  date: row.businessDate,
                  fund: row.fundName,
                  purpose: row.purpose,
                  mode: row.mode === "itemized" ? "Theo cá nhân" : "Thu tổng hợp",
                  amount: vnd(row.total),
                  state: row.state === "posted" ? status("Đã ghi thu", "good") : status("Đã hủy"),
                },
              })}
              actions={(row, locked) => open(row.id, locked, controls.open, "Xem phiếu thu")}
            />
          )}
        />
      );
    case "expense-proposals":
      return (
        <ExpensesView
          {...common}
          workbook={(controls) => (
            <FinanceSheetPanel<ExpensePage["items"][number]>
              key={sheet}
              {...shared}
              controls={controls}
              fields={expenseColumns}
              expense={controls.access}
              canSelectFund={canReadFunds}
              describe={(row) => ({
                title: row.purpose,
                cells: {
                  date: row.businessDate,
                  sender: row.creatorName,
                  fund: row.fundName,
                  purpose: row.purpose,
                  amount: vnd(row.amount),
                  state: status(expenseStates[row.state], row.state === "paid" ? "good" : "muted"),
                },
              })}
              actions={(row, locked) => open(row.id, locked, controls.open, "Xem đề xuất chi")}
            />
          )}
        />
      );
    case "payments":
      return (
        <>
          <FinanceSheetPanel<Payment>
            key={sheet}
            {...shared}
            controls={openingControls(common.pending, refresh)}
            fields={paymentColumns}
            canSelectFund={canReadFunds}
            describe={(row) => ({
              title: row.purpose,
              cells: {
                date: row.businessDate,
                fund: row.fundName,
                purpose: row.purpose,
                amount: vnd(row.amount),
                sender: row.actorName,
                state: row.state === "posted" ? status("Đã chi", "good") : status("Đã hủy"),
              },
            })}
            actions={(row, locked) => open(row.id, locked, setSelected, "Xem phiếu chi")}
          />
          {selected && (
            <PaymentDetail
              {...common}
              id={selected}
              onClose={() => setSelected(null)}
              fail={common.onAuthError}
              onChanged={changed}
            />
          )}
        </>
      );
    case "ledger":
      return (
        <FinanceSheetPanel<LedgerRow>
          key={sheet}
          {...shared}
          controls={openingControls(common.pending, refresh)}
          fields={ledgerColumns}
          canSelectFund={canReadFunds}
          describe={(row) => ({
            title: ledgerLabels[row.kind],
            cells: {
              date: row.businessDate,
              fund: row.fundName,
              kind: ledgerLabels[row.kind],
              amount: vnd(row.amount),
            },
          })}
        />
      );
    case "periods":
      return (
        <>
          <FinanceSheetPanel<Month & { id: string }>
            key={sheet}
            {...shared}
            controls={openingControls(common.pending, refresh)}
            fields={periodColumns}
            describe={(row) => ({
              title: row.period,
              cells: {
                period: row.period,
                state: status(periodLabels[row.state], row.state === "closed" ? "good" : "muted"),
                income: row.netIncome === null ? "—" : vnd(row.netIncome),
              },
            })}
            actions={(row, locked) =>
              row.state !== "future" && open(row.id, locked, setSelected, "Mở kỳ sổ")
            }
          />
          {selected && (
            <Drawer open title={`Kỳ sổ ${selected}`} onClose={() => setSelected(null)}>
              <PeriodPanel
                {...common}
                period={selected}
                canClose={context.capabilities.includes("finance:periods:close")}
                principalKey={`church_user:${context.principal.accountId}:${common.churchId}:${context.policyVersion}:${context.principal.version}`}
                fail={common.onAuthError}
                onChanged={changed}
              />
            </Drawer>
          )}
        </>
      );
  }
}
