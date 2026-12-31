import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { truncateCellText } from "./workbook-text";

const forcedColors = "(forced-colors: active)";

type ColumnInk = { font: string; padding: number; spacing: string };

export function useWorkbookCanvas(table: RefObject<HTMLTableElement | null>) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const repaint = useRef<(() => void) | null>(null);
  const [enabled, setEnabled] = useState(false);

  useLayoutEffect(() => {
    const node = canvas.current;
    const scroller = table.current?.parentElement;
    if (!node || !scroller) return;
    const contrast = matchMedia(forcedColors);
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    let ctx = node.getContext("2d");
    let frame = 0;
    let ink = new Map<string, ColumnInk>();
    let color = "";
    const fitted = new Map<string, string>();

    function draw() {
      frame = 0;
      const grid = table.current;
      const head = grid?.tHead?.rows[0];
      const body = grid?.tBodies[0];
      if (!node || !scroller || !ctx || !head || !body || contrast.matches) return;
      const width = scroller.clientWidth;
      const height = scroller.clientHeight;
      const dpr = devicePixelRatio || 1;
      const physicalWidth = Math.round(width * dpr);
      const physicalHeight = Math.round(height * dpr);
      if (node.width !== physicalWidth || node.height !== physicalHeight) {
        node.width = physicalWidth;
        node.height = physicalHeight;
        node.style.width = `${width}px`;
        node.style.height = `${height}px`;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (!color) color = getComputedStyle(grid).getPropertyValue("--fg").trim();
      ctx.fillStyle = color;
      ctx.textBaseline = "middle";
      const box = node.getBoundingClientRect();
      const columns = Array.from(head.cells, (cell) => cell.getBoundingClientRect());
      const pinned = Number(grid.dataset.workbookPinnedColumns);
      const pinnedRows = Number(grid.dataset.workbookPinnedRows);
      const pinnedRight = (columns[pinned - 1]?.right ?? box.left) - box.left;
      const headBottom = (columns[0]?.bottom ?? box.top) - box.top;
      const pinnedBottom =
        (body
          .querySelector(`[data-workbook-index="${pinnedRows - 1}"]`)
          ?.firstElementChild?.getBoundingClientRect().bottom ?? headBottom + box.top) - box.top;
      for (const row of body.rows) {
        if (!row.hasAttribute("data-workbook-index")) continue;
        const rowIndex = Number(row.dataset.workbookIndex);
        const rect = row.cells[0]?.getBoundingClientRect();
        if (!rect) continue;
        const top = rect.top - box.top;
        const bottom = rect.bottom - box.top;
        const clipTop = Math.max(top, rowIndex < pinnedRows ? headBottom : pinnedBottom);
        if (clipTop >= height || bottom <= clipTop) continue;
        for (let index = 1; index < columns.length; index++) {
          const rect = columns[index];
          const cell = row.cells[index];
          const text = cell?.dataset.workbookText;
          const column = cell?.dataset.column;
          if (!rect || !cell || !column || !text) continue;
          const left = rect.left - box.left;
          const right = rect.right - box.left;
          const clipLeft = Math.max(left, index < pinned ? 0 : pinnedRight);
          if (clipLeft >= width || right <= clipLeft) continue;
          let style = ink.get(column);
          if (!style) {
            const css = getComputedStyle(cell);
            style = {
              font: `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`,
              padding: Number.parseFloat(css.paddingInlineStart) || 0,
              spacing: css.letterSpacing === "normal" ? "0px" : css.letterSpacing,
            };
            ink.set(column, style);
          }
          ctx.font = style.font;
          if ("letterSpacing" in ctx) ctx.letterSpacing = style.spacing;
          const space = Math.max(0, Math.floor(rect.width - style.padding * 2));
          const key = JSON.stringify([style.font, style.spacing, space, text]);
          let visible = fitted.get(key);
          if (visible === undefined) {
            const context = ctx;
            visible = truncateCellText(text, space, (line) => context.measureText(line).width);
            if (fitted.size >= 2048) fitted.clear();
            fitted.set(key, visible);
          }
          if (visible !== text) {
            if (cell.title !== text && !cell.hasAttribute("data-cell-error")) cell.title = text;
          } else if (cell.title && !cell.hasAttribute("data-cell-error"))
            cell.removeAttribute("title");
          const clipped = clipLeft > left || clipTop > top;
          if (clipped) {
            ctx.save();
            ctx.beginPath();
            ctx.rect(clipLeft, clipTop, right - clipLeft, bottom - clipTop);
            ctx.clip();
          }
          ctx.fillText(visible, left + style.padding, (top + bottom) / 2 + 0.5);
          if (clipped) ctx.restore();
        }
      }
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function refresh() {
      ink = new Map();
      color = "";
      fitted.clear();
      schedule();
    }
    function updateAvailability() {
      if (!ctx && !contrast.matches) ctx = node?.getContext("2d") ?? null;
      setEnabled(Boolean(ctx && !contrast.matches));
      refresh();
    }
    function loseContext() {
      ctx = null;
      setEnabled(false);
    }
    repaint.current = schedule;
    const resize = new ResizeObserver(refresh);
    resize.observe(scroller);
    const theme = new MutationObserver(refresh);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    scroller.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", refresh);
    document.fonts.addEventListener("loadingdone", refresh);
    contrast.addEventListener("change", updateAvailability);
    scheme.addEventListener("change", refresh);
    node.addEventListener("contextlost", loseContext);
    node.addEventListener("contextrestored", updateAvailability);
    updateAvailability();
    return () => {
      repaint.current = null;
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      theme.disconnect();
      scroller.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", refresh);
      document.fonts.removeEventListener("loadingdone", refresh);
      contrast.removeEventListener("change", updateAvailability);
      scheme.removeEventListener("change", refresh);
      node.removeEventListener("contextlost", loseContext);
      node.removeEventListener("contextrestored", updateAvailability);
    };
  }, [table]);

  useLayoutEffect(() => {
    repaint.current?.();
  });
  return { canvas, enabled };
}
