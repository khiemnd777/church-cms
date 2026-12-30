import { mkdir } from "node:fs/promises";
import { firefox, type Page } from "@playwright/test";
import { ObjectId } from "mongodb";
import { createApp } from "../api/app";
import type { Config } from "../api/config";
import { OwnerOperations } from "../api/identity/owner-operations";
import { Identity } from "../api/identity/service";
import { Database, initialize } from "../api/infrastructure/database";
import { RateLimit } from "../api/infrastructure/rate-limit";
import { assertComposition } from "./browser-composition";
import { localTls } from "./local-tls";

if (process.platform !== "linux" || !process.env.CHURCH_BROWSER_CONTAINER)
  throw new Error("Use the isolated browser container");

const evidence = process.env.CHURCH_EVIDENCE_DIR ?? "output/excel-like-entry";
const ownerReview = process.env.CHURCH_ENTRY_BUILD !== "standard";
const tls = await localTls("/tmp/church-entry-tls");
const conf: Config = {
  cert: tls.cert,
  key: tls.key,
  origin: "https://localhost:3448",
  port: 3448,
  mongoUrl: "mongodb://host.docker.internal:27119/?replicaSet=church-local&directConnection=true",
  redisUrl: "redis://host.docker.internal:6391",
  database: `church_cms_test_xentry_${crypto.randomUUID().replaceAll("-", "")}`,
  csrfKey: crypto.randomUUID() + crypto.randomUUID(),
};
const database = new Database(conf);
const rate = new RateLimit(conf.redisUrl, conf.csrfKey);
const profile = "/tmp/church-entry-firefox";
await mkdir(profile, { mode: 0o700 });
await mkdir(evidence, { recursive: true });
for (const args of [
  ["-N", "--empty-password"],
  ["-A", "-n", "Church CMS Entry Local", "-t", "C,,", "-i", tls.ca],
]) {
  if (Bun.spawnSync(["certutil", ...args, "-d", `sql:${profile}`]).exitCode !== 0)
    throw new Error("Could not import the private test CA");
}
const browser = await firefox.launchPersistentContext(profile, { headless: true });
const page = await browser.newPage();
const errors: string[] = [];
const secrets: string[] = [];
const checks: string[] = [];
browser.on("page", (tab) => tab.on("pageerror", (error) => errors.push(error.message)));
page.on("pageerror", (error) => errors.push(error.message));
page.setDefaultTimeout(10000);

function check(condition: unknown, label: string): asserts condition {
  if (!condition) throw new Error(label);
  checks.push(label);
  console.info(label);
}
const button = (subject: Page, name: string) => subject.getByRole("button", { name, exact: true });

async function signIn(subject: Page, path: string, email: string, password: string) {
  await subject.goto(conf.origin + path);
  await subject.getByLabel("Email", { exact: true }).fill(email);
  await subject.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await button(subject, "Đăng nhập").click();
}

async function signOut(subject: Page) {
  await button(subject, "Đăng xuất").click();
  await subject.getByRole("heading", { name: "Đăng nhập", exact: true }).waitFor();
}

async function firstLogin(subject: Page, path: string, email: string, temporary: string) {
  const password = `Kiểm thử 🌿 ${crypto.randomUUID()}`;
  secrets.push(temporary, password);
  await signIn(subject, path, email, temporary);
  await subject.getByRole("heading", { name: "Đổi mật khẩu", exact: true }).waitFor();
  await subject.getByLabel("Mật khẩu mới", { exact: true }).fill(password);
  await subject.getByLabel("Nhập lại mật khẩu", { exact: true }).fill(password);
  await button(subject, "Lưu mật khẩu").click();
  await subject.getByRole("heading", { name: "Đăng nhập", exact: true }).waitFor();
  await subject.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await button(subject, "Đăng nhập").click();
  return password;
}

async function writeOwner<T>(path: string, body: object, version?: number) {
  const response = await page.evaluate(
    async ({ path, body, version }) => {
      const token = (await (await fetch("/api/v1/auth/csrf?realm=owner")).json()).data.csrfToken;
      const result = await fetch(`/api/v1/owner/${path}`, {
        method: version ? "PATCH" : "POST",
        headers: {
          "content-type": "application/json",
          "x-csrf-token": token,
          "idempotency-key": crypto.randomUUID(),
          ...(version ? { "if-match": `"${version}"` } : {}),
        },
        body: JSON.stringify(body),
      });
      return { status: result.status, data: (await result.json()).data };
    },
    { path, body, version },
  );
  check(
    response.status === (version ? 200 : 201),
    `fixture-${path.split("/").at(-1)}-${response.status}`,
  );
  return response.data as T;
}

interface ChurchFixture {
  church: { id: string; code: string; version: number };
}
const newChurch = (name: string) =>
  writeOwner<ChurchFixture>("churches", { name, province: "Đà Nẵng" });
const openWorkspace = async (church: ChurchFixture, name: string) => {
  await page.waitForURL(`**/owner/churches/${church.church.id}/workbook`);
  await page.locator(".excel-like-bar").getByText(name, { exact: true }).waitFor();
  await page.getByRole("tab", { name: "Thuộc viên", exact: true }).waitFor();
};
async function capture(subject: Page, label: string) {
  for (const theme of ["light", "dark"] as const) {
    await subject.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 901, 900, 390]) {
      await subject.setViewportSize({ width, height: 900 });
      await assertComposition(subject, `${label}-${width}-${theme}`, check, evidence);
      check(
        await subject.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `${label}-${width}-${theme}-bounded`,
      );
      if ([1440, 390].includes(width))
        await subject.screenshot({ path: `${evidence}/${label}-${width}-${theme}.png` });
    }
  }
  await subject.setViewportSize({ width: 1440, height: 900 });
  await subject.emulateMedia({ colorScheme: "light" });
}

let server: ReturnType<typeof Bun.serve> | undefined;
try {
  await database.client.connect();
  await initialize(database.db);
  await rate.connect();
  const identity = new Identity(database, rate, conf);
  await identity.initialize();
  const app = createApp(identity, conf, { log: () => {} });
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: conf.port,
    tls: { cert: Bun.file(tls.cert), key: Bun.file(tls.key) },
    fetch: (request) => app(request, { ip: "browser-excel-entry" }),
  });
  const owner = await new OwnerOperations(database).create({
    email: "review-owner@example.test",
    displayName: "Owner kiểm thử",
  });
  const ownerPassword = await firstLogin(
    page,
    "/owner/login",
    owner.email,
    owner.temporaryPassword,
  );
  await button(page, "Thêm Hội Thánh").waitFor();
  check(
    new URL(page.url()).pathname === (ownerReview ? "/owner/churches" : "/owner"),
    "owner-zero-opens-management",
  );

  const first = await newChurch("Hội Thánh Bình An");
  const second = await newChurch("Hội Thánh Hy Vọng");
  if (ownerReview) {
    await writeOwner(
      `churches/${second.church.id}/status`,
      { status: "suspended", reason: "Tạm ngưng thử nghiệm" },
      second.church.version,
    );
    await signOut(page);
    await signIn(page, "/owner/login", owner.email, ownerPassword);
    await openWorkspace(first, "Hội Thánh Bình An");
    check(true, "owner-one-active-opens-excel-like-after-login");
    await capture(page, "owner-excel-like");

    await button(page, "Đổi Hội Thánh").click();
    await button(page, "Mở Hội Thánh Bình An").waitFor();
    check((await button(page, "Mở Hội Thánh Hy Vọng").count()) === 0, "picker-excludes-suspended");
    await page.reload();
    await button(page, "Mở Hội Thánh Bình An").waitFor();
    check(
      new URL(page.url()).searchParams.get("view") === "choose",
      "explicit-single-chooser-survives-reload",
    );
    await writeOwner(
      `churches/${second.church.id}/status`,
      { status: "active", reason: "Mở lại thử nghiệm" },
      second.church.version + 1,
    );
    await signOut(page);
    await signIn(page, "/owner/login", owner.email, ownerPassword);
    await button(page, "Mở Hội Thánh Hy Vọng").waitFor();
    check(new URL(page.url()).pathname === "/owner", "owner-many-active-chooses-after-login");
    await capture(page, "owner-choose-church");
    await page.getByLabel("Tìm Hội Thánh").fill("Hội Thánh Hy");
    await button(page, "Tìm").click();
    await button(page, "Mở Hội Thánh Bình An").waitFor({ state: "hidden" });
    await button(page, "Mở Hội Thánh Hy Vọng").waitFor();
    check(new URL(page.url()).pathname === "/owner", "filtered-single-match-does-not-auto-open");
    await button(page, "Mở Hội Thánh Hy Vọng").click();
    await openWorkspace(second, "Hội Thánh Hy Vọng");
    check(true, "owner-selection-opens-right-church");

    // A resumed session returns to its requested workspace with no new church choice.
    await database.db.collection("sessions").updateMany(
      {
        principalId: new ObjectId(owner.employeeId),
        realm: "owner",
        kind: "full",
        revokedAt: { $exists: false },
      },
      { $set: { lastActivityAt: new Date(Date.now() - 16 * 60_000) } },
    );
    await page.reload();
    await page.getByRole("heading", { name: "Xác thực lại", exact: true }).waitFor();
    await page.getByLabel("Mật khẩu", { exact: true }).fill(ownerPassword);
    await button(page, "Tiếp tục").click();
    await openWorkspace(second, "Hội Thánh Hy Vọng");
    check(true, "owner-reauth-returns-to-selected-church");

    await page.route(
      (url) =>
        url.pathname === "/api/v1/owner/churches" && url.searchParams.get("status") === "active",
      (route) =>
        route.fulfill({
          status: 503,
          json: {
            error: {
              code: "DEPENDENCY_UNAVAILABLE",
              message: "Danh sách tạm thời không khả dụng.",
            },
          },
        }),
      { times: 1 },
    );
    await button(page, "Đổi Hội Thánh").click();
    await page.getByText("Danh sách tạm thời không khả dụng.", { exact: true }).waitFor();
    await button(page, "Tải lại").click();
    await button(page, "Mở Hội Thánh Hy Vọng").click();
    await openWorkspace(second, "Hội Thánh Hy Vọng");
    check(true, "owner-picker-load-error-can-retry");
  }

  await page.goto(`${conf.origin}/owner/churches/${second.church.id}/members`);
  await page.getByRole("heading", { name: "Thuộc viên Hội Thánh", exact: true }).waitFor();
  check(await button(page, "Mở bảng tính").isVisible(), "owner-retains-legacy-management");
  await page.goto(`${conf.origin}/owner/churches/${second.church.id}/workbook`);
  await button(page, "Về danh sách thuộc viên").waitFor();
  await button(page, "Về danh sách thuộc viên").click();
  await page.getByRole("heading", { name: "Thuộc viên Hội Thánh", exact: true }).waitFor();
  check(true, "owner-retains-back-to-legacy");

  const organization = `churches/${second.church.id}/organization`;
  await writeOwner(`${organization}/settings`, { unitType: "area", defaultAssignmentMode: "auto" });
  const ministry = await writeOwner<{ unit: { id: string } }>(`${organization}/units`, {
    kind: "service_ministry",
    name: "Ban âm nhạc thử nghiệm",
  });
  const tabs = {
    secretary: "Thuộc viên",
    pastor: "Thuộc viên",
    treasurer: "Tài chính",
    ministry_lead: "Lịch giảng và sinh hoạt",
    member: "Hồ sơ",
  } as const;
  await writeOwner(`churches/${second.church.id}/families`, {
    name: "Gia đình Hy Vọng",
    address: null,
    notes: null,
    sinceYear: null,
    areaId: null,
  });
  const roles = ["secretary", "pastor", "treasurer", "ministry_lead", "member"] as const;
  const accounts = [];
  for (const role of roles) {
    const email = `${role}@example.test`;
    const account = await writeOwner<{ temporaryCredential: { password: string } }>(
      `churches/${second.church.id}/accounts`,
      {
        email,
        displayName: `Kiểm thử ${role}`,
        role,
        scope:
          role === "ministry_lead"
            ? { kind: "assigned_units", unitIds: [ministry.unit.id] }
            : { kind: role === "member" ? "self" : "church" },
      },
    );
    accounts.push({ role, email, temporary: account.temporaryCredential.password });
  }
  await signOut(page);
  for (const { role, email, temporary } of accounts) {
    const user = await browser.newPage();
    user.setDefaultTimeout(10000);
    await user.addInitScript(() => {
      const observer = new MutationObserver(() => {
        if (document.querySelector(".app .side"))
          document.documentElement.dataset.legacyShell = "true";
      });
      observer.observe(document, { childList: true, subtree: true });
    });
    const base = `/${second.church.code}`;
    const password = await firstLogin(user, `${base}/login`, email, temporary);
    const expectsPortal = role === "member";
    await user.waitForURL(
      `**/${second.church.code}/${expectsPortal ? "portal" : "workbook"}${role === "treasurer" ? "?sheet=finance" : ""}`,
    );
    await user.getByRole("tab", { name: tabs[role], exact: true, selected: true }).waitFor();
    check(
      (await button(user, "Đổi Hội Thánh").count()) === 0,
      `tenant-${role}-lands-in-authorized-excel-like-area`,
    );
    if (role === "secretary") {
      check(
        (await button(user, "Về danh sách thuộc viên").count()) === 0,
        "tenant-profile-has-no-legacy-back-button",
      );
      const compatible = [
        { path: "/members?type=visitor", selected: "Thân hữu", sheet: "visitor" },
        { path: "/families", selected: "Gia đình", sheet: "families" },
        { path: "/care", selected: "Chăm sóc", sheet: "cases" },
        { path: "/rites?tab=wed", selected: "Hôn phối", sheet: "marriage" },
      ];
      for (const { path, selected, sheet } of compatible) {
        await user.goto(`${conf.origin}${base}${path}`);
        await user.getByRole("tab", { name: selected, exact: true, selected: true }).waitFor();
        check(
          new URL(user.url()).pathname === `${base}/workbook` &&
            new URL(user.url()).searchParams.get("sheet") === sheet,
          `legacy-url-opens-excel-sheet-${sheet}`,
        );
        check(
          (await user.locator("[data-legacy-shell]").count()) === 0,
          `legacy-shell-never-rendered-${sheet}`,
        );
      }
      await user.goBack();
      await user.getByRole("tab", { name: "Chăm sóc", exact: true, selected: true }).waitFor();
      check(
        new URL(user.url()).pathname === `${base}/workbook`,
        "browser-back-stays-in-excel-like",
      );
      await user.goto(`${conf.origin}/h${base}/families`);
      await user.getByText("Gia đình Hy Vọng", { exact: true }).first().waitFor();
      check(
        (await button(user, "Về danh sách gia đình").count()) === 0 &&
          (await button(user, "Mở gia đình Gia đình Hy Vọng").count()) === 0,
        "tenant-back-and-family-detail-have-no-legacy-destination",
      );
      await capture(user, "tenant-excel-only");
      await user.goto(`${conf.origin}${base}/attendance`);
      await user
        .locator(".ui-action-feedback")
        .getByText("Mục được yêu cầu trong liên kết chưa có trong Excel-like.", { exact: true })
        .waitFor();
      check(
        new URL(user.url()).pathname === `${base}/workbook`,
        "deferred-legacy-page-stays-in-excel-like",
      );
      await user.goto(`${conf.origin}/owner/churches`);
      await user.getByRole("heading", { name: "Đăng nhập", exact: true }).waitFor();
      check(
        (await user.locator("[data-legacy-shell]").count()) === 0,
        "church-cookie-cannot-open-owner-management",
      );
      await user.goto(`${conf.origin}${base}/workbook`);
      await user.getByRole("tab", { name: "Thuộc viên", exact: true, selected: true }).waitFor();
      await signOut(user);
      await signIn(user, `/h${base}/families`, email, password);
      await user.getByRole("tab", { name: "Gia đình", exact: true, selected: true }).waitFor();
      check(
        new URL(user.url()).pathname === `${base}/workbook`,
        "legacy-link-preserved-through-login",
      );
      await user.goto(`${conf.origin}/${first.church.code}/workbook`);
      await user
        .getByRole("heading", { name: "Phiên đăng nhập đã thay đổi", exact: true })
        .waitFor();
      check(
        (await user.getByRole("tab", { name: "Thuộc viên", exact: true }).count()) === 0,
        "tenant-wrong-church-url-does-not-render-workspace",
      );
      await user.goto(`${conf.origin}/${second.church.code}/workbook`);
      await user.getByRole("tab", { name: "Thuộc viên", exact: true, selected: true }).waitFor();
    }
    if (role === "pastor") {
      await user.goto(`${conf.origin}${base}/care?careSection=prayers`);
      await user.getByRole("tab", { name: "Cầu thay", exact: true, selected: true }).waitFor();
      check(
        new URL(user.url()).pathname === `${base}/workbook`,
        "legacy-prayer-url-opens-excel-like",
      );
    }
    if (role === "treasurer") {
      await user.goto(`${conf.origin}${base}/giving`);
      await user
        .getByRole("tab", { name: "Thu và dâng hiến", exact: true, selected: true })
        .waitFor();
      check(
        new URL(user.url()).pathname === `${base}/workbook`,
        "legacy-finance-url-opens-excel-like",
      );
    }
    if (role === "ministry_lead") {
      await user.goto(`${conf.origin}${base}/families`);
      await user.getByRole("tab", { name: tabs[role], exact: true, selected: true }).waitFor();
      check(
        (await user.getByRole("tab", { name: "Gia đình", exact: true }).count()) === 0,
        "legacy-link-falls-back-to-authorized-sheet",
      );
    }
    if (role === "member") {
      await user.goto(`${conf.origin}${base}/members`);
      await user.getByRole("tab", { name: "Hồ sơ", exact: true, selected: true }).waitFor();
      check(
        new URL(user.url()).pathname === `${base}/portal` &&
          (await user.locator("[data-legacy-shell]").count()) === 0,
        "member-legacy-url-opens-personal-excel-like",
      );
      await user.getByRole("tab", { name: "Lễ nghi", exact: true }).click();
      await user.getByRole("tab", { name: "Lễ nghi", exact: true, selected: true }).waitFor();
      await capture(user, "member-excel-like");
    }
    await signOut(user);
    await user.close();
  }
  check(errors.length === 0, "no-browser-page-errors");
} catch (error) {
  const detail = secrets.reduce(
    (text, secret) => text.replaceAll(secret, "[protected]"),
    error instanceof Error ? error.message : String(error),
  );
  console.error(detail);
  process.exitCode = 1;
} finally {
  await Bun.write(
    `${evidence}/browser-results.json`,
    JSON.stringify({ checks, passed: !process.exitCode }, null, 2),
  );
  await browser.close();
  await server?.stop(true);
  await database.db.dropDatabase();
  await database.client.close();
  if (rate.client.isOpen) rate.client.destroy();
}
