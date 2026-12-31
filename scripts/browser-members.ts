import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { request as httpsRequest } from "node:https";
import { type Request as BrowserRequest, firefox, type Locator, type Page } from "@playwright/test";
import { ObjectId } from "mongodb";
import { createApp } from "../api/app";
import type { Config } from "../api/config";
import { OwnerOperations } from "../api/identity/owner-operations";
import { Identity } from "../api/identity/service";
import { Database, initialize } from "../api/infrastructure/database";
import { RateLimit } from "../api/infrastructure/rate-limit";
import { assertComposition } from "./browser-composition";
import { addAfterScrolling } from "./browser-workbook-header";
import { localTls } from "./local-tls";

const evidence = process.env.CHURCH_EVIDENCE_DIR ?? "output/p2.2";
// Only executed in the disposable browser container; CA trust is private to its Firefox profile.
if (process.platform !== "linux" || !process.env.CHURCH_BROWSER_CONTAINER)
  throw new Error("Use the isolated browser container");
const conf: Config = {
  cert: "/tmp/church-cert.pem",
  key: "/tmp/church-key.pem",
  origin: "https://localhost:3449",
  port: 3449,
  mongoUrl: "mongodb://host.docker.internal:27119/?replicaSet=church-local&directConnection=true",
  redisUrl: "redis://host.docker.internal:6391",
  database: `church_cms_test_browser_p22_${crypto.randomUUID().replaceAll("-", "")}`,
  csrfKey: crypto.randomUUID() + crypto.randomUUID(),
};
const tls = await localTls("/tmp/church-tls");
conf.cert = tls.cert;
conf.key = tls.key;
const db = new Database(conf),
  rate = new RateLimit(conf.redisUrl, conf.csrfKey);
let server: ReturnType<typeof Bun.serve> | undefined;
await mkdir("/tmp/church-firefox", { recursive: true });
for (const command of [
  ["certutil", "-N", "--empty-password", "-d", "sql:/tmp/church-firefox"],
  [
    "certutil",
    "-A",
    "-d",
    "sql:/tmp/church-firefox",
    "-n",
    "Church local verification CA",
    "-t",
    "C,,",
    "-i",
    tls.ca,
  ],
]) {
  const result = Bun.spawnSync(command);
  if (result.exitCode !== 0) throw new Error("Isolated certificate import failed");
}
const context = await firefox.launchPersistentContext("/tmp/church-firefox", {
  headless: true,
  viewport: { width: 1440, height: 1000 },
});
const page = await context.newPage();
page.setDefaultTimeout(15000);
page.setDefaultNavigationTimeout(15000);
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
const result: { check: string; status: string }[] = [];
const spacingEvidence: unknown[] = [];
const actionFeedback = page.locator("[data-action-feedback]:visible");
function assert(condition: unknown, label: string): asserts condition {
  if (!condition) throw new Error(label);
  result.push({ check: label, status: "PASS" });
  console.info(label);
}
async function assertActionPopup(tone: "success" | "error", text: string, label: string) {
  await actionFeedback.locator("strong").filter({ hasText: text }).waitFor();
  const placement = await actionFeedback.evaluate((popup) => {
    const rect = popup.getBoundingClientRect();
    const header = document.querySelector(".profile-workbook-header, .main > header.top");
    return {
      top: rect.top,
      right: innerWidth - rect.right,
      topLayer: popup.matches(":popover-open"),
      headerBottom: header?.getBoundingClientRect().bottom ?? null,
      anchored: innerWidth > 900 && !!header,
      width: innerWidth,
    };
  });
  const expectedTop = placement.anchored
    ? (placement.headerBottom ?? 0) + 10
    : placement.width <= 560
      ? 10
      : 16;
  assert(
    (await actionFeedback.count()) === 1 &&
      (await actionFeedback.getAttribute("data-action-feedback")) === tone &&
      placement.topLayer &&
      Math.abs(placement.top - expectedTop) <= 1 &&
      placement.right > 0 &&
      placement.right <= 24,
    `${label}: ${JSON.stringify(placement)}`,
  );
  spacingEvidence.push({ check: label, ...placement });
}
async function popupGeometry(...targets: Locator[]) {
  return Promise.all(
    targets.map(async (target) => {
      const box = await target.boundingBox();
      if (!box) throw new Error("Cannot measure the action feedback layout");
      return box;
    }),
  );
}
async function dismissActionPopup() {
  await actionFeedback.getByRole("button", { name: "Đóng thông báo", exact: true }).click();
}
async function assertTransferIcons(scope: Page | Locator, label: string) {
  const upload = scope.getByRole("button", { name: "Nhập", exact: true }).locator("svg");
  const download = scope.getByRole("button", { name: "Xuất", exact: true }).locator("svg");
  assert(
    (await upload.isVisible()) &&
      (await download.isVisible()) &&
      (await upload.locator("path").getAttribute("d")) !==
        (await download.locator("path").getAttribute("d")),
    label,
  );
}
const secrets: string[] = [];
async function api(
  path: string,
  body?: object,
  version?: number,
  realm: "owner" | "church" = "owner",
  subject = page,
  method?: string,
) {
  return subject.evaluate(
    async ({ path, body, version, realm, method }) => {
      const token = (await (await fetch(`/api/v1/auth/csrf?realm=${realm}`)).json()).data.csrfToken;
      const r = await fetch(`/api/v1/${path}`, {
        method: method ?? (body ? (version ? "PATCH" : "POST") : "GET"),
        headers: body
          ? {
              "content-type": "application/json",
              "x-csrf-token": token,
              "idempotency-key": crypto.randomUUID(),
              ...(version ? { "if-match": `"${version}"` } : {}),
            }
          : {},
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: r.status, payload: r.status === 204 ? null : await r.json() };
    },
    { path, body, version, realm, method },
  );
}
async function forwardStatus(req: BrowserRequest) {
  const headers = await req.allHeaders();
  delete headers.host;
  return new Promise<number>((resolve, reject) => {
    const forward = httpsRequest(
      req.url(),
      {
        method: req.method(),
        headers,
        ca: readFileSync(tls.ca),
        servername: "localhost",
        family: 4,
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      },
    );
    forward.on("error", () => reject(new Error("Private-CA forwarding failed")));
    forward.end(req.postData());
  });
}
async function capture(name: string, subject = page) {
  for (const theme of ["light", "dark"] as const) {
    await subject.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 901, 900, 560, 390]) {
      await subject.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
      await assertComposition(subject, `${name}-${theme}-${width}`, assert, evidence);
      await subject.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo(0, 0);
        document.querySelectorAll<HTMLElement>("dialog[open]").forEach((d) => {
          d.scrollTop = 0;
        });
      });
      const layout = await subject.evaluate(() => {
        const visible = (e: Element) =>
          e.getClientRects().length > 0 &&
          getComputedStyle(e).visibility !== "hidden" &&
          !e.closest("[inert]");
        const controls = Array.from(
          document.querySelectorAll<HTMLElement>(
            "main button,dialog[open] button,input,select,textarea",
          ),
        ).filter(visible);
        const fields = Array.from(document.querySelectorAll(".ui-field"))
          .filter(visible)
          .flatMap((f) => {
            const label = f.firstElementChild,
              control = f.querySelector(".input,.select");
            return label && control && visible(control)
              ? [control.getBoundingClientRect().top - label.getBoundingClientRect().bottom]
              : [];
          });
        const heights = controls
          .filter((e) => e.matches('input:not([type="radio"]):not([type="checkbox"]),select'))
          .map((e) => e.getBoundingClientRect().height);
        const groups = Array.from(document.querySelectorAll(".member-form-group")).filter(visible);
        const gaps = groups.slice(1).flatMap((g, i) => {
          const before = groups[i] as Element;
          return before.parentElement === g.parentElement
            ? [g.getBoundingClientRect().top - before.getBoundingClientRect().bottom]
            : [];
        });
        const toolbar = document.querySelector(".members-section .toolbar"),
          table = document.querySelector(".members-section .tbl-wrap");
        return {
          page: document.documentElement.scrollWidth <= innerWidth,
          bounds: controls.every(
            (e) =>
              !!e.closest(".tbl-wrap") ||
              (e.getBoundingClientRect().left >= -1 &&
                e.getBoundingClientRect().right <= innerWidth + 1),
          ),
          mobile:
            innerWidth > 560 ||
            controls.every(
              (e) =>
                (e.matches('input[type="radio"],input[type="checkbox"]')
                  ? (e.closest("label") ?? e)
                  : e
                ).getBoundingClientRect().height >= 44,
            ),
          fields,
          heights,
          gaps,
          tableGap:
            toolbar && table
              ? table.getBoundingClientRect().top - toolbar.getBoundingClientRect().bottom
              : null,
          names: controls
            .filter((e) => e.tagName === "BUTTON")
            .every((e) => e.textContent?.trim() || e.getAttribute("aria-label")),
        };
      });
      spacingEvidence.push({ name, theme, width, ...layout });
      assert(
        layout.page && layout.bounds && layout.mobile && layout.names,
        `${name}-${theme}-${width}-bounds-touch-names`,
      );
      assert(
        layout.fields.every((g) => g >= 4.5),
        `${name}-${theme}-${width}-field-gap5`,
      );
      assert(
        layout.heights.every((h) => h >= 32 && h <= 48),
        `${name}-${theme}-${width}-control-height32-48`,
      );
      assert(
        layout.gaps.every((g) => g >= 11.5) &&
          (layout.tableGap === null || layout.tableGap >= 17.5),
        `${name}-${theme}-${width}-group-table-spacing`,
      );
      if ([1440, 390].includes(width))
        await subject.screenshot({
          path: `${evidence}/${name}-${width}-${theme}.png`,
          fullPage: true,
        });
    }
  }
  await subject.setViewportSize({ width: 1440, height: 1000 });
  await subject.emulateMedia({ colorScheme: "light" });
}
async function createViaForm(name: string, type = "believer") {
  await page.getByRole("button", { name: "Thêm thuộc viên", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Thêm thuộc viên", exact: true });
  await dialog.getByLabel("Họ và tên", { exact: true }).fill(name);
  await dialog.getByLabel("Loại hồ sơ", { exact: true }).selectOption(type);
  await dialog.getByLabel("Điện thoại", { exact: true }).fill("0900123456");
  return dialog;
}
try {
  await db.client.connect();
  await initialize(db.db);
  await rate.connect();
  const identity = new Identity(db, rate, conf);
  await identity.initialize();
  const app = createApp(identity, conf, { log: () => {} });
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 3449,
    tls: { cert: Bun.file(conf.cert), key: Bun.file(conf.key) },
    fetch: (req) => app(req, { ip: "browser-container" }),
  });
  const fixture = await new OwnerOperations(db).create({
    email: `ui-${crypto.randomUUID()}@example.test`,
    displayName: "Owner kiểm thử",
  });
  const ownerPassword = `Mật khẩu owner 🌿 ${crypto.randomUUID()}`;
  secrets.push(ownerPassword, fixture.temporaryPassword);
  await page.goto(`${conf.origin}/owner/login`);
  await page.getByLabel("Email", { exact: true }).fill(fixture.email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(fixture.temporaryPassword);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.getByLabel("Mật khẩu mới", { exact: true }).fill(ownerPassword);
  await page.getByLabel("Nhập lại mật khẩu", { exact: true }).fill(ownerPassword);
  await page.getByRole("button", { name: "Lưu mật khẩu", exact: true }).click();
  await page.getByRole("heading", { name: "Đăng nhập", exact: true }).waitFor();
  await assertActionPopup("success", "Đã đổi mật khẩu.", "popup-owner-password-change");
  await page.getByLabel("Mật khẩu", { exact: true }).fill(ownerPassword);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.getByRole("button", { name: "Thêm Hội Thánh", exact: true }).waitFor();
  assert((await actionFeedback.count()) === 0, "popup-cleared-on-owner-session-change");
  const church = (
      await api("owner/churches", { name: "Hội Thánh P2.2 — synthetic", province: "Đà Nẵng" })
    ).payload.data.church,
    base = `owner/churches/${church.id}`,
    members = `${base}/members`;
  await page.goto(`${conf.origin}/owner/churches/${church.id}`);
  await page.getByRole("main").getByRole("button", { name: "Thuộc viên", exact: true }).click();
  await page.getByRole("button", { name: "Thêm thuộc viên", exact: true }).waitFor();
  assert(
    await page.getByRole("button", { name: "Thêm thuộc viên", exact: true }).isEnabled(),
    "unconfigured-member-creation-available",
  );
  await capture("w02-unconfigured");
  assert(
    (
      await api(`${base}/organization/settings`, {
        unitType: "area",
        defaultAssignmentMode: "auto",
      })
    ).status === 201,
    "configured-without-member-seeds",
  );
  const area = (await api(`${base}/organization/units`, { kind: "area", name: "Khu vực An Bình" }))
      .payload.data.unit,
    _service = (
      await api(`${base}/organization/units`, { kind: "service_ministry", name: "Ban Âm nhạc" })
    ).payload.data.unit;
  await page.reload();
  await page.getByRole("button", { name: "Thêm thuộc viên", exact: true }).waitFor();
  await page.getByText("Chưa có hồ sơ thuộc viên trong Hội Thánh này.").waitFor();
  await capture("w02-empty");
  let dialog = await createViaForm("Nguyễn An synthetic");
  await dialog.getByLabel("Tên gia đình mới", { exact: true }).fill("Gia đình An Bình");
  await dialog.getByLabel("Khu vực", { exact: true }).selectOption(area.id);
  await capture("w15-create-unknown");
  await dialog.getByRole("button", { name: "Lưu hồ sơ", exact: true }).focus();
  await page.keyboard.press("Tab");
  assert(
    await dialog
      .getByRole("button", { name: "Đóng", exact: true })
      .evaluate((e) => e === document.activeElement),
    "W15-focus-trap",
  );
  const rejectedMessage = "Thao tác bị từ chối trong lần kiểm thử này.";
  const memberNameField = dialog.getByLabel("Họ và tên", { exact: true });
  const saveMember = dialog.getByRole("button", { name: "Lưu hồ sơ", exact: true });
  await saveMember.scrollIntoViewIfNeeded();
  const beforeRejection = await popupGeometry(dialog, memberNameField);
  await page.route(
    `**/api/v1/${members}`,
    (route) =>
      route.fulfill({
        status: 409,
        json: { error: { code: "ACTION_REJECTED", message: rejectedMessage } },
      }),
    { times: 1 },
  );
  await saveMember.click();
  await assertActionPopup("error", rejectedMessage, "popup-error-in-open-member-dialog");
  const duringRejection = await popupGeometry(dialog, memberNameField);
  spacingEvidence.push({ check: "popup-dialog", beforeRejection, duringRejection });
  assert(
    (await dialog.locator("[data-action-feedback=error]").count()) === 1 &&
      JSON.stringify(beforeRejection) === JSON.stringify(duringRejection) &&
      (await memberNameField.inputValue()) === "Nguyễn An synthetic",
    `popup-keeps-dialog-and-input-geometry: ${JSON.stringify({ beforeRejection, duringRejection })}`,
  );
  await page.screenshot({ path: `${evidence}/popup-dialog-error-desktop.png` });
  await page.setViewportSize({ width: 901, height: 844 });
  await assertActionPopup("error", rejectedMessage, "popup-below-header-at-901");
  await page.setViewportSize({ width: 900, height: 844 });
  await assertActionPopup("error", rejectedMessage, "popup-keeps-mobile-placement-at-900");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await saveMember.click();
  await dialog.waitFor({ state: "hidden" });
  const drawer = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("heading", { name: /Nguyễn An synthetic · TH-/ }) });
  await drawer.waitFor();
  await assertActionPopup("error", rejectedMessage, "popup-error-retained-during-retry");
  await drawer.locator("[data-action-feedback=error]").waitFor();
  assert(true, "popup-moves-to-next-drawer");
  await dismissActionPopup();
  await assertActionPopup("success", "Đã lưu.", "popup-real-save-after-error-dismissal");
  await dismissActionPopup();
  await actionFeedback.waitFor({ state: "hidden" });
  assert(
    await drawer
      .getByText("Tuổi", { exact: true })
      .locator("..")
      .getByText("Chưa rõ", { exact: true })
      .isVisible(),
    "unknown-age-display",
  );
  assert(await drawer.getByText("0900123456", { exact: true }).isVisible(), "phone-leading-zero");
  assert(
    (await drawer.getByRole("heading", { name: "Dâng hiến", exact: true }).count()) === 0 &&
      (await drawer.getByText("Chưa cấp mã dâng hiến.", { exact: true }).count()) === 0,
    "owner-personal-giving-hidden-P52-contract",
  );
  assert(
    (await drawer.locator('.ui-presence-dots [aria-label$=": Chưa chọn buổi"]').count()) === 12,
    "twelve-attendance-slots-missing-without-selected-reference",
  );
  await drawer.getByRole("button", { name: "Cấp thẻ", exact: true }).waitFor();
  assert(
    await drawer.getByRole("button", { name: "Cấp thẻ", exact: true }).isEnabled(),
    "cards-available-in-current-profile-p32",
  );
  await drawer.getByRole("button", { name: "Lịch sử hồ sơ", exact: true }).click();
  await drawer.getByText("Tạo hồ sơ", { exact: true }).waitFor();
  await capture("w14-profile-history");
  const original = await db.db
    .collection("members")
    .findOne({ churchId: new ObjectId(church.id), fullName: "Nguyễn An synthetic" });
  assert(!!original, "real-member-family-created");
  const family = await db.db.collection("families").findOne({ _id: original.familyId });
  assert(!!family, "real-family-created-atomically");
  await drawer.getByRole("button", { name: "Đóng", exact: true }).click();
  dialog = await createViaForm("Trần Bình synthetic", "visitor");
  await dialog
    .getByLabel("Gia đình có sẵn", { exact: true })
    .selectOption(original.familyId.toHexString());
  await dialog.getByLabel("Ban Âm nhạc", { exact: true }).check();
  await dialog.getByLabel("Tìm người chăm sóc", { exact: true }).fill("Nguyễn An");
  await dialog.getByRole("button", { name: "Tra cứu người", exact: true }).click();
  await dialog
    .getByLabel("Người chăm sóc", { exact: true })
    .selectOption(original._id.toHexString());
  await capture("w15-existing-family-visitor-manual");
  await dialog.getByRole("button", { name: "Lưu hồ sơ", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: /Trần Bình synthetic · TH-/ }).waitFor();
  const selectedDrawer = page.getByRole("dialog", { name: /Trần Bình synthetic · TH-/ });
  assert(
    await selectedDrawer.getByText("Ban Âm nhạc", { exact: true }).isVisible(),
    "manual-unit-label",
  );
  assert(
    (await selectedDrawer.getByText("Nguyễn An synthetic", { exact: true }).count()) >= 1,
    "family-and-caregiver-wired",
  );
  await selectedDrawer.getByRole("button", { name: "Chuyển thành tín hữu", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Chuyển thành tín hữu", exact: true });
  assert(
    (await dialog.getByLabel("Lý do", { exact: true }).count()) === 0,
    "conversion-without-reason-field",
  );
  await capture("w14-conversion-confirm");
  await dialog.getByRole("button", { name: "Xác nhận", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await selectedDrawer.getByRole("heading", { name: "Nguồn thân hữu", exact: true }).waitFor();
  assert(
    await selectedDrawer.getByText("Chưa Báp-têm", { exact: true }).first().isVisible(),
    "conversion-not-baptized",
  );
  const converted = await db.db
    .collection("members")
    .findOne({ churchId: new ObjectId(church.id), fullName: "Trần Bình synthetic" });
  assert(
    converted?.type === "believer" && converted.familyId.equals(original.familyId),
    "conversion-identity-family-preserved",
  );
  for (const status of ["transferred", "active"]) {
    await selectedDrawer.getByRole("button", { name: "Thay đổi sinh hoạt", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Thay đổi sinh hoạt", exact: true });
    await dialog.getByLabel("Sinh hoạt mới", { exact: true }).selectOption(status);
    await dialog.getByRole("button", { name: "Xác nhận", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await selectedDrawer
      .getByText(status === "active" ? "Đang sinh hoạt" : "Chuyển đi", { exact: true })
      .waitFor();
  }
  assert(true, "participation-transfer-and-explicit-restore");
  await selectedDrawer.getByRole("button", { name: "Sửa hồ sơ", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Sửa hồ sơ", exact: true });
  await dialog.getByLabel("Ngày sinh", { exact: true }).fill("2000-02-29");
  await dialog.getByLabel("Tình trạng Báp-têm", { exact: true }).selectOption("baptized");
  await dialog.getByLabel("Nơi Báp-têm", { exact: true }).fill("Hội Thánh synthetic");
  await capture("w15-edit");
  await dialog.getByRole("button", { name: "Lưu hồ sơ", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await selectedDrawer.getByText("Hội Thánh synthetic", { exact: true }).waitFor();
  await selectedDrawer.getByRole("button", { name: "Lịch sử hồ sơ", exact: true }).click();
  await selectedDrawer.getByText("Chuyển thành tín hữu", { exact: true }).waitFor();
  await capture("w14-converted-history");
  await selectedDrawer.getByRole("button", { name: "Đóng", exact: true }).click();
  // Pagination is read from a real tenant-specific collection, never a client-side mock.
  const options = (await api(`${members}/options?limit=100`)).payload.data;
  const seed = (fullName: string) => ({
    fullName,
    gender: "unknown",
    birthDate: null,
    phone: null,
    type: "believer",
    membership: "member",
    householdRole: "other",
    baptism: { status: "unknown", date: null, place: null },
    visitor: null,
    family: { kind: "existing", id: original.familyId.toHexString() },
    assignment: { mode: "auto", unitIds: [] },
    assignmentContext: { settingsVersion: options.settings.version, asOfDate: options.asOfDate },
    consent: true,
  });
  for (let i = 0; i < 26; i++)
    assert(
      (await api(members, seed(`Synthetic phân trang ${String(i).padStart(2, "0")}`))).status ===
        201,
      `seed-bounded-${i}`,
    );
  await page.reload();
  await page.getByRole("button", { name: "Xem thêm", exact: true }).waitFor();
  assert((await page.locator(".members-table tbody tr").count()) === 25, "default-page25");
  await page.getByRole("button", { name: "Xem thêm", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll(".members-table tbody tr").length === 28,
  );
  assert(true, "keyset-next-page28-no-duplicates");
  await capture("w02-list");
  await page.getByLabel("Tìm mã, tên, điện thoại", { exact: true }).fill("0900");
  await page.getByRole("button", { name: "Tìm", exact: true }).click();
  await page.waitForFunction(
    () => document.querySelectorAll(".members-table tbody tr").length === 2,
  );
  assert(true, "phone-prefix-filter-two-profiles");
  await page.getByLabel("Sinh hoạt", { exact: true }).selectOption("deceased");
  await page.getByText("Không có thuộc viên khớp bộ lọc.", { exact: true }).waitFor();
  assert(true, "search-does-not-widen-participation");
  await page.getByRole("button", { name: "Xóa bộ lọc", exact: true }).click();
  // A stale editor must retain the draft, ask for refresh, then save against a fresh version.
  await page.getByRole("button", { name: "Nguyễn An synthetic", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sửa hồ sơ", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Sửa hồ sơ", exact: true });
  await dialog.getByLabel("Họ và tên", { exact: true }).fill("Bản nháp tab cũ");
  const current = (await api(`${members}/${original._id}`)).payload.data;
  assert(
    (
      await api(
        `${members}/${original._id}`,
        { fullName: "Nguyễn An mới synthetic" },
        current.version,
      )
    ).status === 200,
    "second-tab-profile-write",
  );
  await dialog.getByRole("button", { name: "Lưu hồ sơ", exact: true }).click();
  await dialog.getByRole("button", { name: "Tải bản mới", exact: true }).waitFor();
  assert(
    (await dialog.getByLabel("Họ và tên", { exact: true }).inputValue()) === "Bản nháp tab cũ",
    "stale-draft-preserved",
  );
  await dialog.getByRole("button", { name: "Tải bản mới", exact: true }).click();
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLInputElement>("dialog[open] input")?.value ===
      "Nguyễn An mới synthetic",
  );
  await dialog.getByRole("button", { name: "Hủy", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Đóng", exact: true }).click();
  // Lose the response after a real commit; reauthenticate and reconcile without creating a second profile.
  dialog = await createViaForm("Mất phản hồi synthetic");
  const intentKeys: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith(`/api/v1/${members}`))
      intentKeys.push(request.headers()["idempotency-key"] ?? "");
  });
  let forwarded = () => {};
  const forwardDone = new Promise<void>((resolve) => {
    forwarded = resolve;
  });
  await page.route(
    `**/api/v1/${members}`,
    async (route) => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      const status = await forwardStatus(route.request());
      assert(status === 201, "lost-response-after-real-member-commit");
      await route.abort("failed");
      forwarded();
    },
    { times: 1 },
  );
  await dialog.getByRole("button", { name: "Lưu hồ sơ", exact: true }).click();
  await forwardDone;
  await dialog.getByRole("button", { name: "Kiểm tra kết quả", exact: true }).waitFor();
  assert(
    await dialog.getByRole("button", { name: "Lưu hồ sơ", exact: true }).isDisabled(),
    "pending-disables-new-intent",
  );
  await page.keyboard.press("Escape");
  assert(await dialog.isVisible(), "pending-prevents-Escape");
  assert(
    await page
      .getByRole("navigation")
      .getByRole("button", { name: "Hội Thánh", exact: true })
      .isDisabled(),
    "pending-prevents-navigation",
  );
  await db.sessions.updateMany(
    { realm: "owner", revokedAt: { $exists: false } },
    { $set: { lastActivityAt: new Date(Date.now() - 16 * 60_000) } },
  );
  await dialog.getByRole("button", { name: "Kiểm tra kết quả", exact: true }).click();
  await page.getByRole("heading", { name: "Xác thực lại", exact: true }).waitFor();
  const attemptsBeforeAuth = intentKeys.length;
  assert(attemptsBeforeAuth === 2, "expired-session-retry-recorded");
  await page.getByLabel("Mật khẩu", { exact: true }).fill(ownerPassword);
  await page.getByRole("button", { name: "Tiếp tục", exact: true }).click();
  await page.getByRole("button", { name: "Kiểm tra kết quả", exact: true }).waitFor();
  assert(intentKeys.length === attemptsBeforeAuth, "reauth-does-not-auto-replay");
  await page.getByRole("button", { name: "Kiểm tra kết quả", exact: true }).click();
  await page.getByRole("heading", { name: /Mất phản hồi synthetic · TH-/ }).waitFor();
  assert(
    new Set(intentKeys).size === 1 && Number(intentKeys.length) === 3,
    "pending-reuses-key-on-expired-attempt-and-explicit-replay",
  );
  assert(
    (await db.db.collection("members").countDocuments({
      churchId: new ObjectId(church.id),
      fullName: "Mất phản hồi synthetic",
    })) === 1,
    "lost-response-reauth-exact-intent-one-member",
  );
  await page.getByRole("dialog").getByRole("button", { name: "Đóng", exact: true }).click();
  // Exercise the workbook directly; tenant landing-page checks run separately below.
  const workbookPage = await context.newPage();
  try {
    await workbookPage.setViewportSize({ width: 1440, height: 1000 });
    await workbookPage.goto(`${conf.origin}/owner/churches/${church.id}/workbook`);
    const grid = workbookPage.getByRole("grid", { name: "Hồ sơ thuộc viên" });
    const draftRow = grid.getByRole("row").filter({ hasText: "Mất phản hồi synthetic" });
    const draftCell = draftRow.locator('td[data-column="fullName"]');
    const draftEditor = workbookPage
      .getByRole("dialog", { name: "Sửa ô Họ và tên" })
      .getByRole("textbox");

    await draftCell.focus();
    await workbookPage.keyboard.press("ArrowRight");
    await draftRow
      .locator('td[data-column="gender"]')
      .and(workbookPage.locator(":focus"))
      .waitFor();
    await workbookPage.keyboard.press("Home");
    await draftCell.and(workbookPage.locator(":focus")).waitFor();
    await workbookPage.keyboard.press("Enter");
    await draftEditor.and(workbookPage.locator(":focus")).waitFor();
    await draftEditor.fill("Giá trị bỏ qua");
    await draftEditor.press("Escape");
    await draftCell.and(workbookPage.locator(":focus")).waitFor();
    assert(
      await draftCell.getByText("Mất phản hồi synthetic", { exact: true }).isVisible(),
      "responsive-workbook-keyboard-opens-and-cancels-editor",
    );

    const writeRequests: BrowserRequest[] = [];
    workbookPage.on("request", (request) => {
      if (
        request.method() === "PATCH" &&
        /\/members\/[a-f0-9]{24}$/.test(new URL(request.url()).pathname)
      )
        writeRequests.push(request);
    });
    await workbookPage.keyboard.press("Enter");
    await draftEditor.fill("Bản nháp đổi giao diện");
    await workbookPage.setViewportSize({ width: 900, height: 1000 });
    const resizedEditor = workbookPage
      .locator(".workbook-record[data-editing]")
      .getByRole("textbox", { name: "Họ và tên", exact: true });
    await resizedEditor.and(workbookPage.locator(":focus")).waitFor();
    assert(
      (await workbookPage.locator(".workbook-grid").count()) === 0 &&
        (await resizedEditor.inputValue()) === "Bản nháp đổi giao diện",
      "workbook-mobile-replaces-desktop-and-keeps-the-unsaved-value-and-focus",
    );
    const finalName = "Mất phản hồi synthetic sau đổi giao diện";
    await resizedEditor.fill(finalName);
    await workbookPage.setViewportSize({ width: 901, height: 1000 });
    await draftEditor.and(workbookPage.locator(":focus")).waitFor();
    assert(
      (await workbookPage.locator(".workbook-record").count()) === 0 &&
        (await draftEditor.inputValue()) === finalName &&
        writeRequests.length === 0,
      "workbook-desktop-restores-mobile-draft-without-saving-on-switch",
    );
    await draftEditor.press("Enter");
    await grid.getByText(finalName, { exact: true }).first().waitFor();
    const written = writeRequests[0];
    assert(
      written?.postDataJSON().fullName === finalName &&
        !!written.headers()["if-match"] &&
        !!written.headers()["idempotency-key"] &&
        !writeRequests[1],
      "workbook-saves-the-resized-editor-once",
    );

    await workbookPage.getByRole("button", { name: "Sắp xếp và ghim bảng" }).click();
    const layout = workbookPage.getByRole("dialog", { name: "Sắp xếp và ghim bảng" });
    await layout.getByLabel("Số hàng đầu cần ghim").selectOption("3");
    await layout.getByLabel("Số cột bên trái cần ghim").selectOption("3");
    await layout.getByRole("button", { name: "Đóng", exact: true }).click();
    const sticky = await grid.evaluate(async (table) => {
      const scroller = table.parentElement as HTMLElement;
      const cells = [...table.querySelectorAll("tbody tr:first-child td")].slice(0, 5);
      scroller.scrollTo(0, 0);
      await new Promise(requestAnimationFrame);
      const before = cells.map((cell) => cell.getBoundingClientRect());
      scroller.scrollTo(220, 125);
      await new Promise(requestAnimationFrame);
      const changes = cells.map((cell, index) => {
        const start = before[index];
        if (!start) throw new Error("Missing cell geometry before scrolling");
        const after = cell.getBoundingClientRect();
        return { x: Math.abs(after.left - start.left), y: Math.abs(after.top - start.top) };
      });
      return {
        x: scroller.scrollLeft,
        y: scroller.scrollTop,
        pinned: changes.slice(0, 4).every((change) => change.x < 2 && change.y < 2),
        unpinned: (changes[4]?.x ?? 0) > 100,
      };
    });
    assert(
      sticky.x > 100 && sticky.y > 50 && sticky.pinned && sticky.unpinned,
      "responsive-workbook-keeps-three-data-columns-and-rows-pinned",
    );
    await workbookPage.waitForFunction(() => {
      const canvas = document.querySelector<HTMLCanvasElement>(".workbook-canvas-origin canvas");
      const header = document.querySelector(".workbook-grid thead th");
      const context = canvas?.getContext("2d");
      if (!canvas || !context || !header || canvas.width < 200) return false;
      const headerBottom =
        header.getBoundingClientRect().bottom - canvas.getBoundingClientRect().top;
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const firstBodyPixel = Math.floor(headerBottom * devicePixelRatio) * canvas.width * 4;
      let bodyVisible = false;
      for (let i = 3; i < pixels.length; i += 4) {
        if (!pixels[i]) continue;
        if (i < firstBodyPixel) return false;
        bodyVisible = true;
      }
      return bodyVisible;
    });
    assert(true, "workbook-canvas-keeps-painted-text-below-sticky-header");
    await workbookPage.getByRole("button", { name: "Xem thêm", exact: true }).click();
    await workbookPage.waitForFunction(
      () => Number(document.querySelector(".workbook-grid")?.getAttribute("aria-rowcount")) > 26,
    );
    const loadedCount = await grid.getAttribute("aria-rowcount");
    const phoneCell = draftRow.locator('td[data-column="phone"]');
    await phoneCell.focus();
    await workbookPage.keyboard.press("Enter");
    const phoneEditor = workbookPage
      .getByRole("dialog", { name: "Sửa ô Điện thoại" })
      .getByRole("textbox");
    await phoneEditor.fill("0900987654");
    const readMember = workbookPage.waitForResponse(
      (response) =>
        response.ok() &&
        response.request().method() === "GET" &&
        /\/members\/[a-f0-9]{24}$/.test(new URL(response.url()).pathname),
    );
    await phoneEditor.press("Enter");
    const confirmedMember = (await (await readMember).json()).data;
    await phoneCell.getByText("0900987654", { exact: true }).waitFor();
    assert(
      confirmedMember.phone === "0900987654" &&
        (await grid.getAttribute("aria-rowcount")) === loadedCount,
      "workbook-neutral-member-save-keeps-loaded-pages-using-confirmed-row",
    );

    const sortName = grid.getByRole("button", { name: "Họ và tên", exact: true });
    const sorted = workbookPage.waitForResponse(
      (response) =>
        response.ok() &&
        response.headers()["content-type"]?.startsWith("application/x-ndjson") === true,
    );
    await sortName.press("Enter");
    const sortResponse = await sorted;
    const frames = (await sortResponse.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    await grid.locator('thead [aria-sort="descending"]').waitFor();
    await grid
      .locator('[data-workbook-placeholder="loading"]')
      .first()
      .waitFor({ state: "detached" });
    assert(
      frames[0]?.type === "priority" &&
        frames.at(-1)?.type === "complete" &&
        (await grid.getAttribute("aria-rowcount")) === loadedCount &&
        (await sortName.evaluate((button) => button === document.activeElement)),
      "workbook-viewport-sort-keeps-loaded-count-and-keyboard-focus",
    );

    await workbookPage.getByRole("tab", { name: "Gia đình", exact: true }).click();
    const familyGrid = workbookPage.getByRole("grid", { name: "Gia đình", exact: true });
    const note = familyGrid.locator('tbody td[data-column="notes"]').first();
    await note.focus();
    await workbookPage.keyboard.press("Enter");
    const noteEditor = workbookPage
      .getByRole("dialog", { name: "Sửa ô Ghi chú" })
      .getByRole("textbox");
    await noteEditor.fill("Ghi chú xác nhận theo hàng");
    const readFamily = workbookPage.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        response.ok() &&
        response.request().method() === "GET" &&
        url.pathname.endsWith("/workbook/families") &&
        url.searchParams.has("id")
      );
    });
    await noteEditor.press("Enter");
    const confirmedFamily = (await (await readFamily).json()).data.items[0];
    await note.getByText("Ghi chú xác nhận theo hàng", { exact: true }).waitFor();
    assert(
      confirmedFamily.cells.notes === "Ghi chú xác nhận theo hàng",
      "workbook-neutral-family-save-reads-confirmed-row-only",
    );
  } finally {
    await workbookPage.close();
  }
  const userPage = await context.newPage();
  userPage.on("pageerror", (e) => errors.push(e.message));
  for (const role of ["secretary", "pastor", "treasurer"]) {
    const account = (
      await api(`${base}/accounts`, {
        email: `${role}-${crypto.randomUUID()}@example.test`,
        displayName: `Synthetic ${role}`,
        role,
        scope: { kind: "church" },
      })
    ).payload.data;
    const pw = `User 🕊 ${crypto.randomUUID()}`;
    secrets.push(pw, account.temporaryCredential.password);
    await userPage.goto(`${conf.origin}/${church.code}/login`);
    await userPage.getByLabel("Email", { exact: true }).fill(account.account.email);
    await userPage
      .getByLabel("Mật khẩu", { exact: true })
      .fill(account.temporaryCredential.password);
    await userPage.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await userPage.getByLabel("Mật khẩu mới", { exact: true }).fill(pw);
    await userPage.getByLabel("Nhập lại mật khẩu", { exact: true }).fill(pw);
    await userPage.getByRole("button", { name: "Lưu mật khẩu", exact: true }).click();
    await userPage.getByRole("heading", { name: "Đăng nhập", exact: true }).waitFor();
    await userPage.getByLabel("Mật khẩu", { exact: true }).fill(pw);
    await userPage.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await userPage
      .getByRole("heading", {
        name: role === "treasurer" ? "Thông tin truy cập" : "Tổng quan",
        exact: true,
        level: 1,
      })
      .waitFor();
    if (role !== "treasurer") {
      await userPage
        .getByRole("navigation", { name: "Điều hướng", exact: true })
        .getByRole("button", { name: "Thuộc viên", exact: true })
        .click();
      await userPage.getByRole("button", { name: "Thêm thuộc viên", exact: true }).waitFor();
      assert(true, `${role}-members-menu-and-write`);
      await capture(`w02-${role}`, userPage);
      if (role === "secretary")
        assert(
          (
            await api(
              `churches/${church.id}/organization/units`,
              { kind: "area", name: "Không cho secretary" },
              undefined,
              "church",
              userPage,
            )
          ).status === 403,
          "secretary-members-write-not-org-write",
        );
      await userPage.getByRole("button", { name: "Mở bảng tính", exact: true }).click();
      await userPage.getByRole("grid", { name: "Hồ sơ thuộc viên" }).waitFor();
      await userPage
        .getByRole("button", { name: "Thêm dòng", exact: true })
        .and(userPage.locator("button:enabled"))
        .waitFor();
      assert(true, `workbook-church-route-write-${role}`);
      assert(
        (await userPage.getByRole("tab", { name: "Users", exact: true }).count()) === 0,
        `g3-users-hidden-for-${role}`,
      );
      await userPage.getByRole("button", { name: "Về danh sách thuộc viên", exact: true }).click();
    } else {
      assert(
        (await userPage.getByRole("button", { name: "Thuộc viên", exact: true }).count()) === 0,
        "treasurer-no-member-menu",
      );
      await userPage.goto(`${conf.origin}/${church.code}/members`);
      await userPage
        .getByRole("alert")
        .filter({ hasText: "Bạn không có quyền xem hồ sơ Hội Thánh." })
        .waitFor();
      assert(
        (await api(`churches/${church.id}/members`, undefined, undefined, "church", userPage))
          .status === 403,
        "treasurer-deep-link-backend-denied",
      );
      await capture("w02-denied", userPage);
      await userPage.goto(`${conf.origin}/${church.code}/workbook`);
      await userPage
        .getByText("Bạn không có quyền xem các bảng Hội Thánh.", { exact: true })
        .waitFor();
      assert((await userPage.getByRole("grid").count()) === 0, "workbook-denied-church-route");
      await userPage.getByRole("button", { name: "Về danh sách thuộc viên", exact: true }).click();
    }
    await userPage.getByRole("button", { name: "Đăng xuất", exact: true }).click();
    await userPage.getByRole("heading", { name: "Đăng nhập", exact: true }).waitFor();
  }
  await userPage.close();
  assert((await api("owner/auth/me")).status === 200, "separate-realms-preserve-owner");
  await page.goto(`${conf.origin}/owner/churches/${church.id}/members`);
  await page.getByRole("button", { name: "Mở bảng tính", exact: true }).click();
  const workbook = page.getByRole("grid", { name: "Hồ sơ thuộc viên" });
  await workbook.waitFor();
  await assertTransferIcons(page, "workbook-transfer-icons-desktop-believer");
  assert(
    await page.getByRole("heading", { name: "Hồ sơ thuộc viên", exact: true }).isVisible(),
    "workbook-visible-sheet-title",
  );
  assert(
    (
      await workbook
        .locator("thead th")
        .evaluateAll((headers) =>
          headers.map((header) => (header.querySelector("button") ?? header).textContent?.trim()),
        )
    ).join("|") ===
      "|Họ và tên|Giới tính|Ngày sinh|Tuổi|Điện thoại|Tình trạng tín hữu|Sinh hoạt|Khu vực|Gia đình|Ban sinh hoạt|Ban phục vụ|Tình trạng Báp-têm|Ngày Báp-têm|Nơi Báp-têm|Ngày đầu đến Hội Thánh|Ngày tin Chúa|Người giới thiệu|Người chăm sóc",
    "workbook-visible-column-headers",
  );
  assert(
    (await page.getByRole("tab").allTextContents()).join("|") ===
      "Thuộc viên|Thân hữu|Chăm sóc|Lễ nghi|Hôn phối|Tang lễ|Users|Gia đình|Lịch giảng và sinh hoạt|Chương trình ban|Cầu thay",
    "workbook-visible-text-tabs",
  );
  await page.getByRole("button", { name: "Thêm dòng", exact: true }).click();
  await workbook.getByLabel("Họ và tên", { exact: true }).fill("An Minh");
  await workbook.getByLabel("Điện thoại", { exact: true }).fill("0900000123");
  await workbook.getByLabel("Giới tính", { exact: true }).selectOption("female");
  await workbook.getByLabel("Ngày sinh", { exact: true }).fill("2001-02-03");
  await workbook.getByLabel("Tình trạng tín hữu", { exact: true }).selectOption("excommunicated");
  const familySearch = workbook.getByLabel("Tìm gia đình", { exact: true });
  const addFamily = workbook.getByRole("button", { name: "Thêm Gia đình Minh", exact: true });
  await familySearch.fill("Gia đình Minh");
  await addFamily.waitFor();
  await familySearch.fill("Gia đình Minh ");
  await addFamily.click();
  await workbook.getByLabel("Tìm khu vực", { exact: true }).fill("Khu vực An");
  await workbook.getByRole("button", { name: "Khu vực An Bình", exact: true }).click();
  await workbook.getByLabel("Tìm ban sinh hoạt", { exact: true }).fill("Ban sinh hoạt Minh");
  await workbook.getByRole("button", { name: "Thêm Ban sinh hoạt Minh", exact: true }).click();
  await workbook.getByRole("button", { name: "Bỏ chọn Ban sinh hoạt Minh" }).waitFor();
  await workbook.getByLabel("Tìm ban phục vụ", { exact: true }).fill("Ban phục vụ An");
  await workbook.getByRole("button", { name: "Thêm Ban phục vụ An", exact: true }).click();
  await workbook.getByRole("button", { name: "Bỏ chọn Ban phục vụ An" }).waitFor();
  await workbook.getByRole("button", { name: "Lưu", exact: true }).click();
  const created = workbook.locator("tbody tr").filter({ hasText: "An Minh" });
  await created.waitFor();
  assert(
    /Khu vực An Bình.*Gia đình Minh.*Ban sinh hoạt Minh.*Ban phục vụ An/s.test(
      (await created.textContent()) ?? "",
    ),
    "workbook-inline-create-date-choice-phone",
  );
  const findCreatedMember = async () =>
    (await api(`${members}?q=${encodeURIComponent("An Minh")}`)).payload.data.items.find(
      (item: { fullName: string }) => item.fullName === "An Minh",
    );
  const beforeFamilyEdit = await findCreatedMember();
  await created.locator('td[data-column="family"]').press("Enter");
  const familyCellEditor = page.getByRole("dialog", { name: "Sửa ô Gia đình", exact: true });
  await familyCellEditor
    .getByRole("textbox", { name: "Tìm gia đình", exact: true })
    .fill("Gia đình Minh mở rộng");
  await familyCellEditor
    .getByRole("button", { name: "Thêm Gia đình Minh mở rộng", exact: true })
    .click();
  await familyCellEditor
    .getByRole("textbox", { name: "Tìm khu vực", exact: true })
    .fill("Khu vực An");
  await familyCellEditor.getByRole("button", { name: "Khu vực An Bình", exact: true }).click();
  assert(
    (await findCreatedMember()).version === beforeFamilyEdit.version &&
      (await created.getAttribute("data-editing")) === null,
    "workbook-adding-family-and-selecting-area-stays-within-the-one-cell-editor",
  );
  await page.getByRole("heading", { name: "Hồ sơ thuộc viên", exact: true }).click();
  await familyCellEditor.waitFor({ state: "hidden" });
  await created.getByText("Gia đình Minh mở rộng", { exact: true }).waitFor();
  const afterFamilyEdit = await findCreatedMember();
  assert(
    afterFamilyEdit.family.name === "Gia đình Minh mở rộng" &&
      afterFamilyEdit.family.areaName === "Khu vực An Bình" &&
      afterFamilyEdit.phone === beforeFamilyEdit.phone,
    "workbook-inline-custom-family-lookup-saves-family-and-preserves-other-fields",
  );
  await created.locator('td[data-column="fullName"]').focus();
  await page.keyboard.press("ArrowRight");
  assert(
    await created
      .locator('td[data-column="gender"]')
      .evaluate((cell) => cell === document.activeElement),
    "workbook-keyboard-cell-focus",
  );
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowLeft");
  assert(
    await created
      .locator('td[data-column="fullName"]')
      .evaluate((cell) => cell === document.activeElement),
    "workbook-keyboard-keeps-the-first-data-cell-before-frozen-actions",
  );

  const sortName = workbook.getByRole("button", { name: "Họ và tên", exact: true });
  await sortName.press("Enter");
  await workbook.locator('thead [aria-sort="descending"]').waitFor();
  await page.waitForFunction(
    () => document.querySelectorAll(".workbook-grid tbody tr").length === 25,
  );
  assert(
    await sortName.evaluate((button) => button === document.activeElement),
    "workbook-sort-retains-focus",
  );
  assert(
    !(await workbook.locator("tbody tr").first().textContent())?.includes("An Minh"),
    "workbook-global-sort-first-page",
  );
  await page.getByRole("button", { name: "Xem thêm", exact: true }).click();
  await created.waitFor();
  const phoneGrip = workbook.getByRole("button", {
    name: "Di chuyển cột Điện thoại",
    exact: false,
  });
  const nameHeader = workbook
    .locator("thead th")
    .filter({ has: page.getByRole("button", { name: "Họ và tên", exact: true }) });
  await phoneGrip.hover();
  await phoneGrip.dragTo(nameHeader);
  assert(
    (await workbook
      .locator("thead th[data-column]")
      .first()
      .getByRole("button")
      .first()
      .textContent()) === "Điện thoại",
    "workbook-column-drag",
  );
  await phoneGrip.press("Alt+ArrowRight");
  assert(
    (await workbook
      .locator("thead th[data-column]")
      .first()
      .getByRole("button")
      .first()
      .textContent()) === "Họ và tên",
    "workbook-column-keyboard-reorder",
  );

  await page.setViewportSize({ width: 1050, height: 800 });
  const actionsOnly = await workbook.evaluate(async (grid) => {
    const scroller = grid.parentElement as HTMLElement;
    const first = grid.querySelector("tbody tr:first-child td:first-child") as HTMLElement;
    const adjacent = grid.querySelector("tbody tr:first-child td[data-column]") as HTMLElement;
    scroller.scrollLeft = 0;
    await new Promise(requestAnimationFrame);
    const actionsStart = first.getBoundingClientRect().left;
    const dataStart = adjacent.getBoundingClientRect().left;
    scroller.scrollLeft = 220;
    await new Promise(requestAnimationFrame);
    return {
      scroll: scroller.scrollLeft,
      actionsDelta: Math.abs(first.getBoundingClientRect().left - actionsStart),
      dataDelta: Math.abs(adjacent.getBoundingClientRect().left - dataStart),
    };
  });
  assert(
    actionsOnly.scroll > 0 && actionsOnly.actionsDelta < 2 && actionsOnly.dataDelta > 100,
    "workbook-actions-frozen-with-no-data-columns-pinned",
  );
  await page.getByRole("button", { name: "Sắp xếp và ghim bảng" }).click();
  const workbookOptions = page.getByRole("dialog", { name: "Sắp xếp và ghim bảng" });
  await workbookOptions.getByLabel("Số hàng đầu cần ghim").selectOption("1");
  await workbookOptions.getByLabel("Số cột bên trái cần ghim").selectOption("1");
  await workbookOptions.getByRole("button", { name: "Đóng", exact: true }).click();
  const freeze = await page.locator(".workbook-grid-scroll").evaluate(async (scroller) => {
    scroller.scrollTo(0, 0);
    await new Promise(requestAnimationFrame);
    const pinnedRow = scroller.querySelector(
      "tbody tr:first-child td:first-of-type",
    ) as HTMLElement;
    const pinnedHeader = scroller.querySelector("thead th:first-of-type") as HTMLElement;
    const data = scroller.querySelector("tbody tr:first-child td[data-column]") as HTMLElement;
    const before = pinnedRow.getBoundingClientRect(),
      dataBefore = data.getBoundingClientRect(),
      header = pinnedHeader.getBoundingClientRect();
    scroller.scrollTo(220, 180);
    await new Promise(requestAnimationFrame);
    const after = pinnedRow.getBoundingClientRect(),
      headerAfter = pinnedHeader.getBoundingClientRect();
    return {
      x: scroller.scrollLeft,
      y: scroller.scrollTop,
      dx: Math.abs(before.x - after.x),
      dy: Math.abs(before.y - after.y),
      headerDelta: Math.abs(header.y - headerAfter.y),
      dataDelta: Math.abs(data.getBoundingClientRect().left - dataBefore.left),
      dataGap: Math.abs(data.getBoundingClientRect().left - after.right),
    };
  });
  spacingEvidence.push({ check: "workbook-frozen-offsets", ...freeze });
  assert(
    freeze.x > 0 &&
      freeze.y > 0 &&
      freeze.dx < 2 &&
      freeze.dy < 2 &&
      freeze.headerDelta < 2 &&
      freeze.dataDelta < 2 &&
      freeze.dataGap < 2,
    "workbook-freeze-actual-scroll-geometry",
  );
  await page.screenshot({ path: `${evidence}/workbook-actions-frozen.png` });

  assert(
    (
      await api(members, {
        ...seed("Bình An"),
        type: "visitor",
        membership: null,
        visitor: {
          stage: "new",
          firstVisit: null,
          believedOn: null,
          referrer: null,
          caregiverId: null,
        },
      })
    ).status === 201,
    "workbook-create-visitor-seed",
  );
  const globalSearch = page.getByRole("searchbox", { name: "Tìm trong các sheet" });
  await globalSearch.fill("An");
  await page.getByRole("button", { name: "An Minh", exact: true }).waitFor();
  await page.getByRole("button", { name: "Bình An", exact: true }).click();
  await page
    .getByRole("grid", { name: "Hồ sơ thân hữu" })
    .getByText("Bình An", { exact: true })
    .waitFor();
  assert(true, "workbook-global-search-across-sheets-and-select");
  const selectedLabel = await page
    .locator(".profile-workbook-body .profile-workbook-actions")
    .first()
    .textContent();
  assert(
    selectedLabel?.includes("Bình An") && !selectedLabel.includes("TH-"),
    "workbook-search-selection-shows-name",
  );
  await assertTransferIcons(page, "workbook-transfer-icons-desktop-visitor");
  await page.getByRole("button", { name: "Xuất", exact: true }).click();
  const exporter = page.getByRole("dialog", { name: "Xuất dữ liệu hồ sơ" });
  await exporter.getByRole("button", { name: "Xem trước xuất", exact: true }).click();
  await exporter.getByText(/^1 hồ sơ ·/).waitFor();
  await exporter.getByRole("button", { name: "Tạo file", exact: true }).click();
  await exporter.getByText(/Đã tạo file cố định: 1 hồ sơ/).waitFor();
  await exporter.getByRole("button", { name: "Đóng", exact: true }).click();
  await page.getByRole("button", { name: "Nhập", exact: true }).click();
  const importer = page.getByRole("dialog", { name: "Nhập dữ liệu hồ sơ" });
  await importer.getByLabel("File CSV/XLSX", { exact: true }).setInputFiles({
    name: "than-huu.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("fullName\r\nHồ sơ nhập từ bảng\r\n"),
  });
  await importer.getByRole("button", { name: "Kiểm tra file", exact: true }).click();
  await importer.getByRole("button", { name: "Xem trước phần chưa ghi", exact: true }).click();
  await importer.getByRole("button", { name: "Xác nhận nhập phần còn lại", exact: true }).click();
  await importer.getByText("Đã tạo", { exact: true }).first().waitFor();
  const imported = await db.db.collection("members").findOne({
    churchId: new ObjectId(church.id),
    fullName: "Hồ sơ nhập từ bảng",
  });
  assert(
    imported?.type === "visitor" && imported.familyId === null,
    "workbook-imports-sparse-profile-to-active-sheet",
  );
  await importer.getByRole("button", { name: "Đóng", exact: true }).click();
  assert(true, "workbook-reuses-exchange-and-exports-selected-record");

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileRow = page.getByRole("region", { name: "Bình An", exact: true });
  assert(
    (await page.getByRole("heading", { name: "Hồ sơ thân hữu", exact: true }).isVisible()) &&
      (await mobileRow.getByText("Điện thoại", { exact: true }).isVisible()) &&
      (await mobileRow.locator("dt").allTextContents()).join("|") ===
        "Họ và tên|Giới tính|Ngày sinh|Tuổi|Điện thoại|Sinh hoạt|Khu vực|Gia đình|Ban sinh hoạt|Ban phục vụ|Ngày đầu đến Hội Thánh|Người giới thiệu|Người chăm sóc",
    "workbook-mobile-visible-sheet-and-field-labels",
  );
  await page.getByRole("button", { name: "Thao tác bảng", exact: true }).click();
  const mobileTools = page.getByRole("dialog", { name: "Thao tác bảng" });
  await assertTransferIcons(mobileTools, "workbook-transfer-icons-mobile-visitor");
  const menuIconsAlign = await mobileTools.evaluate((dialog) => {
    const tools = Array.from(dialog.querySelectorAll("button")).filter((button) =>
      ["Nhập", "Xuất"].includes(button.textContent?.trim() ?? ""),
    );
    return (
      tools.every((button) => {
        const glyph = button.querySelector("svg");
        const inset = parseFloat(getComputedStyle(button).paddingInlineStart);
        return (
          glyph &&
          Math.abs(
            glyph.getBoundingClientRect().left - button.getBoundingClientRect().left - inset,
          ) <= 2
        );
      }) && tools.length === 2
    );
  });
  assert(menuIconsAlign, "workbook-transfer-mobile-menu-start-aligned");
  await mobileTools.screenshot({ path: `${evidence}/workbook-transfer-390-light.png` });
  await mobileTools.getByRole("button", { name: "Nhập", exact: true }).click();
  await importer.getByLabel("File CSV/XLSX", { exact: true }).waitFor();
  await importer.getByRole("button", { name: "Đóng", exact: true }).click();
  assert(true, "workbook-mobile-tools-open-import");
  await mobileRow.getByRole("button", { name: "Sửa dòng Bình An", exact: true }).click();
  await mobileRow.getByLabel("Điện thoại", { exact: true }).fill("0900000456");
  assert(
    await mobileRow.getByRole("button", { name: "Hủy", exact: true }).isVisible(),
    "workbook-mobile-visible-cancel",
  );
  await assertComposition(page, "workbook-mobile-editor", assert, evidence);
  await page.screenshot({ path: `${evidence}/workbook-mobile-edit-390-light.png` });
  await mobileRow.getByRole("button", { name: "Lưu", exact: true }).click();
  await mobileRow.getByText("0900000456", { exact: true }).waitFor();
  await assertActionPopup("success", "Đã lưu.", "popup-workbook-mobile-save");
  await page.screenshot({ path: `${evidence}/popup-workbook-mobile-light.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  const workbookHeader = page.locator(".profile-workbook-header");
  const mobileWithPopup = await popupGeometry(workbookHeader, mobileRow);
  await page.screenshot({ path: `${evidence}/popup-workbook-mobile-dark.png` });
  await dismissActionPopup();
  const mobileAfterPopup = await popupGeometry(workbookHeader, mobileRow);
  spacingEvidence.push({ check: "popup-workbook-mobile", mobileWithPopup, mobileAfterPopup });
  assert(
    JSON.stringify(mobileWithPopup) === JSON.stringify(mobileAfterPopup),
    "popup-keeps-mobile-rows-in-place",
  );
  await page.emulateMedia({ colorScheme: "light" });
  assert(true, "workbook-mobile-edit-one-row");
  const longName = "An ghé thăm vào thứ Bảy tuần tới, liên hệ lại với gia đình trước khi đến";
  const longToken = "a".repeat(100);
  assert((await api(members, seed(longName))).status === 201, "workbook-long-profile-seed");
  assert((await api(members, seed(longToken))).status === 201, "workbook-unbroken-profile-seed");
  await page.getByRole("tab", { name: "Thân hữu", exact: true }).press("ArrowLeft");
  const longMobileRow = page.getByRole("region", { name: longName, exact: true });
  const longMobileText = longMobileRow.locator("dd .workbook-cell-text[data-truncated]").first();
  await longMobileText.waitFor();
  const mobileText = await longMobileText.locator(":scope > span").first().textContent();
  assert(
    !!mobileText?.endsWith("...") &&
      longName
        .split(" ")
        .some((_, index, words) => `${words.slice(0, index + 1).join(" ")}...` === mobileText),
    "workbook-long-mobile-label-ends-at-word",
  );
  await longMobileRow.getByRole("button", { name: `Sửa dòng ${longName}`, exact: true }).click();
  const fullMobileEditor = longMobileRow.getByRole("textbox", { name: "Họ và tên", exact: true });
  assert(
    (await fullMobileEditor.inputValue()) === longName,
    "workbook-mobile-editor-shows-original-text",
  );
  assert(
    await fullMobileEditor.evaluate((node) => {
      const input = node as HTMLTextAreaElement;
      return (
        input.tagName === "TEXTAREA" &&
        input.scrollHeight <= input.clientHeight + 1 &&
        input.clientHeight >
          (Number.parseFloat(getComputedStyle(input).lineHeight) ||
            Number.parseFloat(getComputedStyle(input).fontSize) * 1.2) *
            2
      );
    }),
    "workbook-mobile-editor-grows-to-show-wrapped-text",
  );
  await page.screenshot({ path: `${evidence}/workbook-text-mobile-edit.png` });
  await longMobileRow.getByRole("button", { name: "Hủy", exact: true }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  const longRow = workbook.locator("tbody tr").filter({ hasText: longName });
  const shortRow = workbook.locator("tbody tr").filter({ hasText: "An Minh" });
  await page.emulateMedia({ forcedColors: "active" });
  const longCell = longRow.locator('td[data-column="fullName"] .workbook-cell-text');
  const tokenRow = workbook.locator("tbody tr").filter({ hasText: longToken });
  const tokenCell = tokenRow.locator('td[data-column="fullName"] .workbook-cell-text');
  const visible = longCell.locator(":scope > span").first();
  const header = workbook.locator('th[data-column="fullName"]');
  await longCell.waitFor();
  const threshold = await longCell.evaluate((node) => {
    const style = getComputedStyle(node);
    const probe = document.createElement("span");
    probe.style.font = style.font;
    probe.style.position = "fixed";
    probe.style.whiteSpace = "nowrap";
    document.body.append(probe);
    const width = (text: string) => {
      probe.textContent = text;
      return probe.getBoundingClientRect().width;
    };
    const padding = getComputedStyle(node.parentElement as Element);
    const inset =
      Number.parseFloat(padding.paddingInlineStart) + Number.parseFloat(padding.paddingInlineEnd);
    const below = Math.floor(width("An ghé thăm vào th...") + inset + 1);
    const above = Math.ceil(width("An ghé thăm vào thứ...") + inset + 1);
    probe.remove();
    return { below, above };
  });
  await header.evaluate((el, value) => {
    (el as HTMLElement).style.inlineSize = `${value}px`;
  }, threshold.below);
  await page.waitForFunction(() =>
    Array.from(
      document.querySelectorAll(
        'td[data-column="fullName"] .workbook-cell-text > span:first-child',
      ),
    ).some((el) => el.textContent === "An ghé thăm vào..."),
  );
  assert(
    (await visible.textContent()) === "An ghé thăm vào...",
    "workbook-clipping-falls-back-to-complete-word",
  );
  await header.evaluate((el, value) => {
    (el as HTMLElement).style.inlineSize = `${value}px`;
  }, threshold.above);
  await page.waitForFunction(() =>
    Array.from(
      document.querySelectorAll(
        'td[data-column="fullName"] .workbook-cell-text > span:first-child',
      ),
    ).some((el) => el.textContent === "An ghé thăm vào thứ..."),
  );
  assert(
    (await visible.textContent()) === "An ghé thăm vào thứ...",
    "workbook-width-change-keeps-the-complete-word",
  );
  assert(
    /^a+\.\.\.$/.test((await tokenCell.locator(":scope > span").first().textContent()) ?? ""),
    "workbook-unbroken-token-cuts-by-character",
  );
  const height = (row: Locator) => row.evaluate((el) => el.getBoundingClientRect().height);
  assert(
    Math.abs((await height(longRow)) - (await height(shortRow))) <= 1 &&
      Math.abs((await height(tokenRow)) - (await height(shortRow))) <= 1,
    "workbook-long-text-keeps-desktop-row-height",
  );
  await page.emulateMedia({ forcedColors: "none" });
  const nameCell = longRow.locator('td[data-column="fullName"]');
  await nameCell.locator(".workbook-canvas-text").waitFor();
  await page.screenshot({ path: `${evidence}/workbook-text-desktop-view.png` });
  await nameCell.click();
  const nameDialog = page.getByRole("dialog", { name: "Sửa ô Họ và tên", exact: true });
  assert(
    (await nameCell.getAttribute("aria-selected")) === "true" &&
      (await nameDialog.count()) === 0 &&
      (await workbook.locator("tbody tr[data-editing]").count()) === 0,
    "workbook-single-click-selects-without-editing",
  );
  const beforeNameEdit = await height(longRow);
  await nameCell.dblclick();
  const fullEditor = nameDialog.getByRole("textbox", { name: "Họ và tên", exact: true });
  await fullEditor.waitFor();
  assert(
    (await fullEditor.inputValue()) === longName,
    "workbook-desktop-editor-shows-original-text",
  );
  assert(
    await fullEditor.evaluate((node) => {
      const input = node as HTMLTextAreaElement;
      return (
        input.tagName === "TEXTAREA" &&
        input.scrollHeight <= input.clientHeight + 1 &&
        input.clientHeight >
          (Number.parseFloat(getComputedStyle(input).lineHeight) ||
            Number.parseFloat(getComputedStyle(input).fontSize) * 1.2) *
            2
      );
    }),
    "workbook-desktop-editor-wraps-full-text",
  );
  assert(
    (await nameDialog.getByRole("textbox").count()) === 1 &&
      (await workbook.locator("tbody tr[data-editing]").count()) === 0 &&
      Math.abs((await height(longRow)) - beforeNameEdit) <= 1,
    "workbook-name-editor-leaves-row-at-original-height",
  );
  await page.screenshot({ path: `${evidence}/workbook-text-desktop-edit.png` });
  const corrected = `${longName} vào buổi sáng`;
  await fullEditor.fill(corrected);
  await fullEditor.press("Escape");
  assert(
    (await nameDialog.count()) === 0 &&
      (await nameCell.evaluate((node) => node === document.activeElement)) &&
      (await nameCell.getAttribute("title")) === longName,
    "workbook-escape-discards-cell-draft-and-restores-focus",
  );
  await page.keyboard.press("Enter");
  assert(
    (await fullEditor.inputValue()) === longName,
    "workbook-enter-reopens-original-cell-value",
  );
  await fullEditor.fill(corrected);
  await fullEditor.press("Tab");
  const dismissName = nameDialog.getByRole("button", { name: "Hủy sửa ô", exact: true });
  assert(
    (await nameDialog.getByRole("button").count()) === 1 &&
      (await dismissName.evaluate((node) => node === document.activeElement)) &&
      (await fullEditor.inputValue()) === corrected,
    "workbook-editor-has-only-a-compact-cancel-and-tabbing-inside-keeps-draft",
  );
  await fullEditor.press("Enter");
  await workbook
    .locator('td[data-column="fullName"] .workbook-canvas-text')
    .filter({ hasText: corrected })
    .first()
    .waitFor();
  const stored = await api(`${members}?q=${encodeURIComponent(corrected)}`);
  assert(
    stored.payload.data.items.some((item: { fullName: string }) => item.fullName === corrected),
    "workbook-enter-leaves-field-and-saves-full-value-without-dots",
  );
  await header.evaluate((el) => {
    (el as HTMLElement).style.removeProperty("inline-size");
  });
  const savedProfile = stored.payload.data.items.find(
    (item: { fullName: string }) => item.fullName === corrected,
  );
  const phoneCell = longRow.locator('td[data-column="phone"]');
  await nameCell.dblclick();
  await fullEditor.fill("");
  const phoneBox = await phoneCell.boundingBox();
  if (!phoneBox) throw new Error("Missing telephone cell beside editor");
  await phoneCell.click({ position: { x: phoneBox.width - 12, y: phoneBox.height / 2 } });
  await nameDialog.waitFor({ state: "hidden" });
  const invalidNameCell = workbook.locator('td[data-column="fullName"][data-cell-error]');
  const undoName = invalidNameCell.getByRole("button", {
    name: "Hoàn tác ô Họ và tên",
    exact: true,
  });
  assert(
    (await invalidNameCell.getAttribute("aria-invalid")) === "true" &&
      (await invalidNameCell
        .locator("..")
        .locator('td[data-column="phone"]')
        .getAttribute("aria-selected")) === "true" &&
      (await undoName.isVisible()) &&
      (await api(`${members}/${savedProfile.id}`)).payload.data.version === savedProfile.version,
    "workbook-invalid-name-blur-closes-editor-without-writing",
  );
  await invalidNameCell.hover();
  await undoName.click();
  await invalidNameCell.waitFor({ state: "detached" });
  assert(
    (await nameCell.getAttribute("title")) === corrected,
    "workbook-undo-in-view-restores-saved-name",
  );
  await nameCell.dblclick();
  await fullEditor.fill("  ");
  await fullEditor.blur();
  await invalidNameCell.dblclick();
  assert(
    (await nameDialog.getAttribute("data-cell-error")) === "true" &&
      (await fullEditor.inputValue()) === "  ",
    "workbook-invalid-draft-reopens-with-original-input",
  );
  const repairedName = `${corrected}.`;
  await fullEditor.fill(repairedName);
  const desktopBeforePopup = await popupGeometry(workbookHeader, shortRow, longRow);
  await fullEditor.blur();
  await nameDialog.waitFor({ state: "hidden" });
  await invalidNameCell.waitFor({ state: "detached" });
  await assertActionPopup("success", "Đã lưu.", "popup-workbook-desktop-save");
  const desktopWithPopup = await popupGeometry(workbookHeader, shortRow, longRow);
  await workbookHeader.getByRole("button", { name: "Thêm dòng", exact: true }).click({
    trial: true,
    timeout: 1500,
  });
  assert(await actionFeedback.isVisible(), "popup-leaves-add-row-clickable");
  await page.screenshot({ path: `${evidence}/popup-workbook-desktop-light.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: `${evidence}/popup-workbook-desktop-dark.png` });
  await page.emulateMedia({ colorScheme: "light" });
  const pinnedPopup = await page.locator(".workbook-grid-scroll").evaluate((scroller) => {
    const start = scroller.scrollTop;
    const toast = document.querySelector("[data-action-feedback=success]");
    const before = toast?.getBoundingClientRect();
    scroller.scrollTop = start + 100;
    const moved = scroller.scrollTop !== start;
    const after = toast?.getBoundingClientRect();
    scroller.scrollTop = start;
    return moved && !!before && !!after && before.x === after.x && before.y === after.y;
  });
  assert(pinnedPopup, "popup-keeps-viewport-position-while-workbook-scrolls");
  await page.mouse.move(0, 0);
  await actionFeedback.waitFor({ state: "hidden", timeout: 7500 });
  assert(true, "popup-success-auto-dismisses");
  const desktopAfterPopup = await popupGeometry(workbookHeader, shortRow, longRow);
  spacingEvidence.push({
    check: "popup-workbook-desktop",
    desktopBeforePopup,
    desktopWithPopup,
    desktopAfterPopup,
  });
  assert(
    JSON.stringify(desktopBeforePopup) === JSON.stringify(desktopWithPopup) &&
      JSON.stringify(desktopWithPopup) === JSON.stringify(desktopAfterPopup),
    "popup-keeps-desktop-rows-in-place",
  );
  assert(
    (await api(`${members}/${savedProfile.id}`)).payload.data.fullName === repairedName,
    "workbook-corrected-draft-autosaves-and-clears-error",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    (await page
      .getByRole("tab", { name: "Thuộc viên", exact: true })
      .getAttribute("aria-selected")) === "true",
    "workbook-keyboard-sheet-switch",
  );
  await page.getByRole("button", { name: "Thao tác bảng", exact: true }).click();
  await assertTransferIcons(mobileTools, "workbook-transfer-icons-mobile-believer");
  await mobileTools.getByRole("button", { name: "Đóng", exact: true }).click();
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 901, 900, 560, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const workbookLayout = await page.evaluate(() => {
        const mobile = document.querySelector(".profile-workbook-mobile") as HTMLElement;
        const body = document.querySelector(".profile-workbook-body") as HTMLElement;
        const header = document.querySelector(".profile-workbook-header") as HTMLElement;
        const search = header.querySelector('input[type="search"]') as HTMLElement;
        const actions = header.querySelector(".profile-workbook-header-actions") as HTMLElement;
        return {
          noPageOverflow:
            document.documentElement.scrollWidth <= innerWidth &&
            body.scrollWidth <= body.clientWidth + 1,
          mobile: !!mobile.getClientRects().length,
          searchFits: search.getBoundingClientRect().right <= innerWidth,
          headerGap: actions.getBoundingClientRect().top - search.getBoundingClientRect().bottom,
        };
      });
      spacingEvidence.push({ check: "workbook-responsive", theme, width, ...workbookLayout });
      assert(
        workbookLayout.noPageOverflow &&
          workbookLayout.mobile === width <= 900 &&
          workbookLayout.searchFits,
        `workbook-responsive-${theme}-${width}`,
      );
      if (width <= 900)
        assert(workbookLayout.headerGap >= 5.5, `workbook-search-header-gap-${theme}-${width}`);
      if (width === 1440 || width === 390)
        await page.screenshot({ path: `${evidence}/workbook-${width}-${theme}.png` });
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("tab", { name: "Chăm sóc", exact: true }).click();
  const careGrid = page.getByRole("grid", { name: "Ca thăm viếng" });
  await careGrid.waitFor();
  assert(
    (
      await careGrid
        .locator("th")
        .evaluateAll((headers) =>
          headers.map((header) => (header.querySelector("button") ?? header).textContent?.trim()),
        )
    ).join("|") ===
      "|Người hoặc gia đình|Nhu cầu|Nội dung chăm sóc|Mức ưu tiên|Ngày giờ hẹn|Người phụ trách|Tình trạng",
    "g2-care-case-visible-columns",
  );
  await page.getByRole("button", { name: "Thêm dòng", exact: true }).click();
  await careGrid.getByLabel("Tìm người hoặc gia đình", { exact: true }).fill("An Minh");
  await careGrid.getByRole("button", { name: /^An Minh/ }).click();
  await careGrid.getByLabel("Nội dung chăm sóc", { exact: true }).fill("Ghé thăm và cầu nguyện");
  await careGrid.getByLabel("Ngày giờ hẹn", { exact: true }).fill("2026-12-26");
  await careGrid.getByLabel("Giờ hẹn", { exact: true }).fill("15:30");
  await careGrid.getByLabel("Tình trạng", { exact: true }).selectOption("completed");
  await careGrid.getByRole("button", { name: "Lưu dòng" }).click();
  await careGrid.getByText("26/12/2026 15:30", { exact: true }).waitFor();
  assert(
    await careGrid.getByText("Hoàn tất", { exact: true }).isVisible(),
    "g2-care-case-complete-without-visits",
  );
  const casePath = `${base}/workbook/cases`;
  const readCase = async () => (await api(casePath)).payload.data.items[0];
  const caseBefore = await readCase();
  const rowCase = careGrid.locator("tbody tr").filter({ hasText: "An Minh" });
  const actions = rowCase.locator("td.workbook-grid-actions");
  const actionsBefore = await actions
    .locator("button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  const caseWrites: string[] = [];
  const trackCaseWrite = (request: BrowserRequest) => {
    if (request.method() === "PATCH" && request.url().endsWith(`/${casePath}/${caseBefore.id}`))
      caseWrites.push(request.url());
  };
  page.on("request", trackCaseWrite);

  await rowCase.locator('td[data-column="appointment"]').press("Enter");
  const appointment = page.getByRole("dialog", { name: "Sửa ô Ngày giờ hẹn", exact: true });
  const dateControl = appointment.getByLabel("Ngày giờ hẹn", { exact: true });
  const timeControl = appointment.getByLabel("Giờ hẹn", { exact: true });
  await dateControl.waitFor();
  await dateControl.fill("2026-12-27");
  await timeControl.focus();
  await timeControl.fill("16:45");
  assert(
    (await dateControl.inputValue()) === "2026-12-27" &&
      (await timeControl.inputValue()) === "16:45" &&
      caseWrites.length === 0 &&
      (await rowCase.getAttribute("data-editing")) === null &&
      JSON.stringify(
        await actions
          .locator("button")
          .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label"))),
      ) === JSON.stringify(actionsBefore),
    "g2-datetime-switches-controls-within-one-cell-and-leaves-row-actions-in-place",
  );
  await page.screenshot({ path: `${evidence}/workbook-inline-datetime.png` });
  await rowCase.locator('td[data-column="description"]').click();
  await appointment.waitFor({ state: "hidden" });
  await rowCase.getByText("27/12/2026 16:45", { exact: true }).waitFor();
  const dateSaved = await readCase();
  assert(
    Number(caseWrites.length) === 1 &&
      dateSaved.cells.appointment === "2026-12-27T16:45" &&
      dateSaved.cells.description === caseBefore.cells.description &&
      dateSaved.cells.state === caseBefore.cells.state,
    "g2-datetime-autosaves-once-on-exit-and-preserves-other-cells",
  );

  await rowCase.locator('td[data-column="assignee"]').dblclick();
  const lookup = page.getByRole("dialog", { name: "Sửa ô Người phụ trách", exact: true });
  const assigneeSearch = lookup.getByRole("textbox", { name: "Tìm người phụ trách", exact: true });
  await assigneeSearch.fill("Bình An");
  const assigneeOption = lookup.getByRole("button", { name: /^Bình An/ });
  await assigneeOption.waitFor();
  await page.screenshot({ path: `${evidence}/workbook-inline-custom-ddl.png` });
  await assigneeOption.click();
  await lookup.getByRole("button", { name: "Bỏ chọn Bình An", exact: true }).waitFor();
  assert(
    (await assigneeSearch.evaluate((node) => node === document.activeElement)) &&
      Number(caseWrites.length) === 1 &&
      (await rowCase.getAttribute("data-editing")) === null &&
      JSON.stringify(
        await actions
          .locator("button")
          .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label"))),
      ) === JSON.stringify(actionsBefore),
    "g2-lookup-selection-stays-inside-cell-editor-and-leaves-row-actions-in-place",
  );
  await rowCase.locator('td[data-column="description"]').click();
  await lookup.waitFor({ state: "hidden" });
  await rowCase.getByText("Bình An", { exact: true }).waitFor();
  const assigneeSaved = await readCase();
  assert(
    Number(caseWrites.length) === 2 &&
      assigneeSaved.cells.assignee.label === "Bình An" &&
      assigneeSaved.cells.appointment === dateSaved.cells.appointment,
    "g2-custom-ddl-autosaves-once-and-preserves-the-datetime",
  );
  await rowCase.locator('td[data-column="assignee"]').press("Enter");
  await assigneeSearch.fill("An Minh");
  await lookup.getByRole("button", { name: /^An Minh/ }).click();
  const caseConcurrent = await api(
    `${casePath}/${assigneeSaved.id}`,
    {
      cells: { ...assigneeSaved.cells, priority: "high" },
    },
    assigneeSaved.version,
  );
  assert(caseConcurrent.status === 200, "g2-inline-lookup-concurrent-case-write-succeeds");
  const rejectedLookup = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/${casePath}/${assigneeSaved.id}`) &&
      response.request().method() === "PATCH",
  );
  await rowCase.locator('td[data-column="description"]').click();
  assert((await rejectedLookup).status() === 412, "g2-inline-lookup-stale-write-is-rejected");
  await lookup.waitFor({ state: "hidden" });
  const rejectedCell = rowCase.locator('td[data-column="assignee"][data-cell-error]');
  await rejectedCell.getByText("An Minh", { exact: true }).waitFor();
  await rejectedCell.press("Enter");
  await lookup.getByRole("button", { name: "Bỏ chọn An Minh", exact: true }).waitFor();
  assert(
    (await lookup.getAttribute("data-cell-error")) === "true",
    "g2-reopened-lookup-keeps-typed-selection",
  );
  await lookup.getByRole("button", { name: "Hoàn tác", exact: true }).click();
  await lookup.waitFor({ state: "hidden" });
  await rowCase.getByText("Bình An", { exact: true }).waitFor();
  assert(
    (await readCase()).cells.priority === "high",
    "g2-lookup-undo-keeps-concurrent-case-change",
  );
  page.off("request", trackCaseWrite);
  await careGrid.getByRole("button", { name: "Người hoặc gia đình", exact: true }).click();
  await page.screenshot({ path: `${evidence}/g2-care-desktop.png` });
  await page.getByRole("tab", { name: "Lần thăm", exact: true }).click();
  const visitGrid = page.getByRole("grid", { name: "Lần thăm" });
  await visitGrid.waitFor();
  await page.getByRole("button", { name: "Thêm dòng", exact: true }).click();
  await visitGrid.getByLabel("Tìm ca thăm viếng", { exact: true }).fill("An Minh");
  await visitGrid.getByRole("button", { name: /An Minh.*Ghé thăm/ }).click();
  await visitGrid.getByLabel("Kết quả", { exact: true }).selectOption("visited");
  await visitGrid.getByLabel("Ghi chú", { exact: true }).fill("Đã hỏi thăm.");
  await visitGrid.getByRole("button", { name: "Lưu dòng" }).click();
  await visitGrid.getByText("Đã hỏi thăm.", { exact: true }).waitFor();
  assert(true, "g2-add-visit-to-closed-case");
  const entries = `${base}/workbook/entries`;
  const firstVisit = (await api(entries)).payload.data.items.find(
    (item: { cells: { note: string } }) => item.cells.note === "Đã hỏi thăm.",
  );
  const noteCell = visitGrid
    .locator("tbody tr")
    .filter({ hasText: "Đã gặp" })
    .locator('td[data-column="note"]');
  const visitHeight = await height(noteCell.locator(".."));
  const noteDialog = page.getByRole("dialog", { name: "Sửa ô Ghi chú", exact: true });
  const noteEditor = noteDialog.getByRole("textbox", { name: "Ghi chú", exact: true });
  await noteCell.click();
  await page.keyboard.press("ArrowLeft");
  assert(
    (await noteCell
      .locator("..")
      .locator('td[data-column="outcome"]')
      .getAttribute("aria-selected")) === "true" && (await noteDialog.count()) === 0,
    "g2-arrow-navigation-selects-the-adjacent-cell",
  );
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  assert(
    (await noteEditor.inputValue()) === "Đã hỏi thăm.",
    "g2-enter-edits-only-the-selected-note",
  );
  const firstLine = "Đã hẹn thăm gia đình vào chiều thứ Bảy.";
  const secondLine = "Liên hệ trước khi đến.";
  await noteEditor.fill(firstLine + secondLine);
  await noteEditor.evaluate(
    (node, at) => (node as HTMLTextAreaElement).setSelectionRange(at, at),
    firstLine.length,
  );
  await noteEditor.press("Alt+Enter");
  const fullNote = `${firstLine}\n${secondLine}`;
  assert(
    (await noteEditor.inputValue()) === fullNote &&
      Math.abs((await height(noteCell.locator(".."))) - visitHeight) <= 1,
    "g2-alt-enter-inserts-newline-without-expanding-row",
  );
  await page.screenshot({ path: `${evidence}/workbook-inline-cell-note.png` });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.screenshot({ path: `${evidence}/workbook-inline-cell-note-dark.png` });
  await page.emulateMedia({ colorScheme: "light" });
  let noteWrites = 0;
  const trackNoteWrites = (request: BrowserRequest) => {
    if (request.url().endsWith(`/${entries}/${firstVisit.id}`) && request.method() === "PATCH")
      noteWrites++;
  };
  page.on("request", trackNoteWrites);
  const outcomeCell = noteCell.locator("..").locator('td[data-column="outcome"]');
  await outcomeCell.click();
  await noteDialog.waitFor({ state: "hidden" });
  const savedVisit = (await api(entries)).payload.data.items.find(
    (item: { id: string }) => item.id === firstVisit.id,
  );
  assert(
    savedVisit.cells.note === fullNote &&
      savedVisit.cells.outcome === firstVisit.cells.outcome &&
      savedVisit.cells.visitCase.id === firstVisit.cells.visitCase.id &&
      (await outcomeCell.getAttribute("aria-selected")) === "true" &&
      noteWrites === 1,
    "g2-blur-saves-only-the-note-once-and-selects-next-cell",
  );
  await noteCell.dblclick();
  await noteEditor.blur();
  await noteDialog.waitFor({ state: "hidden" });
  assert(noteWrites === 1, "g2-blur-unchanged-note-does-not-write");
  page.off("request", trackNoteWrites);
  await noteCell.dblclick();
  const unsavedText = "Nội dung đang nhập";
  await noteEditor.fill(unsavedText);
  const latestText = "Ghi chú đã cập nhật từ phiên khác";
  const concurrentWrite = await api(
    `${entries}/${savedVisit.id}`,
    { cells: { ...savedVisit.cells, note: latestText } },
    savedVisit.version,
  );
  assert(concurrentWrite.status === 200, "g2-inline-note-concurrent-write-succeeds");
  const staleResponse = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/${entries}/${savedVisit.id}`) &&
      response.request().method() === "PATCH",
  );
  await noteEditor.blur();
  assert((await staleResponse).status() === 412, "g2-inline-note-stale-write-rejected");
  await noteDialog.waitFor({ state: "hidden" });
  const viewUndo = noteCell.getByRole("button", { name: "Hoàn tác ô Ghi chú", exact: true });
  const noteText = noteCell.locator(".workbook-canvas-text");
  assert(
    (await noteCell.getAttribute("data-cell-error")) === "true" &&
      (await noteText.textContent()) === unsavedText &&
      (await noteCell.evaluate((node) => {
        const probe = document.createElement("span");
        probe.style.color = "var(--bad)";
        node.append(probe);
        const hasErrorOutline =
          getComputedStyle(node).outlineColor === getComputedStyle(probe).color;
        probe.remove();
        return hasErrorOutline;
      })) &&
      (await api(entries)).payload.data.items.find(
        (item: { id: string }) => item.id === savedVisit.id,
      ).cells.note === latestText,
    "g2-inline-note-conflict-closes-editor-and-marks-draft-in-view",
  );
  const viewTextWidth = (await noteText.boundingBox())?.width;
  const viewAction = noteCell.locator(".workbook-cell-revert");
  await page.mouse.move(12, 20);
  assert(
    (await viewAction.evaluate((node) => getComputedStyle(node).opacity)) === "0",
    "g2-undo-view-is-contextual",
  );
  await noteCell.hover();
  const viewIcon = await viewUndo.boundingBox();
  const viewCell = await noteCell.boundingBox();
  assert(
    viewIcon &&
      viewCell &&
      (await viewAction.evaluate((node) => getComputedStyle(node).opacity)) === "1" &&
      (await viewUndo.locator("svg").isVisible()) &&
      viewIcon.width === 24 &&
      viewIcon.height === 24 &&
      viewIcon.y < viewCell.y &&
      viewIcon.y + viewIcon.height > viewCell.y &&
      viewTextWidth === (await noteText.boundingBox())?.width &&
      Math.abs((await height(noteCell.locator(".."))) - visitHeight) <= 1,
    "g2-undo-view-sits-on-cell-rim-and-keeps-text-width",
  );
  await page.screenshot({ path: `${evidence}/workbook-cell-error-view.png` });
  await page.getByRole("tab", { name: "Nhu cầu", exact: true }).click();
  await page.getByRole("tab", { name: "Lần thăm", exact: true }).click();
  await noteCell.locator(".workbook-canvas-text").dblclick();
  const issueButton = noteDialog.getByRole("button", { name: "Xem lỗi ô Ghi chú", exact: true });
  const issueTooltip = noteDialog.getByRole("tooltip", {
    name: "Dòng đã thay đổi. Hoàn tác để xem giá trị mới nhất.",
    exact: true,
  });
  assert(
    (await noteDialog.getAttribute("data-cell-error")) === "true" &&
      (await noteEditor.getAttribute("aria-invalid")) === "true" &&
      (await noteEditor.inputValue()) === unsavedText &&
      (await issueButton.isVisible()) &&
      (await issueTooltip.count()) === 0,
    "g2-inline-note-reopens-with-error-and-draft-after-switching-sheets",
  );
  const editUndo = noteDialog.getByRole("button", { name: "Hoàn tác", exact: true });
  const rimGeometry = await noteDialog.evaluate((node) => {
    const rim = node.querySelector<HTMLElement>(".workbook-editor-rim") as HTMLElement;
    const input = node.querySelector("textarea") as HTMLTextAreaElement;
    const panel = node.getBoundingClientRect();
    const controls = rim.getBoundingClientRect();
    const field = input.getBoundingClientRect();
    const dimensions = () => [
      node.clientWidth,
      node.clientHeight,
      input.clientWidth,
      input.clientHeight,
    ];
    const withRim = dimensions();
    rim.style.display = "none";
    const withoutRim = dimensions();
    rim.style.removeProperty("display");
    return {
      panelWidth: panel.width,
      inputWidth: field.width,
      inputHeight: field.height,
      left: controls.left - panel.left,
      right: panel.right - controls.right,
      onBorder: controls.top < panel.top && controls.bottom > panel.top,
      aboveInput: controls.bottom <= field.top + 1,
      withRim,
      withoutRim,
    };
  });
  spacingEvidence.push({ check: "workbook-editor-rim-1440", ...rimGeometry });
  const [editIcon, errorIcon] = await Promise.all([
    editUndo.boundingBox(),
    issueButton.boundingBox(),
  ]);
  assert(
    (await noteDialog.getByRole("button").count()) === 2 &&
      editIcon?.width === 24 &&
      editIcon.height === 24 &&
      errorIcon?.width === 24 &&
      errorIcon.height === 24 &&
      rimGeometry.inputWidth >= 278 &&
      rimGeometry.inputHeight <= 42 &&
      rimGeometry.left >= 100 &&
      rimGeometry.right >= 12 &&
      rimGeometry.onBorder &&
      rimGeometry.aboveInput &&
      JSON.stringify(rimGeometry.withRim) === JSON.stringify(rimGeometry.withoutRim),
    "g2-editor-icons-cut-through-top-border-without-consuming-input-space",
  );
  await page.screenshot({ path: `${evidence}/workbook-cell-error-edit.png` });
  const editorBounds = await noteDialog.boundingBox();
  await issueButton.hover();
  await issueTooltip.waitFor();
  const tooltipBounds = await issueTooltip.boundingBox();
  assert(
    editorBounds &&
      tooltipBounds &&
      tooltipBounds.x >= 16 &&
      tooltipBounds.x + tooltipBounds.width <= 1424 &&
      tooltipBounds.y >= editorBounds.y + editorBounds.height &&
      tooltipBounds.y + tooltipBounds.height <= 900 &&
      JSON.stringify(await noteDialog.boundingBox()) === JSON.stringify(editorBounds) &&
      (await noteEditor.boundingBox())?.width === rimGeometry.inputWidth &&
      Math.abs((await height(noteCell.locator(".."))) - visitHeight) <= 1,
    "g2-error-tooltip-opens-outside-editor-without-changing-layout",
  );
  const clipX = Math.max(0, Math.floor(Math.min(editorBounds.x, tooltipBounds.x) - 16));
  const clipY = Math.max(0, Math.floor(editorBounds.y - 42));
  await page.screenshot({
    path: `${evidence}/workbook-cell-rim-detail.png`,
    clip: {
      x: clipX,
      y: clipY,
      width: Math.min(1440, Math.ceil(editorBounds.x + editorBounds.width + 12)) - clipX,
      height: Math.ceil(tooltipBounds.y + tooltipBounds.height + 12) - clipY,
    },
  });
  await page.mouse.move(12, 20);
  await issueTooltip.waitFor({ state: "hidden" });
  await noteEditor.press("Tab");
  await issueTooltip.waitFor();
  await page.keyboard.press("Escape");
  await issueTooltip.waitFor({ state: "hidden" });
  assert(
    (await issueButton.evaluate((node) => node === document.activeElement)) &&
      (await noteEditor.inputValue()) === unsavedText,
    "g2-keyboard-tooltip-dismissal-keeps-cell-editor-and-draft",
  );
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 901, height: 900 });
  await issueButton.hover();
  await issueTooltip.waitFor();
  const narrow = await noteDialog.boundingBox();
  const narrowTooltip = await issueTooltip.boundingBox();
  assert(
    narrow &&
      narrowTooltip &&
      narrow.x >= 12 &&
      narrow.x + narrow.width <= 889 &&
      narrowTooltip.x >= 16 &&
      narrowTooltip.x + narrowTooltip.width <= 885 &&
      narrowTooltip.y >= narrow.y + narrow.height &&
      ((await noteEditor.boundingBox())?.width ?? 0) >= 278,
    "g2-rim-editor-and-tooltip-fit-at-narrow-desktop-edge",
  );
  await page.screenshot({ path: `${evidence}/workbook-cell-error-edit-dark.png` });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  const versionBeforeUndo = (await api(entries)).payload.data.items.find(
    (item: { id: string }) => item.id === savedVisit.id,
  ).version;
  await editUndo.click();
  await noteDialog.waitFor({ state: "hidden" });
  assert(
    (await noteCell.getAttribute("data-cell-error")) === null &&
      (await noteCell.locator(".workbook-canvas-text").textContent())?.includes(latestText) &&
      (await api(entries)).payload.data.items.find(
        (item: { id: string }) => item.id === savedVisit.id,
      ).version === versionBeforeUndo,
    "g2-inline-note-undo-in-editor-restores-latest-saved-value-without-writing",
  );
  await page.getByRole("tab", { name: "Ca thăm viếng", exact: true }).click();
  await careGrid.locator('th[aria-sort="descending"]').waitFor();
  assert(true, "g2-view-settings-persist-when-switching-sheets");

  await page.getByRole("tab", { name: "Lễ nghi", exact: true }).click();
  const riteGrid = page.getByRole("grid", { name: "Lễ nghi" });
  await riteGrid.waitFor();
  await page.getByRole("button", { name: "Thêm dòng", exact: true }).click();
  await riteGrid.getByLabel("Loại lễ", { exact: true }).selectOption("communion");
  await riteGrid.getByLabel("Số người dự Tiệc Thánh", { exact: true }).fill("0");
  await riteGrid.getByLabel("Tình trạng buổi lễ", { exact: true }).selectOption("recorded");
  await riteGrid.getByRole("button", { name: "Lưu dòng" }).click();
  await riteGrid.getByText("Tiệc Thánh", { exact: true }).waitFor();
  assert(
    await riteGrid.getByText("0", { exact: true }).isVisible(),
    "g2-rite-zero-count-and-date-optional",
  );
  await page.screenshot({ path: `${evidence}/g2-rites-desktop.png` });

  await page.getByRole("tab", { name: "Hôn phối", exact: true }).click();
  const marriageGrid = page.getByRole("grid", { name: "Hôn phối" });
  await marriageGrid.waitFor();
  await page.getByRole("button", { name: "Thêm dòng", exact: true }).click();
  await marriageGrid.getByLabel("Tìm cô dâu", { exact: true }).fill("An Mai");
  await marriageGrid.getByRole("button", { name: "Dùng tên “An Mai”" }).click();
  await marriageGrid.getByRole("button", { name: "Thêm thông báo lễ thành hôn" }).click();
  await marriageGrid.getByLabel("Ngày thông báo", { exact: true }).fill("2026-12-25");
  await marriageGrid.getByLabel("Tình trạng thông báo", { exact: true }).selectOption("announced");
  await marriageGrid.getByRole("button", { name: "Thêm thông báo lễ thành hôn" }).click();
  await marriageGrid.getByLabel("Ngày thông báo", { exact: true }).last().fill("2027-01-02");
  await marriageGrid.getByRole("button", { name: "Lưu dòng" }).click();
  await marriageGrid
    .locator('td[data-column="announcements"]')
    .filter({ hasText: "02/01/2027" })
    .waitFor();
  assert(
    await marriageGrid.getByText("An Mai", { exact: true }).isVisible(),
    "g2-marriage-with-one-name-and-two-announcements",
  );
  await page.screenshot({ path: `${evidence}/g2-marriage-desktop.png` });
  await assertTransferIcons(page, "g2-desktop-transfer-icons");

  await page.getByRole("tab", { name: "Tang lễ", exact: true }).click();
  await page.getByRole("grid", { name: "Tang lễ" }).waitFor();
  await page.getByRole("button", { name: "Nhập", exact: true }).click();
  const funeralImport = page.getByRole("dialog", { name: "Nhập Tang lễ", exact: true });
  await funeralImport.getByLabel("File CSV hoặc XLSX").setInputFiles({
    name: "tang-le.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Người qua đời,Ghi chú\nAn Thịnh,Thăm gia đình\n"),
  });
  await funeralImport.getByRole("button", { name: "Xem trước", exact: true }).click();
  await funeralImport.getByText("An Thịnh", { exact: true }).waitFor();
  await funeralImport.getByRole("button", { name: "Nhập 1 dòng" }).click();
  await funeralImport.getByText("Dòng 1 · Đã lưu", { exact: true }).waitFor();
  await funeralImport.getByRole("button", { name: "Đóng", exact: true }).click();
  await page
    .getByRole("grid", { name: "Tang lễ" })
    .getByText("An Thịnh", { exact: true })
    .waitFor();
  assert(true, "g2-import-funeral-from-preview");
  await page.screenshot({ path: `${evidence}/g2-funeral-desktop.png` });
  await page.getByRole("searchbox", { name: "Tìm trong các sheet" }).fill("An Mai");
  await page.getByRole("button", { name: "An Mai", exact: true }).click();
  await marriageGrid.getByText("An Mai", { exact: true }).waitFor();
  assert(true, "g2-global-search-opens-marriage-row-from-funeral");
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileMarriage = page.locator(".profile-workbook-mobile").filter({ hasText: "An Mai" });
  await mobileMarriage.getByRole("button", { name: "Sửa dòng An Mai" }).click();
  await mobileMarriage.getByLabel("Nơi cử hành", { exact: true }).fill("Nhà thờ");
  assert(
    (await mobileMarriage.locator("dt").allTextContents()).join("|") ===
      "Chú rể|Cô dâu|Ngày thành hôn|Người cử hành|Nơi cử hành|Thông báo lễ thành hôn|Tình trạng buổi lễ|Ghi chú",
    "g2-mobile-marriage-all-fields",
  );
  await page.screenshot({ path: `${evidence}/g2-marriage-mobile-edit.png` });
  await mobileMarriage.getByRole("button", { name: "Lưu dòng" }).click();
  await mobileMarriage.getByText("Nhà thờ", { exact: true }).waitFor();
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 901, 900, 560, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert(
        await page.evaluate(() => {
          const body = document.querySelector(".profile-workbook-body");
          return (
            document.documentElement.scrollWidth <= innerWidth &&
            !!body &&
            body.scrollWidth <= body.clientWidth + 1
          );
        }),
        `g2-responsive-${theme}-${width}`,
      );
      if (width === 390) await page.screenshot({ path: `${evidence}/g2-mobile-390-${theme}.png` });
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${conf.origin}/owner/churches/${church.id}/accounts`);
  await page.getByRole("button", { name: "Mở bảng tính", exact: true }).click();
  const users = page.getByRole("grid", { name: "Tài khoản", exact: true });
  await users.waitFor();
  assert(
    (await page.getByRole("tab", { name: "Users", exact: true }).getAttribute("aria-selected")) ===
      "true",
    "g3-accounts-entry-selects-users",
  );
  assert(
    (
      await users
        .locator("th")
        .evaluateAll((nodes) =>
          nodes.map((th) => (th.querySelector("button") ?? th).textContent?.trim()),
        )
    ).join("|") === "|Họ tên|Email|Vai trò|Phạm vi|Ban/Khu vực được giao|Trạng thái|Hồ sơ liên kết",
    "g3-exact-text-columns",
  );
  await assertTransferIcons(page, "g3-transfer-icons");
  await page.getByRole("button", { name: "Thêm dòng", exact: true }).click();
  await users.getByLabel("Họ tên", { exact: true }).fill("An Linh");
  await users.getByLabel("Email", { exact: true }).fill("an.linh@example.test");
  await users.getByLabel("Vai trò", { exact: true }).selectOption("secretary");
  await users.getByRole("button", { name: "Lưu", exact: true }).click();
  const loginInfo = page.getByRole("dialog", { name: "Thông tin đăng nhập" });
  await loginInfo.getByLabel("Mật khẩu tạm").waitFor();
  const createdSecret = await loginInfo.getByLabel("Mật khẩu tạm").inputValue();
  secrets.push(createdSecret);
  assert(!!createdSecret, "g3-inline-create-shows-first-credential");
  await loginInfo.getByRole("button", { name: "Xong", exact: true }).click();
  await users.getByText("an.linh@example.test", { exact: true }).waitFor();
  await page.getByRole("tab", { name: "Thuộc viên", exact: true }).click();
  const lookupAccount = page.getByRole("searchbox", { name: "Tìm trong các sheet" });
  await lookupAccount.fill("an.linh@example.test");
  await page.getByRole("button", { name: "An Linh · an.linh@example.test", exact: true }).click();
  await users.getByText("an.linh@example.test", { exact: true }).waitFor();
  assert((await users.locator("tbody tr").count()) === 1, "g3-global-search-selects-exact-account");
  await page.getByRole("button", { name: "Bỏ lọc tài khoản", exact: true }).click();
  await page
    .getByRole("button", { name: "Di chuyển cột Email (Alt + mũi tên)", exact: true })
    .press("Alt+ArrowLeft");
  assert(
    (
      await users.locator("th[data-column]").first().getByRole("button").first().textContent()
    )?.trim() === "Email",
    "g3-worksheet-column-reorder",
  );
  await users.getByRole("button", { name: "Email", exact: true }).click();
  await users.locator('th[data-column="email"][aria-sort="ascending"]').waitFor();
  await page.getByRole("button", { name: "Sắp xếp và ghim bảng", exact: true }).click();
  const userSettings = page.getByRole("dialog", { name: "Sắp xếp và ghim bảng" });
  await userSettings.getByLabel("Số hàng đầu cần ghim").selectOption("1");
  await userSettings.getByLabel("Số cột bên trái cần ghim").selectOption("1");
  await userSettings.getByRole("button", { name: "Đóng", exact: true }).click();
  assert(
    await users
      .locator('tbody tr:first-child td[data-column="email"]')
      .evaluate((el) => getComputedStyle(el).position === "sticky"),
    "g3-workbook-pin-applied",
  );
  await page.mouse.move(650, 70);
  await assertComposition(page, "g3-users-desktop", assert, evidence);
  await page.screenshot({ path: `${evidence}/g3-users-desktop.png` });

  await page.setViewportSize({ width: 390, height: 844 });
  const userCard = page
    .locator(".profile-workbook-mobile .card")
    .filter({ hasText: "an.linh@example.test" });
  await userCard.getByRole("button", { name: "Sửa dòng An Linh", exact: true }).click();
  const editRole = page.getByRole("dialog", { name: "Sửa quyền", exact: true });
  await editRole.getByLabel("Vai trò", { exact: true }).selectOption("ministry_lead");
  await editRole.getByRole("textbox", { name: "Tìm ban hoặc khu vực" }).fill("Khu vực An Bình");
  await editRole.getByLabel("Khu vực An Bình · Khu vực", { exact: true }).click();
  await page.screenshot({ path: `${evidence}/g3-users-mobile-edit.png` });
  await editRole.getByRole("button", { name: "Lưu quyền", exact: true }).click();
  const manageAccount = page.getByRole("dialog", { name: "Quản lý tài khoản" });
  await manageAccount.getByRole("button", { name: "Khóa tài khoản", exact: true }).click();
  const lock = page.getByRole("dialog", { name: "Khóa tài khoản" });
  await lock.getByLabel("Lý do", { exact: true }).fill("Tạm dừng tài khoản kiểm thử");
  await lock.getByRole("button", { name: "Khóa", exact: true }).click();
  await manageAccount.getByText("Đã khóa", { exact: true }).waitFor();
  await manageAccount.getByRole("button", { name: "Đóng", exact: true }).click();
  await userCard.getByText("Khu vực An Bình", { exact: true }).waitFor();
  assert(
    await userCard.getByText("Đã khóa", { exact: true }).isVisible(),
    "g3-mobile-edit-role-and-lock",
  );
  assert(
    (await userCard.locator("dt").allTextContents()).length === 7,
    "g3-mobile-all-account-fields",
  );
  await assertComposition(page, "g3-users-mobile", assert, evidence);
  await page.screenshot({ path: `${evidence}/g3-users-mobile.png` });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Nhập", exact: true }).click();
  const userImport = page.getByRole("dialog", { name: "Nhập tài khoản" });
  await userImport.getByLabel("File CSV hoặc XLSX").setInputFiles({
    name: "tai-khoan.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Họ tên,Email,Vai trò\nBình G3,b.g3@example.test,Tín hữu\nAn Linh,an.linh@example.test,Tín hữu\n",
    ),
  });
  await userImport.getByRole("button", { name: "Xem trước", exact: true }).click();
  await userImport.getByText("Đã có tài khoản.", { exact: true }).waitFor();
  let acknowledge = false;
  await page.route(
    "**/account-workbook/import-row",
    async (route) => {
      const status = await forwardStatus(route.request());
      acknowledge = status === 201;
      await route.abort("failed");
    },
    { times: 1 },
  );
  await userImport.getByRole("button", { name: "Xác nhận tạo 1 tài khoản", exact: true }).click();
  await userImport.getByRole("button", { name: "Kiểm tra kết quả", exact: true }).click();
  await userImport
    .getByText("Đã tạo. Dùng Cấp lại mật khẩu tạm khi cần.", { exact: true })
    .waitFor();
  assert(
    acknowledge &&
      (await userImport.getByRole("button", { name: "Xem thông tin đăng nhập" }).count()) === 0,
    "g3-import-unknown-commit-replays-without-secret",
  );
  await page.unroute("**/account-workbook/import-row");
  await userImport.getByRole("button", { name: "Đóng", exact: true }).click();
  assert(
    (await api(`${base}/account-workbook?q=b.g3%40example.test`)).payload.data.items.length === 1,
    "g3-import-no-duplicate",
  );
  await page.getByRole("button", { name: "Xuất", exact: true }).click();
  const userExport = page.getByRole("dialog", { name: "Xuất tài khoản" });
  await userExport.getByLabel("Định dạng", { exact: true }).selectOption("csv");
  const exporting = page.waitForEvent("download");
  await userExport.getByRole("button", { name: "Tải file", exact: true }).click();
  const csv = await exporting;
  const exportedUsers = await Bun.file((await csv.path()) as string).text();
  assert(
    exportedUsers.includes("an.linh@example.test") &&
      !exportedUsers.includes(createdSecret) &&
      !exportedUsers.includes("Mật khẩu"),
    "g3-download-account-fields-only",
  );
  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 901, 900, 560, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert(
        await page.evaluate(() => {
          const body = document.querySelector(".profile-workbook-body");
          return (
            document.documentElement.scrollWidth <= innerWidth &&
            !!body &&
            body.scrollWidth <= body.clientWidth + 1
          );
        }),
        `g3-responsive-${theme}-${width}`,
      );
      if (width === 390 && theme === "dark")
        await page.screenshot({ path: `${evidence}/g3-users-mobile-dark.png` });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByRole("tab", { name: "Gia đình", exact: true }).click();
  const familiesGrid = page.getByRole("grid", { name: "Gia đình", exact: true });
  const familyColumns = [
    "Tên gia đình",
    "Khu vực",
    "Thành viên",
    "Sinh hoạt từ năm",
    "Địa chỉ",
    "Ghi chú",
  ];
  await familiesGrid.waitFor();
  assert(
    JSON.stringify(
      await familiesGrid
        .locator("th[data-column]")
        .evaluateAll((headers) =>
          headers.map((header) => header.querySelector("button")?.textContent?.trim()),
        ),
    ) === JSON.stringify(familyColumns),
    "g4-family-desktop-exact-columns-without-code",
  );
  await page.getByRole("button", { name: "Thêm dòng", exact: true }).click();
  await familiesGrid
    .getByRole("textbox", { name: "Tên gia đình", exact: true })
    .fill("Gia đình Hy Vọng");
  await familiesGrid.getByRole("button", { name: "Lưu dòng", exact: true }).click();
  const familyRow = familiesGrid.getByRole("row").filter({ hasText: "Gia đình Hy Vọng" });
  await familyRow.waitFor();
  const areaCell = familyRow.locator('td[data-column="area"][aria-readonly="false"]');
  await areaCell.waitFor();
  await areaCell.press("Enter");
  const areaEditor = page.getByRole("dialog", { name: "Sửa ô Khu vực", exact: true });
  await areaEditor
    .getByRole("textbox", { name: "Tìm khu vực", exact: true })
    .fill("Khu vực An Bình");
  await areaEditor.getByRole("button", { name: "Khu vực An Bình", exact: true }).click();
  assert(await areaEditor.isVisible(), "g4-area-picker-stays-in-cell-before-save");
  await familyRow.locator('td[data-column="name"]').click();
  await areaEditor.waitFor({ state: "hidden" });
  await areaCell.getByText("Khu vực An Bình", { exact: true }).waitFor();

  const familiesPath = `${base}/workbook/families`;
  const currentFamily = (await api(`${familiesPath}?q=${encodeURIComponent("Gia đình Hy Vọng")}`))
    .payload.data.items[0];
  const note = familyRow.locator('td[data-column="notes"]');
  const familyNoteEditor = page.getByRole("dialog", { name: "Sửa ô Ghi chú", exact: true });
  const geometry = () =>
    familyNoteEditor.evaluate((panel) => {
      const field = panel.querySelector("textarea") as HTMLTextAreaElement;
      return [panel.clientWidth, panel.clientHeight, field.clientWidth, field.clientHeight];
    });
  const rowHeight = await familyRow.evaluate((node) => node.getBoundingClientRect().height);
  await note.press("Enter");
  await familyNoteEditor.getByRole("textbox", { name: "Ghi chú" }).fill("Đang ghi để thử");
  const normal = await geometry();
  assert(
    (
      await api(
        `${familiesPath}/${currentFamily.id}`,
        { cells: { notes: "Đã lưu nơi khác" } },
        currentFamily.version,
      )
    ).status === 200,
    "g4-conflicting-family-update-committed",
  );
  await familyRow.locator('td[data-column="name"]').click();
  await familyNoteEditor.waitFor({ state: "hidden" });
  await note.getByRole("button", { name: "Hoàn tác ô Ghi chú", exact: true }).waitFor();
  await note.getByText("Đang ghi để thử", { exact: true }).dblclick();
  await familyNoteEditor.getByRole("button", { name: "Xem lỗi ô Ghi chú", exact: true }).waitFor();
  const failed = await geometry();
  await familyNoteEditor.getByRole("button", { name: "Xem lỗi ô Ghi chú", exact: true }).hover();
  const tooltip = familyNoteEditor.getByRole("tooltip");
  await tooltip.waitFor();
  const tooltipOpen = await geometry();
  assert(
    JSON.stringify(normal) === JSON.stringify(failed) &&
      JSON.stringify(failed) === JSON.stringify(tooltipOpen),
    "g4-retro-editor-geometry-stable",
  );
  assert(
    (await familyRow.evaluate((node) => node.getBoundingClientRect().height)) === rowHeight,
    "g4-retro-row-height-stable",
  );
  spacingEvidence.push({ check: "g4-family-editor", normal, failed, tooltipOpen, rowHeight });
  await page.screenshot({ path: `${evidence}/g4-family-cell-error.png` });
  await familyNoteEditor.getByRole("button", { name: "Hoàn tác", exact: true }).click();
  await note.getByText("Đã lưu nơi khác", { exact: true }).waitFor();

  const lookupFamilies = page.getByRole("searchbox", { name: "Tìm trong các sheet" });
  await lookupFamilies.fill("Gia đình Hy Vọng");
  await page
    .locator(".profile-workbook-search-results")
    .getByRole("button", { name: "Gia đình Hy Vọng", exact: true })
    .click();
  await familyRow.waitFor();
  assert(
    (await familiesGrid.locator("tbody tr").count()) === 1,
    "g4-shared-search-opens-matching-family",
  );
  await familyRow.getByRole("button", { name: /Mở gia đình/ }).click();
  const familyDetail = page.getByRole("dialog", { name: "Gia đình Hy Vọng", exact: true });
  await familyDetail.waitFor();
  assert(
    !/GD-|Mã hộ|Chủ hộ/.test(await familyDetail.innerText()),
    "g4-family-detail-uses-name-and-church-labels",
  );
  await familyDetail.getByRole("button", { name: "Đóng", exact: true }).click();
  await page.getByRole("button", { name: "Mở bảng tính", exact: true }).click();
  await familiesGrid.waitFor();
  assert(
    (await page
      .getByRole("tab", { name: "Gia đình", exact: true })
      .getAttribute("aria-selected")) === "true",
    "g4-family-screen-opens-family-sheet",
  );

  await page.getByRole("button", { name: "Nhập", exact: true }).click();
  const familyImport = page.getByRole("dialog", { name: "Nhập Gia đình", exact: true });
  await familyImport.getByLabel("File CSV hoặc XLSX").setInputFiles({
    name: "gia-dinh.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Tên gia đình,Khu vực\nGia đình Bình An,Khu vực An Bình\n"),
  });
  await familyImport.getByRole("button", { name: "Xem trước", exact: true }).click();
  await familyImport.getByRole("button", { name: "Nhập 1 dòng", exact: true }).click();
  await familyImport.getByText(/Đã lưu 1/).waitFor();
  await familyImport.getByRole("button", { name: "Đóng", exact: true }).click();
  await familiesGrid.getByText("Gia đình Bình An", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Xuất", exact: true }).click();
  const familyExport = page.getByRole("dialog", { name: "Xuất Gia đình", exact: true });
  await familyExport.getByLabel("Định dạng").selectOption("csv");
  const familyDownload = page.waitForEvent("download");
  await familyExport.getByRole("button", { name: "Tải file", exact: true }).click();
  const familyCsv = await Bun.file((await (await familyDownload).path()) as string).text();
  assert(
    familyCsv.includes("Gia đình Hy Vọng") && !/GD-|Mã hộ|Chủ hộ/.test(familyCsv),
    "g4-family-export-no-internal-code",
  );

  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 1440, height: 900 });
    await assertComposition(page, `g4-family-desktop-${theme}`, assert, evidence);
    await page.screenshot({ path: `${evidence}/g4-family-desktop-${theme}.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    const familyCard = page
      .locator(".profile-workbook-mobile .card")
      .filter({ hasText: "Gia đình Hy Vọng" });
    await familyCard.waitFor();
    assert(
      JSON.stringify(await familyCard.locator("dt").allTextContents()) ===
        JSON.stringify(familyColumns),
      `g4-mobile-all-family-fields-${theme}`,
    );
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      `g4-family-mobile-width-${theme}`,
    );
    if (theme === "light") {
      await familyCard
        .getByRole("button", { name: "Sửa dòng Gia đình Hy Vọng", exact: true })
        .click();
      await familyCard.getByRole("textbox", { name: "Địa chỉ", exact: true }).fill("Đường An Bình");
      await familyCard.getByRole("button", { name: "Lưu dòng", exact: true }).click();
      await familyCard.getByText("Đường An Bình", { exact: true }).waitFor();
      assert(true, "g4-mobile-edits-entire-family-row");
    }
    await assertComposition(page, `g4-family-mobile-${theme}`, assert, evidence);
    await page.screenshot({ path: `${evidence}/g4-family-mobile-${theme}.png` });
  }
  const addFamilyFromHeader = await addAfterScrolling(page, "add-family-mobile", assert, evidence);
  await addFamilyFromHeader.click();
  const familyName = page.getByRole("textbox", { name: "Tên gia đình", exact: true });
  await familyName.and(page.locator(":focus")).waitFor();
  assert(await familyName.isEditable(), "add-family-mobile-focuses-new-row");
  await page.getByRole("button", { name: "Hủy sửa", exact: true }).click();
  await familyName.waitFor({ state: "hidden" });
  assert(errors.length === 0, "no-browser-script-errors");
  await Bun.write(
    `${evidence}/browser-results.json`,
    JSON.stringify(
      {
        status: "PASS",
        engine: "Firefox Playwright",
        checks: result,
        spacing: spacingEvidence,
        bundleIndexSha256: new Bun.CryptoHasher("sha256")
          .update(await Bun.file("dist/index.html").arrayBuffer())
          .digest("hex"),
        limits: [
          "Local synthetic + private CA",
          "Viewport emulation; no physical devices/Safari/production",
          "Response loss injected after actual HTTP commit",
        ],
      },
      null,
      2,
    ),
  );
  console.info(JSON.stringify({ status: "PASS", checks: result.length }));
} catch (error) {
  const safe = secrets.reduce((s, secret) => s.replaceAll(secret, "[REDACTED]"), String(error));
  await Bun.write(
    `${evidence}/browser-failure.json`,
    JSON.stringify({ error: safe, errors, checks: result }, null, 2),
  );
  await page.screenshot({
    path: `${evidence}/browser-failure.png`,
    style: "input { visibility: hidden !important; }",
  });
  throw new Error(safe);
} finally {
  await context.close();
  if (server) await server.stop(true);
  if (db.db.databaseName === conf.database) await db.db.dropDatabase();
  await db.client.close();
  if (rate.client.isOpen) rate.client.destroy();
}
