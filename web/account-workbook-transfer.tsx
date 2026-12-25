import { useRef, useState } from "react";
import {
  type AccountFileRow,
  type AccountInput,
  roleLabels,
  scopeForRole,
  unitLabels,
} from "../api/workbook/account-columns";
import { AccountCredential } from "./account-workbook-fields";
import type { AccountMutation, CredentialInfo } from "./accounts-api";
import { ApiError, downloadFile, ownerRequest } from "./api";
import { Button, Card, Feedback, Field, Modal, Select, Stack, TextInput } from "./ui/components";

export interface AccountImportCommand {
  digest: string;
  line: number;
  account: AccountInput;
}
type Format = "csv" | "xlsx";
type Loaded = { digest: string; rows: AccountFileRow[] };
interface Outcome {
  message: string;
  saved?: boolean;
  credential?: CredentialInfo;
}
const chunk = 12;

export function AccountWorkbookTransfer({
  mode,
  path,
  query,
  churchName,
  onClose,
  onError,
  onApply,
  pendingLine,
}: {
  mode: "import" | "export";
  path: string;
  query: string;
  churchName: string;
  onClose: () => void;
  onError: (error: unknown) => string;
  onApply: (body: AccountImportCommand) => Promise<AccountMutation>;
  pendingLine: number | null;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [format, setFormat] = useState<Format>("xlsx");
  const [preview, setPreview] = useState<Loaded | null>(null);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [outcomes, setOutcomes] = useState<Record<number, Outcome>>({});
  const [shown, setShown] = useState(chunk);
  const [secret, setSecret] = useState<{ email: string; credential: CredentialInfo } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(onError(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  function download(template: boolean) {
    void run(async () => {
      const params = new URLSearchParams(template ? undefined : query);
      params.set("format", format);
      await downloadFile(`${path}/${template ? "template" : "export"}?${params}`);
      if (!template) onClose();
    });
  }
  function stage() {
    if (!file) return;
    void run(async () => {
      const r = await ownerRequest<Loaded>(`${path}/preview-import`, {
        method: "POST",
        rawBody: file,
        headers: { "X-File-Format": file.name.toLowerCase().endsWith(".csv") ? "csv" : "xlsx" },
      });
      setPreview(r.data);
      setOutcomes({});
      setChoices({});
      setShown(chunk);
    });
  }
  function account(row: AccountFileRow): AccountInput | null {
    if (!row.role || row.issues.length) return null;
    const ids = row.units.map(
      (u, i) => choices[`${row.line}/${i}`] ?? (u.options.length === 1 ? u.options[0]?.id : null),
    );
    if (ids.some((id) => !id) || new Set(ids).size !== ids.length) return null;
    return {
      displayName: row.displayName,
      email: row.email,
      role: row.role,
      scope: scopeForRole(row.role, ids as string[]),
    };
  }
  const ready =
    preview?.rows.filter(
      (row) =>
        !outcomes[row.line]?.saved &&
        account(row) &&
        (pendingLine == null || pendingLine === row.line),
    ) ?? [];
  function apply() {
    if (!preview || !ready.length) return;
    void run(async () => {
      for (const row of ready) {
        const input = account(row);
        if (!input) continue;
        try {
          const result = await onApply({ digest: preview.digest, line: row.line, account: input });
          const message =
            result.credentialReplay === "not_available"
              ? "Đã tạo. Dùng Cấp lại mật khẩu tạm khi cần."
              : "Đã tạo tài khoản.";
          setOutcomes((old) => ({
            ...old,
            [row.line]: {
              message,
              saved: true,
              credential: result.temporaryCredential ?? undefined,
            },
          }));
        } catch (e) {
          setOutcomes((old) => ({ ...old, [row.line]: { message: onError(e) } }));
          if (
            !(e instanceof ApiError) ||
            !["ACCOUNT_EXISTS", "VALIDATION_FAILED", "SCOPE_TARGET_NOT_AVAILABLE"].includes(e.code)
          )
            break;
        }
      }
    });
  }
  function showCredential(row: AccountFileRow) {
    const credential = outcomes[row.line]?.credential;
    if (!credential) return;
    setSecret({ email: row.email, credential });
    setOutcomes((old) => ({
      ...old,
      [row.line]: { message: old[row.line]?.message ?? "Đã tạo.", saved: true },
    }));
  }

  return (
    <Modal
      open
      title={
        secret ? "Thông tin đăng nhập" : mode === "import" ? "Nhập tài khoản" : "Xuất tài khoản"
      }
      locked={busy || pendingLine != null}
      onClose={secret ? () => setSecret(null) : onClose}
    >
      {secret ? (
        <AccountCredential {...secret} close={() => setSecret(null)} />
      ) : (
        <Stack space="content">
          {error && <Feedback tone="error">{error}</Feedback>}
          <strong>{churchName}</strong>
          {!preview && (
            <>
              <Field label="Định dạng">
                <Select
                  value={format}
                  disabled={busy}
                  onChange={(e) => setFormat(e.target.value as Format)}
                >
                  <option value="xlsx">Excel (.xlsx)</option>
                  <option value="csv">CSV (.csv)</option>
                </Select>
              </Field>
              {mode === "export" ? (
                <Button disabled={busy} variant="primary" onClick={() => download(false)}>
                  Tải file
                </Button>
              ) : (
                <>
                  <Button disabled={busy} onClick={() => download(true)}>
                    Tải mẫu
                  </Button>
                  <Field label="File CSV hoặc XLSX">
                    <TextInput
                      type="file"
                      accept=".csv,.xlsx"
                      disabled={busy}
                      onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                    />
                  </Field>
                  <Button disabled={busy || !file} variant="primary" onClick={stage}>
                    Xem trước
                  </Button>
                </>
              )}
            </>
          )}
          {preview && (
            <>
              <div className="profile-workbook-actions">
                <span>
                  {preview.rows.length} dòng · Đã tạo{" "}
                  {Object.values(outcomes).filter((row) => row.saved).length}
                </span>
                <Button disabled={busy || !ready.length} variant="primary" onClick={apply}>
                  {busy
                    ? "Đang xử lý…"
                    : pendingLine
                      ? "Kiểm tra kết quả"
                      : `Xác nhận tạo ${ready.length} tài khoản`}
                </Button>
                {pendingLine != null && (
                  <Button disabled={busy} onClick={onClose}>
                    Về bảng để đối soát
                  </Button>
                )}
                <Button disabled={busy || pendingLine != null} onClick={() => setPreview(null)}>
                  Chọn file khác
                </Button>
              </div>
              {preview.rows.slice(0, shown).map((row) => {
                const result = outcomes[row.line];
                return (
                  <Card key={row.line} spacing="compact">
                    <Stack space="compact">
                      <strong>{row.displayName || `Dòng ${row.line}`}</strong>
                      <span>
                        {row.email} · {row.role ? roleLabels[row.role] : "—"}
                      </span>
                      {row.units.map((entry, i) => {
                        const field = `${row.line}/${i}`;
                        return entry.options.length > 1 ? (
                          <Field key={field} label={entry.name}>
                            <Select
                              value={choices[field] ?? ""}
                              disabled={busy || result?.saved || pendingLine != null}
                              onChange={(e) =>
                                setChoices((old) => ({ ...old, [field]: e.target.value }))
                              }
                            >
                              <option value="">Chọn ban hoặc khu vực</option>
                              {entry.options.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.label} · {unitLabels[u.kind]}
                                </option>
                              ))}
                            </Select>
                          </Field>
                        ) : (
                          <span key={field}>{entry.name}</span>
                        );
                      })}
                      {row.issues.length > 0 && (
                        <Feedback tone="warning">{row.issues.join(" ")}</Feedback>
                      )}
                      {!row.issues.length &&
                        !result?.saved &&
                        row.units.every(
                          (u, i) => u.options.length === 1 || choices[`${row.line}/${i}`],
                        ) &&
                        !account(row) && (
                          <Feedback tone="warning">Chọn các ban hoặc khu vực khác nhau.</Feedback>
                        )}
                      {result && (
                        <Feedback tone={result.saved ? "success" : "warning"}>
                          {result.message}
                        </Feedback>
                      )}
                      {result?.credential && (
                        <Button
                          disabled={busy || pendingLine != null}
                          onClick={() => showCredential(row)}
                        >
                          Xem thông tin đăng nhập
                        </Button>
                      )}
                    </Stack>
                  </Card>
                );
              })}
              {preview.rows.length > shown && (
                <Button disabled={busy} onClick={() => setShown((n) => n + chunk)}>
                  Xem thêm
                </Button>
              )}
            </>
          )}
        </Stack>
      )}
    </Modal>
  );
}
