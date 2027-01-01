import { type FormEvent, useEffect, useState } from "react";
import {
  type ChurchEntitlementView,
  type ChurchPackageAssignment,
  type ChurchPackageStatus,
  churchEntitlementPath,
  type EntitlementPackage,
} from "../api/entitlements/contracts";
import { type Role, roleLabels } from "./accounts-api";
import { ApiError, ownerRequest } from "./api";
import {
  Badge,
  Button,
  Card,
  DialogActions,
  EmptyState,
  Feedback,
  Field,
  KeyValueList,
  Loading,
  Modal,
  SectionHeader,
  Select,
  Stack,
  Tabs,
  useActionFeedback,
} from "./ui/components";

interface AssignmentReply {
  church: { id: string; name: string; status: "active" | "suspended" };
  assignment: ChurchPackageAssignment;
  managed: boolean;
  packages: EntitlementPackage[];
}
type Preview = { role: Role; churchName: string; entitlement: ChurchEntitlementView };
type AssignmentIntent = { packageId: string | null; version: number; key: string };

const priceLabel = new Intl.NumberFormat("vi-VN");
const roleChoices = Object.keys(roleLabels) as Role[];

export function ChurchPackageBadge({ status }: { status?: ChurchPackageStatus }) {
  return (
    <Badge tone={status?.package ? "primary" : "muted"}>
      {status?.package?.name ?? (status?.mode === "unassigned" ? "Chưa gán gói" : "Chưa cấu hình")}
    </Badge>
  );
}

export function ChurchEntitlementSummary({
  entitlement,
  role,
}: {
  entitlement: ChurchEntitlementView;
  role: Role;
}) {
  const [view, setView] = useState("available");
  const available = entitlement.features.filter((feature) => feature.available);
  const items = view === "available" ? available : entitlement.features;
  return (
    <Stack>
      <Card spacing="content">
        <SectionHeader title="Gói của Hội Thánh" />
        <KeyValueList
          items={[
            { label: "Vai trò", value: roleLabels[role] },
            { label: "Gói đang dùng", value: <ChurchPackageBadge status={entitlement} /> },
            ...(entitlement.package
              ? [
                  {
                    label: "Giá niêm yết",
                    value: `${priceLabel.format(entitlement.package.priceVnd)} đ`,
                  },
                  {
                    label: "Có thể sử dụng",
                    value: `${available.length} / ${entitlement.featureCount} tính năng trong gói`,
                  },
                ]
              : []),
          ]}
        />
        {entitlement.mode === "legacy" && (
          <p className="muted">Hội Thánh đang dùng quyền theo vai trò hiện hành.</p>
        )}
      </Card>
      {entitlement.mode !== "legacy" && (
        <Card spacing="content">
          <SectionHeader title="Tính năng" />
          <Tabs
            id="church-package-features"
            value={view}
            onChange={setView}
            items={[
              { id: "available", label: "Tính năng của tôi" },
              { id: "included", label: "Tất cả trong gói" },
            ]}
          />
          <Stack
            space="compact"
            role="tabpanel"
            id={`church-package-features-panel-${view}`}
            aria-labelledby={`church-package-features-tab-${view}`}
          >
            {items.length ? (
              items.map((feature) => (
                <Card key={feature.id} spacing="compact">
                  <SectionHeader title={feature.displayName}>
                    {view === "included" && (
                      <Badge tone={feature.available ? "good" : "muted"}>
                        {feature.available ? "Có thể sử dụng" : "Cần quyền bổ sung"}
                      </Badge>
                    )}
                  </SectionHeader>
                </Card>
              ))
            ) : (
              <EmptyState message="Chưa có tính năng khả dụng trong gói." />
            )}
          </Stack>
        </Card>
      )}
    </Stack>
  );
}

export function ChurchEntitlementDialog({
  church,
  kind,
  onClose,
  onSaved,
  onAuthError,
}: {
  church: { id: string; name: string };
  kind: "assign" | "preview";
  onClose: () => void;
  onSaved: () => void;
  onAuthError: (error: unknown) => void;
}) {
  const publish = useActionFeedback();
  const [current, setCurrent] = useState<AssignmentReply>();
  const [packageId, setPackageId] = useState("");
  const [role, setRole] = useState<Role>("secretary");
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [intent, setIntent] = useState<AssignmentIntent>();
  const [failure, setFailure] = useState<ApiError>();
  const [reload, setReload] = useState(0);
  const path = churchEntitlementPath(church.id);

  function report(error: unknown) {
    const issue =
      error instanceof ApiError ? error : new ApiError("UNKNOWN", "Không thể tải cấu hình gói.");
    if (
      [
        "SESSION_EXPIRED",
        "SESSION_REVOKED",
        "REAUTH_REQUIRED",
        "PASSWORD_CHANGE_REQUIRED",
      ].includes(issue.code)
    )
      onAuthError(issue);
    setFailure(issue);
  }

  useEffect(() => {
    if (kind !== "assign") return;
    const controller = new AbortController();
    setCurrent(undefined);
    setFailure(undefined);

    void ownerRequest<AssignmentReply>(path, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setCurrent(data);
        setPackageId(data.assignment.packageId ?? "");
      })
      .catch((error) => {
        if (!controller.signal.aborted) report(error);
      });
    return () => controller.abort();
  }, [kind, path, reload]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFailure(undefined);

    try {
      if (kind === "preview") {
        const { data } = await ownerRequest<Preview>(`${path}/preview?role=${role}`);
        setPreview(data);
      } else if (current) {
        const pending = intent ?? {
          packageId: packageId || null,
          version: current.assignment.version,
          key: crypto.randomUUID(),
        };
        setIntent(pending);
        await ownerRequest(path, {
          method: "PATCH",
          body: { packageId: pending.packageId },
          headers: { "If-Match": `"${pending.version}"`, "Idempotency-Key": pending.key },
        });
        publish("success", "Đã lưu gói của Hội Thánh.", pending.key);
        onSaved();
      }
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        ![
          "NETWORK_ERROR",
          "DEPENDENCY_UNAVAILABLE",
          "OPERATION_IN_PROGRESS",
          "OUTCOME_UNKNOWN",
        ].includes(error.code)
      )
        setIntent(undefined);
      report(error);
    } finally {
      setBusy(false);
    }
  }

  const selected = current?.packages.find(({ id }) => id === packageId);
  const conflict = failure?.code === "VERSION_CONFLICT";
  return (
    <Modal
      open
      title={`${kind === "assign" ? "Chọn gói" : "Xem theo vai trò"} · ${church.name}`}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form onSubmit={submit}>
        <Stack space="content">
          {failure && <Feedback tone="error">{failure.message}</Feedback>}
          {kind === "assign" ? (
            current ? (
              <>
                <Field label="Gói tính năng">
                  <Select
                    value={packageId}
                    disabled={busy || !!intent || conflict}
                    onChange={(event) => setPackageId(event.target.value)}
                  >
                    <option value="">Chưa gán gói</option>
                    {current.packages.map((plan) => (
                      <option key={plan.id} value={plan.id} disabled={plan.state !== "ready"}>
                        {plan.name} ·{" "}
                        {plan.state === "ready"
                          ? `${priceLabel.format(plan.priceVnd)} đ`
                          : "Đang phát triển"}
                      </option>
                    ))}
                  </Select>
                </Field>
                {selected && !selected.featureIds.length && (
                  <Feedback tone="warning">
                    Gói này chưa có tính năng. Có thể bổ sung tại Ma trận tính năng.
                  </Feedback>
                )}
                {!packageId && (
                  <Feedback tone="warning">
                    Lưu ở trạng thái Chưa gán gói sẽ dừng quyền dùng tính năng của tài khoản Hội
                    Thánh.
                  </Feedback>
                )}
              </>
            ) : (
              !failure && <Loading />
            )
          ) : (
            <>
              <Field label="Vai trò">
                <Select
                  value={role}
                  disabled={busy}
                  onChange={(event) => {
                    setRole(event.target.value as Role);
                    setPreview(undefined);
                  }}
                >
                  {roleChoices.map((value) => (
                    <option key={value} value={value}>
                      {roleLabels[value]}
                    </option>
                  ))}
                </Select>
              </Field>
              {preview && (
                <ChurchEntitlementSummary entitlement={preview.entitlement} role={preview.role} />
              )}
            </>
          )}
          <DialogActions>
            <Button disabled={busy} onClick={onClose}>
              {preview ? "Đóng" : "Hủy"}
            </Button>
            {kind === "assign" && (conflict || (!current && failure)) ? (
              <Button
                onClick={() => {
                  setIntent(undefined);
                  setReload((value) => value + 1);
                }}
              >
                Tải lại cấu hình
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                disabled={
                  busy ||
                  (kind === "assign" &&
                    (!current ||
                      (current.managed && (packageId || null) === current.assignment.packageId)))
                }
              >
                {busy
                  ? "Đang xử lý…"
                  : kind === "preview"
                    ? "Xem quyền tính năng"
                    : intent
                      ? "Thử lưu lại"
                      : "Lưu gán gói"}
              </Button>
            )}
          </DialogActions>
        </Stack>
      </form>
    </Modal>
  );
}
