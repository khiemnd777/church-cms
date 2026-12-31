import { useEffect, useRef, useState } from "react";
import { businessDay, shiftDay, validDay } from "../api/members/dates";
import type { WorkbookWindowArea } from "../api/workbook/window-contract";
import { scheduleColumns, scheduleFileColumns } from "../api/workbook/worship-columns";
import type { ChurchRef } from "./access-context";
import { ApiError } from "./api";
import { ProgramsView } from "./programs";
import type { ProgramUnits } from "./programs-api";
import {
  type ScheduleCommand,
  type ScheduleHistory,
  type SchedulePage,
  type SchedulePreview,
  type ScheduleRow,
  scheduleDate,
  scheduleStates,
} from "./scheduling-api";
import { newSchedule, ScheduleForm } from "./scheduling-form";
import {
  authErrorCodes,
  type TenantIntent,
  type TenantRealm,
  tenantRequest,
  useTenantMutation,
} from "./tenant-mutation";
import {
  Badge,
  Button,
  Card,
  Choice,
  DialogActions,
  EmptyState,
  Feedback,
  Field,
  IconButton,
  KeyValueList,
  Loading,
  Modal,
  PaginationControl,
  SectionHeader,
  Select,
  Stack,
  TableFrame,
  Tabs,
  TextInput,
  Toolbar,
} from "./ui/components";
import { useWorkbookLayout, WorkbookSheetGrid, workbookTextCell } from "./workbook-sheet-grid";
import {
  readWorkbookSort,
  useWorkbookSort,
  type WorkbookOrder,
  workbookSortAccessLost,
  workbookSortQuery,
} from "./workbook-sort";
import { WorkbookTransfer } from "./workbook-transfer";
import { workbookWindowArea } from "./workbook-viewport";
import { type WorshipSheet, type WorshipWorkbookFrame, worshipLabels } from "./worship-workbook";
import "./scheduling.css";
type Props = {
  realm: TenantRealm;
  churchId: string;
  pending: TenantIntent | null;
  onPending: (i: TenantIntent | null) => void;
  onAuthError: (e: unknown) => void;
  onTitle: (s: string, c?: string) => void;
  onChurch?: (c: ChurchRef) => void;
  onWorkbook?: (sheet: WorshipSheet) => void;
  workbook?: WorshipWorkbookFrame;
};
const sunday = (d: string, next = false) => {
  const n = new Date(`${d}T00:00:00Z`).getUTCDay();
  return shiftDay(d, next ? (7 - n) % 7 : -n);
};
export function SchedulingView(props: Props) {
  const [readerId, setReaderId] = useState(() => {
    const params = new URLSearchParams(location.search);
    return params.get("view") === "large-text" ? (params.get("occurrenceId") ?? "") : null;
  });
  function changeView(id: string | null) {
    const u = new URL(location.href);
    if (id === null) {
      u.searchParams.delete("view");
      if (!/^[a-f0-9]{24}$/i.test(u.searchParams.get("occurrenceId") ?? ""))
        u.searchParams.delete("occurrenceId");
    } else {
      u.searchParams.set("view", "large-text");
      u.searchParams.set("occurrenceId", id);
    }
    historyReplace(u);
    setReaderId(id);
  }
  if (readerId !== null) {
    const reader = <ScheduleReader {...props} id={readerId} onBack={() => changeView(null)} />;
    return props.workbook ? props.workbook.render(false, null, reader) : reader;
  }
  return <ScheduleCalendar {...props} onRead={changeView} />;
}

function ScheduleReader(props: Props & { id: string; onBack: () => void }) {
  const [row, setRow] = useState<ScheduleRow | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const back = useRef<HTMLButtonElement>(null);
  const tenant = `${props.realm === "owner" ? "owner/" : ""}churches/${props.churchId}`;
  useEffect(() => back.current?.focus(), []);
  useEffect(() => {
    if (!/^[a-f0-9]{24}$/i.test(props.id)) {
      setError("Buổi giảng không còn khả dụng.");
      return;
    }
    const controller = new AbortController();
    const options = { signal: controller.signal };
    void Promise.all([
      tenantRequest<ScheduleRow>(
        props.realm,
        `${tenant}/scheduling/occurrences/${props.id}`,
        options,
      ),
      tenantRequest<{ church: ChurchRef }>(props.realm, `${tenant}/context`, options),
    ])
      .then(([detail, context]) => {
        if (controller.signal.aborted) return;
        const { church } = context.data;
        props.onTitle("Thờ phượng & Lịch giảng", `${church.name} · ${church.code}`);
        props.onChurch?.(church);
        if (detail.data.state === "scheduled") setRow(detail.data);
        else {
          setError(
            detail.data.state === "cancelled" ? "Buổi giảng đã hủy." : "Buổi giảng chưa xếp lịch.",
          );
        }
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError && authErrorCodes.includes(e.code)) props.onAuthError(e);
        setError(
          e instanceof ApiError && ["FORBIDDEN", "NOT_FOUND"].includes(e.code)
            ? "Buổi giảng không còn khả dụng."
            : "Không thể tải buổi giảng. Vui lòng thử lại.",
        );
      });
    return () => controller.abort();
  }, [props.id, props.realm, tenant, attempt]);
  const loading = !row && !error;
  return (
    <Card aria-label="Màn chữ lớn" spacing="section">
      <div className="schedule-reader-actions">
        <Button ref={back} onClick={props.onBack}>
          Quay lại
        </Button>
        <Button
          aria-disabled={loading}
          onClick={() => {
            if (loading) return;
            setRow(null);
            setError("");
            setAttempt((n) => n + 1);
          }}
        >
          Tải lại
        </Button>
      </div>
      {error && <Feedback tone="error">{error}</Feedback>}
      {loading && <Loading />}
      {row && (
        <Stack space="section" className="schedule-reader">
          <p>{scheduleDate(row.startAt)}</p>
          <Stack space="content" className="schedule-reader-topic">
            <h2>{row.input.theme ?? "—"}</h2>
            <p>{row.input.scripture ?? "—"}</p>
          </Stack>
          <p>Người giảng · {row.speakerName ?? "—"}</p>
        </Stack>
      )}
    </Card>
  );
}

function ScheduleCalendar(props: Props & { onRead: (id: string) => void }) {
  const workbook = props.workbook;
  const layout = useWorkbookLayout(scheduleColumns, "startAt", undefined, applySort);
  const [section, setSection] = useState<"six" | "week">("six");
  const [unit, setUnit] = useState("");
  const [units, setUnits] = useState<ProgramUnits | null>(null);
  const [unitCursor, setUnitCursor] = useState("");
  const [transfer, setTransfer] = useState<"import" | "export" | null>(null);
  const params = new URLSearchParams(location.search),
    initial = params.get("from");
  const [from, setFrom] = useState(
      initial && validDay(initial) ? sunday(initial, true) : sunday(businessDay(), true),
    ),
    [week, setWeek] = useState(() => {
      const v = params.get("week");
      return v && validDay(v) ? sunday(v) : sunday(businessDay());
    }),
    [scope, setScope] = useState(params.get("scope") ?? ""),
    [state, setState] = useState(params.get("state") ?? ""),
    [reload, setReload] = useState(0),
    [page, setPage] = useState<SchedulePage | null>(null),
    [weekly, setWeekly] = useState<SchedulePage | null>(null),
    [sixOffset, setSixOffset] = useState<{ query: string; cursor: string } | null>(null),
    [weekOffset, setWeekOffset] = useState<{ query: string; cursor: string } | null>(null),
    [loading, setLoading] = useState(false),
    [principal, setPrincipal] = useState(""),
    [row, setRow] = useState<ScheduleRow | null>(null),
    [edit, setEdit] = useState<ScheduleCommand | null>(null),
    [preview, setPreview] = useState<SchedulePreview | null>(null),
    [history, setHistory] = useState<ScheduleHistory | null>(null),
    [conflictsConfirmed, setConflicts] = useState(false),
    [exceptionsConfirmed, setExceptions] = useState(false);
  const prefix = `${props.realm === "owner" ? "owner/" : ""}churches/${props.churchId}/scheduling`,
    canWrite = page?.canManage ?? false,
    locked = loading || !!props.pending;
  const mutation = useTenantMutation({
    ...props,
    principalKey: principal,
    canWrite,
    operationPath: `${prefix}/operations`,
    prefix,
    onSuccess: () => {
      setEdit(null);
      setPreview(null);
      setRow(null);
      setHistory(null);
      setCursor(null);
      setWeekCursor(null);
      setReload((n) => n + 1);
    },
  });
  const busy = locked || mutation.busy,
    sequence = useRef(0);
  const term = workbook?.selected?.q,
    selectionId = workbook?.selected?.id;
  const sortRoot = useRef<HTMLDivElement>(null);
  const sorting = useWorkbookSort<SchedulePage>(
    JSON.stringify([
      prefix,
      from,
      week,
      scope,
      state,
      reload,
      term,
      selectionId,
      unit,
      section,
      principal,
      !!workbook,
    ]),
  );
  const sort = workbook ? layout.view.sort : "",
    direction = workbook ? layout.view.direction : "";
  const sixKey = [from, scope, state, reload, term, selectionId, sort, direction, unit].join("|");
  const weekKey = [week, scope, state, reload, term, selectionId, sort, direction, unit].join("|");
  const cursor = sixOffset?.query === sixKey ? sixOffset.cursor : null;
  const weekCursor = weekOffset?.query === weekKey ? weekOffset.cursor : null;
  function setCursor(value: string | null) {
    setSixOffset(value ? { query: sixKey, cursor: value } : null);
  }
  function setWeekCursor(value: string | null) {
    setWeekOffset(value ? { query: weekKey, cursor: value } : null);
  }
  function interval(start: string, end: string, sundays = false) {
    return new URLSearchParams({
      from: term ? businessDay() : start,
      to: term ? shiftDay(businessDay(), 41) : end,
      ...(scope && !selectionId ? { scope } : {}),
      ...(state && !selectionId ? { state } : {}),
      ...(unit && !selectionId ? { unitId: unit } : {}),
      ...(selectionId ? { id: selectionId } : {}),
      ...(term ? { q: term } : {}),
      ...(sort ? { sort, direction } : {}),
      ...(sundays && !term ? { sundays: "true" } : {}),
    });
  }
  const sixParams = interval(from, shiftDay(from, 35), true),
    weekParams = interval(week, shiftDay(week, 6));
  const exportQuery = section === "six" ? sixParams.toString() : weekParams.toString();
  function applySort(
    choice: { sort: string; direction?: WorkbookOrder["direction"] },
    area?: WorkbookWindowArea,
  ) {
    if (!workbook || busy || edit || row || transfer) return;
    const order = choice.direction
      ? { sort: choice.sort, direction: choice.direction }
      : sorting.next(layout.view, choice.sort);
    const viewport = area ?? workbookWindowArea(sortRoot.current);
    const active = section === "six" ? page : weekly;
    const passive = section === "six" ? weekly : page;
    const activeQuery = section === "six" ? sixParams : weekParams;
    const passiveQuery = section === "six" ? weekParams : sixParams;
    const verifyAccess = (result: { principalKey?: string }) => {
      if (!principal || result.principalKey !== principal)
        throw new ApiError("FORBIDDEN", "Quyền xem lịch đã thay đổi.");
    };
    function path(params: URLSearchParams) {
      return `${prefix}/occurrences?${workbookSortQuery(params.toString(), order)}`;
    }
    let other: SchedulePage;
    sorting.start(
      order,
      async (signal, report) => {
        const activeRead = active?.items.length
          ? readWorkbookSort<SchedulePage>(
              props.realm,
              path(activeQuery),
              active.items.length,
              viewport,
              report,
              { signal },
              verifyAccess,
            )
          : tenantRequest<SchedulePage>(props.realm, path(activeQuery), { signal }).then(
              ({ data }) => data,
            );
        const passiveRead = passive?.items.length
          ? readWorkbookSort<SchedulePage>(
              props.realm,
              path(passiveQuery),
              passive.items.length,
              undefined,
              () => undefined,
              { signal },
              verifyAccess,
            )
          : tenantRequest<SchedulePage>(props.realm, path(passiveQuery), { signal }).then(
              ({ data }) => data,
            );
        const [result, second] = await Promise.all([activeRead, passiveRead]);
        verifyAccess(result);
        verifyAccess(second);
        other = second;
        return result;
      },
      (updated, next) => {
        setPage(section === "six" ? updated : other);
        setWeekly(section === "six" ? other : updated);
        setSixOffset(null);
        setWeekOffset(null);
        layout.setOrder(next);
      },
      (error) => {
        if (workbookSortAccessLost(error)) {
          setPage(null);
          setWeekly(null);
        }
        mutation.fail(error);
      },
    );
  }
  useEffect(() => {
    if (workbook && !cursor && !weekCursor && sorting.consume(layout.view)) return;
    const a = new AbortController(),
      seq = ++sequence.current;
    setLoading(true);

    mutation.setError("");
    if (cursor) sixParams.set("cursor", cursor);
    if (weekCursor) weekParams.set("cursor", weekCursor);
    void Promise.all([
      tenantRequest<SchedulePage>(props.realm, `${prefix}/occurrences?${sixParams}`, {
        signal: a.signal,
      }),
      tenantRequest<SchedulePage>(props.realm, `${prefix}/occurrences?${weekParams}`, {
        signal: a.signal,
      }),
      tenantRequest<{
        church: ChurchRef;
        principal: { principalKind: string };
        policyVersion: number;
      }>(
        props.realm,
        `${props.realm === "owner" ? "owner/" : ""}churches/${props.churchId}/context`,
        { signal: a.signal },
      ),
    ])
      .then(([r, w, c]) => {
        if (a.signal.aborted || seq !== sequence.current) return;
        setPage((old) => {
          return {
            ...r.data,
            items: cursor
              ? [
                  ...new Map(
                    [...(old?.items ?? []), ...r.data.items].map((row) => [row.id, row]),
                  ).values(),
                ]
              : r.data.items,
          };
        });
        setWeekly((old) => {
          return {
            ...w.data,
            items: weekCursor
              ? [
                  ...new Map(
                    [...(old?.items ?? []), ...w.data.items].map((row) => [row.id, row]),
                  ).values(),
                ]
              : w.data.items,
          };
        });
        setPrincipal(r.data.principalKey);
        props.onTitle("Thờ phượng & Lịch giảng", `${c.data.church.name} · ${c.data.church.code}`);
        props.onChurch?.(c.data.church);
      })
      .catch((e) => {
        if (!a.signal.aborted) {
          setPage(null);
          setWeekly(null);
          mutation.fail(e);
        }
      })
      .finally(() => {
        if (!a.signal.aborted) setLoading(false);
      });
    return () => a.abort();
  }, [sixKey, weekKey, cursor, weekCursor, prefix, props.realm]);
  useEffect(() => {
    if (!workbook) return;
    const a = new AbortController();
    const base = prefix.replace(/\/scheduling$/, "");
    const q = new URLSearchParams({ limit: "50", ...(unitCursor ? { cursor: unitCursor } : {}) });
    void tenantRequest<ProgramUnits>(props.realm, `${base}/programs/units?${q}`, {
      signal: a.signal,
    })
      .then(({ data }) => {
        if (!a.signal.aborted)
          setUnits((before) => ({
            ...data,
            items: unitCursor ? [...(before?.items ?? []), ...data.items] : data.items,
          }));
      })
      .catch((e) => {
        if (!a.signal.aborted) mutation.fail(e);
      });
    return () => a.abort();
  }, [!!workbook, prefix, props.realm, unitCursor]);
  useEffect(() => {
    const u = new URL(location.href);
    u.searchParams.set("from", from);
    u.searchParams.set("week", week);
    for (const [k, v] of [
      ["scope", scope],
      ["state", state],
    ]) {
      if (v) u.searchParams.set(k as string, v as string);
      else u.searchParams.delete(k as string);
    }
    historyReplace(u);
  }, [from, week, scope, state]);
  function editRow(item: ScheduleRow) {
    setHistory(null);
    setEdit({
      input: item.input,
      state: item.state,
      range: "one",
      reason: null,
      preview: null,
      conflictsConfirmed: false,
      exceptionsConfirmed: false,
    });
  }
  async function open(id: string, startEdit = false) {
    if (mutation.busy || props.pending) return;
    mutation.setBusy(true);
    try {
      const r = await tenantRequest<ScheduleRow>(props.realm, `${prefix}/occurrences/${id}`);
      setRow(r.data);
      if (startEdit && canWrite && r.data.state !== "cancelled") editRow(r.data);
      else setEdit(null);
      setPreview(null);
      setHistory(null);
      const u = new URL(location.href);
      u.searchParams.set("occurrenceId", id);
      historyReplace(u);
    } catch (e) {
      mutation.fail(e);
    } finally {
      mutation.setBusy(false);
    }
  }
  const opened = useRef(false);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("occurrenceId");
    if (page && !opened.current && id) {
      opened.current = true;
      void open(id);
    }
  }, [!!page]);
  async function viewHistory(c: string | null = null) {
    if (!row) return;
    try {
      const r = await tenantRequest<ScheduleHistory>(
        props.realm,
        `${prefix}/occurrences/${row.id}/history${c ? `?cursor=${encodeURIComponent(c)}` : ""}`,
      );
      setHistory((old) => ({
        ...r.data,
        items: c ? [...(old?.items ?? []), ...r.data.items] : r.data.items,
      }));
    } catch (e) {
      mutation.fail(e);
    }
  }
  function close() {
    if (busy) return;
    setRow(null);
    setEdit(null);
    setPreview(null);
    setHistory(null);
    const u = new URL(location.href);
    u.searchParams.delete("occurrenceId");
    historyReplace(u);
  }
  async function prepare(b: ScheduleCommand) {
    setEdit(b);
    mutation.setBusy(true);
    mutation.setError("");
    try {
      const r = await tenantRequest<SchedulePreview>(
        props.realm,
        `${prefix}/occurrences${row ? `/${row.id}` : ""}/preview`,
        { method: "POST", body: b, headers: row ? { "If-Match": `"${row.version}"` } : {} },
      );
      setPreview(r.data);
      setConflicts(false);
      setExceptions(false);
    } catch (e) {
      mutation.fail(e);
    } finally {
      mutation.setBusy(false);
    }
  }
  const table = (p: SchedulePage | null, label: string) =>
    p && (
      <>
        <TableFrame label={label}>
          <table>
            <thead>
              <tr>
                <th>Ngày / Giờ</th>
                <th>Tên lịch / Phạm vi</th>
                <th>Người giảng</th>
                <th>Kinh Thánh / Chủ đề</th>
                <th>Hướng dẫn / Ban hát</th>
                <th>Trạng thái</th>
                <th>Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {p.items.map((r) => (
                <tr key={r.id}>
                  <td className="num">
                    {scheduleDate(r.startAt)}
                    <br />
                    {scheduleDate(r.endAt)}
                  </td>
                  <td className="nm">
                    {r.input.label}
                    <br />
                    {r.unitName ?? "Hội Thánh"}
                  </td>
                  <td>{r.speakerName ?? "Chưa phân công"}</td>
                  <td>
                    {r.input.scripture ?? "—"}
                    <br />
                    {r.input.theme ?? "—"}
                  </td>
                  <td>
                    {r.leaderName ?? "Chưa phân công"}
                    <br />
                    {r.choirName ?? "Chưa phân công"}
                  </td>
                  <td>
                    <Badge
                      tone={
                        r.state === "cancelled" ? "muted" : r.state === "draft" ? "warn" : "good"
                      }
                    >
                      {scheduleStates[r.state]}
                    </Badge>
                    {r.input.communion && <Badge tone="gold">Dự kiến Tiệc Thánh</Badge>}
                  </td>
                  <td>
                    <IconButton
                      icon="search"
                      label={`Chi tiết ${r.input.label}`}
                      disabled={busy}
                      onClick={() => void open(r.id)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
        {!p.items.length && <EmptyState message="Chưa có lịch phù hợp trong khoảng đã chọn." />}
      </>
    );
  const current = section === "six" ? page : weekly;
  function start() {
    setRow(null);
    setEdit(newSchedule());
    setPreview(null);
  }
  const sortLocked = busy || !!edit || !!row || !!transfer;
  const workbookBusy = sortLocked || sorting.pending;
  const rows = (sorting.preview?.rows ?? current?.items ?? []).map((item) => {
    if (!item) return undefined;
    const values: Record<string, string> = {
      label: item.input.label,
      startAt: scheduleDate(item.startAt),
      endAt: scheduleDate(item.endAt),
      speaker: item.speakerName ?? "Chưa phân công",
      theme: item.input.theme ?? "—",
      state: scheduleStates[item.state],
      scripture: item.input.scripture ?? "—",
      leader: item.leaderName ?? "Chưa phân công",
      choir: item.choirName ?? "Chưa phân công",
      location: item.input.location ?? "—",
      communion: item.input.communion ? "Có" : "—",
    };
    return {
      id: item.id,
      title: item.input.label,
      cell: (id: string, mobile: boolean) => workbookTextCell(values[id] ?? "—", mobile),
      canEdit: () => canWrite && item.state !== "cancelled",
      action: () => (
        <div className="profile-workbook-row-actions">
          {canWrite && item.state !== "cancelled" && (
            <IconButton
              icon="pencil"
              label={`Sửa lịch ${item.input.label}`}
              disabled={workbookBusy}
              onClick={() => void open(item.id, true)}
            />
          )}
          <IconButton
            icon="search"
            label={`Mở buổi ${item.input.label}`}
            disabled={workbookBusy}
            onClick={() => void open(item.id)}
          />
        </div>
      ),
    };
  });
  const workbookTable = workbook && (
    <Stack space="content">
      <Tabs
        id="schedule-workbook-period"
        value={section}
        items={[
          { id: "six", label: "Sáu Chúa nhật", disabled: workbookBusy },
          { id: "week", label: "Lịch tuần", disabled: workbookBusy },
        ]}
        onChange={(id) => setSection(id === "week" ? "week" : "six")}
      />
      <Toolbar>
        <Field label={section === "six" ? "Sáu Chúa nhật từ" : "Tuần từ Chúa nhật"}>
          <TextInput
            type="date"
            value={section === "six" ? from : week}
            disabled={workbookBusy}
            onChange={(event) => {
              if (!validDay(event.target.value)) return;
              if (section === "six") {
                setCursor(null);
                setFrom(sunday(event.target.value, true));
              } else {
                setWeekCursor(null);
                setWeek(sunday(event.target.value));
              }
            }}
          />
        </Field>
        <Field label="Ban">
          <Select
            value={unit}
            disabled={workbookBusy || !!selectionId}
            onChange={(event) => setUnit(event.target.value)}
          >
            <option value="">Tất cả buổi được xem</option>
            {units?.items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        {units?.nextCursor && (
          <Button disabled={workbookBusy} onClick={() => setUnitCursor(units.nextCursor ?? "")}>
            Xem thêm ban
          </Button>
        )}
        {canWrite && (
          <Field label="Tình trạng">
            <Select
              value={state}
              disabled={workbookBusy || !!selectionId}
              onChange={(event) => setState(event.target.value)}
            >
              <option value="">Tất cả</option>
              {Object.entries(scheduleStates).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </Toolbar>
      {workbook.selected && (
        <div className="profile-workbook-actions">
          <span>{workbook.selected.label}</span>
          <IconButton
            icon="close"
            label="Bỏ lọc bảng"
            disabled={workbookBusy}
            onClick={workbook.clearSelection}
          />
        </div>
      )}
      {!loading && current && !rows.length && (
        <EmptyState message="Chưa có buổi phù hợp trong khoảng đã chọn." />
      )}
      {current && (
        <WorkbookSheetGrid
          label={worshipLabels.schedule}
          layout={layout}
          rows={rows}
          locked={workbookBusy}
          sortLocked={sortLocked}
          sortPending={sorting.pending}
          displayOrder={sorting.order}
          placeholderHeight={sorting.rowHeight}
          onViewportChange={sorting.showViewport}
          viewportRoot={sortRoot}
          onEdit={(id) => void open(id, true)}
        />
      )}
      {current?.nextCursor && (
        <PaginationControl
          loading={busy}
          disabled={sorting.pending}
          onMore={() => (section === "six" ? setCursor : setWeekCursor)(current.nextCursor)}
        />
      )}
      {layout.settingsDialog}
      {transfer && (
        <WorkbookTransfer
          layout={{
            label: worshipLabels.schedule,
            columns: scheduleFileColumns,
            importHint:
              "Mỗi dòng tạo một buổi một lần ở trạng thái Bản nháp. Phân công sau khi nhập.",
          }}
          realm={props.realm}
          path={prefix}
          query={exportQuery}
          mode={transfer}
          find={async (_field, q, signal) =>
            (
              await tenantRequest<{ items: { id: string; name: string }[] }>(
                props.realm,
                `${prefix}/units?${new URLSearchParams({ q })}`,
                { signal },
              )
            ).data.items.map(({ id, name }) => ({ id, label: name }))
          }
          close={() => setTransfer(null)}
          refresh={() => {
            setCursor(null);
            setWeekCursor(null);
            setReload((value) => value + 1);
          }}
          errorText={(error) => (error instanceof Error ? error.message : "Không thể đọc tệp.")}
        />
      )}
    </Stack>
  );
  const content = (
    <>
      {!workbook && (
        <div className="schedule-actions">
          <IconButton icon="plus" label="Tạo lịch" disabled={!canWrite || busy} onClick={start} />
          <Button
            disabled={busy}
            onClick={() => {
              setCursor(null);
              setWeekCursor(null);
              setReload((n) => n + 1);
            }}
          >
            Làm mới
          </Button>
          {props.onWorkbook && (
            <Button disabled={busy} onClick={() => props.onWorkbook?.("schedule")}>
              Mở bảng tính
            </Button>
          )}
        </div>
      )}
      {mutation.inlineError && <Feedback tone="error">{mutation.inlineError}</Feedback>}
      {props.pending?.path.startsWith(`${prefix}/`) && (
        <Feedback tone="warning">
          Thao tác đang chờ đối soát.{" "}
          <Button
            disabled={mutation.busy}
            onClick={() => void mutation.execute(props.pending as TenantIntent, true)}
          >
            Đối soát / thử lại cùng yêu cầu
          </Button>
        </Feedback>
      )}
      {loading && <Loading />}
      {workbook ? (
        workbookTable
      ) : (
        <>
          <Toolbar>
            <Field label="Sáu Chúa nhật từ">
              <TextInput
                type="date"
                value={from}
                disabled={busy}
                onChange={(e) => {
                  if (validDay(e.target.value)) {
                    setCursor(null);
                    setWeekCursor(null);
                    setFrom(sunday(e.target.value, true));
                  }
                }}
              />
            </Field>
            <Field label="Phạm vi">
              <Select
                value={scope}
                disabled={busy}
                onChange={(e) => {
                  setScope(e.target.value);
                  setCursor(null);
                  setWeekCursor(null);
                }}
              >
                <option value="">Trong quyền hiện tại</option>
                {!page?.scope && <option value="church">Hội Thánh</option>}
                <option value="unit">Đơn vị</option>
              </Select>
            </Field>
            {canWrite && (
              <Field label="Trạng thái">
                <Select
                  value={state}
                  disabled={busy}
                  onChange={(e) => {
                    setState(e.target.value);
                    setCursor(null);
                    setWeekCursor(null);
                  }}
                >
                  <option value="">Tất cả</option>
                  {Object.entries(scheduleStates).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </Toolbar>
          <Card spacing="content">
            <SectionHeader title="Phân công sáu Chúa nhật" />
            {table(page, "Phân công sáu Chúa nhật")}
            {page?.nextCursor && (
              <PaginationControl loading={busy} onMore={() => setCursor(page.nextCursor)} />
            )}
          </Card>
          <Card>
            <SectionHeader title="Lịch sinh hoạt trong tuần" />
            <div className="schedule-section">
              <div className="schedule-actions">
                <Button
                  disabled={busy}
                  onClick={() => {
                    setWeekCursor(null);
                    setWeek(shiftDay(week, -7));
                  }}
                >
                  Trước
                </Button>
                <Field label="Tuần từ Chúa nhật">
                  <TextInput
                    type="date"
                    value={week}
                    disabled={busy}
                    onChange={(e) => {
                      if (validDay(e.target.value)) {
                        setWeekCursor(null);
                        setWeek(sunday(e.target.value));
                      }
                    }}
                  />
                </Field>
                <Button
                  disabled={busy}
                  onClick={() => {
                    setWeekCursor(null);
                    setWeek(shiftDay(week, 7));
                  }}
                >
                  Tiếp
                </Button>
              </div>
              {table(weekly, "Lịch tuần")}
              {weekly?.nextCursor && (
                <PaginationControl loading={busy} onMore={() => setWeekCursor(weekly.nextCursor)} />
              )}
            </div>
          </Card>
          <ProgramsView
            realm={props.realm}
            churchId={props.churchId}
            pending={props.pending}
            onPending={props.onPending}
            onAuthError={props.onAuthError}
            refreshKey={reload}
            onWorkbook={props.onWorkbook ? () => props.onWorkbook?.("programs") : undefined}
          />
        </>
      )}
      <Modal
        open={!!row || !!edit}
        title={
          preview ? "Xác nhận thay đổi" : edit ? (row ? "Sửa lịch" : "Tạo lịch") : "Chi tiết lịch"
        }
        locked={mutation.busy || !!props.pending}
        onClose={close}
      >
        {mutation.inlineError && <Feedback tone="error">{mutation.inlineError}</Feedback>}
        {props.pending?.path.startsWith(`${prefix}/`) && (
          <Feedback tone="warning">
            Thao tác đang chờ đối soát.{" "}
            <Button
              disabled={mutation.busy}
              onClick={() => void mutation.execute(props.pending as TenantIntent, true)}
            >
              Đối soát / thử lại cùng yêu cầu
            </Button>
          </Feedback>
        )}
        {preview && edit ? (
          <div className="schedule-section">
            <KeyValueList
              items={[
                { label: workbook ? "Buổi" : "Tên lịch", value: preview.after.input.label },
                {
                  label: workbook ? "Tình trạng" : "Trạng thái",
                  value: scheduleStates[preview.after.state],
                },
                {
                  label: "Phạm vi thay đổi",
                  value: !row
                    ? edit.input.repeat.kind === "once"
                      ? "Tạo lịch một lần"
                      : "Tạo chuỗi lịch"
                    : edit.range === "one"
                      ? workbook
                        ? "Chỉ buổi này"
                        : "Chỉ lần này"
                      : workbook
                        ? "Từ buổi này trở đi"
                        : "Từ lần này trở đi",
                },
                { label: "Hủy", value: String(preview.cancelled.length) },
                { label: "Lưu / tạo", value: String(preview.created.length) },
                { label: "Đã chỉnh riêng", value: String(preview.exceptions) },
              ]}
            />
            {preview.keptPast && <Feedback>Lịch đã bắt đầu được giữ nguyên.</Feedback>}
            <TableFrame label="Các lần diễn ra sau thay đổi">
              <table>
                <thead>
                  <tr>
                    <th>Bắt đầu</th>
                    <th>Kết thúc</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.created.map((s) => (
                    <tr key={s.startAt}>
                      <td>{scheduleDate(s.startAt)}</td>
                      <td>{scheduleDate(s.endAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableFrame>
            {preview.cancelled.length > 0 && (
              <details>
                <summary>Các lần bị hủy</summary>
                <ul>
                  {preview.cancelled.map((r) => (
                    <li key={r.id}>
                      {r.input.label} · {scheduleDate(r.startAt)}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {preview.exceptionsItems.length > 0 && (
              <details>
                <summary>Các lần đã chỉnh riêng</summary>
                <ul>
                  {preview.exceptionsItems.map((r) => (
                    <li key={r.id}>
                      {r.input.label} · {scheduleDate(r.startAt)} · {scheduleStates[r.state]}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {preview.conflicts.length > 0 && (
              <>
                <Feedback tone="warning">
                  Có phân công trùng giờ. Tên khách và địa điểm nhập tay chưa đủ để kiểm tra mọi
                  xung đột.
                </Feedback>
                <ul>
                  {preview.conflicts.map((c, n) => (
                    <li key={`${c.occurrenceId}:${n}`}>
                      {c.label} · {scheduleDate(c.startAt)} ↔ {scheduleDate(c.candidate)}
                    </li>
                  ))}
                </ul>
                <Choice
                  label="Tôi xác nhận tiếp tục với các xung đột đã hiển thị"
                  disabled={busy}
                  checked={conflictsConfirmed}
                  onChange={(e) => setConflicts(e.target.checked)}
                />
                {!edit.reason && (
                  <Feedback tone="warning">Quay lại và nhập lý do để tiếp tục.</Feedback>
                )}
              </>
            )}
            {preview.exceptions > 0 && edit.range === "future" && (
              <Choice
                label="Tôi xác nhận thay thế các lần đã chỉnh riêng"
                disabled={busy}
                checked={exceptionsConfirmed}
                onChange={(e) => setExceptions(e.target.checked)}
              />
            )}
            <DialogActions>
              <Button disabled={busy} onClick={() => setPreview(null)}>
                Quay lại
              </Button>
              <Button
                variant="primary"
                disabled={
                  busy ||
                  (preview.conflicts.length > 0 && (!conflictsConfirmed || !edit.reason)) ||
                  (preview.exceptions > 0 && edit.range === "future" && !exceptionsConfirmed)
                }
                onClick={() =>
                  mutation.send(
                    `${prefix}/occurrences${row ? `/${row.id}` : ""}`,
                    row ? "PATCH" : "POST",
                    { ...edit, preview: preview.context, conflictsConfirmed, exceptionsConfirmed },
                    row?.version,
                  )
                }
              >
                Xác nhận lưu
              </Button>
            </DialogActions>
          </div>
        ) : edit ? (
          <ScheduleForm
            key={row?.id ?? "new"}
            initial={edit}
            row={row}
            locked={busy}
            realm={props.realm}
            prefix={prefix}
            onFail={mutation.fail}
            onPreview={(b) => void prepare(b)}
            workbook={!!workbook}
          />
        ) : row ? (
          <div className="schedule-section">
            <KeyValueList
              items={[
                { label: workbook ? "Buổi" : "Tên lịch", value: row.input.label },
                { label: "Phạm vi", value: row.unitName ?? "Hội Thánh" },
                { label: "Bắt đầu", value: scheduleDate(row.startAt) },
                { label: "Kết thúc", value: scheduleDate(row.endAt) },
                { label: "Địa điểm", value: row.input.location ?? "—" },
                { label: "Kinh Thánh", value: row.input.scripture ?? "—" },
                { label: "Chủ đề", value: row.input.theme ?? "—" },
                { label: "Người giảng", value: row.speakerName ?? "Chưa phân công" },
                { label: "Hướng dẫn", value: row.leaderName ?? "Chưa phân công" },
                { label: "Ban hát", value: row.choirName ?? "Chưa phân công" },
                { label: workbook ? "Tình trạng" : "Trạng thái", value: scheduleStates[row.state] },
                { label: "Lần đã chỉnh riêng", value: row.exception ? "Có" : "Không" },
              ]}
            />
            {row.input.communion && <Badge tone="gold">Dự kiến Tiệc Thánh</Badge>}
            <Feedback>
              Phân công giữ tên tại thời điểm lưu. Lịch dự kiến không xác nhận buổi nhóm hoặc lễ đã
              diễn ra.
            </Feedback>
            {(canWrite || row.state === "scheduled") && (
              <DialogActions>
                {row.state === "scheduled" && (
                  <Button disabled={busy} onClick={() => props.onRead(row.id)}>
                    Chữ lớn
                  </Button>
                )}
                {canWrite && (
                  <>
                    <Button
                      disabled={busy || row.state === "cancelled"}
                      onClick={() => editRow(row)}
                    >
                      Sửa lịch
                    </Button>
                    <Button disabled={busy} onClick={() => void viewHistory()}>
                      Lịch sử
                    </Button>
                  </>
                )}
              </DialogActions>
            )}
            {history && (
              <>
                <ul>
                  {history.items.map((h) => (
                    <li key={h.id}>
                      {scheduleDate(h.occurredAt)} ·{" "}
                      {{
                        created: "Tạo lịch",
                        corrected: "Đính chính",
                        cancelled: "Hủy lịch",
                        superseded: "Thay thế phần tương lai",
                      }[h.event] ?? h.event}{" "}
                      · {h.reason ?? "Tạo lịch"}
                      <details>
                        <summary>Trước / Sau</summary>
                        <div className="schedule-grid">
                          <section>
                            <h4>Trước</h4>
                            <HistorySnapshot value={h.before} />
                          </section>
                          <section>
                            <h4>Sau</h4>
                            <HistorySnapshot value={h.after} />
                          </section>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
                {history.nextCursor && (
                  <PaginationControl
                    loading={busy}
                    onMore={() => void viewHistory(history.nextCursor)}
                  />
                )}
              </>
            )}
          </div>
        ) : null}
      </Modal>
    </>
  );
  return workbook ? (
    workbook.render(
      workbookBusy,
      {
        add: canWrite ? { run: start, disabled: workbookBusy } : undefined,
        importFile:
          canWrite && workbook.capabilities.includes("data:import")
            ? { run: () => setTransfer("import"), disabled: workbookBusy }
            : undefined,
        exportFile: workbook.capabilities.includes("data:export")
          ? { run: () => setTransfer("export"), disabled: workbookBusy || !current }
          : undefined,
        settings: { run: layout.openSettings, disabled: workbookBusy },
      },
      <Stack space="content">{content}</Stack>,
    )
  ) : (
    <div className="schedule-section">{content}</div>
  );
}
function historyReplace(u: URL) {
  window.history.replaceState(null, "", u);
}

function HistorySnapshot({ value }: { value: object | null }) {
  const r = value as ScheduleRow | null;
  if (!r) return <span>Chưa có</span>;
  return (
    <KeyValueList
      items={[
        { label: "Tên lịch", value: r.input.label },
        { label: "Bắt đầu", value: scheduleDate(r.startAt) },
        { label: "Kết thúc", value: scheduleDate(r.endAt) },
        { label: "Phạm vi", value: r.unitName ?? "Hội Thánh" },
        { label: "Người giảng", value: r.speakerName ?? "Chưa phân công" },
        { label: "Hướng dẫn", value: r.leaderName ?? "Chưa phân công" },
        { label: "Ban hát", value: r.choirName ?? "Chưa phân công" },
        { label: "Kinh Thánh", value: r.input.scripture ?? "—" },
        { label: "Chủ đề", value: r.input.theme ?? "—" },
        { label: "Trạng thái", value: scheduleStates[r.state] },
      ]}
    />
  );
}
