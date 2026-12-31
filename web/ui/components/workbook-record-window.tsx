import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { WorkbookWindowArea } from "../../../api/workbook/window-contract";
import { workbookBufferedArea, workbookRowLayout, workbookSlots } from "../../workbook-row-layout";
import {
  registerWorkbookViewport,
  type WorkbookScroll,
  workbookRecordScroller,
  workbookScroll,
  workbookScrollTop,
  workbookWindowedRowCount,
} from "../../workbook-viewport";

export function WorkbookRecordWindow<Row extends { id: string }>({
  rows,
  pending,
  rowHeight,
  keep,
  className = "ui-stack ui-stack-content",
  render,
  onViewportChange,
}: {
  rows: (Row | undefined)[];
  pending?: boolean;
  rowHeight?: number;
  keep?: string | null;
  className?: string;
  render: (row: Row | undefined) => ReactNode;
  onViewportChange?: (area: WorkbookWindowArea) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ first: 0, last: 12 });
  const [sizes, setSizes] = useState({ estimate: 320, gap: 0, heights: new Map<string, number>() });
  const [focus, setFocus] = useState<number>();
  const windowed = rows.length > workbookWindowedRowCount;
  const layout = useMemo(
    () => workbookRowLayout(rows, rowHeight || sizes.estimate, sizes.heights),
    [rows, rowHeight, sizes],
  );
  const previous = useRef(layout);
  const motion = useRef<WorkbookScroll>({ top: 0, at: 0, travel: 0, speed: 0 });
  const readers = useRef({ measure, onViewportChange });
  useLayoutEffect(() => {
    readers.current = { measure, onViewportChange };
  });

  function bounds() {
    const node = root.current;
    if (!node) return;
    const owner = workbookRecordScroller(node);
    const listTop = node.getBoundingClientRect().top + node.clientTop;
    const box = owner instanceof HTMLElement ? owner.getBoundingClientRect() : null;
    return {
      owner,
      top: Math.max(0, Math.max(0, box?.top ?? 0) - listTop),
      bottom: Math.min(window.innerHeight, box?.bottom ?? window.innerHeight) - listTop,
    };
  }
  function measure() {
    const viewport = bounds();
    if (!viewport) return;
    const { travel, at, speed } = motion.current;
    return workbookBufferedArea(
      layout,
      viewport.top,
      viewport.bottom,
      travel,
      performance.now() - at < 250 ? speed : 0,
      0,
    );
  }

  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    const owner = workbookRecordScroller(node);
    const unregister = registerWorkbookViewport(node, () => readers.current.measure());
    motion.current = { top: workbookScrollTop(owner), at: performance.now(), travel: 0, speed: 0 };
    let frame = 0;
    function update() {
      frame = 0;
      const area = readers.current.measure();
      if (!area) return;
      setRange((old) => (old.first === area.first && old.last === area.last ? old : area));
      readers.current.onViewportChange?.(area);
    }
    function scroll() {
      motion.current = workbookScroll(motion.current, workbookScrollTop(owner), performance.now());
      if (windowed && !frame) frame = requestAnimationFrame(update);
    }
    if (windowed) update();
    owner.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("resize", scroll);
    return () => {
      unregister();
      owner.removeEventListener("scroll", scroll);
      window.removeEventListener("resize", scroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [windowed, rows.length]);

  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = layout;
    if (!windowed || old === layout) return;
    const viewport = bounds();
    if (!viewport) return;
    const index = old.indexAt(viewport.top);
    const delta = layout.offset(index) - old.offset(index);
    if (index && index < rows.length && Math.abs(delta) > 1) viewport.owner.scrollBy(0, delta);
    const area = measure();
    if (area) {
      setRange((current) =>
        current.first === area.first && current.last === area.last ? current : area,
      );
      onViewportChange?.(area);
    }
  }, [layout, windowed, rows.length, onViewportChange]);

  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    function measureCards(entries: ResizeObserverEntry[]) {
      if (!node) return;
      const gap = Number.parseFloat(getComputedStyle(node).rowGap) || 0;
      const changes = new Map<string, number>();
      for (const { target, borderBoxSize } of entries) {
        const id = (target as HTMLElement).dataset.workbookRecordId;
        const height = borderBoxSize[0]?.blockSize ?? target.getBoundingClientRect().height;
        if (id && height > 0) changes.set(id, height + gap);
      }
      if (!changes.size) return;
      setSizes((old) => {
        if (old.gap === gap && [...changes].every(([id, height]) => old.heights.get(id) === height))
          return old;
        const heights = new Map(old.heights);
        for (const [id, height] of changes) heights.set(id, height);
        const sampled = [...changes.values()].sort((a, b) => a - b);
        const estimate = old.heights.size
          ? old.estimate
          : (sampled[Math.floor(sampled.length / 2)] ?? old.estimate);
        return { gap, heights, estimate };
      });
    }
    const observer = new ResizeObserver(measureCards);
    for (const element of node.querySelectorAll("[data-workbook-record-id]"))
      observer.observe(element);
    return () => observer.disconnect();
  }, [range, rows, focus, keep]);

  const keepIndex = keep ? rows.findIndex((row) => row?.id === keep) : -1;
  return (
    <div
      ref={root}
      className={className}
      data-workbook-record-list
      data-workbook-record-count={rows.length}
      aria-busy={pending || undefined}
      style={windowed ? { overflowAnchor: "none" } : undefined}
      onFocusCapture={(event) => {
        const card = (event.target as HTMLElement).closest<HTMLElement>(
          "[data-workbook-record-index]",
        );
        setFocus(card ? Number(card.dataset.workbookRecordIndex) : undefined);
      }}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocus(undefined);
      }}
    >
      {Array.from(
        workbookSlots(
          rows.length,
          windowed ? range.first : 0,
          windowed ? range.last : rows.length,
          0,
          [keepIndex, focus ?? -1],
        ),
        (slot) => {
          const index = "index" in slot ? slot.index : slot.first;
          const row = "index" in slot ? rows[index] : undefined;
          if ("index" in slot && (row || !pending)) {
            return (
              <div
                key={row?.id ?? "new"}
                data-workbook-record-id={row?.id}
                data-workbook-record-index={index}
                data-workbook-record-slot
              >
                {render(row)}
              </div>
            );
          }
          const end = "last" in slot ? slot.last : index + 1;
          return (
            <div
              key={`space-${index}`}
              aria-hidden="true"
              data-workbook-placeholder={"index" in slot ? "loading" : "offscreen"}
              style={{
                blockSize: Math.max(0, layout.offset(end) - layout.offset(index) - sizes.gap),
              }}
            />
          );
        },
      )}
    </div>
  );
}
