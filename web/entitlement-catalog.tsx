import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  type FeatureCatalogItem,
  type FeatureCatalogView,
  featureCatalogPath,
  featureNameLimit,
} from "../api/entitlements/contracts";
import { ApiError, ownerRequest } from "./api";
import {
  EntitlementFeatureFilters,
  entitlementWriteUncertain,
  filterEntitlementFeatures,
  useCompactEntitlement,
} from "./entitlement-controls";
import { authErrorCodes } from "./tenant-mutation";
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
  Stack,
  TableFrame,
  TextInput,
  useActionFeedback,
} from "./ui/components";

type RenameIntent = {
  displayName: string;
  key: string;
  version: number;
};

function RenameFeature({
  item,
  version,
  onSaved,
  onClose,
  onReload,
  onAuthError,
}: {
  item: FeatureCatalogItem;
  version: number;
  onSaved: (key: string) => void;
  onClose: () => void;
  onReload: () => void;
  onAuthError: (error: unknown) => void;
}) {
  const [name, setName] = useState(item.displayName);
  const [fieldError, setFieldError] = useState("");
  const [problem, setProblem] = useState("");
  const [stale, setStale] = useState(false);
  const [retry, setRetry] = useState<RenameIntent>();
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  function close() {
    if (retry || stale) onReload();
    else onClose();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || stale) return;

    const intent = retry ?? { displayName: name, key: crypto.randomUUID(), version };
    saving.current = true;
    setBusy(true);
    setFieldError("");
    setProblem("");

    try {
      await ownerRequest(`${featureCatalogPath}/${item.id}`, {
        method: "PATCH",
        body: { displayName: intent.displayName },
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
        setProblem("Chưa xác định kết quả lưu. Thử lại để đối soát cùng lần lưu.");
        return;
      }

      setRetry(undefined);
      setStale(["VERSION_CONFLICT", "IDEMPOTENCY_EXPIRED", "FORBIDDEN"].includes(error.code));
      const invalidName = error.fieldErrors?.displayName;
      if (invalidName) setFieldError(invalidName);
      else setProblem(error.message);
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <Modal open title="Sửa tên tính năng" onClose={close} locked={busy}>
      <form onSubmit={(event) => void save(event)}>
        <Stack space="content">
          <Field label="Tên hiển thị" error={fieldError || undefined}>
            <TextInput
              required
              maxLength={featureNameLimit}
              value={name}
              disabled={busy || !!retry || stale}
              onChange={(event) => {
                setName(event.target.value);
                setFieldError("");
                setProblem("");
              }}
            />
          </Field>
          <KeyValueList
            items={[
              { label: "Nghiệp vụ", value: item.description },
              { label: "Điểm vào", value: item.surface },
            ]}
          />
          {problem && <Feedback tone={retry ? "warning" : "error"}>{problem}</Feedback>}
          <DialogActions>
            <Button disabled={busy} onClick={close}>
              {stale || retry ? "Đóng và tải lại" : "Hủy"}
            </Button>
            {!stale && (
              <Button
                variant="primary"
                type="submit"
                disabled={busy || (!retry && name === item.displayName)}
              >
                {busy ? "Đang lưu…" : retry ? "Thử lại lần lưu" : "Lưu tên"}
              </Button>
            )}
          </DialogActions>
        </Stack>
      </form>
    </Modal>
  );
}

export function EntitlementCatalogue({ onAuthError }: { onAuthError: (error: unknown) => void }) {
  const [catalogue, setCatalogue] = useState<FeatureCatalogView>();
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("");
  const [editing, setEditing] = useState<FeatureCatalogItem>();
  const authError = useRef(onAuthError);
  const compact = useCompactEntitlement();
  const publish = useActionFeedback();

  useEffect(() => {
    authError.current = onAuthError;
  }, [onAuthError]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setProblem("");
    void ownerRequest<FeatureCatalogView>(featureCatalogPath, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setCatalogue(data);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && authErrorCodes.includes(error.code)) {
          authError.current(error);
        } else {
          if (error instanceof ApiError && error.code === "FORBIDDEN") setCatalogue(undefined);
          setProblem(
            error instanceof ApiError ? error.message : "Không tải được danh mục tính năng.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [attempt]);

  function reload() {
    setEditing(undefined);
    setLoading(true);
    setAttempt((current) => current + 1);
  }

  const items = filterEntitlementFeatures(catalogue?.items ?? [], query, group);

  function editButton(item: FeatureCatalogItem) {
    return (
      <Button
        aria-label={`Sửa tên ${item.displayName}`}
        disabled={loading || !!problem}
        onClick={() => setEditing(item)}
      >
        Sửa tên
      </Button>
    );
  }

  return (
    <Stack>
      <Card spacing="content">
        <SectionHeader title="Danh mục tính năng">
          {catalogue && (
            <Badge tone="primary">
              {items.length} / {catalogue.items.length} tính năng
            </Badge>
          )}
        </SectionHeader>
        {problem && (
          <Stack space="compact">
            <Feedback tone="error">{problem}</Feedback>
            <div>
              <Button onClick={reload}>Tải lại danh mục</Button>
            </div>
          </Stack>
        )}
        {loading && <Loading>Đang tải danh mục tính năng…</Loading>}
        {catalogue && (
          <Stack space="content">
            <EntitlementFeatureFilters
              items={catalogue.items}
              query={query}
              onQuery={setQuery}
              group={group}
              onGroup={setGroup}
            />
            {!items.length ? (
              <EmptyState message="Không tìm thấy tính năng phù hợp." />
            ) : compact ? (
              <Stack space="content">
                {items.map((item) => (
                  <Card key={item.id} spacing="compact">
                    <SectionHeader title={item.displayName}>{editButton(item)}</SectionHeader>
                    <p>{item.description}</p>
                    <div className="entitlement-labels">
                      <Badge>{item.group}</Badge>
                      <Badge>{item.surface}</Badge>
                    </div>
                  </Card>
                ))}
              </Stack>
            ) : (
              <TableFrame label="Danh mục tính năng">
                <table className="entitlement-table">
                  <thead>
                    <tr>
                      <th scope="col">Tên hiển thị</th>
                      <th scope="col">Tính năng trong hệ thống</th>
                      <th scope="col">Điểm vào hiện có</th>
                      <th scope="col">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <Stack space="compact">
                            <strong>{item.displayName}</strong>
                            <span className="muted">{item.group}</span>
                          </Stack>
                        </td>
                        <td>{item.description}</td>
                        <td>
                          <Badge tone={item.surface === "Excel-like" ? "primary" : "muted"}>
                            {item.surface}
                          </Badge>
                        </td>
                        <td>{editButton(item)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableFrame>
            )}
          </Stack>
        )}
      </Card>
      {editing && catalogue && (
        <RenameFeature
          item={editing}
          version={catalogue.version}
          onSaved={(key) => {
            reload();
            publish("success", "Đã lưu tên tính năng.", key);
          }}
          onClose={() => setEditing(undefined)}
          onReload={reload}
          onAuthError={onAuthError}
        />
      )}
    </Stack>
  );
}
