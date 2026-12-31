import { AppError, requireCondition } from "./errors";
export const defaultRequestBodyLimit = 16 * 1024;

function checkContentLength(req: Request, max: number, code: string) {
  requireCondition(Number(req.headers.get("content-length") ?? 0) <= max, 413, code);
}

async function readBytes(body: ReadableStream<Uint8Array>, max: number, limitCode: string) {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      requireCondition(size <= max, 413, limitCode);
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  return Buffer.concat(chunks, size);
}

export async function limitRequestBody(req: Request, max: number): Promise<Request> {
  checkContentLength(req, max, "INVALID_REQUEST");
  if (!req.body || req.headers.has("content-length")) return req;

  // Chunked bodies have no declared length. Bound the read before dispatching the request.
  const body = await readBytes(req.body, max, "INVALID_REQUEST");
  return new Request(req.url, {
    method: req.method,
    headers: req.headers,
    signal: req.signal,
    body: body.length ? body : undefined,
  });
}

export async function readJson(req: Request, maxBytes = defaultRequestBodyLimit): Promise<unknown> {
  checkContentLength(req, maxBytes, "INVALID_REQUEST");
  requireCondition(
    req.headers.get("content-type")?.split(";")[0] === "application/json",
    415,
    "INVALID_REQUEST",
  );
  const bytes = req.body && (await readBytes(req.body, maxBytes, "INVALID_REQUEST"));
  try {
    return JSON.parse(bytes?.toString("utf8") ?? "");
  } catch {
    throw new AppError(400, "INVALID_REQUEST");
  }
}

// File endpoint only. Keep the ordinary JSON limit at 16KiB.
export async function readFileBody(req: Request, max: number): Promise<Uint8Array> {
  checkContentLength(req, max, "FILE_LIMIT");
  requireCondition(req.body, 422, "FILE_INVALID");
  const bytes = await readBytes(req.body, max, "FILE_LIMIT");
  requireCondition(bytes.length > 0, 422, "FILE_INVALID");
  return bytes;
}
