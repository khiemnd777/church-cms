import {
  type ButtonHTMLAttributes,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
} from "react";
import { isWorkbookMobile } from "../../workbook-viewport";
import { Button, Icon, type IconName, Tooltip } from "./index";

export function WorkbookRimAction({
  icon,
  label,
  tooltip = label,
  boundary,
  ...action
}: {
  icon: IconName;
  label: string;
  tooltip?: string;
  boundary?: RefObject<HTMLElement | null>;
} & Pick<ButtonHTMLAttributes<HTMLButtonElement>, "disabled" | "onClick">) {
  return (
    <Tooltip label={tooltip} boundary={boundary}>
      <Button
        {...action}
        variant="link"
        className="workbook-rim-action"
        aria-label={label}
        data-error-indicator={icon === "cellAlert" || undefined}
      >
        <Icon name={icon} />
      </Button>
    </Tooltip>
  );
}

export type WorkbookInlineEdit = {
  rowId: string;
  columnId: string;
  label: string;
  content: ReactNode;
  locked: boolean;
  error?: string;
  onRevert?: () => void;
  onCancel: () => void;
} & (
  | { saveMode: "explicit"; onSave?: never }
  | { saveMode?: undefined; onSave: (error?: string) => undefined | false }
);

function focusCellControl(content: HTMLElement | null) {
  const fields =
    "input:not(:disabled):not([hidden]), select:not(:disabled), textarea:not(:disabled)";
  const field =
    content?.querySelector<HTMLElement>(`:is(${fields})[data-workbook-editor]`) ??
    content?.querySelector<HTMLElement>(fields) ??
    content?.querySelector<HTMLElement>("button:not(:disabled)");
  field?.focus({ preventScroll: true });
}

export function WorkbookInlineEditor({
  anchor,
  edit,
}: {
  anchor: HTMLTableCellElement;
  edit: WorkbookInlineEdit;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const reposition = useRef<() => void>(null);
  const leaving = useRef(false);
  const requested = useRef(false);
  const pointerInside = useRef(false);
  const errorId = useId();
  const { locked, onSave } = edit;
  const explicit = edit.saveMode === "explicit";

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) return;

    const place = () => {
      const box = anchor.getBoundingClientRect();
      const margin = 12;
      const topMargin = 22;
      const roomWidth = Math.max(0, window.innerWidth - margin * 2);
      const roomHeight = Math.max(0, window.innerHeight - topMargin - margin);
      const width = Math.min(Math.max(box.width, 300), roomWidth);
      panel.style.inlineSize = `${width}px`;
      panel.style.maxBlockSize = `${roomHeight}px`;
      const height = panel.getBoundingClientRect().height;
      const edge = window.innerHeight - margin;
      const fitsBelow = box.top + height <= edge;
      const preferredTop = fitsBelow ? box.top : box.bottom - height;
      panel.style.top = `${Math.max(topMargin, Math.min(preferredTop, edge - height))}px`;
      panel.style.left = `${Math.max(margin, Math.min(box.left, window.innerWidth - margin - width))}px`;
    };
    reposition.current = place;
    place();
    focusCellControl(content.current);

    const observer = new ResizeObserver(place);
    observer.observe(anchor);
    observer.observe(panel);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      reposition.current = null;
      observer.disconnect();
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      const focused = document.activeElement;
      if (
        !leaving.current &&
        (focused === document.body || panel.contains(focused)) &&
        anchor.isConnected &&
        anchor.getClientRects().length
      )
        anchor.focus({ preventScroll: true });
    };
  }, [anchor]);

  useLayoutEffect(() => {
    reposition.current?.();
  });

  useLayoutEffect(() => {
    if (locked) return;
    requested.current = false;
    if (!leaving.current && document.activeElement === document.body)
      focusCellControl(content.current);
  }, [locked]);

  const saveOnExit = useCallback(() => {
    // A breakpoint can hide the desktop editor before React switches branches.
    if (explicit || locked || requested.current || isWorkbookMobile()) return;
    requested.current = true;
    leaving.current = true;
    const invalid = content.current?.querySelector<HTMLInputElement>("input:invalid");
    if (onSave?.(invalid ? "Giá trị nhập chưa hợp lệ." : undefined) === false) {
      requested.current = false;
      leaving.current = false;
    }
  }, [explicit, locked, onSave]);

  useLayoutEffect(() => {
    if (explicit) return;
    function pointerDown(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      pointerInside.current = !!ref.current?.contains(event.target);
    }
    function outsideClick(event: MouseEvent) {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) saveOnExit();
    }
    function pointerEnd() {
      pointerInside.current = false;
    }
    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("pointerup", pointerEnd, true);
    document.addEventListener("pointercancel", pointerEnd, true);
    document.addEventListener("click", outsideClick, true);
    return () => {
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("pointerup", pointerEnd, true);
      document.removeEventListener("pointercancel", pointerEnd, true);
      document.removeEventListener("click", outsideClick, true);
    };
  }, [explicit, saveOnExit]);

  function blur(event: FocusEvent<HTMLDivElement>) {
    if (explicit) return;
    if (
      event.currentTarget.contains(event.relatedTarget) ||
      (!event.relatedTarget && pointerInside.current)
    )
      return;
    saveOnExit();
  }

  function keyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      if (event.currentTarget.querySelector('[role="tooltip"]:not([hidden])')) return;
      event.preventDefault();
      event.stopPropagation();
      if (!edit.locked) edit.onCancel();
      return;
    }
    const input = event.target;
    if (event.key !== "Enter" || !(input instanceof HTMLTextAreaElement)) return;

    event.preventDefault();
    event.stopPropagation();
    if (edit.locked || event.repeat) return;
    if (!event.altKey) {
      anchor.focus({ preventScroll: true });
      return;
    }
    if (!input.hasAttribute("data-workbook-multiline")) return;
    const { selectionStart, selectionEnd } = input;
    if (
      input.maxLength >= 0 &&
      input.value.length - (selectionEnd - selectionStart) >= input.maxLength
    )
      return;
    input.setRangeText("\n", selectionStart, selectionEnd, "end");
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertLineBreak" }));
  }

  return (
    <div
      role="dialog"
      aria-label={`Sửa ô ${edit.label}`}
      aria-busy={edit.locked}
      aria-describedby={edit.error ? errorId : undefined}
      className="workbook-inline-editor"
      data-cell-error={!!edit.error || undefined}
      ref={ref}
      onBlur={blur}
      onKeyDown={keyboard}
    >
      <div className="workbook-inline-content" ref={content}>
        {edit.content}
      </div>
      {edit.error && (
        <span className="sr-only" id={errorId}>
          {edit.error}
        </span>
      )}
      {!explicit && (
        <div className="workbook-editor-rim">
          {edit.error && (
            <WorkbookRimAction
              icon="cellAlert"
              label={`Xem lỗi ô ${edit.label}`}
              tooltip={edit.error}
              boundary={ref}
            />
          )}
          <WorkbookRimAction
            icon={edit.onRevert ? "undo" : "close"}
            label={edit.onRevert ? "Hoàn tác" : "Hủy sửa ô"}
            boundary={ref}
            disabled={edit.locked}
            onClick={edit.onRevert ?? edit.onCancel}
          />
        </div>
      )}
    </div>
  );
}
