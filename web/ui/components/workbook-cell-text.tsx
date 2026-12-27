import {
  type ChangeEvent,
  type KeyboardEvent,
  type TextareaHTMLAttributes,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { TextArea } from "./index";
import { truncateCellText, workbookTextLine } from "./workbook-text";
import "./workbook-grid.css";

let context: CanvasRenderingContext2D | null | undefined;

export function WorkbookCellText({ value }: { value: string }) {
  const target = useRef<HTMLSpanElement>(null);
  const content = workbookTextLine(value);
  const [display, setDisplay] = useState<{ content: string; visible: string }>();

  useLayoutEffect(() => {
    const element = target.current;
    if (!element) return;
    context ??= document.createElement("canvas").getContext("2d");
    const canvas = context;
    if (!canvas) return;

    let mounted = true;
    function update() {
      if (!mounted || !element || !canvas) return;
      const width = element.getBoundingClientRect().width;
      if (!width) return;
      const style = getComputedStyle(element);
      canvas.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      if ("letterSpacing" in canvas)
        canvas.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
      const visible = truncateCellText(content, width, (text) => canvas.measureText(text).width);
      setDisplay((old) =>
        old?.content === content && old.visible === visible ? old : { content, visible },
      );
    }
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    document.fonts.addEventListener("loadingdone", update);
    return () => {
      mounted = false;
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", update);
    };
  }, [content]);

  const visible = display?.content === content ? display.visible : content;
  const clipped = visible !== content;
  return (
    <span
      className="workbook-cell-text"
      ref={target}
      title={clipped ? value : undefined}
      data-truncated={clipped || undefined}
    >
      <span aria-hidden={clipped || undefined}>{visible}</span>
      {clipped && <span className="sr-only">{value}</span>}
    </span>
  );
}

type EditorProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string;
  onChange: (value: string) => void;
  singleLine?: boolean;
};

/** The textarea wraps visually. Single-line fields retain their original input semantics. */
export function WorkbookTextEditor({
  value,
  onChange,
  onKeyDown,
  singleLine,
  className,
  rows = 1,
  ...props
}: EditorProps) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const container = root.current;
    const input = container?.querySelector("textarea");
    if (!container || !input) return;
    let previousWidth = -1;
    const measure = () => {
      const width = container.getBoundingClientRect().width;
      if (!width || width === previousWidth) return;
      previousWidth = width;
      const style = getComputedStyle(input);
      const border =
        Number.parseFloat(style.borderBlockStartWidth) +
        Number.parseFloat(style.borderBlockEndWidth);
      input.style.blockSize = "auto";
      input.style.blockSize = `${input.scrollHeight + border}px`;
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    const fontLoaded = () => {
      previousWidth = -1;
      measure();
    };
    document.fonts.addEventListener("loadingdone", fontLoaded);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fontLoaded);
    };
  }, [value, rows]);

  function change(event: ChangeEvent<HTMLTextAreaElement>) {
    const text = event.currentTarget.value;
    onChange(singleLine ? text.replace(/[\r\n]/gu, "") : text);
  }
  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (singleLine && event.key === "Enter" && !event.nativeEvent.isComposing)
      event.preventDefault();
    onKeyDown?.(event);
  }

  return (
    <div className="workbook-text-editor" ref={root}>
      <TextArea
        {...props}
        rows={rows}
        wrap="soft"
        data-workbook-multiline={!singleLine || undefined}
        value={value}
        className={className}
        onChange={change}
        onKeyDown={keyDown}
      />
    </div>
  );
}
