import { useEffect, useState } from "react";
import { type AccountUnit, unitLabels } from "../api/workbook/account-columns";
import type { CredentialInfo } from "./accounts-api";
import { ownerRequest } from "./api";
import {
  Button,
  Choice,
  DialogActions,
  Feedback,
  Field,
  KeyValueList,
  PaginationControl,
  Stack,
  TextInput,
} from "./ui/components";

export function AccountUnitPicker({
  path,
  ids,
  initial = [],
  onChange,
  disabled,
}: {
  path: string;
  ids: string[];
  initial?: AccountUnit[];
  onChange: (ids: string[]) => void;
  disabled: boolean;
}) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState<{ items: AccountUnit[]; nextCursor: string | null }>({
    items: [],
    nextCursor: null,
  });
  const [known, setKnown] = useState(initial);
  const [error, setError] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!q.trim()) return;
    const abort = new AbortController();
    setLoading(true);
    setError("");
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q, limit: "12", ...(cursor ? { cursor } : {}) });
      void ownerRequest<typeof page>(`${path}/options?${params}`, { signal: abort.signal })
        .then(({ data }) => {
          if (!abort.signal.aborted)
            setPage((old) => ({
              ...data,
              items: cursor ? [...old.items, ...data.items] : data.items,
            }));
        })
        .catch((e: unknown) => {
          if (!abort.signal.aborted)
            setError(e instanceof Error ? e.message : "Không tải được danh sách.");
        })
        .finally(() => {
          if (!abort.signal.aborted) setLoading(false);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [path, q, cursor]);

  return (
    <Stack space="compact">
      {ids.map((id) => {
        const unit = known.find((u) => u.id === id);
        const name = unit?.label ?? "Ban/Khu vực đã chọn";
        return (
          <div className="profile-choice" key={id}>
            <span>
              {name}
              {unit?.status === "inactive" ? " (Ngừng dùng)" : ""}
            </span>
            <Button
              disabled={disabled}
              aria-label={`Bỏ chọn ${name}`}
              onClick={() => onChange(ids.filter((x) => x !== id))}
            >
              ×
            </Button>
          </div>
        );
      })}
      <TextInput
        aria-label="Tìm ban hoặc khu vực"
        placeholder="Tìm ban hoặc khu vực…"
        value={q}
        maxLength={100}
        disabled={disabled}
        onChange={(e) => {
          setCursor(null);
          setPage({ items: [], nextCursor: null });
          setLoading(false);
          setError("");
          setQ(e.target.value);
        }}
      />
      {error && <Feedback tone="error">{error}</Feedback>}
      {page.items
        .filter((item) => !ids.includes(item.id))
        .map((item) => (
          <Choice
            key={item.id}
            label={`${item.label} · ${unitLabels[item.kind]}`}
            checked={false}
            disabled={disabled || ids.length >= 50}
            onChange={() => {
              setKnown((old) => [...old.filter((u) => u.id !== item.id), item]);
              onChange([...ids, item.id]);
            }}
          />
        ))}
      {page.nextCursor && (
        <PaginationControl
          loading={loading || disabled}
          onMore={() => setCursor(page.nextCursor)}
        />
      )}
    </Stack>
  );
}

export function AccountCredential({
  email,
  credential,
  close,
}: {
  email: string;
  credential: CredentialInfo;
  close: () => void;
}) {
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const login = `${location.origin}${credential.loginPath}`;
  const expires = new Date(credential.expiresAt).toLocaleString("vi-VN");
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        `${login}\nEmail: ${email}\nMật khẩu tạm: ${credential.password}\nHết hạn: ${expires}`,
      );
      setFailed(false);
      setMessage("Đã sao chép thông tin đăng nhập.");
    } catch {
      setFailed(true);
      setMessage("Không sao chép được. Chọn và sao chép thông tin đang hiển thị.");
    }
  }
  return (
    <Stack space="content">
      <KeyValueList
        items={[
          { label: "URL đăng nhập", value: login },
          { label: "Email", value: email },
          { label: "Hết hạn", value: expires },
        ]}
      />
      <Field label="Mật khẩu tạm" hint="Thông tin chỉ hiển thị ở bước này.">
        <TextInput readOnly autoComplete="off" value={credential.password} />
      </Field>
      {message && <Feedback tone={failed ? "error" : "success"}>{message}</Feedback>}
      <DialogActions>
        <Button onClick={() => void copy()}>Sao chép thông tin đăng nhập</Button>
        <Button onClick={close}>Xong</Button>
      </DialogActions>
    </Stack>
  );
}
