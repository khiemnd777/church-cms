import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import type { OverviewTarget } from "../api/overview/contracts";
import { churchPage, churchPagePath, isChurchSection } from "../api/tenancy/church-routes";
import { AccessContextView } from "./access-context";
import type { Role, Scope } from "./accounts-api";
import { ApiError, churchAuth, churchRequest, refreshChurchCsrf } from "./api";
import { AttendanceView } from "./attendance";
import { CertificatesView } from "./certificates";
import { ChurchSettingsView } from "./church-settings";
import { ExcelLikeBar, excelLikeReview } from "./excel-like-entry";
import { ExpensesView } from "./expenses";
import type { ExpenseContext } from "./expenses-api";
import { FamiliesManagement } from "./families-management";
import { FinanceIncomeView } from "./finance-income";
import { PortalView } from "./member-portal";
import { MembersManagement } from "./members-management";
import { OrganizationRuntimeView } from "./organization-runtime";
import { OverviewView } from "./overview";
import { usePendingNavigation } from "./pending-navigation";
import { ProfileWorkbook } from "./profile-workbook";
import { RitesView } from "./rites";
import { kindTabs } from "./rites-api";
import { SchedulingView } from "./scheduling";
import type { TenantIntent } from "./tenant-mutation";
import {
  ActionFeedbackMessage,
  ActionFeedbackProvider,
  AppShell,
  AuthCard,
  Button,
  Feedback,
  Field,
  Loading,
  Stack,
  Tabs,
  TextInput,
} from "./ui/components";
import { VisitationView } from "./visitation";

interface User {
  principalKind: "church_user";
  accountId: string;
  churchId: string;
  churchCode: string;
  email: string;
  displayName: string;
  sessionState: "password_change" | "full";
  role?: Role;
  scope?: Scope;
  version?: number;
}
type Screen = "loading" | "login" | "change" | "reauth" | "home" | "support" | "mismatch";
const currentPortalSection = () => {
  const view = new URLSearchParams(location.search).get("view");
  return view === "prayers"
    ? "portal-prayers"
    : view === "rites"
      ? "portal-rites"
      : view === "giving"
        ? "portal-giving"
        : "portal";
};
const portalSuffix = (section: string) => {
  if (section === "portal") return "/portal";
  if (section === "portal-rites") return "/portal?view=rites";
  if (section === "portal-giving") return "/portal?view=giving";
  if (section === "portal-prayers") return "/portal?view=prayers";
  return null;
};
function currentSection() {
  const page = churchPage(location.pathname)?.page ?? "";
  if (page === "portal") return currentPortalSection();
  return isChurchSection(page) ? page : "access";
}
export function ChurchApp({ code }: { code: string }) {
  const [screen, setScreen] = useState<Screen>(
      churchPage(location.pathname)?.page === "support" ? "support" : "loading",
    ),
    [user, setUser] = useState<User | null>(null),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [actionError, setActionError] = useState(""),
    [passwordChanged, setPasswordChanged] = useState(false),
    [fields, setFields] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false),
    [title, setTitle] = useState("Thông tin truy cập"),
    [context, setContext] = useState(""),
    [reload, setReload] = useState(0);
  const [section, setSection] = useState(currentSection);
  const [familyToOpen, setFamilyToOpen] = useState<string | null>(null),
    [memberToOpen, setMemberToOpen] = useState<string | null>(null);
  const [pendingIntent, setPendingIntent] = useState<TenantIntent | null>(null);
  usePendingNavigation(pendingIntent);
  const portalPrincipal = user && `church_user:${user.accountId}:${user.churchId}:${user.version}`;
  const [expenseAccess, setExpenseAccess] = useState<ExpenseContext | null>(null);
  useEffect(() => {
    if (!user || screen !== "home" || user.role === "member") {
      setExpenseAccess(null);
      return;
    }
    const a = new AbortController();
    const load = () => {
      void churchRequest<{ expense?: ExpenseContext }>(`churches/${user.churchId}/context`, {
        signal: a.signal,
      })
        .then((r) => {
          if (a.signal.aborted) return;
          setExpenseAccess(r.data.expense ?? null);
          const p = pendingIntent;
          if (
            p?.resource?.kind === "expense" &&
            (!r.data.expense ||
              !(p.resource.action === "payment"
                ? r.data.expense.canPay
                : p.resource.action === "submit"
                  ? r.data.expense.canSubmit
                  : r.data.expense.canDecide) ||
              p.churchId !== user.churchId ||
              !p.principalKey.startsWith(`church_user:${user.accountId}:${user.churchId}:`) ||
              !p.principalKey.endsWith(`:${user.version}`))
          ) {
            setPendingIntent(null);
            setNotice(
              "Quyền đề xuất/duyệt đã thay đổi. Nội dung đang chờ đã được xóa; người có quyền cần đối soát kết quả.",
            );
          }
        })
        .catch((e) => {
          if (!a.signal.aborted) {
            setExpenseAccess(null);
            if (
              e instanceof ApiError &&
              ["SESSION_EXPIRED", "SESSION_REVOKED", "REAUTH_REQUIRED"].includes(e.code)
            )
              setError(e.message);
          }
        });
    };
    load();
    window.addEventListener("focus", load);
    return () => {
      a.abort();
      window.removeEventListener("focus", load);
    };
  }, [user?.accountId, user?.version, user?.role, screen, section, pendingIntent?.key]);
  const prayerIdentity = useRef<string | null>(null);
  useEffect(() => {
    if (!user || screen !== "home") return;
    if (
      (pendingIntent?.resource?.kind === "finance" ||
        pendingIntent?.resource?.kind === "finance-income" ||
        pendingIntent?.resource?.kind === "finance-periods" ||
        pendingIntent?.resource?.kind === "payment-void") &&
      (user.role !== (pendingIntent.resource.kind === "finance" ? "pastor" : "treasurer") ||
        pendingIntent.churchId !== user.churchId ||
        !pendingIntent.principalKey.startsWith(`church_user:${user.accountId}:${user.churchId}:`) ||
        !pendingIntent.principalKey.endsWith(`:${user.version}`))
    ) {
      setPendingIntent(null);
      setNotice(
        "Quyền đã thay đổi. Nội dung tài chính đang chờ đã được xóa; người có quyền cần đối soát kết quả.",
      );
    }
    if (
      pendingIntent?.resource?.kind === "personal_prayer" &&
      (user.role !== "member" || pendingIntent.principalKey !== portalPrincipal)
    ) {
      setPendingIntent(null);
      setNotice("Liên kết hoặc quyền đã thay đổi. Hãy kiểm tra yêu cầu đã gửi trước khi gửi lại.");
    }
    const current = JSON.stringify([user.accountId, user.churchId, user.version, user.role]),
      previous = prayerIdentity.current;
    prayerIdentity.current = current;
    if (
      pendingIntent?.resource?.kind === "prayer_request" &&
      pendingIntent.resource.visibility === "pastoral" &&
      (user.role !== "pastor" ||
        pendingIntent.churchId !== user.churchId ||
        !pendingIntent.principalKey.startsWith(`church_user:${user.accountId}:`) ||
        (previous !== null && previous !== current))
    ) {
      setPendingIntent(null);
      setNotice(
        "Quyền đã thay đổi. Nội dung riêng tư đang chờ đã được xóa; kết quả cần được người có quyền đối soát.",
      );
    }
  }, [user?.accountId, user?.churchId, user?.version, user?.role, screen, pendingIntent?.key]);

  function selectSection(next: string, query?: URLSearchParams) {
    if (pendingIntent) return;
    setSection(next);
    const path = portalSuffix(next) ?? (isChurchSection(next) ? `/${next}` : "");
    history.pushState(
      null,
      "",
      `${churchPagePath(code, "")}${path}${query?.size ? `?${query}` : ""}`,
    );
    if (next === "access") setReload((x) => x + 1);
  }
  const guard = useRef(false),
    lastActivity = useRef(0),
    heading = useRef<HTMLHeadingElement>(null);
  const onTitle = useCallback((name: string, ctx = "") => {
    setTitle(name);
    setContext(ctx);
  }, []);
  function navigate(next: Screen, selectedSection = section, search = location.search) {
    setActionError("");
    setPasswordChanged(false);
    setPassword("");
    setConfirmation("");
    setFields({});
    setScreen(next);
    if (next === "home" || next === "reauth") {
      const path =
        portalSuffix(selectedSection) ??
        (isChurchSection(selectedSection) ? `/${selectedSection}${search}` : "");
      history.replaceState(null, "", `${churchPagePath(code, "")}${path}`);
    } else {
      const page = next === "change" ? "change-password" : next === "support" ? "support" : "login";
      history.replaceState(null, "", churchPagePath(code, page));
    }
  }
  function accept(identity: User) {
    if (identity.churchCode.toUpperCase() !== code) {
      discardPersonalPrayerIntent();
      setUser(null);
      setContext("");
      setError("");
      navigate("mismatch");
      return false;
    }
    setUser(identity);
    setEmail(identity.email);
    setError("");
    const page = churchPage(location.pathname)?.page;
    const entry = !page || page === "login" || page === "change-password";
    if (
      excelLikeReview &&
      identity.sessionState === "full" &&
      identity.role !== "member" &&
      (entry || page === "portal") &&
      !pendingIntent
    ) {
      setSection("workbook");
      navigate("home", "workbook", identity.role === "treasurer" ? "?sheet=finance" : "");
      return true;
    }
    const nextSection =
      identity.role === "member"
        ? page === "portal"
          ? currentPortalSection()
          : "portal"
        : (entry || page === "portal") &&
            !pendingIntent &&
            ["pastor", "secretary"].includes(identity.role ?? "")
          ? "overview"
          : section;
    if (nextSection !== section) setSection(nextSection);
    navigate(identity.sessionState === "password_change" ? "change" : "home", nextSection);
    return true;
  }
  function discardPersonalPrayerIntent() {
    setPendingIntent((intent) => (intent?.resource?.kind === "personal_prayer" ? null : intent));
  }
  function fail(e: unknown, action = false) {
    if (e instanceof ApiError) {
      if (e.code === "REAUTH_REQUIRED") {
        navigate("reauth");
        return;
      }
      if (
        [
          "SESSION_EXPIRED",
          "SESSION_REVOKED",
          "CHURCH_SUSPENDED",
          "FORBIDDEN",
          "PASSWORD_CHANGE_REQUIRED",
        ].includes(e.code)
      ) {
        discardPersonalPrayerIntent();
        setUser(null);
        setContext("");
        navigate("login");
      }
      const fieldErrors = e.fieldErrors ?? {};
      setFields(fieldErrors);
      const report =
        action && e.code !== "VALIDATION_FAILED" && !Object.keys(fieldErrors).length
          ? setActionError
          : setError;
      report(`${e.message}${e.retryAfter ? ` Thử lại sau ${e.retryAfter} giây.` : ""}`);
    } else (action ? setActionError : setError)("Không thể hoàn tất thao tác. Vui lòng thử lại.");
  }
  async function load() {
    try {
      const me = await churchAuth<User>("me");
      if (accept(me)) await refreshChurchCsrf();
    } catch (e) {
      if (e instanceof ApiError && ["SESSION_EXPIRED", "SESSION_REVOKED"].includes(e.code)) {
        discardPersonalPrayerIntent();
        setUser(null);
        if (screen === "loading" && churchPage(location.pathname)?.page === "portal") {
          // Keep the requested portal view while prompting for credentials.
          setScreen("login");
        } else navigate("login");
      } else fail(e);
    }
  }
  useEffect(() => {
    if (screen !== "support") void load();
  }, []);
  useEffect(() => {
    heading.current?.focus();
  }, [screen]);
  useEffect(() => {
    const back = () => {
      setUser(null);
      setContext("");
      setScreen("loading");
      location.reload();
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  useEffect(() => {
    if (screen !== "home") return;
    const sync = async (touch = false) => {
      try {
        const current = await churchAuth<User>("me");
        if (current.churchCode !== code || current.accountId !== user?.accountId) {
          setUser(null);
          setContext("");
          navigate("mismatch");
          return;
        }
        setUser(current);
        if (current.sessionState !== "full") {
          navigate("change");
          return;
        }
        if (touch) {
          await refreshChurchCsrf();
          await churchAuth("activity", {});
        }
      } catch (e) {
        fail(e);
      }
    };
    const activity = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastActivity.current < 30_000)
        return;
      lastActivity.current = Date.now();
      void sync(true);
    };
    const visible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    window.addEventListener("pointerdown", activity);
    window.addEventListener("keydown", activity);
    document.addEventListener("visibilitychange", visible);
    const timer = setInterval(visible, 30_000);
    return () => {
      window.removeEventListener("pointerdown", activity);
      window.removeEventListener("keydown", activity);
      document.removeEventListener("visibilitychange", visible);
      clearInterval(timer);
    };
  }, [screen, user?.accountId, code]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setError("");
    setActionError("");
    setFields({});
    const secret = password,
      confirm = confirmation;
    setPassword("");
    setConfirmation("");
    try {
      if (screen === "login") {
        try {
          const current = await churchAuth<User>("me");
          accept(current);
          return;
        } catch (existing) {
          if (existing instanceof ApiError && existing.code === "REAUTH_REQUIRED") {
            navigate("reauth");
            return;
          }
          if (
            !(
              existing instanceof ApiError &&
              ["SESSION_EXPIRED", "SESSION_REVOKED", "CHURCH_SUSPENDED"].includes(existing.code)
            )
          )
            throw existing;
        }
        await refreshChurchCsrf();
        await churchAuth("login", { churchCode: code, email, password: secret });
        setNotice("");
        await load();
      } else if (screen === "change") {
        if (secret !== confirm)
          throw new ApiError("VALIDATION_FAILED", "Mật khẩu nhập lại không khớp.", undefined, {
            confirmation: "Mật khẩu nhập lại không khớp.",
          });
        if ([...secret].length < 8 || [...secret].length > 128)
          throw new ApiError("VALIDATION_FAILED", "Mật khẩu mới phải có 8–128 ký tự.");
        await churchAuth("change-initial-password", { newPassword: secret, confirmation: confirm });
        setUser(null);
        navigate("login");
        setPasswordChanged(true);
      } else if (screen === "reauth") {
        await refreshChurchCsrf();
        await churchAuth("reauth", { password: secret });
        await load();
      }
    } catch (error) {
      fail(error, true);
      if (
        screen === "change" &&
        error instanceof ApiError &&
        ["NETWORK_ERROR", "OUTCOME_UNKNOWN", "DEPENDENCY_UNAVAILABLE"].includes(error.code)
      )
        setNotice(
          "Chưa xác định kết quả đổi mật khẩu. Về đăng nhập và thử mật khẩu mới trước khi yêu cầu cấp lại.",
        );
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  async function logout() {
    if (guard.current || pendingIntent) return;
    setActionError("");
    guard.current = true;
    setBusy(true);
    try {
      try {
        const current = await churchAuth<User>("me");
        if (user && (current.accountId !== user.accountId || current.churchCode !== code)) {
          setUser(null);
          setContext("");
          navigate("mismatch");
          return;
        }
      } catch (e) {
        if (!(e instanceof ApiError && e.code === "REAUTH_REQUIRED")) throw e;
      }
      await refreshChurchCsrf();
      await churchAuth("logout", {});
      setUser(null);
      setContext("");
      setNotice("");
      setError("");
      navigate("login");
    } catch (e) {
      if (
        e instanceof ApiError &&
        ["SESSION_EXPIRED", "SESSION_REVOKED", "CHURCH_SUSPENDED"].includes(e.code)
      ) {
        setUser(null);
        setContext("");
        setNotice("");
        setError("");
        navigate("login");
      } else fail(e, true);
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  function overviewNavigate(target: OverviewTarget) {
    if (pendingIntent) return;
    if (target.kind === "members") {
      setMemberToOpen(target.memberId ?? null);
      const q = new URLSearchParams(target.filters);
      if (target.memberId) q.set("memberId", target.memberId);
      if (target.create) q.set("action", "create");
      selectSection("members", q);
    } else {
      const q = new URLSearchParams();
      if (target.kind === "forms" && target.report) q.set("report", "1");
      if (target.kind === "care" && target.section) q.set("careSection", target.section);
      if (target.kind === "attendance" && target.sessionId) q.set("sessionId", target.sessionId);
      if (target.kind === "rites") {
        if (target.tab) q.set("tab", target.tab);
        if (target.riteId) q.set("riteId", target.riteId);
        if (target.courseId) q.set("courseId", target.courseId);
      }
      selectSection(target.kind, q);
    }
  }
  const feedback = (
    <>
      {error && <Feedback tone="error">{error}</Feedback>}
      {notice && <Feedback tone="warning">{notice}</Feedback>}
      <ActionFeedbackMessage tone="error" message={actionError} />
      <ActionFeedbackMessage tone="success" message={passwordChanged ? "Đã đổi mật khẩu." : ""} />
    </>
  );
  function withFeedback(children: ReactNode) {
    return (
      <ActionFeedbackProvider
        key={`${screen}:${code}:${user?.accountId ?? ""}:${user?.version ?? ""}`}
      >
        {children}
      </ActionFeedbackProvider>
    );
  }
  if (screen === "home" && user?.role === "member") {
    const kind =
      section === "portal-prayers"
        ? "prayers"
        : section === "portal-rites"
          ? "rites"
          : section === "portal-giving"
            ? "giving"
            : "profile";
    const pending =
      pendingIntent?.resource?.kind === "personal_prayer" &&
      pendingIntent.principalKey === portalPrincipal
        ? pendingIntent
        : null;
    const portal = (
      <PortalView
        key={`${user.accountId}:${user.churchId}:${user.version}:${kind}`}
        churchId={user.churchId}
        kind={kind}
        onAuthError={fail}
        onSupport={() => navigate("support")}
        prayerAccess={
          portalPrincipal
            ? { principalKey: portalPrincipal, pending, onPending: setPendingIntent }
            : undefined
        }
      />
    );
    if (excelLikeReview) {
      const active = kind === "profile" ? "portal" : section;
      return withFeedback(
        <main className="excel-like-entry profile-workbook">
          <ExcelLikeBar
            title="Cổng tín hữu"
            disabled={busy || !!pending}
            onLogout={() => void logout()}
            separate
          />
          <Stack
            className="profile-workbook-body"
            role="tabpanel"
            id={`portal-panel-${active}`}
            aria-labelledby={`portal-tab-${active}`}
          >
            {feedback}
            {portal}
          </Stack>
          <nav className="profile-workbook-footer" aria-label="Cổng tín hữu">
            <Tabs
              id="portal"
              value={active}
              onChange={selectSection}
              items={[
                { id: "portal", label: "Hồ sơ", disabled: !!pending },
                { id: "portal-rites", label: "Lễ nghi", disabled: !!pending },
                { id: "portal-giving", label: "Dâng hiến", disabled: !!pending },
                { id: "portal-prayers", label: "Cầu thay", disabled: !!pending },
              ]}
            />
          </nav>
        </main>,
      );
    }
    return withFeedback(
      <AppShell
        title="Cổng tín hữu"
        context={user.churchCode}
        activeId={kind === "profile" ? "portal" : section}
        identity={user}
        busy={busy || !!pending}
        onLogout={() => void logout()}
        items={[
          {
            id: "portal",
            label: "Hồ sơ",
            icon: "users",
            disabled: !!pending,
            onSelect: () => selectSection("portal"),
          },
          {
            id: "portal-rites",
            label: "Lễ nghi",
            icon: "drop",
            disabled: !!pending,
            onSelect: () => selectSection("portal-rites"),
          },
          {
            id: "portal-giving",
            label: "Dâng hiến",
            icon: "wallet",
            disabled: !!pending,
            onSelect: () => selectSection("portal-giving"),
          },
          {
            id: "portal-prayers",
            label: "Cầu thay",
            icon: "pray",
            disabled: !!pending,
            onSelect: () => selectSection("portal-prayers"),
          },
        ]}
      >
        {feedback}
        {portal}
      </AppShell>,
    );
  }
  if (screen === "home" && user && section === "workbook") {
    return withFeedback(
      <ProfileWorkbook
        key={`${user.accountId}:${user.churchId}:${user.version}`}
        initialFamilies={new URLSearchParams(location.search).get("sheet") === "families"}
        initialLinkedSheet={new URLSearchParams(location.search).get("sheet")}
        initialFinanceSheet={new URLSearchParams(location.search).get("financeSheet")}
        onFinance={(sheet) =>
          selectSection(
            sheet === "expense-proposals" || !["pastor", "treasurer"].includes(user.role ?? "")
              ? "expense"
              : sheet === "funds"
                ? "config"
                : "giving",
          )
        }
        realm="church"
        churchId={user.churchId}
        pending={pendingIntent}
        onPending={setPendingIntent}
        onAuthError={fail}
        workspace={
          excelLikeReview
            ? (name, locked) => (
                <ExcelLikeBar
                  title={name ?? "Hội Thánh"}
                  disabled={locked || busy}
                  onLogout={() => void logout()}
                  error={actionError || error}
                />
              )
            : undefined
        }
        onBack={() => {
          setMemberToOpen(null);
          selectSection("members");
        }}
        onMember={(id) => {
          setMemberToOpen(id);
          selectSection("members", new URLSearchParams({ memberId: id }));
        }}
        onFamily={(id) => {
          setFamilyToOpen(id ?? null);
          selectSection("families");
        }}
        onWorship={() => selectSection("worship")}
        onPrayers={() => selectSection("care", new URLSearchParams({ careSection: "prayers" }))}
      />,
    );
  }
  if (screen === "home" && user)
    return withFeedback(
      <AppShell
        title={title}
        context={context}
        activeId={section}
        identity={user}
        busy={busy || !!pendingIntent}
        onLogout={() => void logout()}
        items={[
          ...(["pastor", "secretary"].includes(user.role ?? "")
            ? [
                {
                  id: "overview",
                  label: "Tổng quan",
                  icon: "home" as const,
                  disabled: !!pendingIntent,
                  onSelect: () => selectSection("overview"),
                },
              ]
            : []),
          {
            id: "access",
            disabled: !!pendingIntent,
            label: "Thông tin truy cập",
            icon: "house",
            onSelect: () => selectSection("access"),
          },
          {
            id: "roles",
            label: "Phân quyền",
            icon: "users",
            disabled: !!pendingIntent,
            onSelect: () => selectSection("roles"),
          },
          ...(["pastor", "treasurer"].includes(user.role ?? "")
            ? [
                {
                  id: "giving",
                  label: "Dâng hiến & Quỹ",
                  icon: "wallet" as const,
                  disabled: !!pendingIntent,
                  onSelect: () => selectSection("giving"),
                },
              ]
            : []),
          ...(expenseAccess &&
          (expenseAccess.canReadAll || expenseAccess.canReadOwn || expenseAccess.canDecide)
            ? [
                {
                  id: "expense",
                  label: "Đề xuất chi & Duyệt",
                  icon: "stamp" as const,
                  disabled: !!pendingIntent,
                  onSelect: () => selectSection("expense"),
                },
              ]
            : []),
          ...(user.role === "treasurer"
            ? [
                {
                  id: "config",
                  label: "Cấu hình",
                  icon: "gear" as const,
                  disabled: !!pendingIntent,
                  onSelect: () => selectSection("config"),
                },
              ]
            : []),
          ...(["pastor", "secretary", "ministry_lead"].includes(user.role ?? "")
            ? [
                {
                  id: "worship",
                  label: "Thờ phượng & Lịch giảng",
                  icon: "book" as const,
                  disabled: !!pendingIntent,
                  onSelect: () => selectSection("worship"),
                },
                {
                  id: "attendance",
                  label: "Điểm danh",
                  icon: "check" as const,
                  disabled: !!pendingIntent,
                  onSelect: () => selectSection("attendance"),
                },
                ...(["pastor", "secretary"].includes(user.role ?? "")
                  ? [
                      {
                        id: "care",
                        label: "Chăm sóc & Cầu thay",
                        icon: "heart" as const,
                        disabled: !!pendingIntent,
                        onSelect: () => selectSection("care"),
                      },
                      {
                        id: "forms",
                        label: "Biểu mẫu & Báo cáo",
                        icon: "file" as const,
                        disabled: !!pendingIntent,
                        onSelect: () => selectSection("forms"),
                      },
                      {
                        id: "rites",
                        label: "Sổ lễ nghi",
                        icon: "book" as const,
                        disabled: !!pendingIntent,
                        onSelect: () => selectSection("rites"),
                      },
                    ]
                  : []),
                {
                  id: "bans",
                  label: "Ban ngành & Khu vực",
                  icon: "users" as const,
                  disabled: !!pendingIntent,
                  onSelect: () => selectSection("bans"),
                },
              ]
            : []),
          ...(user.role === "pastor" || user.role === "secretary"
            ? [
                {
                  id: "members",
                  label: "Thuộc viên",
                  icon: "users" as const,
                  disabled: !!pendingIntent,
                  onSelect: () => {
                    setMemberToOpen(null);
                    selectSection("members");
                  },
                },
                {
                  id: "families",
                  label: "Gia đình",
                  icon: "house" as const,
                  disabled: !!pendingIntent,
                  onSelect: () => {
                    setFamilyToOpen(null);
                    selectSection("families");
                  },
                },
                {
                  id: "config",
                  label: "Cấu hình",
                  icon: "gear" as const,
                  disabled: !!pendingIntent,
                  onSelect: () => selectSection("config"),
                },
              ]
            : []),
        ]}
      >
        {feedback}
        {section === "expense" ? (
          <ExpensesView
            key={`${user.accountId}:${user.churchId}:${user.version}`}
            churchId={user.churchId}
            pending={pendingIntent}
            onPending={setPendingIntent}
            onAuthError={fail}
            onTitle={onTitle}
            onWorkbook={() =>
              selectSection(
                "workbook",
                new URLSearchParams({ sheet: "finance", financeSheet: "expense-proposals" }),
              )
            }
          />
        ) : section === "giving" ? (
          <FinanceIncomeView
            key={`${user.accountId}:${user.churchId}:${user.version}`}
            churchId={user.churchId}
            pending={pendingIntent}
            onPending={setPendingIntent}
            onAuthError={fail}
            onTitle={onTitle}
            onConfig={() => selectSection("config")}
            onWorkbook={() =>
              selectSection(
                "workbook",
                new URLSearchParams({ sheet: "finance", financeSheet: "receipts" }),
              )
            }
          />
        ) : section === "overview" ? (
          <OverviewView
            key={`${user.accountId}:${user.churchId}:${user.version}`}
            realm="church"
            churchId={user.churchId}
            pending={!!pendingIntent}
            onTitle={onTitle}
            onAuthError={fail}
            onNavigate={overviewNavigate}
          />
        ) : section === "care" ? (
          <VisitationView
            key={`${user.accountId}:${user.churchId}:${user.version}`}
            realm="church"
            churchId={user.churchId}
            pending={pendingIntent}
            onPending={setPendingIntent}
            onAuthError={fail}
            onTitle={onTitle}
            onPrayerWorkbook={() =>
              selectSection("workbook", new URLSearchParams({ sheet: "prayers" }))
            }
          />
        ) : section === "worship" ? (
          <SchedulingView
            key={`${user.accountId}:${user.churchId}:${user.version}`}
            realm="church"
            churchId={user.churchId}
            pending={pendingIntent}
            onPending={setPendingIntent}
            onAuthError={fail}
            onTitle={onTitle}
            onWorkbook={(sheet) => selectSection("workbook", new URLSearchParams({ sheet }))}
          />
        ) : section === "forms" ? (
          <CertificatesView
            key={`${user.accountId}:${user.churchId}:${user.version}`}
            realm="church"
            churchId={user.churchId}
            pending={pendingIntent}
            onPending={setPendingIntent}
            onAuthError={fail}
            onTitle={onTitle}
          />
        ) : section === "rites" ? (
          <RitesView
            onCertificate={(kind, id) =>
              selectSection("forms", new URLSearchParams({ kind, riteId: id }))
            }
            key={`${user.accountId}:${user.churchId}:${user.version}`}
            realm="church"
            churchId={user.churchId}
            pending={pendingIntent}
            onPending={setPendingIntent}
            onAuthError={fail}
            onTitle={onTitle}
            onAttendance={(id) =>
              selectSection("attendance", new URLSearchParams({ sessionId: id }))
            }
            onMember={(id) => {
              setMemberToOpen(id);
              selectSection("members", new URLSearchParams({ memberId: id }));
            }}
          />
        ) : section === "attendance" ? (
          <AttendanceView
            key={`${user.accountId}:${user.churchId}:${user.version}`}
            realm="church"
            churchId={user.churchId}
            pending={pendingIntent}
            onPending={setPendingIntent}
            onTitle={onTitle}
            onAuthError={fail}
          />
        ) : section === "bans" || section === "roles" ? (
          <OrganizationRuntimeView
            key={`${user.accountId}:${user.churchId}:${user.version}:${section}`}
            realm="church"
            churchId={user.churchId}
            pending={pendingIntent}
            onPending={setPendingIntent}
            onTitle={onTitle}
            onAuthError={fail}
            policyOnly={section === "roles"}
            onConfig={() => selectSection("config")}
            onMember={(id) => {
              setMemberToOpen(id);
              selectSection("members");
            }}
          />
        ) : section === "families" ? (
          <FamiliesManagement
            key={`${user.accountId}:${user.churchId}:${user.version}`}
            realm="church"
            churchId={user.churchId}
            pending={pendingIntent}
            onPending={setPendingIntent}
            onTitle={onTitle}
            onAuthError={fail}
            initialFamilyId={familyToOpen}
            onWorkbook={() => selectSection("workbook", new URLSearchParams({ sheet: "families" }))}
            onMember={(id) => {
              if (!pendingIntent) {
                setMemberToOpen(id);
                selectSection("members");
              }
            }}
          />
        ) : section === "members" ? (
          <MembersManagement
            key={`${user.accountId}:${user.churchId}:${user.version}:${location.search}`}
            realm="church"
            churchId={user.churchId}
            initialMemberId={memberToOpen ?? new URLSearchParams(location.search).get("memberId")}
            onWorkbook={() => selectSection("workbook")}
            onCertificate={(id) => selectSection("forms", new URLSearchParams({ editionId: id }))}
            onAttendance={(id) =>
              selectSection("attendance", new URLSearchParams({ sessionId: id }))
            }
            onRite={(kind, id) =>
              selectSection("rites", new URLSearchParams({ riteId: id, tab: kindTabs[kind] }))
            }
            onClass={(id) =>
              selectSection("rites", new URLSearchParams({ courseId: id, tab: "class" }))
            }
            initialCreate={new URLSearchParams(location.search).get("action") === "create"}
            onFamily={(id) => {
              if (!pendingIntent) {
                setFamilyToOpen(id);
                selectSection("families");
              }
            }}
            pending={pendingIntent}
            onPending={setPendingIntent}
            onTitle={onTitle}
            onAuthError={fail}
          />
        ) : section === "config" ? (
          <ChurchSettingsView
            key={`${user.accountId}:${user.churchId}:${user.version}`}
            realm="church"
            churchId={user.churchId}
            pending={pendingIntent}
            onPending={setPendingIntent}
            onTitle={onTitle}
            onAuthError={fail}
            onWorkbook={() =>
              selectSection(
                "workbook",
                new URLSearchParams({ sheet: "finance", financeSheet: "funds" }),
              )
            }
          />
        ) : (
          <AccessContextView
            key={`${user.accountId}:${user.churchId}:${user.version}:${reload}`}
            realm="church"
            churchId={user.churchId}
            onTitle={onTitle}
            onAuthError={fail}
          />
        )}
      </AppShell>,
    );
  return withFeedback(
    <AuthCard
      title={
        screen === "change"
          ? "Đổi mật khẩu"
          : screen === "reauth"
            ? "Xác thực lại"
            : screen === "support"
              ? "Hỗ trợ tài khoản"
              : screen === "mismatch"
                ? "Phiên đăng nhập đã thay đổi"
                : screen === "loading"
                  ? "QLHT"
                  : "Đăng nhập"
      }
      headingRef={heading}
    >
      {screen === "loading" ? (
        <Loading>Đang kết nối…</Loading>
      ) : screen === "support" ? (
        <>
          <Stack space="compact">
            <p>Nếu quên mật khẩu hoặc mất quyền truy cập tài khoản, vui lòng liên hệ:</p>
            <p>
              <strong>Dịch vu chăm sóc và hỗ trợ</strong>
            </p>
          </Stack>
          <Button variant="primary" className="wide" onClick={() => navigate("login")}>
            Về đăng nhập
          </Button>
        </>
      ) : screen === "mismatch" ? (
        <>
          <Feedback tone="warning">
            Phiên hiện tại không khớp tài khoản hoặc Hội Thánh của trang này. Thông tin trước đã
            được xóa khỏi màn hình. Đăng xuất phiên hiện tại để tiếp tục.
          </Feedback>
          <Button disabled={busy} onClick={() => void logout()}>
            Đăng xuất
          </Button>
        </>
      ) : (
        <>
          {screen !== "login" && (
            <p className="muted identity">{user?.email || email || "Phiên người dùng hiện tại"}</p>
          )}
          {feedback}
          <form onSubmit={submit} aria-busy={busy}>
            {screen === "login" && (
              <Field label="Email" error={fields.email}>
                <TextInput
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="username"
                  name="email"
                  value={email}
                  disabled={busy}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </Field>
            )}
            <Field
              label={screen === "change" ? "Mật khẩu mới" : "Mật khẩu"}
              hint={screen === "change" ? "8–128 ký tự" : undefined}
              error={fields.newPassword ?? fields.password}
            >
              <TextInput
                type="password"
                required
                name="password"
                autoComplete={screen === "change" ? "new-password" : "current-password"}
                value={password}
                disabled={busy}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            {screen === "change" && (
              <Field label="Nhập lại mật khẩu" error={fields.confirmation}>
                <TextInput
                  type="password"
                  required
                  name="confirmation"
                  autoComplete="new-password"
                  value={confirmation}
                  disabled={busy}
                  onChange={(e) => setConfirmation(e.target.value)}
                />
              </Field>
            )}
            <Button variant="primary" className="wide" type="submit" disabled={busy}>
              {busy
                ? "Đang xử lý…"
                : screen === "change"
                  ? "Lưu mật khẩu"
                  : screen === "reauth"
                    ? "Tiếp tục"
                    : "Đăng nhập"}
            </Button>
          </form>
          {screen === "login" ? (
            <Button variant="link" onClick={() => navigate("support")}>
              Quên mật khẩu hoặc mất tài khoản?
            </Button>
          ) : (
            <>
              <Button variant="link" disabled={busy} onClick={() => void logout()}>
                Đăng xuất
              </Button>
              {screen === "change" && notice && (
                <Button
                  variant="link"
                  disabled={busy}
                  onClick={() => {
                    setUser(null);
                    navigate("login");
                  }}
                >
                  Về đăng nhập
                </Button>
              )}
            </>
          )}
        </>
      )}
    </AuthCard>,
  );
}
