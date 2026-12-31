import { afterEach, expect, spyOn, test } from "bun:test";
import { workbookList } from "../api/workbook/sort-window";
import { readWorkbookSort } from "../web/workbook-sort";

const area = { first: 460, last: 486, pinned: 2, travel: 2, rowHeight: 49 } as const;
const items = Array.from({ length: 500 }, (_, index) => ({
  id: String(index),
  name: `Hồ sơ ${index}`,
}));
type FixturePage = { items: typeof items; nextCursor: string | null; principalKey: string };
const nextCursor = "fixture-next-page";
const frames = new Map<number, ReturnType<typeof setTimeout>>();
const original = {
  request: globalThis.requestAnimationFrame,
  cancel: globalThis.cancelAnimationFrame,
};
let mock: ReturnType<typeof spyOn<typeof globalThis, "fetch">> | undefined;

function useFrames() {
  let id = 0;
  globalThis.requestAnimationFrame = (callback) => {
    const frame = ++id;
    frames.set(
      frame,
      setTimeout(() => {
        frames.delete(frame);
        callback(performance.now());
      }, 0),
    );
    return frame;
  };
  globalThis.cancelAnimationFrame = (frame) => {
    clearTimeout(frames.get(frame));
    frames.delete(frame);
  };
}

afterEach(() => {
  mock?.mockRestore();
  for (const timer of frames.values()) clearTimeout(timer);
  frames.clear();
  Object.assign(globalThis, {
    requestAnimationFrame: original.request,
    cancelAnimationFrame: original.cancel,
  });
});

function serve(window: (req: Request) => Promise<Response>) {
  const fetchFixture = (url: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) =>
    window(new Request(new URL(String(url), "http://localhost"), init));
  mock = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(fetchFixture, { preconnect: globalThis.fetch.preconnect }),
  );
}

test("one read publishes the requested region first and commits all 500 rows in server order", async () => {
  useFrames();
  let reads = 0;
  serve((req) =>
    workbookList(
      req,
      new Headers(),
      async (count) => {
        reads++;
        expect(count).toBe(500);
        return { items, nextCursor, principalKey: "owner:fixture" };
      },
      Response.json,
    ),
  );
  const previews: ((typeof items)[number] | undefined)[][] = [];
  const result = await readWorkbookSort<FixturePage>(
    "owner",
    "workbook/families?sort=name",
    500,
    area,
    (preview) => previews.push(preview.rows),
    {},
    ({ principalKey }) => expect(principalKey).toBe("owner:fixture"),
  );
  expect(previews[0]?.[0]).toEqual(items[0]);
  expect(previews[0]?.[460]).toEqual(items[460]);
  expect(previews[0]?.[485]).toEqual(items[485]);
  expect(previews[0]?.[459]).toBeUndefined();
  expect(previews[0]?.[486]).toBeUndefined();
  expect(result).toEqual({ items, nextCursor, principalKey: "owner:fixture" });
  expect(reads).toBe(1);
});

test("an interrupted sort cannot publish late data or a continuation cursor", async () => {
  useFrames();
  const controller = new AbortController();
  serve((req) =>
    workbookList(req, new Headers(), async () => ({ items, nextCursor }), Response.json),
  );
  let shown = 0;
  const result = readWorkbookSort(
    "owner",
    "workbook/families",
    500,
    area,
    () => {
      shown++;
      controller.abort();
    },
    { signal: controller.signal },
  );
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(shown).toBe(1);
});

test("missing or duplicated rows prevent completion", async () => {
  const response = (id?: string) =>
    new Response(
      `${[
        { type: "priority", length: 2, batches: [{ start: 0, items: [{ id: "a" }] }] },
        ...(id ? [{ type: "rows", start: 1, items: [{ id }] }] : []),
        { type: "complete", page: { nextCursor: "invalid-cursor" } },
      ]
        .map((frame) => JSON.stringify(frame))
        .join("\n")}\n`,
      { headers: { "content-type": "application/x-ndjson" } },
    );
  serve(async (req) => response(new URL(req.url).searchParams.has("duplicate") ? "a" : undefined));
  for (const query of ["", "?duplicate"]) {
    await expect(
      readWorkbookSort("owner", `workbook/families${query}`, 2, undefined, () => {}, {}),
    ).rejects.toMatchObject({ code: "WORKBOOK_WINDOW_INCOMPLETE" });
  }
});
