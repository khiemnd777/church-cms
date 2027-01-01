import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  type EntitlementPackage,
  type EntitlementPackageView,
  entitlementPackagesPath,
  type FeatureCatalogView,
  featureCatalogPath,
  normalizeEntitlementName,
  type PackageState,
  packageLimit,
  packageNameLimit,
  packagePriceLimit,
} from "../api/entitlements/contracts";
import { ApiError, ownerRequest } from "./api";
import {
  EntitlementFeatureFilters,
  entitlementWriteUncertain,
  filterEntitlementFeatures,
  useCompactEntitlement,
} from "./entitlement-controls";
import { DesktopEntitlementMatrix, MobileEntitlementMatrix } from "./entitlement-matrix";
import { CurrencyField } from "./finance-currency-field";
import { authErrorCodes } from "./tenant-mutation";
import {
  Badge,
  Button,
  Card,
  DialogActions,
  EmptyState,
  Feedback,
  Field,
  Loading,
  Modal,
  SectionHeader,
  Select,
  Stack,
  StatCard,
  Tabs,
  TextInput,
  useActionFeedback,
} from "./ui/components";

const priceFormat = new Intl.NumberFormat("vi-VN");
const invalidPrice = `Nhập giá VNĐ từ 1 đến ${priceFormat.format(packagePriceLimit)}.`;

function PackageEditor({
  item,
  packages,
  onUpdate,
  onClose,
}: {
  item?: EntitlementPackage;
  packages: EntitlementPackage[];
  onUpdate: (item: EntitlementPackage) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState(item ? String(item.priceVnd) : "");
  const [state, setState] = useState<PackageState>("draft");
  const [errors, setErrors] = useState<{ name?: string; price?: string }>({});

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanedName = normalizeEntitlementName(name);
    const priceVnd = Number(price);
    const invalid: typeof errors = {};

    if (!item && (!cleanedName || /\p{C}/u.test(cleanedName))) invalid.name = "Nhập tên gói.";
    else if (
      !item &&
      packages.some(
        (existing) => existing.name.toLocaleLowerCase("vi") === cleanedName.toLocaleLowerCase("vi"),
      )
    )
      invalid.name = "Tên gói này đã được dùng.";
    if (!Number.isSafeInteger(priceVnd) || priceVnd < 1 || priceVnd > packagePriceLimit)
      invalid.price = invalidPrice;
    setErrors(invalid);
    if (invalid.name || invalid.price) return;

    onUpdate(
      item
        ? { ...item, priceVnd }
        : {
            id: `package-${crypto.randomUUID()}`,
            name: cleanedName,
            state,
            priceVnd,
            featureIds: [],
          },
    );
  }

  return (
    <Modal open title={item ? `Sửa giá ${item.name}` : "Thêm gói"} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <Stack space="content">
          {!item && (
            <Field label="Tên gói" error={errors.name}>
              <TextInput
                required
                maxLength={packageNameLimit}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setErrors((current) => ({ ...current, name: undefined }));
                }}
              />
            </Field>
          )}
          <Field label={item ? "Giá niêm yết (đ)" : "Giá gói (đ)"} error={errors.price}>
            <CurrencyField
              initialValue={item ? String(item.priceVnd) : ""}
              onValue={(value) => {
                setPrice(value);
                setErrors((current) => ({ ...current, price: undefined }));
              }}
            />
          </Field>
          {!item && (
            <Field label="Trạng thái">
              <Select
                value={state}
                onChange={(event) => setState(event.target.value === "ready" ? "ready" : "draft")}
              >
                <option value="draft">Đang phát triển</option>
                <option value="ready">Có thể gán</option>
              </Select>
            </Field>
          )}
          <DialogActions>
            <Button onClick={onClose}>Hủy</Button>
            <Button type="submit" variant="primary">
              {item ? "Cập nhật giá" : "Thêm vào ma trận"}
            </Button>
          </DialogActions>
        </Stack>
      </form>
    </Modal>
  );
}

type SaveIntent = { key: string; version: number; packages: EntitlementPackage[] };

function PackageDraft({
  saved,
  catalogue,
  onReload,
  onSaved,
  onDirty,
  onAuthError,
  canvasMode,
  setCanvasMode,
}: {
  saved: EntitlementPackageView;
  catalogue: FeatureCatalogView;
  onReload: () => void;
  onSaved: (key: string) => void;
  onDirty: (dirty: boolean) => void;
  onAuthError: (error: unknown) => void;
  canvasMode: boolean;
  setCanvasMode: (value: boolean) => void;
}) {
  const [packages, setPackages] = useState(saved.packages);
  const [editing, setEditing] = useState<string>();
  const [activePackage, setActivePackage] = useState("starter");
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<SaveIntent>();
  const [stale, setStale] = useState(false);
  const [problem, setProblem] = useState("");
  const working = useRef(false);
  const mounted = useRef(true);
  const compact = useCompactEntitlement();
  const dirty = JSON.stringify(saved.packages) !== JSON.stringify(packages);
  const features = filterEntitlementFeatures(catalogue.items, query, group);
  const mobilePackage = packages.find((item) => item.id === activePackage) ?? packages[0];
  const locked = busy || stale || !!retry;

  useEffect(() => {
    onDirty(dirty);
  }, [onDirty, dirty]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      onDirty(false);
    };
  }, [onDirty]);

  function changePackage(item: EntitlementPackage) {
    setPackages((current) =>
      editing === "new"
        ? [...current, item]
        : current.map((candidate) => (candidate.id === item.id ? item : candidate)),
    );
    setActivePackage(item.id);
    setEditing(undefined);
  }

  function toggle(packageId: string, featureId: string) {
    setPackages((current) =>
      current.map((item) => {
        if (item.id !== packageId) return item;

        const chosen = new Set(item.featureIds);
        if (chosen.has(featureId)) chosen.delete(featureId);
        else chosen.add(featureId);
        const featureIds = catalogue.items
          .filter((feature) => chosen.has(feature.id))
          .map(({ id }) => id);
        return { ...item, featureIds };
      }),
    );
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working.current || stale || !dirty) return;

    const intent = retry ?? { key: crypto.randomUUID(), version: saved.version, packages };
    working.current = true;
    setBusy(true);
    setProblem("");
    try {
      await ownerRequest(entitlementPackagesPath, {
        method: "PATCH",
        body: { packages: intent.packages },
        headers: { "Idempotency-Key": intent.key, "If-Match": `"${intent.version}"` },
      });
      if (mounted.current) onSaved(intent.key);
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && authErrorCodes.includes(error.code)) {
        onAuthError(error);
        return;
      }
      if (!(error instanceof ApiError) || entitlementWriteUncertain(error)) {
        setRetry(intent);
        setProblem("Chưa xác định kết quả lưu ma trận. Thử lại để đối soát cùng lần lưu.");
        return;
      }

      setRetry(undefined);
      setStale(["VERSION_CONFLICT", "IDEMPOTENCY_EXPIRED", "FORBIDDEN"].includes(error.code));
      setProblem(error.message);
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  function packageCard(item: EntitlementPackage) {
    return (
      <Card key={item.id} spacing="content">
        <SectionHeader title={item.name}>
          {item.state === "ready" ? (
            <Badge tone="good">Có thể gán</Badge>
          ) : (
            <Badge tone="warn">Đang phát triển</Badge>
          )}
        </SectionHeader>
        <StatCard compact label="Giá niêm yết" value={`${priceFormat.format(item.priceVnd)} đ`} />
        <p className="muted">{item.featureIds.length} tính năng</p>
        <div>
          <Button
            aria-label={`Sửa giá ${item.name}`}
            disabled={locked}
            onClick={() => setEditing(item.id)}
          >
            Sửa giá
          </Button>
        </div>
      </Card>
    );
  }

  if (!mobilePackage) return <EmptyState message="Chưa có gói tính năng." />;

  return (
    <>
      <form onSubmit={(event) => void save(event)}>
        <Stack>
          <Card spacing="content">
            <SectionHeader title="Danh sách gói">
              <Button
                variant="primary"
                disabled={locked || packages.length >= packageLimit}
                onClick={() => setEditing("new")}
              >
                Thêm gói
              </Button>
            </SectionHeader>
            {packages.length >= packageLimit && (
              <Feedback>Đã có đủ {packageLimit} gói trong danh mục.</Feedback>
            )}
            {compact && (
              <Tabs
                id="entitlement-mobile-package"
                value={mobilePackage.id}
                items={packages.map((item) => ({ id: item.id, label: item.name }))}
                onChange={setActivePackage}
              />
            )}
            {compact ? (
              <div
                role="tabpanel"
                id={`entitlement-mobile-package-panel-${mobilePackage.id}`}
                aria-labelledby={`entitlement-mobile-package-tab-${mobilePackage.id}`}
              >
                {packageCard(mobilePackage)}
              </div>
            ) : (
              <div className="entitlement-package-list">{packages.map(packageCard)}</div>
            )}
          </Card>
          <Card spacing="content">
            <SectionHeader title="Ma trận tính năng">
              {!compact && (
                <div className="entitlement-renderer-options">
                  <Button
                    variant={canvasMode ? "primary" : "secondary"}
                    aria-pressed={canvasMode}
                    onClick={() => setCanvasMode(true)}
                  >
                    Canvas 2D
                  </Button>
                  <Button
                    variant={canvasMode ? "secondary" : "primary"}
                    aria-pressed={!canvasMode}
                    onClick={() => setCanvasMode(false)}
                  >
                    HTML
                  </Button>
                </div>
              )}
            </SectionHeader>
            <EntitlementFeatureFilters
              items={catalogue.items}
              query={query}
              onQuery={setQuery}
              group={group}
              onGroup={setGroup}
            />
            {!features.length ? (
              <EmptyState message="Không tìm thấy tính năng phù hợp." />
            ) : compact ? (
              <MobileEntitlementMatrix
                item={mobilePackage}
                features={features}
                toggle={toggle}
                disabled={locked}
              />
            ) : (
              <DesktopEntitlementMatrix
                {...{ features, packages, canvasMode, toggle }}
                disabled={locked}
              />
            )}
            {dirty && (
              <Card className="entitlement-matrix-save" spacing="compact">
                <Stack space="compact">
                  {problem && <Feedback tone={retry ? "warning" : "error"}>{problem}</Feedback>}
                  <div className="entitlement-matrix-actions">
                    <output className="muted">Có thay đổi chưa lưu</output>
                    <Button
                      disabled={busy}
                      onClick={() => {
                        if (retry || stale) onReload();
                        else {
                          setPackages(saved.packages);
                          setProblem("");
                        }
                      }}
                    >
                      {retry || stale ? "Tải lại ma trận" : "Hủy thay đổi"}
                    </Button>
                    {!stale && (
                      <Button type="submit" variant="primary" disabled={busy}>
                        {busy ? "Đang lưu…" : retry ? "Thử lại lần lưu" : "Lưu ma trận"}
                      </Button>
                    )}
                  </div>
                </Stack>
              </Card>
            )}
          </Card>
        </Stack>
      </form>
      {editing && (
        <PackageEditor
          item={packages.find((item) => item.id === editing)}
          packages={packages}
          onUpdate={changePackage}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  );
}

export function EntitlementPackageManager({
  onDirty,
  onAuthError,
}: {
  onDirty: (dirty: boolean) => void;
  onAuthError: (error: unknown) => void;
}) {
  const [snapshot, setSnapshot] = useState<{
    view: EntitlementPackageView;
    catalogue: FeatureCatalogView;
  }>();
  const [attempt, setAttempt] = useState(0);
  const [canvasMode, setCanvasMode] = useState(true);
  const [problem, setProblem] = useState("");
  const authError = useRef(onAuthError);
  const publish = useActionFeedback();

  useEffect(() => {
    authError.current = onAuthError;
  }, [onAuthError]);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    void Promise.all([
      ownerRequest<EntitlementPackageView>(entitlementPackagesPath, options),
      ownerRequest<FeatureCatalogView>(featureCatalogPath, options),
    ])
      .then(([matrix, catalogue]) => {
        if (!controller.signal.aborted)
          setSnapshot({ view: matrix.data, catalogue: catalogue.data });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && authErrorCodes.includes(error.code))
          authError.current(error);
        else setProblem(error instanceof ApiError ? error.message : "Không tải được cấu hình gói.");
      });
    return () => controller.abort();
  }, [attempt]);

  function reload() {
    onDirty(false);
    setSnapshot(undefined);
    setProblem("");
    setAttempt((current) => current + 1);
  }

  if (problem)
    return (
      <Stack space="compact">
        <Feedback tone="error">{problem}</Feedback>
        <div>
          <Button onClick={reload}>Tải lại ma trận</Button>
        </div>
      </Stack>
    );
  if (!snapshot) return <Loading>Đang tải gói tính năng…</Loading>;

  return (
    <PackageDraft
      {...{ canvasMode, setCanvasMode }}
      saved={snapshot.view}
      catalogue={snapshot.catalogue}
      onReload={reload}
      onDirty={onDirty}
      onAuthError={onAuthError}
      onSaved={(key) => {
        reload();
        publish("success", "Đã lưu ma trận gói.", key);
      }}
    />
  );
}
