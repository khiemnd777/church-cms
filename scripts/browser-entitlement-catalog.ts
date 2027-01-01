import { mkdir } from "node:fs/promises";
import { firefox } from "@playwright/test";
import { createApp } from "../api/app";
import type { Config } from "../api/config";
import {
  catalogueReviewPath,
  entitlementPackagesPath,
  entitlementPath,
} from "../api/entitlements/contracts";
import { OwnerOperations } from "../api/identity/owner-operations";
import { Identity } from "../api/identity/service";
import { Database, initialize } from "../api/infrastructure/database";
import { RateLimit } from "../api/infrastructure/rate-limit";
import { assertComposition } from "./browser-composition";
import { localTls } from "./local-tls";
import { SyntheticClient, syntheticChurch, syntheticUser } from "./p2-fixtures";

if (process.platform !== "linux" || !process.env.CHURCH_BROWSER_CONTAINER)
  throw new Error("Use the isolated browser container");

const evidence = process.env.CHURCH_EVIDENCE_DIR ?? "output/entitlement-a";
const tls = await localTls("/tmp/entitlement-tls");
const conf: Config = {
  cert: tls.cert,
  key: tls.key,
  origin: "https://localhost:3448",
  port: 3448,
  mongoUrl: "mongodb://host.docker.internal:27119/?replicaSet=church-local&directConnection=true",
  redisUrl: "redis://host.docker.internal:6391",
  database: `church_cms_test_entitlement_${crypto.randomUUID().replaceAll("-", "")}`,
  csrfKey: crypto.randomUUID() + crypto.randomUUID(),
};
const database = new Database(conf);
const rate = new RateLimit(conf.redisUrl, conf.csrfKey);
const profile = "/tmp/entitlement-firefox";
const checks: string[] = [];
const errors: string[] = [];
const secrets: string[] = [];

function check(result: unknown, label: string): asserts result {
  if (!result) throw new Error(label);
  checks.push(label);
}

await mkdir(evidence, { recursive: true });
await mkdir(profile, { mode: 0o700 });
for (const args of [
  ["-N", "--empty-password"],
  ["-A", "-n", "Church CMS Entitlement Local", "-t", "C,,", "-i", tls.ca],
]) {
  if (Bun.spawnSync(["certutil", ...args, "-d", `sql:${profile}`]).exitCode !== 0)
    throw new Error("Could not import the private test CA");
}

const browser = await firefox.launchPersistentContext(profile, { headless: true });
const page = await browser.newPage();
page.setDefaultTimeout(10000);
page.on("pageerror", (error) => errors.push(error.message));
let server: ReturnType<typeof Bun.serve> | undefined;

try {
  await database.client.connect();
  await initialize(database.db);
  await database.ready();
  await rate.connect();
  const identity = new Identity(database, rate, conf);
  await identity.initialize();
  const app = createApp(identity, conf, { dist: "/work/dist", log: () => {} });
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: conf.port,
    tls: { cert: Bun.file(tls.cert), key: Bun.file(tls.key) },
    fetch: (request) => app(request, { ip: "entitlement-browser" }),
  });

  const account = await new OwnerOperations(database).create({
    email: "owner-entitlement@example.test",
    displayName: "Owner kiểm thử",
  });
  const password = `Kiểm thử 🌿 ${crypto.randomUUID()}`;
  secrets.push(account.temporaryPassword, password);

  const ownerPage = await page.goto(conf.origin + catalogueReviewPath);
  check(ownerPage?.ok(), "Owner entry route is served");
  try {
    await page.getByLabel("Email", { exact: true }).fill(account.email);
  } catch (error) {
    throw new Error(
      `Không mở được đăng nhập Owner. ${new URL(page.url()).pathname}. ${(await page.locator("h1, h2").allTextContents()).join(" · ")}. ${errors.join(" · ")}`,
      { cause: error },
    );
  }
  await page.getByLabel("Mật khẩu", { exact: true }).fill(account.temporaryPassword);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.getByRole("heading", { name: "Đổi mật khẩu" }).waitFor();
  await page.getByLabel("Mật khẩu mới", { exact: true }).fill(password);
  await page.getByLabel("Nhập lại mật khẩu", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Lưu mật khẩu" }).click();
  await page.getByRole("heading", { name: "Đăng nhập", exact: true }).waitFor();
  await page.getByLabel("Mật khẩu", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.waitForURL(conf.origin + catalogueReviewPath);
  await page.getByRole("heading", { name: "Danh mục tính năng", exact: true }).waitFor();
  await page.getByText("37 / 37 tính năng").waitFor();
  check(
    (await page.locator(".entitlement-table tbody tr").count()) === 37,
    "deep link after login and 37 rows",
  );

  await page.getByRole("searchbox", { name: "Tìm tính năng" }).fill("ho so tin huu");
  await page.getByText("1 / 37 tính năng").waitFor();
  check(
    (await page.locator(".entitlement-table tbody tr").count()) === 1,
    "accent-insensitive search",
  );
  await page.getByRole("button", { name: "Sửa tên Hồ sơ tín hữu" }).click();
  const dialog = page.getByRole("dialog", { name: "Sửa tên tính năng" });
  const field = dialog.getByRole("textbox", { name: "Tên hiển thị" });
  check(
    await field.evaluate((element) => document.activeElement === element),
    "focus enters dialog",
  );
  await field.fill("Quản lý gia đình");
  await dialog.getByRole("button", { name: "Lưu tên" }).click();
  await dialog.getByText("Tên hiển thị này đã được dùng.", { exact: true }).waitFor();
  check(await dialog.isVisible(), "duplicate rejected in the real edit form");
  await field.fill("Hồ sơ thành viên Hội Thánh");
  await dialog.getByRole("button", { name: "Lưu tên" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.reload();
  await page.getByRole("button", { name: "Sửa tên Hồ sơ thành viên Hội Thánh" }).waitFor();
  check(
    await page
      .locator(".entitlement-table")
      .getByText("Thuộc viên → hồ sơ tín hữu, sinh hoạt, Báp-têm và ảnh đại diện")
      .isVisible(),
    "new name persists and the original binding is still visible",
  );

  await page.getByRole("combobox", { name: "Nhóm tính năng" }).selectOption("Quản trị hệ thống");
  await page.getByText("5 / 37 tính năng").waitFor();
  await page.getByRole("combobox", { name: "Nhóm tính năng" }).selectOption("");
  await page.getByText("37 / 37 tính năng").waitFor();

  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 901, 900, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await assertComposition(page, `catalog-${width}-${theme}`, check, evidence);
      check(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `catalog-${width}-${theme}-bounded`,
      );
      if (width === 1440 || width === 390) {
        await page.screenshot({ path: `${evidence}/catalog-${width}-${theme}.png` });
      }
    }
  }

  await page.getByRole("button", { name: "Mở điều hướng" }).click();
  await page
    .getByRole("navigation", { name: "Điều hướng" })
    .getByRole("button", { name: "Hội Thánh", exact: true })
    .click();
  await page.getByRole("button", { name: "Mở điều hướng" }).click();
  await page
    .getByRole("navigation", { name: "Điều hướng" })
    .getByRole("button", { name: "Entitlement", exact: true })
    .click();
  await page.waitForURL(conf.origin + entitlementPath);
  await page.getByRole("tab", { name: "Danh mục tính năng" }).click();
  await page.getByText("37 / 37 tính năng").waitFor();
  check(
    await page.getByRole("heading", { name: "Danh mục tính năng" }).isVisible(),
    "mobile owner navigation reaches catalogue",
  );

  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByRole("tab", { name: "Gói tính năng" }).click();
  await page.getByRole("heading", { name: "Ma trận tính năng" }).waitFor();
  for (const value of ["795.000 đ", "1.150.000 đ", "1.790.000 đ"])
    await page.getByText(value, { exact: true }).waitFor();
  const viewport = page.getByRole("region", { name: "Ma trận tính năng theo gói" });
  const canvas = viewport.locator("canvas");
  const table = viewport.getByRole("table");
  const starter = page.getByRole("checkbox", {
    name: "Starter · Hồ sơ thành viên Hội Thánh",
    exact: true,
  });
  await viewport.locator('[data-matrix-renderer="canvas"]').waitFor();
  check(
    (await table.getByRole("columnheader").count()) === 5 && !(await starter.isChecked()),
    "initial prices and three empty packages",
  );

  await page.getByRole("button", { name: "Sửa giá Starter", exact: true }).click();
  const editPrice = page.getByRole("dialog", { name: "Sửa giá Starter" });
  const price = editPrice.getByRole("textbox", { name: "Giá niêm yết (đ)" });
  await price.fill("0");
  await editPrice.getByRole("button", { name: "Cập nhật giá" }).click();
  await editPrice.getByText("Nhập giá VNĐ từ 1 đến 999.999.999.").waitFor();
  await price.fill("805000");
  await editPrice.getByRole("button", { name: "Cập nhật giá" }).click();
  await page.getByText("805.000 đ", { exact: true }).waitFor();
  check(true, "price field rejects zero and keeps the draft change");

  for (const [index, name] of ["Sinh hoạt Plus", "Cộng đồng"].entries()) {
    await page.getByRole("button", { name: "Thêm gói", exact: true }).click();
    const add = page.getByRole("dialog", { name: "Thêm gói" });
    const nameField = add.getByRole("textbox", { name: "Tên gói" });
    await nameField.fill(index === 0 ? "Starter" : name);
    await add.getByRole("textbox", { name: "Giá gói (đ)" }).fill("1250000");
    if (index === 0) {
      await add.getByRole("button", { name: "Thêm vào ma trận" }).click();
      await add.getByText("Tên gói này đã được dùng.").waitFor();
      await nameField.fill(name);
      await add.getByRole("combobox", { name: "Trạng thái" }).selectOption("ready");
      await page.screenshot({ path: `${evidence}/packages-add-dialog.png` });
    }
    await add.getByRole("button", { name: "Thêm vào ma trận" }).click();
    await add.waitFor({ state: "hidden" });
  }
  check(
    (await table.getByRole("columnheader").count()) === 7,
    "new packages appear as matrix columns",
  );
  await starter.focus();
  await page.keyboard.press("Space");
  check(await starter.isChecked(), "keyboard toggles the Canvas checkbox");
  const newPackageOption = page.getByRole("checkbox", {
    name: "Sinh hoạt Plus · Hồ sơ thành viên Hội Thánh",
    exact: true,
  });
  await newPackageOption.click();
  check(await newPackageOption.isChecked(), "click toggles the same logical cell on Canvas");

  await page.getByRole("tab", { name: "Danh mục tính năng" }).click();
  await page
    .getByRole("dialog", { name: "Có thay đổi chưa lưu" })
    .getByRole("button", { name: "Ở lại" })
    .click();
  check(await starter.isChecked(), "switching to catalogue protects an unsaved draft");

  await viewport.evaluate((element) => {
    element.scrollLeft = 0;
    element.scrollTop = 0;
  });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const pinnedBefore = await table
    .getByRole("columnheader")
    .first()
    .evaluate((header) => header.getBoundingClientRect().top);
  const headerInk = () =>
    canvas.evaluate((element: HTMLCanvasElement) => {
      const context = element.getContext("2d");
      if (!context) return 0;
      const pixels = context.getImageData(3, 4, 146, 28).data;
      let ink = 0;
      for (let offset = 0; offset < pixels.length; offset += 4) {
        if (Number(pixels[offset]) + Number(pixels[offset + 1]) + Number(pixels[offset + 2]) < 510)
          ink++;
      }
      return ink;
    });
  const inkBefore = await headerInk();
  await viewport.evaluate((element) => {
    element.scrollTop = 160;
  });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  const inkAfter = await headerInk();
  const pinnedAfter = await table
    .getByRole("columnheader")
    .first()
    .evaluate((header) => header.getBoundingClientRect().top);
  check(
    inkBefore > 0 &&
      Math.abs(inkBefore - inkAfter) <= inkBefore * 0.08 &&
      Math.abs(pinnedAfter - pinnedBefore) <= 1,
    "Canvas clips rows below the pinned heading",
  );

  const scroll = await viewport.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
    return [element.scrollLeft, element.scrollTop];
  });
  await page.getByRole("button", { name: "HTML", exact: true }).click();
  await viewport.locator('[data-matrix-renderer="html"]').waitFor();
  const afterToggle = await viewport.evaluate((element) => [element.scrollLeft, element.scrollTop]);
  check(
    Number(scroll[0]) > 0 &&
      Number(scroll[1]) > 0 &&
      JSON.stringify(scroll) === JSON.stringify(afterToggle) &&
      (await starter.isChecked()) &&
      (await newPackageOption.isChecked()),
    "HTML switch keeps horizontal/vertical scroll and selections",
  );
  await page.getByRole("button", { name: "Canvas 2D", exact: true }).click();
  await viewport.locator('[data-matrix-renderer="canvas"]').waitFor();
  await canvas.evaluate((node) =>
    node.dispatchEvent(new Event("contextlost", { cancelable: true })),
  );
  await viewport.locator('[data-matrix-renderer="html"]').waitFor();
  check(
    await newPackageOption.isChecked(),
    "matrix falls back to HTML if the Canvas context is lost",
  );
  await canvas.evaluate((node) => node.dispatchEvent(new Event("contextrestored")));
  await viewport.locator('[data-matrix-renderer="canvas"]').waitFor();

  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" && response.url().endsWith(entitlementPackagesPath),
  );
  await page.getByRole("button", { name: "Lưu ma trận", exact: true }).click();
  check((await saved).ok(), "matrix saved through the real API");
  await page
    .getByRole("strong")
    .filter({ hasText: /^Đã lưu ma trận gói\.$/ })
    .waitFor();
  await page.getByText("805.000 đ", { exact: true }).waitFor();
  await page.reload();
  await page.getByText("805.000 đ", { exact: true }).waitFor();
  check(
    (await starter.isChecked()) &&
      (await newPackageOption.isChecked()) &&
      (await table.getByRole("columnheader").count()) === 7,
    "reloading preserves package, price and feature selection",
  );

  for (const theme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    for (const width of [1440, 901, 900, 390]) {
      await page.setViewportSize({ width, height: 1050 });
      await assertComposition(page, `packages-${width}-${theme}`, check, evidence);
      check(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `packages-${width}-${theme}-bounded`,
      );
      if (width === 1440 || width === 390) {
        await page.evaluate(() => {
          window.scrollTo(0, 0);
          document.querySelector("main")?.scrollTo(0, 0);
        });
        await page.screenshot({ path: `${evidence}/packages-${width}-${theme}.png` });
      }
    }
  }
  await page.getByRole("tab", { name: "Sinh hoạt Plus", exact: true }).click();
  check(
    (await newPackageOption.isChecked()) && (await canvas.count()) === 0,
    "mobile edits one package using HTML",
  );
  await newPackageOption.uncheck();
  await page.getByRole("button", { name: "Hủy thay đổi" }).click();
  check(await newPackageOption.isChecked(), "cancel restores the saved mobile selection");
  const fixtureOwner = new SyntheticClient("owner", conf.origin, (request) =>
    app(request, { ip: "entitlement-fixture-owner" }),
  );
  check(
    (await fixtureOwner.login(account.email, password)).status === 200,
    "Owner fixture session",
  );
  const church = await syntheticChurch(fixtureOwner, "Hội Thánh Bình An");
  await syntheticChurch(fixtureOwner, "Hội Thánh Hy Vọng");
  const churchAccount = new SyntheticClient("church", conf.origin, (request) =>
    app(request, { ip: "entitlement-fixture-secretary" }),
  );
  const secretary = await syntheticUser(fixtureOwner, churchAccount, church, "secretary");
  secrets.push(secretary.password);

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(`${conf.origin}/owner/churches/${church.id}`);
  await page.getByRole("heading", { name: church.name, exact: true }).waitFor();
  await page.getByRole("button", { name: `Chọn gói cho ${church.name}` }).click();
  const assignment = page.getByRole("dialog", { name: `Chọn gói · ${church.name}` });
  const packagesToAssign = assignment.getByRole("combobox", { name: "Gói tính năng" });
  check(
    await packagesToAssign
      .locator('option[value="go"]')
      .evaluate((option: HTMLOptionElement) => option.disabled),
    "draft Go cannot be assigned",
  );
  await packagesToAssign.selectOption("starter");
  await page.screenshot({ path: `${evidence}/church-assignment.png` });
  await assignment.getByRole("button", { name: "Lưu gán gói" }).click();
  await assignment.waitFor({ state: "hidden" });
  await page.getByText("Starter", { exact: true }).waitFor();

  await page.getByRole("button", { name: `Xem theo vai trò tại ${church.name}` }).click();
  const preview = page.getByRole("dialog", { name: `Xem theo vai trò · ${church.name}` });
  await preview.getByRole("button", { name: "Xem quyền tính năng" }).click();
  await preview.getByRole("heading", { name: "Hồ sơ thành viên Hội Thánh" }).waitFor();
  check(
    await preview.getByText("1 / 1 tính năng trong gói").isVisible(),
    "Secretary preview shows the licensed feature",
  );
  await preview.getByRole("combobox", { name: "Vai trò" }).selectOption("treasurer");
  await preview.getByRole("button", { name: "Xem quyền tính năng" }).click();
  await preview.getByRole("tab", { name: "Tất cả trong gói" }).click();
  check(
    await preview.getByText("Cần quyền bổ sung").isVisible(),
    "Treasurer preview shows role restriction",
  );
  await page.screenshot({ path: `${evidence}/church-role-preview.png` });
  await preview.getByLabel("Đóng", { exact: true }).click();

  await page.locator(".church-back").click();
  await page.getByText("Hội Thánh Hy Vọng", { exact: true }).waitFor();
  await page.getByRole("combobox", { name: "Gói hiện tại" }).selectOption("starter");
  await page.getByRole("table").getByText("Starter", { exact: true }).waitFor();
  check(
    (await page.getByText("Hội Thánh Hy Vọng", { exact: true }).count()) === 0,
    "assignment filter excludes legacy churches",
  );
  await page.screenshot({ path: `${evidence}/church-packages-1440-light.png` });
  await page.setViewportSize({ width: 390, height: 880 });
  await page.emulateMedia({ colorScheme: "dark" });
  await assertComposition(page, "church-assignment-390-dark", check, evidence);
  check(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "no page overflow on mobile church assignment",
  );
  await page.screenshot({ path: `${evidence}/church-packages-390-dark.png` });

  const staffPage = await browser.newPage();
  staffPage.on("pageerror", (error) => errors.push(error.message));
  await staffPage.setViewportSize({ width: 1440, height: 960 });
  const staffResponse = await staffPage.goto(
    `${conf.origin}/${church.code}/workbook?sheet=visitor`,
  );
  check(staffResponse?.ok(), "the tenant workbook entry route is served");
  try {
    await staffPage.getByLabel("Email", { exact: true }).fill(secretary.email);
    await staffPage.getByLabel("Mật khẩu", { exact: true }).fill(secretary.password);
  } catch (error) {
    const heading = await staffPage.locator("h1, h2").allTextContents();
    throw new Error(
      `Không mở được đăng nhập Hội Thánh. ${new URL(staffPage.url()).pathname}. ${heading.join(" · ")}. ${errors.join(" · ")}`,
      { cause: error },
    );
  }
  await staffPage.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await staffPage.locator("#profile-workbook-sheets-tab-believer").waitFor();
  check(
    (await staffPage.locator("#profile-workbook-sheets-tab-visitor").count()) === 0,
    "unlicensed profile tab is absent after deep link",
  );
  check(
    (await staffPage.getByRole("tab", { name: "Gia đình" }).count()) === 0,
    "unlicensed family table is absent",
  );
  await staffPage.getByRole("tab", { name: "Gói tính năng" }).click();
  await staffPage.getByRole("heading", { name: "Gói của Hội Thánh" }).waitFor();
  check(
    await staffPage.getByRole("heading", { name: "Hồ sơ thành viên Hội Thánh" }).isVisible(),
    "real church session shows its assigned feature name",
  );
  await staffPage.screenshot({ path: `${evidence}/church-staff-package.png` });
  const denied = await staffPage.evaluate(async (id) => {
    const reply = await fetch(`/api/v1/churches/${id}/members?type=visitor`);
    return [reply.status, (await reply.json()).error?.code];
  }, church.id);
  check(
    denied[0] === 403 && denied[1] === "FEATURE_NOT_INCLUDED",
    "unlicensed profile API is denied",
  );
  await staffPage.close();

  check(!errors.length, "no browser JavaScript errors");

  await Bun.write(
    `${evidence}/browser-results.json`,
    JSON.stringify({ checks, status: "PASS" }, null, 2),
  );
  console.info(`${checks.length} checks passed`);
} catch (error) {
  let message = error instanceof Error ? error.message : "Browser verification failed";
  for (const secret of secrets) message = message.replaceAll(secret, "[redacted]");
  throw new Error(message);
} finally {
  await browser.close();
  await server?.stop(true);
  if (
    database.db.databaseName === conf.database &&
    conf.database.startsWith("church_cms_test_entitlement_")
  )
    await database.db.dropDatabase();
  await database.client.close();
  if (rate.client.isOpen) rate.client.destroy();
}
