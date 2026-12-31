import { expect, test } from "bun:test";
import { workbookBufferedArea, workbookRowLayout, workbookSlots } from "../web/workbook-row-layout";

test("virtual rows cover all 2,000 positions with a bounded set of rendered rows", () => {
  const slots = [...workbookSlots(2000, 970, 992, 3, [3, 1550, 980])];
  expect(slots.filter((slot) => "index" in slot)).toHaveLength(27);
  expect(slots.filter((slot) => "first" in slot)).toHaveLength(3);
  const covered = slots.flatMap((slot) =>
    "index" in slot
      ? [slot.index]
      : Array.from({ length: slot.last - slot.first }, (_, i) => slot.first + i),
  );
  expect(covered).toEqual(Array.from({ length: 2000 }, (_, i) => i));
});

test("variable sizes and a partial sort preserve logical positions and a bounded reading area", () => {
  const layout = workbookRowLayout(
    [{ id: "first" }, undefined, { id: "last" }],
    50,
    new Map([
      ["first", 70],
      ["last", 85],
    ]),
  );
  expect([layout.offset(1), layout.offset(2), layout.offset(3)]).toEqual([70, 120, 205]);
  expect([layout.indexAt(69), layout.indexAt(70), layout.indexAt(120)]).toEqual([0, 1, 2]);
  expect(workbookBufferedArea(layout, 74, 116, 2, 100, 1)).toEqual({
    first: 0,
    last: 3,
    travel: 2,
    pinned: 1,
    rowHeight: 50,
  });
});
