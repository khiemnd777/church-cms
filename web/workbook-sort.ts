import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  maxWorkbookWindow,
  type WorkbookWindowArea,
  workbookWindowContentType,
  workbookWindowHeader,
} from "../api/workbook/window-contract";
import { ApiError, type RequestOptions, requestWorkbookStream } from "./api";
import { authErrorCodes } from "./tenant-mutation";
import { useWorkbookMobile } from "./workbook-viewport";

export interface WorkbookOrder<Column extends string = string> {
  sort: Column;
  direction: "asc" | "desc";
}

interface Row {
  id: string;
}

interface Page {
  items: Row[];
  nextCursor: string | null;
  principalKey?: string;
}

type Preview<P extends Page> = {
  rows: (P["items"][number] | undefined)[];
  rowHeight: number;
  area: WorkbookWindowArea;
};

const invalidWindow = () =>
  new ApiError("WORKBOOK_WINDOW_INCOMPLETE", "Chưa nhận đủ kết quả sắp xếp. Hãy thử lại.");

export const workbookSortAccessLost = (error: unknown) =>
  error instanceof ApiError &&
  [...authErrorCodes, "FORBIDDEN", "NOT_FOUND", "CHURCH_SUSPENDED"].includes(error.code);

export function workbookSortQuery(query: string, order: WorkbookOrder) {
  const params = new URLSearchParams(query);
  params.set("sort", order.sort);
  params.set("direction", order.direction);
  return params;
}

export function workbookSortOrder<Column extends string>(
  current: WorkbookOrder<Column>,
  sort: Column,
): WorkbookOrder<Column> {
  return { sort, direction: sort === current.sort && current.direction === "asc" ? "desc" : "asc" };
}

const nextPaint = () =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, 40);
    requestAnimationFrame(() => {
      clearTimeout(timer);
      setTimeout(done, 0);
    });
  });

export async function readWorkbookSort<P extends Page>(
  realm: "owner" | "church",
  path: string,
  count: number,
  area: WorkbookWindowArea | undefined,
  report: (preview: Preview<P>) => void,
  options: RequestOptions,
  accept?: (page: { principalKey?: string }) => void,
): Promise<P> {
  if (!count || count > maxWorkbookWindow) throw invalidWindow();
  const first = Math.min(area?.first ?? 0, count - 1);
  const last = Math.min(count, Math.max(first + 1, area?.last ?? 25));
  const response = await requestWorkbookStream(realm, path, {
    ...options,
    headers: {
      ...options.headers,
      [workbookWindowHeader]: `${count},${first},${last},${area?.travel ?? 0},${area?.pinned ?? 0}`,
    },
  });
  if (
    !response.body ||
    !response.headers.get("content-type")?.startsWith(workbookWindowContentType)
  )
    throw invalidWindow();

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  type Item = P["items"][number];
  type Batch = { start: number; items: Item[] };
  type Frame =
    | { type: "priority"; length: number; batches: Batch[]; access?: { principalKey?: string } }
    | ({ type: "rows" } & Batch)
    | { type: "complete"; page: Omit<P, "items"> };
  let rows: (Item | undefined)[] | undefined;
  let page: Omit<P, "items"> | undefined;
  let buffer = "";
  let pendingFrame: number | undefined;
  const ids = new Set<string>();
  const add = ({ start, items }: Batch) => {
    if (
      !rows ||
      !Number.isInteger(start) ||
      start < 0 ||
      !Array.isArray(items) ||
      start + items.length > rows.length
    )
      throw invalidWindow();
    for (const [index, row] of items.entries()) {
      if (!row || typeof row.id !== "string" || ids.has(row.id) || rows[start + index])
        throw invalidWindow();
      rows[start + index] = row;
      ids.add(row.id);
    }
  };
  const show = async () => {
    if (!rows || !area || options.signal?.aborted) return;
    report({ rows: [...rows], rowHeight: area.rowHeight, area });
    await nextPaint();
  };
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (options.signal?.aborted) throw options.signal.reason;
      buffer += value;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      let changed = false;
      for (const line of lines) {
        if (page) throw invalidWindow();
        const frame = JSON.parse(line) as Frame;
        if (frame.type === "priority") {
          if (
            rows ||
            !Number.isInteger(frame.length) ||
            frame.length < 0 ||
            frame.length > count ||
            !Array.isArray(frame.batches)
          )
            throw invalidWindow();
          if (accept && !frame.access) throw invalidWindow();
          if (frame.access) accept?.(frame.access);
          rows = Array.from({ length: frame.length });
          frame.batches.forEach(add);
          if (ids.size && area) await show();
        } else if (frame.type === "rows") {
          add(frame);
          changed = true;
        } else if (
          frame.type === "complete" &&
          frame.page &&
          (frame.page.nextCursor === null || typeof frame.page.nextCursor === "string")
        ) {
          page = frame.page;
          accept?.(page);
        } else throw invalidWindow();
      }
      if (changed && !page && area && pendingFrame === undefined) {
        pendingFrame = requestAnimationFrame(() => {
          pendingFrame = undefined;
          if (rows && !options.signal?.aborted)
            report({ rows: [...rows], rowHeight: area.rowHeight, area });
        });
      }
    }
    if (options.signal?.aborted) throw options.signal.reason;
    if (
      buffer ||
      !page ||
      !rows ||
      ids.size !== rows.length ||
      (page.nextCursor && rows.length !== count)
    )
      throw invalidWindow();
    return { ...page, items: rows } as P;
  } finally {
    if (pendingFrame !== undefined) cancelAnimationFrame(pendingFrame);
    await reader.cancel().catch(() => undefined);
  }
}

export function useWorkbookSort<P extends Page, Column extends string = string>(scope: string) {
  const mobile = useWorkbookMobile();
  const view = useMemo(() => ({ scope, mobile }), [scope, mobile]);
  const active = useRef<AbortController | null>(null);
  const applied = useRef<WorkbookOrder<Column> | null>(null);
  const requested = useRef<WorkbookOrder<Column> | null>(null);
  const rendered = useRef<{ view: typeof view; height: number } | null>(null);
  const staging = useRef<{
    latest: Preview<P>;
    shown?: Preview<P>;
    area: WorkbookWindowArea;
    order: WorkbookOrder<Column>;
  } | null>(null);
  const [state, setState] = useState<{
    view: typeof view;
    order: WorkbookOrder<Column>;
    preview?: Preview<P>;
  } | null>(null);
  useLayoutEffect(() => {
    return () => {
      active.current?.abort();
      active.current = null;
      applied.current = null;
      requested.current = null;
      staging.current = null;
    };
  }, [view]);
  const current = state?.view === view ? state : null;

  const showViewport = useCallback(
    (area: WorkbookWindowArea) => {
      const stage = staging.current;
      if (!stage) return;
      stage.area = area;
      const { rows } = stage.latest;
      const earlier = stage.shown?.rows;
      let visibleChanged = !earlier || rows.length !== earlier.length;
      for (let i = area.first; !visibleChanged && i < area.last; i++)
        visibleChanged = rows[i] !== earlier?.[i];
      for (let i = 0; !visibleChanged && i < area.pinned; i++)
        visibleChanged = rows[i] !== earlier?.[i];
      if (!visibleChanged) return;
      stage.shown = stage.latest;
      setState({ view, order: stage.order, preview: stage.latest });
    },
    [view],
  );

  function start(
    order: WorkbookOrder<Column>,
    read: (signal: AbortSignal, report: (preview: Preview<P>) => void) => Promise<P>,
    commit: (page: P, order: WorkbookOrder<Column>) => void,
    fail: (error: unknown) => void,
  ) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    requested.current = order;
    staging.current = null;
    setState((old) => (old?.view === view && old.preview ? old : { view, order }));
    const valid = () => !controller.signal.aborted && active.current === controller;
    let height: number | undefined;
    void read(controller.signal, (preview) => {
      if (!valid()) return;
      height = preview.rowHeight;
      const stage = staging.current;
      if (stage) stage.latest = preview;
      else staging.current = { latest: preview, area: preview.area, order };
      showViewport(stage?.area ?? preview.area);
    })
      .then((page) => {
        if (!valid()) return;
        applied.current = order;
        staging.current = null;
        if (height) rendered.current = { view, height };
        commit(page, order);
        setState(null);
      })
      .catch((error: unknown) => {
        if (!valid()) return;
        controller.abort();
        active.current = null;
        requested.current = null;
        staging.current = null;
        fail(error);
        setState(null);
      })
      .finally(() => {
        if (valid()) {
          active.current = null;
          requested.current = null;
        }
      });
  }

  function consume(order: WorkbookOrder<Column>) {
    const value = applied.current;
    applied.current = null;
    return value?.sort === order.sort && value.direction === order.direction;
  }

  return {
    start,
    consume,
    showViewport,
    next: (order: WorkbookOrder<Column>, column: Column) =>
      workbookSortOrder(requested.current ?? order, column),
    pending: !!current,
    preview: current?.preview,
    order: current?.preview ? current.order : undefined,
    rowHeight:
      current?.preview?.rowHeight ??
      (rendered.current?.view === view ? rendered.current.height : undefined),
  };
}
