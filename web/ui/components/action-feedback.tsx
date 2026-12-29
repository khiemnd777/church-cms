import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Icon } from "../icons";

type Tone = "success" | "error" | "warning" | "info";
type Publish = (tone: Tone, message: string, operation?: string) => void;
type RegisterDialog = (dialog: HTMLDialogElement) => () => void;
type Notice = {
  id: number;
  tone: Tone;
  message: string;
  operation?: string;
  origin: HTMLElement | null;
};
type Notices = { current: Notice | null; waiting: Notice[] };

const FeedbackContext = createContext<{
  publish: Publish;
  clear: () => void;
  setHeader: (header: HTMLElement | null) => void;
  registerDialog: RegisterDialog;
}>({ publish: () => {}, clear: () => {}, setHeader: () => {}, registerDialog: () => () => {} });
const OverlayContext = createContext<{
  dialog: HTMLDialogElement | null;
  header: HTMLElement | null;
  notice: Notice | null;
  dismiss: (notice: Notice) => void;
} | null>(null);
const persists = (tone: Tone) => tone === "error" || tone === "warning";

export function useActionFeedback() {
  return useContext(FeedbackContext).publish;
}

export function useClearActionFeedback() {
  return useContext(FeedbackContext).clear;
}

export function useActionFeedbackDialog() {
  return useContext(FeedbackContext).registerDialog;
}

export function useActionFeedbackHeader() {
  return useContext(FeedbackContext).setHeader;
}

export function ActionFeedbackMessage({ tone, message }: { tone: Tone; message: string }) {
  const publish = useActionFeedback();
  useEffect(() => {
    if (message) publish(tone, message);
  }, [publish, tone, message]);
  return null;
}

function addNotice(state: Notices, notice: Notice): Notices {
  const { current, waiting } = state;
  if (
    notice.operation &&
    [current, ...waiting].some(
      (shown) =>
        shown &&
        shown.operation === notice.operation &&
        shown.tone === notice.tone &&
        shown.message === notice.message,
    )
  ) {
    return state;
  }
  if (!current || !persists(current.tone)) return { current: notice, waiting };
  return {
    current,
    waiting: persists(notice.tone)
      ? [...waiting, notice]
      : [...waiting.filter((entry) => persists(entry.tone)), notice],
  };
}

function nextNotice(waiting: Notice[]): Notices {
  const error = waiting.findIndex((notice) => notice.tone === "error");
  const index = error === -1 ? 0 : error;
  return { current: waiting[index] ?? null, waiting: waiting.filter((_, i) => i !== index) };
}

function FeedbackOverlay({
  header,
  notice,
  dismiss,
}: {
  header: HTMLElement | null;
  notice: Notice | null;
  dismiss: (notice: Notice) => void;
}) {
  const node = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const visible = !!notice;
  useLayoutEffect(() => {
    const popup = node.current;
    if (!visible || !header || !popup) return;
    const property = "--ui-action-feedback-header-bottom";
    const update = () => {
      const bottom = `${Math.max(0, header.getBoundingClientRect().bottom)}px`;
      if (popup.style.getPropertyValue(property) !== bottom)
        popup.style.setProperty(property, bottom);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update);
      popup.style.removeProperty(property);
    };
  }, [header, visible]);
  useLayoutEffect(() => {
    const popup = node.current;
    if (!popup?.showPopover) return;
    if (visible) popup.showPopover();
    return () => {
      if (popup.matches(":popover-open")) popup.hidePopover();
    };
  }, [visible]);

  useEffect(() => {
    if (!notice || persists(notice.tone) || hovered || focused) return;
    const timer = setTimeout(() => dismiss(notice), 5000);
    return () => clearTimeout(timer);
  }, [notice, dismiss, hovered, focused]);

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {notice?.tone !== "error" && notice?.message}
      </div>
      <div className="sr-only" aria-live="assertive" aria-atomic="true">
        {notice?.tone === "error" && notice.message}
      </div>
      <div
        ref={node}
        popover="manual"
        hidden={!visible}
        className={`ui-action-feedback ui-feedback ui-feedback-${notice?.tone ?? "info"}`}
        data-action-feedback={notice?.tone}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
      >
        {notice?.tone === "success" ? (
          <Icon name="check" />
        ) : notice && persists(notice.tone) ? (
          <span className="ui-action-feedback-mark" aria-hidden="true">
            !
          </span>
        ) : null}
        <strong>{notice?.message}</strong>
        <button
          type="button"
          className="btn ui-action-feedback-close"
          aria-label="Đóng thông báo"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onClick={() => {
            if (!notice) return;
            if (node.current?.contains(document.activeElement)) {
              notice.origin?.focus({ preventScroll: true });
            }
            setFocused(false);
            setHovered(false);
            dismiss(notice);
          }}
        >
          <Icon name="close" />
        </button>
      </div>
    </>
  );
}

export function DialogActionFeedback({
  dialogRef,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
}) {
  const overlay = useContext(OverlayContext);
  if (!overlay?.dialog || overlay.dialog !== dialogRef.current) return null;
  return (
    <FeedbackOverlay header={overlay.header} notice={overlay.notice} dismiss={overlay.dismiss} />
  );
}

export function ActionFeedbackProvider({ children }: { children: ReactNode }) {
  const sequence = useRef(0);
  const [notices, setNotices] = useState<Notices>({ current: null, waiting: [] });
  const [dialogs, setDialogs] = useState<HTMLDialogElement[]>([]);
  const [header, setHeader] = useState<HTMLElement | null>(null);
  const publish = useCallback<Publish>((tone, message, operation) => {
    if (!message) return;
    const notice: Notice = {
      id: ++sequence.current,
      tone,
      message,
      operation,
      origin: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    };
    setNotices((state) => addNotice(state, notice));
  }, []);
  const dismiss = useCallback((notice: Notice) => {
    setNotices((state) => (state.current?.id === notice.id ? nextNotice(state.waiting) : state));
  }, []);
  const register = useCallback<RegisterDialog>((dialog) => {
    setDialogs((current) => [...current, dialog]);
    return () => setDialogs((current) => current.filter((registered) => registered !== dialog));
  }, []);
  const clear = useCallback(() => setNotices({ current: null, waiting: [] }), []);
  const feedback = useMemo(
    () => ({ publish, clear, setHeader, registerDialog: register }),
    [publish, clear, register],
  );
  const dialog = dialogs.at(-1) ?? null;
  const overlay = useMemo(
    () => ({ dialog, header, notice: notices.current, dismiss }),
    [dialog, header, notices.current, dismiss],
  );
  return (
    <FeedbackContext value={feedback}>
      <OverlayContext value={overlay}>
        {children}
        {!dialog &&
          typeof document !== "undefined" &&
          createPortal(
            <FeedbackOverlay header={header} notice={overlay.notice} dismiss={dismiss} />,
            document.body,
          )}
      </OverlayContext>
    </FeedbackContext>
  );
}
