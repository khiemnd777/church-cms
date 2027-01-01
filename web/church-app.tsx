import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { ChurchEntitlementView } from "../api/entitlements/contracts";
import { churchPage, churchPagePath } from "../api/tenancy/church-routes";
import type { Role, Scope } from "./accounts-api";
import { ApiError, churchAuth, churchRequest, refreshChurchCsrf } from "./api";
import { ChurchEntitlementSummary } from "./church-entitlement";
import {
  churchPortalPath,
  churchWorkspaceRoute,
  type PortalSection,
  requestedChurchPage,
} from "./church-workspace-route";
import { canUseFeature } from "./entitlement-access";
import { ExcelLikeBar } from "./excel-like-entry";
import type { ExpenseContext } from "./expenses-api";
import { PortalView } from "./member-portal";
import { usePendingNavigation } from "./pending-navigation";
import { ProfileWorkbook } from "./profile-workbook";
import type { TenantIntent } from "./tenant-mutation";
import {
  ActionFeedbackMessage,
  ActionFeedbackProvider,
  AuthCard,
  Button,
  Feedback,
  Field,
  Loading,
  Stack,
  Tabs,
  TextInput,
} from "./ui/components";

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

const portalTabs = [
  { id: "profile", label: "Hồ sơ" },
  { id: "rites", label: "Lễ nghi" },
  { id: "giving", label: "Dâng hiến" },
  { id: "prayers", label: "Cầu thay" },
] as const;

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
    [busy, setBusy] = useState(false);
  const [portalSection, setPortalSection] = useState<PortalSection>("profile");
  const [portalEntitlement, setPortalEntitlement] = useState<ChurchEntitlementView>();
  const [portalEntitlementError, setPortalEntitlementError] = useState("");
  const [showPortalEntitlement, setShowPortalEntitlement] = useState(false);
  const requested = useRef(requestedChurchPage());
  const [pendingIntent, setPendingIntent] = useState<TenantIntent | null>(null);
  usePendingNavigation(pendingIntent);
  const portalPrincipal = user && `church_user:${user.accountId}:${user.churchId}:${user.version}`;
  useEffect(() => {
    if (screen !== "home" || user?.role !== "member") return;
    const controller = new AbortController();
    let generation = 0;
    setPortalEntitlement(undefined);
    setPortalEntitlementError("");
    setShowPortalEntitlement(false);

    function load() {
      const current = ++generation;
      void churchRequest<{ entitlement: ChurchEntitlementView }>(
        `churches/${user?.churchId}/context`,
        {
          signal: controller.signal,
        },
      )
        .then(({ data }) => {
          if (!controller.signal.aborted && current === generation) {
            setPortalEntitlement(data.entitlement);
            setPortalEntitlementError("");
          }
        })
        .catch((issue: unknown) => {
          if (!controller.signal.aborted && current === generation) {
            setPortalEntitlement(undefined);
            setPortalEntitlementError(
              issue instanceof Error ? issue.message : "Không tải được quyền tính năng.",
            );
            fail(issue);
          }
        });
    }
    load();
    window.addEventListener("focus", load);
    return () => {
      controller.abort();
      window.removeEventListener("focus", load);
    };
  }, [screen, user?.role, portalPrincipal]);

  useEffect(() => {
    const p = pendingIntent;
    if (!user || screen !== "home" || user.role === "member" || p?.resource?.kind !== "expense")
      return;
    const action = p.resource.action;
    const a = new AbortController();
    const load = () => {
      void churchRequest<{ expense?: ExpenseContext }>(`churches/${user.churchId}/context`, {
        signal: a.signal,
      })
        .then((r) => {
          if (a.signal.aborted) return;
          if (
            !r.data.expense ||
            !(action === "payment"
              ? r.data.expense.canPay
              : action === "submit"
                ? r.data.expense.canSubmit
                : r.data.expense.canDecide) ||
            p.churchId !== user.churchId ||
            !p.principalKey.startsWith(`church_user:${user.accountId}:${user.churchId}:`) ||
            !p.principalKey.endsWith(`:${user.version}`)
          ) {
            setPendingIntent(null);
            setNotice(
              "Quyền đề xuất/duyệt đã thay đổi. Nội dung đang chờ đã được xóa; người có quyền cần đối soát kết quả.",
            );
          }
        })
        .catch((e) => {
          if (!a.signal.aborted) {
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
  }, [user?.accountId, user?.churchId, user?.version, user?.role, screen, pendingIntent?.key]);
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

  function openPortalSection(section: PortalSection) {
    if (pendingIntent || section === portalSection) return;
    setPortalSection(section);
    history.pushState(null, "", churchPortalPath(code, section));
  }
  const guard = useRef(false),
    lastActivity = useRef(0),
    heading = useRef<HTMLHeadingElement>(null);
  function navigate(next: Screen) {
    setActionError("");
    setPasswordChanged(false);
    setPassword("");
    setConfirmation("");
    setFields({});
    setScreen(next);
    if (next !== "home" && next !== "reauth") {
      const page = next === "change" ? "change-password" : next === "support" ? "support" : "login";
      history.replaceState(null, "", churchPagePath(code, page));
    }
  }
  function accept(identity: User) {
    if (identity.churchCode.toUpperCase() !== code) {
      discardPersonalPrayerIntent();
      setUser(null);
      requested.current = null;
      setError("");
      navigate("mismatch");
      return false;
    }
    setUser(identity);
    setEmail(identity.email);
    setError("");
    if (identity.sessionState === "password_change") {
      navigate("change");
    } else {
      const target = churchWorkspaceRoute(
        code,
        identity.role,
        requested.current ?? requestedChurchPage(),
      );
      requested.current = null;
      if (target.portal) setPortalSection(target.portal);
      if (target.unavailable)
        setNotice("Mục được yêu cầu trong liên kết chưa có trong Excel-like.");
      history.replaceState(null, "", target.path);
      navigate("home");
    }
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
        navigate("login");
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
          navigate("mismatch");
          return;
        }
      } catch (e) {
        if (!(e instanceof ApiError && e.code === "REAUTH_REQUIRED")) throw e;
      }
      await refreshChurchCsrf();
      await churchAuth("logout", {});
      setUser(null);
      requested.current = null;
      setNotice("");
      setError("");
      navigate("login");
    } catch (e) {
      if (
        e instanceof ApiError &&
        ["SESSION_EXPIRED", "SESSION_REVOKED", "CHURCH_SUSPENDED"].includes(e.code)
      ) {
        setUser(null);
        requested.current = null;
        setNotice("");
        setError("");
        navigate("login");
      } else fail(e, true);
    } finally {
      guard.current = false;
      setBusy(false);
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
    const pending =
      pendingIntent?.resource?.kind === "personal_prayer" &&
      pendingIntent.principalKey === portalPrincipal
        ? pendingIntent
        : null;
    const allowedTabs = portalEntitlement
      ? portalTabs.filter(({ id }) =>
          canUseFeature(
            portalEntitlement,
            id === "giving" ? "my-giving" : id === "prayers" ? "my-prayers" : "my-profile",
          ),
        )
      : [];
    const managed = portalEntitlement && portalEntitlement.mode !== "legacy";
    const active = allowedTabs.some(({ id }) => id === portalSection)
      ? portalSection
      : allowedTabs[0]?.id;
    const showPackage = managed && (showPortalEntitlement || !active);
    const tab = showPackage ? "entitlement" : active;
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
          id={`portal-panel-${tab ?? "loading"}`}
          aria-labelledby={tab ? `portal-tab-${tab}` : undefined}
        >
          {feedback}
          {portalEntitlementError && <Feedback tone="error">{portalEntitlementError}</Feedback>}
          {!portalEntitlement && !portalEntitlementError && <Loading />}
          {showPackage && (
            <ChurchEntitlementSummary entitlement={portalEntitlement} role={user.role} />
          )}
          {active && !showPackage && (
            <PortalView
              key={`${user.accountId}:${user.churchId}:${user.version}:${active}`}
              churchId={user.churchId}
              kind={active}
              onAuthError={fail}
              onSupport={() => navigate("support")}
              prayerAccess={
                portalPrincipal
                  ? { principalKey: portalPrincipal, pending, onPending: setPendingIntent }
                  : undefined
              }
            />
          )}
        </Stack>
        {tab && (
          <nav className="profile-workbook-footer" aria-label="Cổng tín hữu">
            <Tabs
              id="portal"
              value={tab}
              items={[
                ...allowedTabs.map((item) => ({ ...item, disabled: !!pending })),
                ...(managed
                  ? [{ id: "entitlement", label: "Gói tính năng", disabled: !!pending }]
                  : []),
              ]}
              onChange={(id) => {
                setShowPortalEntitlement(id === "entitlement");
                const section = allowedTabs.find((item) => item.id === id);
                if (section) openPortalSection(section.id);
              }}
            />
          </nav>
        )}
      </main>,
    );
  }
  if (screen === "home" && user) {
    const search = new URLSearchParams(location.search);
    return withFeedback(
      <>
        <ActionFeedbackMessage tone="warning" message={notice} />
        <ProfileWorkbook
          key={`${user.accountId}:${user.churchId}:${user.version}`}
          initialSheet={search.get("sheet")}
          initialFinanceSheet={search.get("financeSheet")}
          initialProfileSearch={search.get("q")}
          realm="church"
          churchId={user.churchId}
          pending={pendingIntent}
          onPending={setPendingIntent}
          onAuthError={fail}
          workspace={(name, locked) => (
            <ExcelLikeBar
              title={name ?? "Hội Thánh"}
              disabled={locked || busy}
              onLogout={() => void logout()}
              error={actionError || error}
            />
          )}
        />
      </>,
    );
  }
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
