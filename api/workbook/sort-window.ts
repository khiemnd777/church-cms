import { requireCondition } from "../errors";
import {
  maxWorkbookWindow,
  workbookWindowContentType,
  workbookWindowHeader,
} from "./window-contract";

interface Page {
  items: { id: string }[];
  nextCursor: string | null;
  principalKey?: string;
}

export async function workbookList<PageType extends Page>(
  req: Request,
  headers: Headers,
  read: (count?: number) => Promise<PageType>,
  json: (page: PageType) => Response,
) {
  const header = req.headers.get(workbookWindowHeader);
  if (!header) return json(await read());

  const values = header.split(",");
  requireCondition(
    values.length === 5 && values.every((value) => /^\d{1,4}$/.test(value)),
    400,
    "INVALID_REQUEST",
  );
  const [count = 0, first = 0, last = 0, travel = 0, pinned = 0] = values.map(Number);
  requireCondition(
    count > 0 &&
      count <= maxWorkbookWindow &&
      first < last &&
      last <= count &&
      travel <= 2 &&
      pinned <= 3,
    400,
    "INVALID_REQUEST",
  );

  // Complete the authorized read before exposing a snapshot that could be retried.
  const { items, ...page } = await read(count);
  const end = Math.min(last, items.length);
  const start = Math.min(first, Math.max(0, end - (last - first)));
  const kept = Math.min(pinned, start);
  const size = Math.min(100, Math.max(50, last - first));
  const batch = (from: number, to: number) => ({ start: from, items: items.slice(from, to) });
  const priority = [batch(0, kept), batch(start, end)].filter(({ items }) => items.length);
  function* batches() {
    yield {
      type: "priority",
      length: items.length,
      batches: priority,
      ...(page.principalKey ? { access: { principalKey: page.principalKey } } : {}),
    };
    let before = start;
    let after = end;
    while (before > kept || after < items.length) {
      if (travel !== 1 && after < items.length) {
        yield { type: "rows", ...batch(after, after + size) };
        after += size;
      }
      if (before > kept) {
        const from = Math.max(kept, before - size);
        yield { type: "rows", ...batch(from, before) };
        before = from;
      }
      if (travel === 1 && after < items.length) {
        yield { type: "rows", ...batch(after, after + size) };
        after += size;
      }
    }
    yield { type: "complete", page };
  }
  const frames = batches();
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const frame = frames.next();
      if (frame.done || req.signal.aborted) controller.close();
      else controller.enqueue(encoder.encode(`${JSON.stringify(frame.value)}\n`));
    },
    cancel() {
      frames.return(undefined);
    },
  });
  headers.set("Content-Type", `${workbookWindowContentType}; charset=utf-8`);
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Accel-Buffering", "no");
  return new Response(body, { headers });
}
