import type { WorkbookWindowArea } from "../api/workbook/window-contract";

export function workbookRowLayout(
  rows: readonly ({ id: string } | undefined)[],
  estimate: number,
  heights: ReadonlyMap<string, number>,
) {
  const offsets = [0];
  let total = 0;
  for (const row of rows) {
    total += (row && heights.get(row.id)) || estimate;
    offsets.push(total);
  }
  function offset(index: number) {
    return offsets[Math.max(0, Math.min(rows.length, index))] ?? 0;
  }
  function indexAt(pixel: number) {
    let first = 0;
    let last = rows.length;
    while (first < last) {
      const middle = Math.floor((first + last) / 2);
      if (offset(middle + 1) <= pixel) first = middle + 1;
      else last = middle;
    }
    return first;
  }
  return { offset, indexAt, estimate, count: rows.length };
}

export type WorkbookRowLayout = ReturnType<typeof workbookRowLayout>;

export function workbookBufferedArea(
  layout: WorkbookRowLayout,
  top: number,
  bottom: number,
  travel: WorkbookWindowArea["travel"],
  speed: number,
  pinned: number,
): WorkbookWindowArea | undefined {
  if (!layout.count || bottom <= top) return;
  const first = Math.min(layout.count - 1, layout.indexAt(top));
  const last = Math.min(layout.count, layout.indexAt(bottom) + 1);
  const visible = Math.max(1, last - first);
  const ahead = 1 + Math.min(2, speed / Math.max(layout.estimate / 16, 1));
  return {
    first: Math.max(0, first - Math.ceil(visible * (travel === 1 ? ahead : 0.5))),
    last: Math.min(layout.count, last + Math.ceil(visible * (travel === 2 ? ahead : 0.5))),
    travel,
    pinned,
    rowHeight: layout.estimate,
  };
}

/** Include pinned and focused rows without walking or creating nodes for gaps. */
export function* workbookSlots(
  count: number,
  first: number,
  last: number,
  pinned: number,
  keep: readonly number[],
): Generator<{ index: number } | { first: number; last: number }> {
  const indexes = new Set(keep.filter((index) => index >= 0 && index < count));
  for (let index = 0; index < Math.min(count, pinned); index++) indexes.add(index);
  for (let index = Math.max(0, first); index < Math.min(count, last); index++) indexes.add(index);
  let next = 0;
  for (const index of [...indexes].sort((a, b) => a - b)) {
    if (index > next) yield { first: next, last: index };
    yield { index };
    next = index + 1;
  }
  if (next < count) yield { first: next, last: count };
}
