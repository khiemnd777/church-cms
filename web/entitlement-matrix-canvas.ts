import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { truncateCellText } from "./ui/components/workbook-text";

type Bounds = { left: number; top: number; width: number; height: number };

function bounds(rect: DOMRect, origin: { left: number; top: number }): Bounds {
  return {
    left: rect.left - origin.left,
    top: rect.top - origin.top,
    width: rect.width,
    height: rect.height,
  };
}

function roundedRect(context: CanvasRenderingContext2D, box: Bounds, radius: number) {
  const { left, top, width, height } = box;
  const right = left + width;
  const bottom = top + height;
  const corner = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(left + corner, top);
  context.arcTo(right, top, right, bottom, corner);
  context.arcTo(right, bottom, left, bottom, corner);
  context.arcTo(left, bottom, left, top, corner);
  context.arcTo(left, top, right, top, corner);
  context.closePath();
}

function textLines(
  context: CanvasRenderingContext2D,
  value: string,
  width: number,
  maxLines: number,
) {
  if (maxLines < 2)
    return [truncateCellText(value, width, (text) => context.measureText(text).width)];

  const lines: string[] = [];
  let current = "";

  for (const word of value.split(/\s+/u)) {
    const candidate = current ? `${current} ${word}` : word;
    if (context.measureText(candidate).width <= width) {
      current = candidate;
      continue;
    }

    if (lines.length === maxLines - 1) {
      current = candidate;
      break;
    }

    if (current) lines.push(current);
    current = word;
  }

  if (current) lines.push(current);
  return lines.map((line) =>
    truncateCellText(line, width, (text) => context.measureText(text).width),
  );
}

function drawCellText(context: CanvasRenderingContext2D, cell: HTMLTableCellElement, box: Bounds) {
  const cellStyle = getComputedStyle(cell);
  const ink =
    cell.firstElementChild instanceof HTMLSpanElement
      ? getComputedStyle(cell.firstElementChild)
      : cellStyle;
  const leftPadding = Number.parseFloat(cellStyle.paddingLeft);
  const rightPadding = Number.parseFloat(cellStyle.paddingRight);
  const availableWidth = box.width - leftPadding - rightPadding;
  if (availableWidth <= 0) return;

  context.font = `${ink.fontStyle} ${ink.fontWeight} ${ink.fontSize} ${ink.fontFamily}`;
  if ("letterSpacing" in context)
    context.letterSpacing = ink.letterSpacing === "normal" ? "0px" : ink.letterSpacing;
  context.fillStyle = ink.color;
  context.textBaseline = "middle";

  const alignedCenter = cellStyle.textAlign === "center";
  context.textAlign = alignedCenter ? "center" : "left";
  const textLeft = alignedCenter ? box.left + box.width / 2 : box.left + leftPadding;
  const lineHeight = Number.parseFloat(cellStyle.lineHeight);
  const verticalPadding =
    Number.parseFloat(cellStyle.paddingTop) + Number.parseFloat(cellStyle.paddingBottom);
  const maxLines =
    cellStyle.whiteSpace === "nowrap"
      ? 1
      : Math.max(1, Math.round((box.height - verticalPadding) / lineHeight));
  const label = (cell.textContent ?? "").trim();
  const value = ink.textTransform === "uppercase" ? label.toLocaleUpperCase("vi") : label;
  const lines = textLines(context, value, availableWidth, maxLines);
  const firstLineY = box.top + box.height / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, index) => {
    context.fillText(line, textLeft, firstLineY + index * lineHeight);
  });
}

function drawCheckbox(
  context: CanvasRenderingContext2D,
  checkbox: HTMLInputElement,
  origin: { left: number; top: number },
  colors: { accent: string; accentInk: string; surface: string; controlBorder: string },
) {
  context.save();
  if (checkbox.disabled) context.globalAlpha = 0.55;

  const label = checkbox.closest("label");
  if (label) {
    const button = bounds(label.getBoundingClientRect(), origin);
    const style = getComputedStyle(label);
    roundedRect(context, button, Number.parseFloat(style.borderTopLeftRadius));
    context.fillStyle = style.backgroundColor;
    context.fill();
    context.lineWidth = 1;
    context.strokeStyle = style.borderTopColor;
    context.stroke();
  }

  const control = bounds(checkbox.getBoundingClientRect(), origin);
  roundedRect(context, control, 2);
  context.fillStyle = checkbox.checked ? colors.accent : colors.surface;
  context.fill();
  context.lineWidth = 1;
  context.strokeStyle = checkbox.checked ? colors.accent : colors.controlBorder;
  context.stroke();

  if (checkbox.checked) {
    context.beginPath();
    context.moveTo(control.left + control.width * 0.21, control.top + control.height * 0.51);
    context.lineTo(control.left + control.width * 0.42, control.top + control.height * 0.71);
    context.lineTo(control.left + control.width * 0.78, control.top + control.height * 0.29);
    context.strokeStyle = colors.accentInk;
    context.lineWidth = 1.5;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.stroke();
  }

  if (checkbox.matches(":focus-visible")) {
    roundedRect(
      context,
      {
        left: control.left - 3,
        top: control.top - 3,
        width: control.width + 6,
        height: control.height + 6,
      },
      4,
    );
    context.strokeStyle = colors.accent;
    context.lineWidth = 2;
    context.stroke();
  }
  context.restore();
}

function paintMatrix(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  scroller: HTMLElement,
  table: HTMLTableElement,
) {
  const width = scroller.clientWidth;
  const height = scroller.clientHeight;
  const header = table.tHead?.rows[0];
  const firstHeader = header?.cells[0];
  const body = table.tBodies[0];
  if (!width || !height || !header || !firstHeader || !body) return false;

  const scale = devicePixelRatio || 1;
  const bufferWidth = Math.round(width * scale);
  const bufferHeight = Math.round(height * scale);
  if (canvas.width !== bufferWidth || canvas.height !== bufferHeight) {
    canvas.width = bufferWidth;
    canvas.height = bufferHeight;
  }
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  context.setTransform(scale, 0, 0, scale, 0, 0);

  const scrollerBox = scroller.getBoundingClientRect();
  const origin = {
    left: scrollerBox.left + scroller.clientLeft,
    top: scrollerBox.top + scroller.clientTop,
  };
  const headerBottom = firstHeader.getBoundingClientRect().bottom - origin.top;
  const theme = getComputedStyle(table);
  const token = (name: string) => theme.getPropertyValue(name).trim();
  const colors = {
    surface: token("--surface"),
    header: token("--surface-2"),
    line: token("--line"),
    accent: token("--primary"),
    accentInk: token("--primary-ink"),
    controlBorder: token("--muted"),
  };

  context.fillStyle = colors.surface;
  context.fillRect(0, 0, width, height);

  context.save();
  context.beginPath();
  context.rect(0, headerBottom, width, Math.max(0, height - headerBottom));
  context.clip();

  for (const row of body.rows) {
    const rowBox = bounds(row.getBoundingClientRect(), origin);
    const bottom = rowBox.top + rowBox.height;
    if (rowBox.top >= height) break;
    if (bottom <= headerBottom) continue;

    context.fillStyle = colors.line;
    context.fillRect(0, rowBox.top, width, 1 / scale);
    for (const cell of row.cells) {
      const cellBox = bounds(cell.getBoundingClientRect(), origin);
      if (cellBox.left >= width || cellBox.left + cellBox.width <= 0) continue;

      const checkbox = cell.querySelector<HTMLInputElement>('input[type="checkbox"]');
      if (checkbox) drawCheckbox(context, checkbox, origin, colors);
      else drawCellText(context, cell, cellBox);
    }
  }
  context.restore();

  context.save();
  context.beginPath();
  context.rect(0, 0, width, Math.min(height, headerBottom));
  context.clip();
  context.fillStyle = colors.header;
  context.fillRect(0, 0, width, headerBottom);
  for (const cell of header.cells) {
    const cellBox = bounds(cell.getBoundingClientRect(), origin);
    if (cellBox.left < width && cellBox.left + cellBox.width > 0)
      drawCellText(context, cell, cellBox);
  }
  context.fillStyle = colors.line;
  context.fillRect(0, headerBottom - 1 / scale, width, 1 / scale);
  context.restore();

  return true;
}

export function useMatrixCanvas(requested: boolean, table: RefObject<HTMLTableElement | null>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const repaint = useRef<(() => void) | null>(null);
  const [hasFrame, setHasFrame] = useState(false);

  useLayoutEffect(() => {
    const node = canvas.current;
    const grid = table.current;
    const scroller = grid?.parentElement;
    if (!requested || !node || !grid || !scroller) {
      setHasFrame(false);
      return;
    }

    const contrast = matchMedia("(forced-colors: active)");
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    let context = node.getContext("2d");
    let frame = 0;

    const schedule = () => {
      if (frame) return;
      if (contrast.matches || !context) {
        setHasFrame(false);
        return;
      }

      frame = requestAnimationFrame(() => {
        frame = 0;
        setHasFrame(!contrast.matches && !!context && paintMatrix(node, context, scroller, grid));
      });
    };

    function contextLost(event: Event) {
      event.preventDefault();
      context = null;
      setHasFrame(false);
    }

    function contextRestored() {
      context = node?.getContext("2d") ?? null;
      schedule();
    }

    repaint.current = schedule;
    const resize = new ResizeObserver(schedule);
    resize.observe(scroller);
    resize.observe(grid);
    const theme = new MutationObserver(schedule);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    scroller.addEventListener("scroll", schedule, { passive: true });
    scroller.addEventListener("focusin", schedule);
    scroller.addEventListener("focusout", schedule);
    scroller.addEventListener("change", schedule);
    window.addEventListener("resize", schedule);
    document.fonts.addEventListener("loadingdone", schedule);
    contrast.addEventListener("change", schedule);
    scheme.addEventListener("change", schedule);
    node.addEventListener("contextlost", contextLost);
    node.addEventListener("contextrestored", contextRestored);
    schedule();

    return () => {
      repaint.current = null;
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      theme.disconnect();
      scroller.removeEventListener("scroll", schedule);
      scroller.removeEventListener("focusin", schedule);
      scroller.removeEventListener("focusout", schedule);
      scroller.removeEventListener("change", schedule);
      window.removeEventListener("resize", schedule);
      document.fonts.removeEventListener("loadingdone", schedule);
      contrast.removeEventListener("change", schedule);
      scheme.removeEventListener("change", schedule);
      node.removeEventListener("contextlost", contextLost);
      node.removeEventListener("contextrestored", contextRestored);
    };
  }, [requested, table]);

  useLayoutEffect(() => {
    repaint.current?.();
  });

  return { canvas, painted: requested && hasFrame };
}
