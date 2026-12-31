import { useEffect, useRef, useState } from "react";
import { ApiError, churchRequest, type Intent, ownerRequest } from "./api";
import { useActionFeedback } from "./ui/components/action-feedback";
export type TenantRealm = "owner" | "church";
export interface TenantIntent extends Intent {
  churchId: string;
  realm: TenantRealm;
  principalKey: string;
  resource?:
    | { kind: "finance" }
    | { kind: "finance-income" }
    | { kind: "finance-periods"; period: string }
    | { kind: "payment-void"; paymentId: string }
    | { kind: "expense"; action: "submit" | "decision" | "payment" }
    | { kind: "member_card"; memberId: string }
    | { kind: "personal_prayer" }
    | { kind: "prayer_request"; visibility: "shared" | "pastoral" };
  upload?: { file: File; format: "csv" | "xlsx"; source: string; profile?: "believer" | "visitor" };
}
export interface TenantMutationConfirmation {
  intent: TenantIntent;
  checking: boolean;
}
export const authErrorCodes = [
  "REAUTH_REQUIRED",
  "SESSION_EXPIRED",
  "SESSION_REVOKED",
  "PASSWORD_CHANGE_REQUIRED",
];
const uncertain = [
  "NETWORK_ERROR",
  "OUTCOME_UNKNOWN",
  "DEPENDENCY_UNAVAILABLE",
  "OPERATION_IN_PROGRESS",
];
const accessLoss = ["FORBIDDEN", "NOT_FOUND", "IDEMPOTENCY_EXPIRED", "PORTAL_LINK_REQUIRED"];
export const tenantRequest = <T>(
  realm: TenantRealm,
  path: string,
  options?: Parameters<typeof ownerRequest>[1],
) => (realm === "owner" ? ownerRequest<T> : churchRequest<T>)(path, options);
export function useTenantMutation({
  realm,
  churchId,
  principalKey,
  canWrite,
  pending,
  onPending,
  onAuthError,
  operationPath,
  prefix,
  acceptPath,
  intentResource,
  successMessage,
  onSuccess,
  onAccessLoss,
  onError,
  onRejected,
}: {
  realm: TenantRealm;
  churchId: string;
  principalKey: string;
  canWrite: boolean;
  pending: TenantIntent | null;
  onPending: (intent: TenantIntent | null) => void;
  onAuthError: (error: unknown) => void;
  operationPath?: string;
  prefix: string;
  acceptPath?: (path: string) => boolean;
  intentResource?: TenantIntent["resource"];
  successMessage?: false | ((data: unknown) => string);
  onSuccess: (data: unknown, confirmation: TenantMutationConfirmation) => void;
  onAccessLoss?: (error: ApiError) => void;
  onError?: (error: ApiError) => void;
  onRejected?: (error: ApiError, intent: TenantIntent) => boolean;
}) {
  const publish = useActionFeedback();
  const [busy, setBusy] = useState(false),
    [failure, setFailure] = useState({ message: "", inline: true }),
    [fields, setFields] = useState<Record<string, string>>({});
  const guard = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  function setError(message: string) {
    setFailure({ message, inline: true });
  }
  function fail(e: unknown, action?: { operation?: string; unresolved?: boolean }) {
    let message = "Không thể kết nối. Vui lòng thử tải lại.";
    let inline = !action || !!action.unresolved;
    if (e instanceof ApiError) {
      if (accessLoss.includes(e.code)) onAccessLoss?.(e);
      if (authErrorCodes.includes(e.code)) {
        onAuthError(e);
        return;
      }
      onError?.(e);
      const fieldErrors = e.fieldErrors ?? {};
      setFields(fieldErrors);
      inline ||=
        ["VALIDATION_FAILED", "VERSION_CONFLICT", "RITE_BAPTISM_EXISTS"].includes(e.code) ||
        Object.keys(fieldErrors).length > 0;
      message = e.message;
    }
    setFailure({ message, inline });
    if (!inline) publish("error", message, action?.operation);
  }
  async function execute(intent: TenantIntent, checking = false) {
    if (guard.current) return;
    if (
      !canWrite ||
      intent.realm !== realm ||
      intent.churchId !== churchId ||
      intent.principalKey !== principalKey ||
      !(acceptPath
        ? acceptPath(intent.path)
        : intent.path === prefix || intent.path.startsWith(`${prefix}/`))
    ) {
      setError(
        "Phiên hoặc quyền hiện tại không khớp người đã tạo thao tác. Đối soát trước khi tiếp tục.",
      );
      return;
    }
    guard.current = true;
    setBusy(true);
    setError("");
    setFields({});
    onPending(intent);
    function finish(data: unknown) {
      if (!mounted.current) return;
      onPending(null);
      setFields({});
      onSuccess(data, { intent, checking });
      if (successMessage !== false) {
        publish("success", successMessage?.(data) ?? "Đã lưu.", intent.key);
      }
    }
    try {
      if (checking && intent.operationId && operationPath) {
        try {
          const r = await tenantRequest<{ safeResult: unknown }>(
            realm,
            `${operationPath}/${intent.operationId}`,
          );
          finish(r.data.safeResult);
          return;
        } catch (e) {
          if (!(e instanceof ApiError && e.code === "NOT_FOUND")) throw e;
        }
      }
      if (operationPath && Date.now() - intent.createdAt >= 24 * 60 * 60_000)
        throw new ApiError(
          "IDEMPOTENCY_EXPIRED",
          "Đã quá thời hạn thử lại. Đối soát danh sách trước thao tác mới.",
        );
      const r = await tenantRequest(realm, intent.path, {
        method: intent.method,
        body: intent.body,
        ...(intent.upload ? { rawBody: intent.upload.file } : {}),
        headers: {
          "Idempotency-Key": intent.key,
          ...(intent.upload
            ? {
                "X-File-Format": intent.upload.format,
                "X-Import-Source": encodeURIComponent(intent.upload.source),
                ...(intent.upload.profile ? { "X-Import-Profile": intent.upload.profile } : {}),
              }
            : {}),
          ...(intent.version ? { "If-Match": `"${intent.version}"` } : {}),
        },
      });
      finish(r.data);
    } catch (e) {
      const unresolved =
        e instanceof ApiError &&
        (checking || uncertain.includes(e.code) || authErrorCodes.includes(e.code));
      if (unresolved)
        onPending({ ...intent, ...(e.operationId ? { operationId: e.operationId } : {}) });
      else onPending(null);
      if (mounted.current) {
        const handled =
          !unresolved &&
          e instanceof ApiError &&
          !accessLoss.includes(e.code) &&
          onRejected?.(e, intent);
        if (!handled) fail(e, { operation: intent.key, unresolved });
      }
    } finally {
      guard.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function send(path: string, method: "POST" | "PATCH", body: object, version?: number) {
    if (!canWrite || pending || guard.current) return;
    void execute({
      realm,
      churchId,
      principalKey,
      path,
      method,
      body,
      key: crypto.randomUUID(),
      version,
      createdAt: Date.now(),
      ...(intentResource ? { resource: intentResource } : {}),
    });
  }
  return {
    busy,
    setBusy,
    error: failure.message,
    inlineError: failure.inline ? failure.message : "",
    setError,
    fields,
    setFields,
    fail,
    execute,
    send,
  };
}
