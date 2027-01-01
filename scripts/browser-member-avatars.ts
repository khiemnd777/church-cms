import { mkdir } from "node:fs/promises";
import { firefox, type Locator } from "@playwright/test";
import { ObjectId } from "mongodb";
import sharp from "sharp";
import type { Config } from "../api/config";
import { defaultRequestBodyLimit } from "../api/http";
import { Database, initialize } from "../api/infrastructure/database";
import { avatarUploadLimit } from "../api/members/avatar-contract";
import type { MemberAvatar } from "../api/members/avatar-image";
import type { Member } from "../api/members/models";
import { localTls } from "./local-tls";
import { SyntheticClient, syntheticChurch, syntheticOwner } from "./p2-fixtures";

if (process.platform !== "linux" || !process.env.CHURCH_BROWSER_CONTAINER)
  throw new Error("Use the isolated browser container");
const evidence = process.env.CHURCH_EVIDENCE_DIR ?? "output/member-avatar";
const run = crypto.randomUUID().replaceAll("-", "");
const tls = await localTls("/tmp/church-avatar-tls");
const ca = await Bun.file(tls.ca).text();
const conf: Config = {
  cert: tls.cert,
  key: tls.key,
  port: 3478,
  origin: "https://localhost:3478",
  mongoUrl: "mongodb://host.docker.internal:27119/?replicaSet=church-local&directConnection=true",
  redisUrl: "redis://host.docker.internal:6391",
  database: `church_cms_test_browser_avatar_${run}`,
  csrfKey: crypto.randomUUID() + crypto.randomUUID(),
};
const db = new Database(conf);
const restoredConf = { ...conf, database: `church_cms_test_avatar_restore_${run}` };
const target = new Database(restoredConf);
let targetConnected = false;
let server: ReturnType<typeof startServer> | undefined;
const checks: string[] = [];
const measurements: Record<string, unknown> = {};
const profile = "/tmp/church-avatar-firefox";
await mkdir(profile, { recursive: true });
await mkdir(evidence, { recursive: true });
for (const args of [
  ["-N", "--empty-password", "-d", `sql:${profile}`],
  ["-A", "-d", `sql:${profile}`, "-n", "Avatar local CA", "-t", "C,,", "-i", tls.ca],
]) {
  if (Bun.spawnSync(["certutil", ...args]).exitCode !== 0) throw new Error("Local Firefox CA");
}
const context = await firefox.launchPersistentContext(profile, {
  headless: true,
  viewport: { width: 1440, height: 900 },
});
const page = await context.newPage();
page.setDefaultTimeout(12_000);
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
const reads = new Set<string>();
let writes = 0;
page.on("request", (request) => {
  if (request.method() === "GET" && /\/avatar\?v=/.test(request.url())) reads.add(request.url());
  if (request.method() === "POST" && request.url().endsWith("/avatar")) writes++;
});
function verify(condition: unknown, label: string): asserts condition {
  if (!condition) throw new Error(label);
  checks.push(label);
  console.info(label);
}
function startServer(config: Config) {
  return Bun.spawn(["bun", "start"], {
    env: {
      ...process.env,
      APP_PORT: String(config.port),
      APP_ORIGIN: config.origin,
      MONGO_URL: config.mongoUrl,
      MONGO_DB: config.database,
      REDIS_URL: config.redisUrl,
      CSRF_KEY: config.csrfKey,
      TLS_CERT: config.cert,
      TLS_KEY: config.key,
    },
    stdout: "ignore",
    stderr: "inherit",
  });
}
function localFetch(request: Request | string, options?: RequestInit) {
  return fetch(request, { ...options, tls: { ca, rejectUnauthorized: true } });
}
async function waitForServer(child: ReturnType<typeof startServer>) {
  for (let attempt = 0; attempt < 50 && child.exitCode === null; attempt++) {
    const ready = await localFetch(`${conf.origin}/owner/login`).catch(() => null);
    if (ready?.ok) {
      await ready.body?.cancel();
      return;
    }
    await Bun.sleep(100);
  }
  throw new Error("bun start did not become ready");
}
async function stopServer() {
  if (!server) return;
  server.kill();
  await server.exited;
  server = undefined;
}
async function login(credentials: { email: string; password: string }, path: string) {
  await page.goto(`${conf.origin}/owner/login`);
  await page.getByLabel("Email", { exact: true }).fill(credentials.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(credentials.password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.getByRole("button", { name: "Thêm Hội Thánh", exact: true }).waitFor();
  await page.goto(`${conf.origin}/${path}`);
}
async function loadedImage(container: Locator) {
  const img = container.locator(".avatar-thumbnail img");
  await img.waitFor();
  await page.waitForFunction(
    (src) =>
      [...document.images].some(
        (element) => element.getAttribute("src") === src && element.naturalWidth === 192,
      ),
    await img.getAttribute("src"),
  );
  return img.getAttribute("src");
}
async function choose(dialog: Locator, buffer: Buffer, mimeType = "image/png") {
  await dialog.locator('input[type="file"]').setInputFiles({
    name: mimeType === "image/jpeg" ? "avatar.jpg" : "avatar.png",
    mimeType,
    buffer,
  });
}
async function image(format: "jpeg" | "png" = "png", background = "#135f9e") {
  return sharp({ create: { width: 360, height: 220, channels: 3, background } })
    .toFormat(format)
    .toBuffer();
}

async function framingImage(format: "jpeg" | "png") {
  const width = 361,
    height = 241;
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color =
        x >= 145 && x < 217 && y >= 82 && y < 157
          ? [32, 184, 105]
          : x < 180 && y < 120
            ? [220, 40, 55]
            : x >= 180 && y < 120
              ? [240, 175, 45]
              : x < 180
                ? [87, 81, 210]
                : [41, 155, 220];
      const offset = (y * width + x) * 3;
      pixels.set(color, offset);
    }
  }
  const pipeline = sharp(pixels, { raw: { width, height, channels: 3 } });
  return format === "jpeg"
    ? pipeline.withMetadata({ orientation: 6 }).jpeg({ quality: 95 }).toBuffer()
    : pipeline.png().toBuffer();
}

function atUploadLimit(encoded: Buffer, format: "jpeg" | "png") {
  const spare = avatarUploadLimit - encoded.length;
  if (format === "png") {
    // A valid private ancillary chunk preserves the dimensions and pixels of the image.
    const chunk = Buffer.alloc(spare);
    chunk.writeUInt32BE(spare - 12);
    chunk.write("ruSt", 4, "ascii");
    chunk.writeUInt32BE(Bun.hash.crc32(chunk.subarray(4, -4)), spare - 4);
    return Buffer.concat([encoded.subarray(0, -12), chunk, encoded.subarray(-12)]);
  }
  // JPEG comment segments preserve the EXIF orientation and pixel data.
  const comments = Buffer.alloc(spare);
  for (let offset = 0; offset < spare; ) {
    const remaining = spare - offset;
    const size = remaining <= 65_537 ? remaining : Math.min(65_537, remaining - 4);
    comments.writeUInt16BE(0xfffe, offset);
    comments.writeUInt16BE(size - 2, offset + 2);
    offset += size;
  }
  return Buffer.concat([encoded.subarray(0, 2), comments, encoded.subarray(2)]);
}

async function imageSamples(locator: Locator) {
  return locator.evaluate((element) => {
    const canvas =
      element instanceof HTMLCanvasElement ? element : document.createElement("canvas");
    if (element instanceof HTMLImageElement) {
      canvas.width = element.naturalWidth;
      canvas.height = element.naturalHeight;
      canvas.getContext("2d")?.drawImage(element, 0, 0);
    }
    const pixels = canvas.getContext("2d");
    if (!pixels || canvas.width !== 192 || canvas.height !== 192)
      throw new Error("Expected a 192 × 192 image");
    // Sample inside color patches so the check measures the crop, independently of resampling
    // and WebP chroma blending at the borders. Compare the entire visible alpha bounds as well.
    const landmarks = (
      [
        [96, 96],
        [12, 72],
        [72, 12],
        [60, 70],
        [130, 65],
        [60, 136],
        [130, 136],
      ] as const
    ).map(([x, y]) => [...pixels.getImageData(x, y, 1, 1).data]);
    const { data } = pixels.getImageData(0, 0, 192, 192);
    let left = 192,
      top = 192,
      right = -1,
      bottom = -1;
    for (let y = 0; y < 192; y++) {
      for (let x = 0; x < 192; x++) {
        if (data[(y * 192 + x) * 4 + 3] === 0) continue;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
    return { landmarks, bounds: [left, top, right, bottom] };
  });
}

type ImageSamples = Awaited<ReturnType<typeof imageSamples>>;

function verifyFraming(preview: ImageSamples, saved: ImageSamples, label: string) {
  const maxDelta = Math.max(
    ...saved.landmarks.flatMap((pixel, at) =>
      pixel.map((channel, channelIndex) =>
        Math.abs(channel - (preview.landmarks[at]?.[channelIndex] ?? Infinity)),
      ),
    ),
  );
  measurements[label] = {
    samplePoints: preview.landmarks.length,
    maxChannelDelta: maxDelta,
    visibleBounds: saved.bounds,
  };
  verify(
    maxDelta <= 14 &&
      JSON.stringify(saved.bounds) === JSON.stringify(preview.bounds) &&
      saved.landmarks.every((pixel, at) => pixel[3] === preview.landmarks[at]?.[3]),
    `Ảnh lưu khớp vùng xem trước ${label}: cùng mép ảnh, ${preview.landmarks.length} điểm, sai khác kênh tối đa ${maxDelta}`,
  );
}

async function verifyReopenAndReframe(
  open: () => Promise<void>,
  dialog: Locator,
  thumbnail: Locator,
  initialZoom: string,
  label: string,
  screenshot: string,
) {
  const slider = dialog.getByRole("slider", { name: "Mức zoom" });
  const canvas = dialog.locator("canvas:visible");
  const save = dialog.getByRole("button", { name: "Lưu ảnh", exact: true });
  const start = await loadedImage(thumbnail);
  await open();
  await slider.waitFor();
  verify(
    (await slider.inputValue()) === initialZoom && (await save.isDisabled()),
    `${label} mở ảnh không cần chọn lại, đúng mức ${initialZoom}% và chưa có thay đổi để lưu`,
  );
  await slider.fill("150");
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  await thumbnail.locator(`img:not([src="${start}"])`).waitFor();
  const at150 = await loadedImage(thumbnail);
  await page.reload();
  await open();
  await slider.waitFor();
  verify((await slider.inputValue()) === "150", `${label} tải lại trang rồi mở ô vẫn đúng 150%`);
  await page.screenshot({ path: `${evidence}/${screenshot}` });

  await slider.fill("100");
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  verify((await loadedImage(thumbnail)) === at150, `${label} hủy giữ nguyên ảnh đã lưu`);
  await open();
  await slider.waitFor();
  verify((await slider.inputValue()) === "150", `${label} mở lại sau Hủy vẫn đúng 150%`);
  await slider.fill("100");
  const at100 = await imageSamples(canvas);
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  await thumbnail.locator(`img:not([src="${at150}"])`).waitFor();
  const saved = await loadedImage(thumbnail);
  verifyFraming(
    at100,
    await imageSamples(thumbnail.locator(".avatar-thumbnail img")),
    `${label} chỉnh lại 100%`,
  );
  return saved;
}

try {
  await db.client.connect();
  await initialize(db.db);
  server = startServer(conf);
  await waitForServer(server);
  const api = new SyntheticClient("owner", conf.origin, async (req) => {
    const response = await localFetch(req);
    if (!response.ok) {
      const error = await response.json();
      throw new Error(
        `Fixture ${req.method} ${new URL(req.url).pathname}: ${response.status} ${error.error?.code}`,
      );
    }
    return response;
  });
  const credentials = await syntheticOwner(db, api);
  const church = await syntheticChurch(api, "Hội Thánh ảnh đại diện synthetic");
  const workbook = `owner/churches/${church.id}/workbook`;
  const endpoint = `owner/churches/${church.id}/members`;
  const memberName = "An tổng hợp";
  const visitorName = "Bình tổng hợp";
  const member = await api.call(endpoint, { fullName: memberName, type: "believer" });
  const visitor = await api.call(endpoint, { fullName: visitorName, type: "visitor" });
  verify(member.status === 201 && visitor.status === 201, "Tạo hồ sơ tổng hợp cho hai sheet");
  const avatarPath = `${conf.origin}/api/v1/${endpoint}/${member.payload.data.member.id}/avatar`;
  const headers = { cookie: api.cookie(), origin: conf.origin, "x-csrf-token": api.csrf };
  const oversized = await localFetch(avatarPath, {
    method: "POST",
    headers: { ...headers, "content-type": "image/png" },
    body: new Uint8Array(avatarUploadLimit + 1),
  });
  verify(oversized.status === 413, "bun start từ chối ảnh 5 MiB cộng 1 byte");
  await oversized.body?.cancel();
  const json = JSON.stringify({ padding: "x".repeat(defaultRequestBodyLimit) });
  const jsonHeaders = { ...headers, "content-type": "application/json" };
  for (const body of [
    json,
    new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(new TextEncoder().encode(json));
        stream.close();
      },
    }),
  ]) {
    const response = await localFetch(avatarPath, { method: "POST", headers: jsonHeaders, body });
    verify(response.status === 413, "bun start giữ giới hạn 16 KiB cho JSON chỉnh zoom");
    await response.body?.cancel();
  }
  const otherUpload = await localFetch(`${conf.origin}/api/v1/${endpoint}`, {
    method: "POST",
    headers: { ...headers, "content-type": "image/png" },
    body: new Uint8Array(defaultRequestBodyLimit + 1),
  });
  verify(otherUpload.status === 413, "Định dạng ảnh không nâng giới hạn của tuyến tạo hồ sơ");
  await otherUpload.body?.cancel();
  await login(credentials, workbook);
  const row = page.locator(".workbook-grid tbody tr").filter({ hasText: memberName });
  const cell = row.locator('td[data-column="avatar"]');
  await cell.waitFor();
  const height = (await row.boundingBox())?.height;
  const editor = page.getByRole("dialog", { name: "Sửa ô Ảnh đại diện" });
  await cell.focus();
  await cell.press("Enter");
  await editor.waitFor();
  await editor
    .getByRole("button", { name: "Chọn ảnh", exact: true })
    .and(page.locator(":focus"))
    .waitFor();
  await choose(editor, Buffer.from("invalid contents"));
  await editor.getByText("Không đọc được ảnh hoặc ảnh vượt 20 triệu điểm ảnh.").waitFor();
  verify(
    await editor.getByRole("button", { name: "Lưu ảnh" }).isDisabled(),
    "Tệp lỗi giữ nút Lưu ảnh khóa",
  );
  await choose(editor, await image());
  await editor.locator("canvas:visible").waitFor();
  await page.locator("thead").click();
  await editor.waitFor();
  verify(
    writes === 0 && (await row.boundingBox())?.height === height,
    "Chọn ảnh và rời focus không ghi, chiều cao hàng giữ nguyên",
  );
  await page.screenshot({ path: `${evidence}/desktop-light.png` });
  await editor.getByRole("button", { name: "Hủy", exact: true }).click();
  await editor.waitFor({ state: "hidden" });
  verify(
    writes === 0 && (await cell.locator("img").count()) === 0,
    "Hủy bỏ bản xem trước và giữ ảnh cũ",
  );
  await page.emulateMedia({ colorScheme: "dark" });
  await cell.dblclick();
  const zoomPng = atUploadLimit(await framingImage("png"), "png");
  await choose(editor, zoomPng);
  const desktopCanvas = editor.locator("canvas:visible");
  const desktopZoom = editor.getByRole("slider", { name: "Mức zoom" });
  await desktopCanvas.waitFor();
  verify((await desktopZoom.inputValue()) === "100", "Ảnh mới mặc định zoom 100%");
  const defaultFrame = await imageSamples(desktopCanvas);
  await editor.getByRole("button", { name: "Phóng to", exact: true }).click();
  verify((await desktopZoom.inputValue()) === "105", "Nút Phóng to tăng zoom");
  await choose(editor, zoomPng);
  await desktopCanvas.waitFor();
  verify((await desktopZoom.inputValue()) === "100", "Chọn ảnh khác đưa zoom về 100%");
  await desktopZoom.press("End");
  const memberPreview = await imageSamples(desktopCanvas);
  verify(
    (await desktopZoom.inputValue()) === "200" &&
      (await editor.getByRole("button", { name: "Phóng to", exact: true }).isDisabled()) &&
      JSON.stringify(memberPreview) !== JSON.stringify(defaultFrame),
    "Phím End phóng to 200%, vùng ảnh thay đổi và khóa nút ở mức tối đa",
  );
  await page.screenshot({ path: `${evidence}/desktop-dark.png` });
  const desktopUpload = page.waitForResponse(
    (res) => res.request().method() === "POST" && res.url() === avatarPath,
  );
  await editor.getByRole("button", { name: "Lưu ảnh" }).click();
  const savedPng = await desktopUpload;
  verify(
    savedPng.status() === 201 && savedPng.request().postDataBuffer()?.length === avatarUploadLimit,
    "bun start nhận PNG đúng 5 MiB từ ô Ảnh đại diện Thuộc viên",
  );
  await editor.waitFor({ state: "hidden" });
  const saved = await loadedImage(cell);
  verifyFraming(
    memberPreview,
    await imageSamples(cell.locator(".avatar-thumbnail img")),
    "Thuộc viên 200%",
  );
  verify(
    Number(writes) === 1 && !!saved && (await row.boundingBox())?.height === height,
    "Desktop lưu đúng một lần và hiện ảnh đã xác nhận",
  );
  const phone = row.locator('td[data-column="phone"]');
  await phone.dblclick();
  const phoneEditor = page.getByRole("dialog", { name: "Sửa ô Điện thoại" });
  await phoneEditor.getByRole("textbox", { name: "Điện thoại", exact: true }).fill("0900000421");
  await page.locator("thead").click();
  await phoneEditor.waitFor({ state: "hidden" });
  await phone.getByText("0900000421", { exact: true }).waitFor();
  verify(Number(writes) === 1, "Ô văn bản giữ hành vi tự lưu khi rời focus");

  await page.goto(`${conf.origin}/${workbook}?sheet=visitor`);
  await page.setViewportSize({ width: 390, height: 844 });
  const visitorButton = page.getByRole("button", { name: `Sửa ảnh đại diện của ${visitorName}` });
  await visitorButton.click();
  const modal = page.getByRole("dialog", { name: "Ảnh đại diện", exact: true });
  const zoomJpeg = atUploadLimit(await framingImage("jpeg"), "jpeg");
  await choose(modal, zoomJpeg, "image/jpeg");
  const mobileCanvas = modal.locator("canvas:visible");
  const mobileZoom = modal.getByRole("slider", { name: "Mức zoom" });
  await mobileCanvas.waitFor();
  await modal.getByRole("button", { name: "Thu nhỏ", exact: true }).click();
  verify((await mobileZoom.inputValue()) === "95", "Nút Thu nhỏ giảm zoom trên mobile");
  await mobileZoom.press("Home");
  const visitorPreview = await imageSamples(mobileCanvas);
  verify(
    (await mobileZoom.inputValue()) === "50" &&
      (await modal.getByRole("button", { name: "Thu nhỏ", exact: true }).isDisabled()) &&
      visitorPreview.landmarks[1]?.[3] === 0 &&
      visitorPreview.landmarks[2]?.[3] === 0,
    "Phím Home thu về 50%, vùng đệm trong suốt và khóa nút ở mức tối thiểu",
  );
  await page.screenshot({ path: `${evidence}/mobile-dark.png` });
  await page.emulateMedia({ colorScheme: "light" });
  await page.screenshot({ path: `${evidence}/mobile-light.png` });
  const mobileUpload = page.waitForResponse(
    (res) =>
      res.request().method() === "POST" &&
      res.url().endsWith(`/${visitor.payload.data.member.id}/avatar`),
  );
  await modal.getByRole("button", { name: "Lưu ảnh" }).click();
  const savedJpeg = await mobileUpload;
  verify(
    savedJpeg.status() === 201 &&
      savedJpeg.request().postDataBuffer()?.length === avatarUploadLimit,
    "bun start nhận JPEG đúng 5 MiB từ ô Ảnh đại diện Thân hữu",
  );
  await modal.waitFor({ state: "hidden" });
  const visitorSaved = await loadedImage(visitorButton);
  await page.reload();
  verify(
    Number(writes) === 2 && (await loadedImage(visitorButton)) === visitorSaved,
    "Mobile lưu ảnh Thân hữu và tải lại giữ ảnh",
  );
  verifyFraming(
    visitorPreview,
    await imageSamples(visitorButton.locator(".avatar-thumbnail img")),
    "Thân hữu 50% và EXIF",
  );
  const visitorReframed = await verifyReopenAndReframe(
    () => visitorButton.click(),
    modal,
    visitorButton,
    "50",
    "Thân hữu",
    "reopen-mobile-150.png",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${conf.origin}/${workbook}`);
  const memberReframed = await verifyReopenAndReframe(
    () => cell.dblclick(),
    editor,
    cell,
    "200",
    "Thuộc viên",
    "reopen-desktop-150.png",
  );

  const members = db.db.collection<Member>("members");
  const avatars = db.db.collection<MemberAvatar>("member_avatars");
  const sample = await members.findOne({ _id: new ObjectId(member.payload.data.member.id) });
  const sampleAvatar = sample?.avatarId && (await avatars.findOne({ _id: sample.avatarId }));
  verify(sample && sampleAvatar, "Có ảnh thật để tạo tải đọc tổng hợp");
  const many = Array.from({ length: 499 }, (_, index) => {
    const memberId = new ObjectId();
    const name = `Hồ sơ tổng hợp ${String(index + 1).padStart(3, "0")}`;
    const avatar = { ...sampleAvatar, _id: new ObjectId(), memberId };
    return {
      avatar,
      member: {
        ...sample,
        _id: memberId,
        code: `AV-${index}`,
        fullName: name,
        nameKey: name.toLowerCase(),
        avatarId: avatar._id,
      },
    };
  });
  await members.insertMany(many.map((entry) => entry.member));
  await avatars.insertMany(many.map((entry) => entry.avatar));
  reads.clear();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${conf.origin}/${workbook}`);
  const grid = page.getByRole("grid", { name: "Hồ sơ thuộc viên" });
  await grid.waitFor();
  for (let loaded = 25; loaded < 500; loaded += 25) {
    await page.getByRole("button", { name: "Xem thêm", exact: true }).click();
    await grid.and(page.locator(`[aria-rowcount="${loaded + 26}"]`)).waitFor();
  }
  const scroller = page.locator(".workbook-grid-scroll");
  await scroller.evaluate((element) => {
    element.scrollTop = element.scrollHeight - element.clientHeight;
  });
  const lastRow = grid.locator('tr[data-workbook-index="499"]');
  const lastCell = lastRow.locator('td[data-column="avatar"]');
  const previousLastImage = await loadedImage(lastCell);
  const before = await scroller.evaluate((element) => element.scrollTop);
  await lastCell.dblclick();
  await choose(editor, await image("png", "#235842"));
  await editor.locator("canvas:visible").waitFor();
  await editor.getByRole("button", { name: "Lưu ảnh" }).click();
  await editor.waitFor({ state: "hidden" });
  await lastCell.locator(`img:not([src="${previousLastImage}"])`).waitFor();
  await loadedImage(lastCell);
  const after = await scroller.evaluate((element) => element.scrollTop);
  verify(
    (await grid.getAttribute("aria-rowcount")) === "501" &&
      (await lastCell.getAttribute("aria-selected")) === "true" &&
      Math.abs(before - after) <= 2 &&
      reads.size < 500,
    "Giữ 500 hàng, ô chọn và vị trí cuộn, tải ảnh theo vùng nhìn",
  );
  measurements.loadedRows = 500;
  measurements.distinctImagesRequested = reads.size;
  measurements.scrollBefore = before;
  measurements.scrollAfter = after;

  const tools = process.env.CHURCH_BROWSER_MONGO_TOOLS;
  if (tools) {
    // Stop the synthetic HTTP listener before taking the archive. No app writes can arrive.
    await stopServer();
    await target.client.connect();
    targetConnected = true;
    verify(!(await target.db.listCollections().hasNext()), "Database nhận restore trống");
    const archive = Bun.spawnSync([
      `${tools}/mongodump`,
      "--uri",
      conf.mongoUrl,
      "--db",
      conf.database,
      "--archive",
      "--gzip",
    ]);
    verify(archive.exitCode === 0, "mongodump database browser synthetic");
    const restore = Bun.spawnSync(
      [
        `${tools}/mongorestore`,
        "--uri",
        conf.mongoUrl,
        "--archive",
        "--gzip",
        "--nsInclude",
        `${conf.database}.*`,
        "--nsFrom",
        `${conf.database}.*`,
        "--nsTo",
        `${restoredConf.database}.*`,
      ],
      { stdin: archive.stdout },
    );
    verify(restore.exitCode === 0, "mongorestore vào database browser UUID mới");
    await target.sessions.updateMany(
      { revokedAt: { $exists: false } },
      { $set: { revokedAt: new Date() }, $inc: { writeFence: 1 } },
    );
    await target.db
      .collection<MemberAvatar>("member_avatars")
      .deleteMany({ expiresAt: { $exists: true } });
    server = startServer(restoredConf);
    await waitForServer(server);
    await context.clearCookies();
    await login(credentials, workbook);
    verify(
      (await loadedImage(cell)) === memberReframed,
      "Phiên mới đọc ảnh Thuộc viên sau restore",
    );
    await page.goto(`${conf.origin}/${workbook}?sheet=visitor`);
    await page.setViewportSize({ width: 390, height: 844 });
    verify(
      (await loadedImage(visitorButton)) === visitorReframed,
      "Phiên mới đọc ảnh Thân hữu sau restore",
    );
    await page.screenshot({ path: `${evidence}/restored-mobile.png` });
    await visitorButton.click();
    await mobileZoom.waitFor();
    verify((await mobileZoom.inputValue()) === "100", "Mở chỉnh ảnh đã phục hồi giữ mức 100%");
  }
  verify(errors.length === 0, "Không có lỗi JavaScript trên trang");
  await Bun.write(
    `${evidence}/browser-results.json`,
    JSON.stringify({ browser: "Firefox", checks, measurements, restore: !!tools }, null, 2),
  );
} catch (error) {
  await page.screenshot({
    path: `${evidence}/browser-failure.png`,
    style: "input { visibility: hidden !important; }",
  });
  throw error;
} finally {
  await context.close();
  await stopServer();
  if (targetConnected) await target.db.dropDatabase();
  await target.client.close();
  await db.db.dropDatabase();
  await db.client.close();
}
