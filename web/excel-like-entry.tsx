import { type FormEvent, useEffect, useRef, useState } from "react";
import { ApiError } from "./api";
import { type ChurchPage, churches } from "./tenancy-api";
import {
  ActionFeedbackMessage,
  Button,
  Card,
  EmptyState,
  Feedback,
  Field,
  Loading,
  PaginationControl,
  Stack,
  TextInput,
  Toolbar,
  useActionFeedbackHeader,
} from "./ui/components";
import "./excel-like-entry.css";

// Gói 1 uses the local review build. The default build switches at the approved cutover.
export const excelLikeReview = import.meta.env.MODE === "excel-like-review";

export function ExcelLikeBar({
  title,
  disabled,
  onChoose,
  onManage,
  onLogout,
  separate = false,
  error,
}: {
  title: string;
  disabled: boolean;
  onChoose?: () => void;
  onManage?: () => void;
  onLogout: () => void;
  separate?: boolean;
  error?: string;
}) {
  const feedbackHeader = useActionFeedbackHeader();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [separate, title]);
  return (
    <div className="excel-like-bar" ref={separate ? feedbackHeader : undefined}>
      {separate ? (
        <div className="ui-page-heading">
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
        </div>
      ) : (
        <strong>{title}</strong>
      )}
      <Toolbar>
        {onChoose && (
          <Button disabled={disabled} onClick={onChoose}>
            Đổi Hội Thánh
          </Button>
        )}
        {onManage && (
          <Button disabled={disabled} onClick={onManage}>
            Quản trị Hội Thánh
          </Button>
        )}
        <Button disabled={disabled} onClick={onLogout}>
          Đăng xuất
        </Button>
      </Toolbar>
      <ActionFeedbackMessage tone="error" message={error ?? ""} />
    </div>
  );
}

export function OwnerChurchEntry({
  automatic,
  busy,
  onOpen,
  onManage,
  onLogout,
  onAuthError,
  logoutError,
}: {
  automatic: boolean;
  busy: boolean;
  onOpen: (id: string, automatic: boolean) => void;
  onManage: (automatic: boolean) => void;
  onLogout: () => void;
  onAuthError: (error: unknown) => void;
  logoutError?: string;
}) {
  const [page, setPage] = useState<ChurchPage | null>(null);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const request = useRef<AbortController>(null);
  const resolveOnEntry = useRef(automatic);
  const handlers = useRef({ onOpen, onManage, onAuthError });
  useEffect(() => {
    handlers.current = { onOpen, onManage, onAuthError };
  }, [onOpen, onManage, onAuthError]);

  function report(error: unknown) {
    if (
      error instanceof ApiError &&
      ["SESSION_EXPIRED", "SESSION_REVOKED", "REAUTH_REQUIRED"].includes(error.code)
    ) {
      handlers.current.onAuthError(error);
      return;
    }
    setError(error instanceof Error ? error.message : "Không tải được danh sách Hội Thánh.");
  }

  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    const resolve = resolveOnEntry.current && !query;
    setLoading(true);
    setLoadingMore(false);
    setError("");
    setPage(null);
    void (async () => {
      try {
        // The existing API returns a bounded page with stable order and nextCursor.
        const { data } = await churches(query, "active", undefined, controller.signal);
        if (controller.signal.aborted) return;
        resolveOnEntry.current = false;
        if (resolve && !data.nextCursor) {
          if (!data.items.length) {
            handlers.current.onManage(true);
            return;
          }
          const only = data.items.length === 1 ? data.items[0] : undefined;
          if (only) {
            handlers.current.onOpen(only.id, true);
            return;
          }
        }
        setPage(data);
      } catch (error) {
        if (!controller.signal.aborted) report(error);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => request.current?.abort();
  }, [query, retry]);

  async function more() {
    if (!page?.nextCursor || loadingMore || loading) return;
    const controller = new AbortController();
    request.current = controller;
    setLoadingMore(true);
    setError("");
    try {
      const { data } = await churches(query, "active", page.nextCursor, controller.signal);
      if (!controller.signal.aborted) setPage({ ...data, items: [...page.items, ...data.items] });
    } catch (error) {
      if (!controller.signal.aborted) report(error);
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  }

  function search(event: FormEvent) {
    event.preventDefault();
    resolveOnEntry.current = false;
    setQuery(input.trim());
    setRetry((old) => old + 1);
  }

  return (
    <main className="excel-like-entry">
      <ExcelLikeBar
        title="Chọn Hội Thánh"
        disabled={busy}
        onManage={() => onManage(false)}
        onLogout={onLogout}
        error={logoutError}
        separate
      />
      <Stack className="excel-like-entry-body">
        <form className="excel-like-search" onSubmit={search}>
          <Toolbar>
            <Field label="Tìm Hội Thánh">
              <TextInput
                value={input}
                onChange={(event) => setInput([...event.target.value].slice(0, 100).join(""))}
              />
            </Field>
            <Button type="submit" disabled={busy || loading}>
              Tìm
            </Button>
          </Toolbar>
        </form>
        {loading && <Loading>Đang tải Hội Thánh…</Loading>}
        {error && <Feedback tone="error">{error}</Feedback>}
        {error && !page && <Button onClick={() => setRetry((old) => old + 1)}>Tải lại</Button>}
        {page && !page.items.length && (
          <EmptyState
            message={
              query
                ? "Không tìm thấy Hội Thánh đang hoạt động."
                : "Chưa có Hội Thánh đang hoạt động."
            }
          />
        )}
        {page?.items.map((church) => (
          <Card key={church.id} className="excel-like-church-card" spacing="compact">
            <Toolbar>
              <Stack space="compact">
                <strong>{church.name}</strong>
                <p className="muted">{church.province}</p>
              </Stack>
              <Button
                variant="primary"
                disabled={busy}
                aria-label={`Mở ${church.name}`}
                onClick={() => onOpen(church.id, false)}
              >
                Mở
              </Button>
            </Toolbar>
          </Card>
        ))}
        {page?.nextCursor && <PaginationControl loading={loadingMore} onMore={() => void more()} />}
      </Stack>
    </main>
  );
}
