import { useState } from "react";
import {
  type ImportSheetRow,
  type SheetCells,
  type SheetColumn,
  type WorkbookTable,
  workbookColumns,
  workbookLabels,
} from "../api/workbook/columns";
import { downloadFile } from "./api";
import { type TenantRealm, tenantRequest } from "./tenant-mutation";
import { Button, Card, Feedback, Field, Modal, Select, Stack, TextInput } from "./ui/components";
import { type FindChoices, WorkbookField, WorkbookValue } from "./workbook-fields";

type Format = "csv" | "xlsx";
interface Preview {
  digest: string;
  rows: ImportSheetRow[];
}
interface RowStatus {
  done?: boolean;
  error?: string;
}
const batch = 12;

export function WorkbookTransfer({
  table,
  layout,
  append,
  realm,
  path,
  query,
  mode,
  find,
  close,
  refresh,
  errorText,
}: (
  | { table: WorkbookTable; layout?: never }
  | {
      table?: never;
      layout: { label: string; columns: readonly SheetColumn[]; importHint?: string };
    }
) & {
  append?: (rows: ImportSheetRow[]) => void;
  realm: TenantRealm;
  path: string;
  query: string;
  mode: "import" | "export";
  find: FindChoices;
  close: () => void;
  refresh: () => void;
  errorText: (error: unknown) => string;
}) {
  const [format, setFormat] = useState<Format>("xlsx");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Record<number, RowStatus>>({});
  const [selected, setSelected] = useState<number>();
  const [shown, setShown] = useState(batch);
  const label = layout?.label ?? (table ? workbookLabels[table] : "Bảng tính");
  const columns = (layout?.columns ?? (table ? workbookColumns[table] : [])).filter(
    (col) => col.locked !== "always",
  );

  async function download(template: boolean) {
    setBusy(true);
    setError("");
    const params = new URLSearchParams(template ? undefined : query);
    params.set("format", format);
    try {
      await downloadFile(`${path}/${template ? "template" : "export"}?${params}`);
      if (!template) close();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function stage() {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await tenantRequest<Preview>(realm, `${path}/preview-import`, {
        method: "POST",
        rawBody: file,
        headers: { "X-File-Format": file.name.toLowerCase().endsWith(".csv") ? "csv" : "xlsx" },
      });
      setPreview(r.data);
      setSelected(undefined);
      setResult({});
      setShown(batch);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function change(line: number, field: string, value: SheetCells[string]) {
    setPreview(
      (prior) =>
        prior && {
          ...prior,
          rows: prior.rows.map((row) => {
            if (row.line !== line) return row;
            const issues = { ...row.issues };
            delete issues[field];
            return { ...row, issues, cells: { ...row.cells, [field]: value } };
          }),
        },
    );
  }

  async function apply() {
    if (!preview || busy) return;
    setBusy(true);
    setError("");
    try {
      const ready = preview.rows.filter(
        (row) => !result[row.line]?.done && !Object.keys(row.issues).length,
      );
      if (append) {
        append(ready);
        close();
        return;
      }
      for (const row of ready) {
        try {
          await tenantRequest(realm, `${path}/import-row`, {
            method: "POST",
            body: { digest: preview.digest, line: row.line, cells: row.cells },
          });
          setResult((old) => ({ ...old, [row.line]: { done: true } }));
        } catch (e) {
          const message = errorText(e);
          setResult((old) => ({ ...old, [row.line]: { error: message } }));
          if (
            e &&
            typeof e === "object" &&
            "code" in e &&
            [
              "REAUTH_REQUIRED",
              "SESSION_EXPIRED",
              "SESSION_REVOKED",
              "PASSWORD_CHANGE_REQUIRED",
              "FORBIDDEN",
              "NETWORK_ERROR",
              "DEPENDENCY_UNAVAILABLE",
              "OUTCOME_UNKNOWN",
              "OPERATION_IN_PROGRESS",
            ].includes(String(e.code))
          )
            break;
        }
      }
    } catch (error) {
      setError(errorText(error));
    } finally {
      if (!append) refresh();
      setBusy(false);
    }
  }
  const remaining = preview?.rows.length
    ? preview.rows.filter((row) => !result[row.line]?.done && !Object.keys(row.issues).length)
        .length
    : 0;
  const done = Object.values(result).filter((status) => status.done).length;
  const needsReview = preview?.rows.filter((row) => Object.keys(row.issues).length).length ?? 0;
  return (
    <Modal
      open
      title={`${mode === "import" ? "Nhập" : "Xuất"} ${label}`}
      locked={busy}
      onClose={close}
    >
      <Stack space="content">
        {error && <Feedback tone="error">{error}</Feedback>}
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
              <Button variant="primary" disabled={busy} onClick={() => void download(false)}>
                Tải file
              </Button>
            ) : (
              <>
                {layout?.importHint && <p>{layout.importHint}</p>}
                <Button disabled={busy} onClick={() => void download(true)}>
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
                <Button variant="primary" disabled={busy || !file} onClick={() => void stage()}>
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
                {preview.rows.length} dòng · Đã lưu {done}
                {needsReview ? ` · Cần kiểm tra ${needsReview}` : ""}
              </span>
              <Button variant="primary" disabled={busy || !remaining} onClick={() => void apply()}>
                {busy ? "Đang nhập…" : `Nhập ${remaining} dòng`}
              </Button>
              <Button disabled={busy} onClick={() => setPreview(null)}>
                Chọn file khác
              </Button>
            </div>
            {preview.rows.slice(0, shown).map((row) => {
              const status = result[row.line];
              return (
                <Card spacing="compact" key={row.line}>
                  <div className="profile-workbook-mobile-heading">
                    <strong>
                      Dòng {row.line}
                      {status?.done ? " · Đã lưu" : ""}
                    </strong>
                    <Button
                      disabled={busy || status?.done}
                      onClick={() => setSelected(selected === row.line ? undefined : row.line)}
                    >
                      {selected === row.line ? "Xong" : "Sửa"}
                    </Button>
                  </div>
                  {status?.error && <Feedback tone="error">{status.error}</Feedback>}
                  {selected === row.line ? (
                    <Stack space="compact">
                      {columns.map((column) => (
                        <Stack key={column.id} space="compact">
                          <strong>{column.label}</strong>
                          {row.issues[column.id] && (
                            <Feedback tone="error">{row.issues[column.id]}</Feedback>
                          )}
                          <WorkbookField
                            column={column}
                            value={row.cells[column.id]}
                            find={find}
                            disabled={busy}
                            candidates={row.choices[column.id]}
                            onChange={(value) => change(row.line, column.id, value)}
                          />
                        </Stack>
                      ))}
                    </Stack>
                  ) : (
                    <dl className="profile-workbook-mobile-data">
                      {columns
                        .filter((column) => row.cells[column.id] != null || row.issues[column.id])
                        .map((column) => (
                          <div key={column.id} className="profile-workbook-mobile-field">
                            <dt>{column.label}</dt>
                            <dd>
                              {row.issues[column.id] ?? (
                                <WorkbookValue column={column} value={row.cells[column.id]} />
                              )}
                            </dd>
                          </div>
                        ))}
                    </dl>
                  )}
                </Card>
              );
            })}
            {preview.rows.length > shown && (
              <Button onClick={() => setShown((n) => n + batch)}>Xem thêm</Button>
            )}
          </>
        )}
      </Stack>
    </Modal>
  );
}
