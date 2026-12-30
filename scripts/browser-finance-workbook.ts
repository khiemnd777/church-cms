import { mkdir } from "node:fs/promises";
import { expect, firefox, type Locator, type Page } from "@playwright/test";
import { ObjectId } from "mongodb";
import { createApp } from "../api/app";
import type { Config } from "../api/config";
import type { GivingCode } from "../api/finance/transactions-model";
import { Identity } from "../api/identity/service";
import { Database, initialize } from "../api/infrastructure/database";
import { RateLimit } from "../api/infrastructure/rate-limit";
import { businessDay } from "../api/members/dates";
import { resourceCode } from "../api/resource-code";
import { assertComposition } from "./browser-composition";
import { localTls } from "./local-tls";
import { check, SyntheticClient, seedP2, syntheticOwner, syntheticUser } from "./p2-fixtures";
import { financeChurch, financeRoot, financeSetup } from "./p51-fixtures";

if (process.platform !== "linux" || !process.env.CHURCH_BROWSER_CONTAINER)
  throw Error("Use isolated browser container");
const output = process.env.CHURCH_EVIDENCE_DIR ?? "output/workbook/g7/browser";
await mkdir(output, { recursive: true });
const tls = await localTls("/tmp/workbook-finance-tls");
const conf: Config = {
  ...tls,
  origin: "https://localhost:3507",
  port: 3507,
  mongoUrl: "mongodb://host.docker.internal:27119/?replicaSet=church-local&directConnection=true",
  redisUrl: "redis://host.docker.internal:6391",
  database: `church_cms_test_browser_g7_${crypto.randomUUID().replaceAll("-", "")}`,
  csrfKey: crypto.randomUUID() + crypto.randomUUID(),
};
const db = new Database(conf);
const rate = new RateLimit(conf.redisUrl, conf.csrfKey);
const profile = "/tmp/workbook-finance-firefox";
await mkdir(profile, { recursive: true });
for (const args of [
  ["-N", "--empty-password", "-d", `sql:${profile}`],
  ["-A", "-d", `sql:${profile}`, "-n", "Workbook G7 private CA", "-t", "C,,", "-i", tls.ca],
]) {
  check(Bun.spawnSync(["certutil", ...args]).exitCode === 0, "private TLS CA imported");
}
const context = await firefox.launchPersistentContext(profile, {
  headless: true,
  viewport: { width: 1440, height: 1000 },
});
context.setDefaultTimeout(15000);
declare global {
  interface Window {
    g7ReactCommits: number;
    g7ReactRenderer: number;
    __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown;
  }
}
await context.addInitScript(() => {
  window.g7ReactCommits = 0;
  window.g7ReactRenderer = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    inject: () => ++window.g7ReactRenderer,
    onCommitFiberRoot: () => {
      window.g7ReactCommits++;
    },
    onCommitFiberUnmount: () => {},
  };
});
const page = await context.newPage();
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
const checks: string[] = [];
const measurements: {
  width: number;
  lines: number;
  reactCommits: number;
  caret: number;
  amount: string;
}[] = [];
function assert(condition: unknown, label: string) {
  check(condition, label);
  checks.push(label);
  console.info(label);
}
async function paste(field: Locator, value: string) {
  await field.focus();
  const result = await field.evaluate((input: HTMLInputElement, text) => {
    input.setSelectionRange(0, input.value.length);
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    // Set the payload explicitly because Firefox can strip it from synthetic ClipboardEvents.
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: clipboardData });
    input.dispatchEvent(event);
    return {
      delivered: clipboardData.getData("text/plain"),
      handled: event.defaultPrevented,
    };
  }, value);
  check(result.delivered === value && result.handled, "paste payload reached CurrencyField");
}
async function signIn(p: Page, code: string, user: { email: string; password: string }) {
  await p.goto(`${conf.origin}/${code}/login`);
  await p.getByLabel("Email", { exact: true }).fill(user.email);
  await p.getByLabel("Mật khẩu", { exact: true }).fill(user.password);
  await p.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await p.getByRole("button", { name: "Thông tin truy cập", exact: true }).waitFor();
}
function capture(name: string) {
  return page.screenshot({ path: `${output}/${name}.png` });
}

let server: ReturnType<typeof Bun.serve> | undefined;
try {
  await db.client.connect();
  await initialize(db.db);
  await rate.connect();
  const identity = new Identity(db, rate, conf);
  await identity.initialize();
  const app = createApp(identity, conf, { log: () => {} });
  const client = (realm: "church" | "owner" = "church") => {
    const ip = crypto.randomUUID();
    return new SyntheticClient(realm, conf.origin, (req) => app(req, { ip }));
  };
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: conf.port,
    tls: { cert: Bun.file(tls.cert), key: Bun.file(tls.key) },
    fetch: (req) => app(req, { ip: "workbook-g7-browser" }),
  });
  const owner = client("owner");
  await syntheticOwner(db, owner);
  const church = await financeChurch(owner, "Hội Thánh kiểm thử G7");
  const ps = client(),
    ts = client(),
    ss = client(),
    member = client();
  await syntheticUser(owner, ps, church, "pastor");
  const treasurer = await syntheticUser(owner, ts, church, "treasurer");
  const secretary = await syntheticUser(owner, ss, church, "secretary");
  await syntheticUser(owner, member, church, "member");
  const root = financeRoot(church);
  const fund = await ps.call(`${root}/funds`, { name: "Quỹ Sinh hoạt Hội Thánh" });
  assert(fund.status === 201, "quỹ tạo qua lệnh nghiệp vụ");
  const fundId: string = fund.payload.data.fundId;
  assert(
    (await ps.call(`${root}/settings`, financeSetup)).status === 201,
    "thiết lập quyền đề xuất chi",
  );
  const date = businessDay();
  const month = date.slice(0, 7);
  const receipt = {
    businessDate: date,
    fundId,
    mode: "aggregate",
    purpose: "Dâng hiến sinh hoạt chung",
    sourceReference: "G7-SEED",
    amount: "10000000",
    submissionId: crypto.randomUUID(),
  };
  const preview = await ts.call(`${root}/receipts/preview`, receipt);
  assert(preview.status === 200, "xem trước phiếu thu chuẩn bị dữ liệu");
  assert(
    (
      await ts.call(`${root}/receipts`, {
        receipt,
        previewToken: preview.payload.data.previewToken,
      })
    ).status === 201,
    "ghi thu làm số dư chi",
  );
  const expenses = `${root}/expense-proposals`;
  async function propose(who: SyntheticClient, purpose: string) {
    const proposal = { purpose, fundId, amount: "250000", submissionId: crypto.randomUUID() };
    const preview = await who.call(`${expenses}/preview`, proposal);
    check(preview.status === 200, "preview proposal fixture");
    const result = await who.call(expenses, {
      proposal,
      previewToken: preview.payload.data.previewToken,
    });
    check(result.status === 201, "post proposal fixture");
    return result.payload.data.proposalId as string;
  }
  const proposalId = await propose(ss, "Mua nhạc cụ cho ban thờ phượng");
  await propose(ts, "Khoản chi của thủ quỹ");
  const other = await financeChurch(owner, "Hội Thánh khác G7");
  const decision = { decision: "approved", reason: "Chi cho buổi thờ phượng" };
  const pass = await ps.call(`${expenses}/${proposalId}/preview`, decision, { version: 1 });
  check(pass.status === 200, "preview decision fixture");
  assert(
    (
      await ps.call(
        `${expenses}/${proposalId}/decision`,
        {
          decision,
          previewToken: pass.payload.data.previewToken,
        },
        { version: 1 },
      )
    ).status === 200,
    "duyệt đề xuất chi qua lệnh nghiệp vụ",
  );
  const payment = { submissionId: crypto.randomUUID() };
  const canPay = await ts.call(`${expenses}/${proposalId}/payment-preview`, payment, {
    version: 2,
  });
  check(canPay.status === 200, "preview payment fixture");
  assert(
    (
      await ts.call(
        `${expenses}/${proposalId}/payment`,
        {
          payment,
          previewToken: canPay.payload.data.previewToken,
          confirmed: true,
        },
        { version: 2 },
      )
    ).status === 201,
    "phiếu chi đến từ đề xuất đã duyệt",
  );

  for (const who of [ss, member])
    assert(
      (await who.call(`${root}/payments`)).status === 403,
      `chặn danh sách phiếu chi ngoài quyền ${who === ss ? "thư ký" : "thuộc viên"}`,
    );
  assert((await owner.call(`owner/${root}/payments`)).status === 403, "chặn phiếu chi từ hệ Owner");
  assert(
    (await ts.call(`${financeRoot(other)}/payments`)).status === 403,
    "chặn phiếu chi khác Hội Thánh",
  );
  assert(
    (await ss.call(`${expenses}?match=Khoản+chi+của+thủ+quỹ`)).payload.data.items.length === 0,
    "tìm đề xuất không vượt quyền",
  );
  const payList = await ps.call(`${root}/payments?period=${month}&match=nhạc+cụ`);
  const payRow = payList.payload.data.items[0];
  assert(
    payList.status === 200 && payRow.amount === "250000" && !("proposalCode" in payRow),
    "danh sách phiếu chi lọc theo nội dung, giữ tiền chính xác",
  );
  assert(
    (await ts.call(`${root}/payments?direction=invalid`)).status === 400,
    "chặn chiều sắp xếp ngoài hợp đồng",
  );

  const { members } = await seedP2(db, church.id, treasurer.id, 124);
  const donors = members
    .filter((row) => ["active", "long_absent"].includes(row.participation))
    .slice(0, 100);
  assert(donors.length === 100, "đủ 100 người dâng hiến giả lập");
  const now = new Date();
  await db.db.collection<GivingCode>("finance_giving_codes").insertMany(
    donors.map((d) => ({
      _id: new ObjectId(),
      churchId: new ObjectId(church.id),
      memberId: d._id,
      code: resourceCode("DH"),
      memberCode: d.code,
      memberName: d.fullName,
      status: "active",
      version: 1,
      writeFence: 0,
      createdAt: now,
      updatedAt: now,
    })),
  );

  await signIn(page, church.code, treasurer);
  await page.getByRole("button", { name: "Dâng hiến & Quỹ", exact: true }).click();
  await page.getByRole("button", { name: "Mở Bảng tính tài chính" }).click();
  await expect(page.getByRole("heading", { name: "Tài chính", exact: true })).toBeVisible();
  await expect(
    page.getByRole("gridcell", { name: "Dâng hiến sinh hoạt chung", exact: true }),
  ).toBeVisible();
  const tabs = [
    ["Quỹ", ["Tên quỹ", "Tình trạng"]],
    [
      "Thu và dâng hiến",
      ["Ngày thu", "Quỹ", "Diễn giải", "Hình thức thu", "Số tiền", "Tình trạng"],
    ],
    ["Đề xuất chi", ["Ngày gửi", "Người gửi", "Quỹ", "Nội dung chi", "Số tiền", "Tình trạng"]],
    ["Phiếu chi", ["Ngày chi", "Quỹ", "Nội dung chi", "Số tiền", "Người lập", "Tình trạng"]],
    ["Sổ thu chi", ["Ngày ghi sổ", "Quỹ", "Loại bút toán", "Số tiền"]],
    ["Kỳ sổ", ["Kỳ", "Tình trạng", "Thu ròng"]],
  ] as const;
  const financeTab = (name: string) => page.getByRole("tab", { name, exact: true });
  for (const [label, headers] of tabs) {
    await financeTab(label).click();
    const table = page.getByRole("grid", { name: label, exact: true });
    await expect(table).toBeVisible();
    const actual = await table.locator(".workbook-column-actions > :first-child").allTextContents();
    assert(
      actual.length === headers.length &&
        headers.every((heading, index) => actual[index]?.trim() === heading) &&
        !actual.some((heading) => /mã\s/i.test(heading)),
      `cột desktop đúng bản phác · ${label} [${actual.join(", ")}]`,
    );
  }
  await financeTab("Phiếu chi").click();
  await page.getByRole("button", { name: "Xem phiếu chi", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByText("250.000 ₫", { exact: false }).first(),
  ).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Đóng", exact: true }).click();
  await financeTab("Sổ thu chi").click();
  await expect(page.getByText("9.750.000 ₫", { exact: true })).toBeVisible();
  await financeTab("Kỳ sổ").click();
  await page.getByRole("button", { name: "Mở kỳ sổ", exact: true }).first().click();
  await expect(page.getByRole("button", { name: "Đối chiếu kỳ", exact: true })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Đóng", exact: true }).click();
  await financeTab("Thu và dâng hiến").click();
  await expect(page.getByRole("grid", { name: "Thu và dâng hiến", exact: true })).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Tìm trong Tài chính" });
  await search.fill("không có khoản thu này");
  await expect(page.getByText("Không có dòng phù hợp.")).toBeVisible();
  await search.fill("SINH HOẠT");
  await expect(
    page.getByRole("gridcell", { name: "Dâng hiến sinh hoạt chung", exact: true }),
  ).toBeVisible();
  await expect(
    page.locator("header").getByRole("button", { name: "Thêm dòng", exact: true }),
  ).toHaveCount(1);
  await expect(page.getByRole("button", { name: /CSV|XLSX/ })).toHaveCount(0);
  await assertComposition(page, "tai-chinh-desktop", assert, output);
  await capture("g7-finance-desktop-light");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(
    page.locator("header").getByRole("button", { name: "Thêm dòng", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".profile-workbook-mobile dt").filter({ hasText: /^Mã / })).toHaveCount(
    0,
  );
  await assertComposition(page, "tai-chinh-mobile", assert, output);
  await capture("g7-finance-mobile-dark");

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByRole("button", { name: "Thêm dòng", exact: true }).click();
  const form = page.getByRole("dialog", { name: "Lập phiếu thu" });
  const field = (line: number) => form.getByLabel(`Số tiền dòng ${line}`, { exact: true });
  await form.getByRole("button", { name: "Chọn quỹ thu" }).click();
  await page
    .getByRole("dialog", { name: "Chọn quỹ", exact: true })
    .getByRole("button", { name: "Quỹ Sinh hoạt Hội Thánh" })
    .click();
  await form.getByLabel("Nguồn tham chiếu", { exact: true }).fill("G7-PHIEU-100");
  await form.getByLabel("Diễn giải", { exact: true }).fill("Dâng hiến 100 dòng kiểm thử");
  const aggregate = form.getByLabel("Số tiền VND", { exact: true });
  await paste(aggregate, "9.007.199.254.740.993 ₫");
  await expect(aggregate).toHaveValue("9.007.199.254.740.993");
  await paste(aggregate, "10,50");
  await expect(aggregate).toHaveValue("9.007.199.254.740.993");
  await paste(aggregate, "1000000000000000000");
  await expect(aggregate).toHaveValue("9.007.199.254.740.993");
  await paste(aggregate, "999.999.999.999.999.999 VNĐ");
  await expect(aggregate).toHaveValue("999.999.999.999.999.999");
  assert(true, "dán VNĐ, từ chối phần lẻ và quá 18 chữ số");
  await form.getByLabel("Hình thức thu", { exact: true }).selectOption("itemized");
  for (const [index, donor] of donors.entries()) {
    await form.getByRole("button", { name: "Thêm dòng dâng hiến" }).click();
    const picker = page.getByRole("dialog", { name: "Chọn người dâng hiến" });
    await picker.getByLabel("Tìm người dâng hiến").fill(donor.fullName);
    await picker.getByRole("button", { name: "Tìm", exact: true }).click();
    await picker.getByRole("button", { name: donor.fullName, exact: true }).click();
    await field(index + 1).fill("1");
  }
  await expect(form.getByRole("button", { name: "Thêm dòng dâng hiến" })).toBeDisabled();
  const active = field(100);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await page.emulateMedia({ colorScheme: width === 1440 ? "light" : "dark" });
    await active.fill("");
    const before = await page.evaluate(() => ({
      commits: window.g7ReactCommits,
      renderer: window.g7ReactRenderer,
    }));
    assert(
      before.commits > 0 && before.renderer > 0,
      `hook React đã ghi nhận render trước khi gõ ở ${width}px`,
    );
    await active.pressSequentially("1000000");
    await expect(active).toHaveValue("1.000.000");
    await active.evaluate((input: HTMLInputElement) => input.setSelectionRange(3, 3));
    await active.press("9");
    await expect(active).toHaveValue("10.900.000");
    const caret = await active.evaluate((input: HTMLInputElement) => input.selectionStart);
    assert(caret === 4, `con trỏ giữ theo vị trí chữ số khi đổi nhóm ở ${width}px`);
    await active.press("Backspace");
    await expect(active).toHaveValue("1.000.000");
    await active.evaluate((input: HTMLInputElement) => input.setSelectionRange(2, 2));
    await active.press("Backspace");
    await expect(active).toHaveValue("000.000");
    await active.fill("1000000");
    assert(
      await active.evaluate((input: HTMLInputElement) => input.inputMode === "numeric"),
      `bàn phím số ở ${width}px`,
    );
    assert(
      (await form.locator('input[inputmode="numeric"]').count()) === 100,
      `100 ô VNĐ ở ${width}px`,
    );
    const untouched = await form
      .locator('input[inputmode="numeric"]')
      .evaluateAll((inputs) =>
        inputs.slice(0, 99).every((element) => (element as HTMLInputElement).value === "1"),
      );
    assert(untouched, `99 ô còn lại giữ giá trị ở ${width}px`);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const commits = await page.evaluate(() => window.g7ReactCommits);
    assert(commits === before.commits, `0 lần React commit trong chuỗi gõ ở ${width}px`);
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth === innerWidth),
      `không tràn ngang trang ở ${width}px`,
    );
    measurements.push({
      width,
      lines: 100,
      reactCommits: commits - before.commits,
      caret: caret ?? -1,
      amount: await active.inputValue(),
    });
    await active.evaluate((input) => input.scrollIntoView({ block: "center" }));
    await capture(`g7-receipt-100-${width}`);
  }
  await paste(active, "1.000.000 ₫");
  await expect(active).toHaveValue("1.000.000");
  await form.getByRole("button", { name: "Xem trước", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "Xác nhận ghi thu" });
  await expect(confirm.getByText("1.000.099 ₫", { exact: true })).toBeVisible();
  await assertComposition(page, "xem-truoc-phieu-100-dong", assert, output);
  await capture("g7-preview-100-mobile");
  await confirm.getByRole("button", { name: "Quay lại", exact: true }).click();
  await expect(active).toHaveValue("1.000.000");
  await expect(field(1)).toHaveValue("1");
  await form.getByRole("button", { name: "Xem trước", exact: true }).click();
  await confirm.getByRole("button", { name: "Xác nhận ghi thu", exact: true }).click();
  await expect(confirm).toBeHidden();
  const stored = await db.db
    .collection("finance_receipts")
    .findOne({ sourceReference: "G7-PHIEU-100" });
  assert(
    stored?.lines.length === 100 && stored.total.toString() === "1000099",
    "lưu đủ 100 dòng, tổng đúng 1.000.099 ₫",
  );

  await context.clearCookies();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, church.code, secretary);
  await page.getByRole("button", { name: "Đề xuất chi & Duyệt", exact: true }).click();
  await page.getByRole("button", { name: "Mở Bảng tính tài chính" }).click();
  await expect(financeTab("Đề xuất chi")).toBeVisible();
  await expect(financeTab("Phiếu chi")).toHaveCount(0);
  await expect(financeTab("Sổ thu chi")).toHaveCount(0);
  await expect(
    page.getByText("Mua nhạc cụ cho ban thờ phượng", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("Khoản chi của thủ quỹ", { exact: true })).toHaveCount(0);
  assert(errors.length === 0, "không có lỗi JavaScript");
  await Bun.write(
    `${output}/browser-results.json`,
    JSON.stringify({ status: "PASS", checks, measurements, errors }, null, 2),
  );
} catch (error) {
  await capture("g7-failure");
  await Bun.write(
    `${output}/browser-failure.json`,
    JSON.stringify({ checks, measurements, errors, error: String(error) }, null, 2),
  );
  throw error;
} finally {
  await context.close();
  if (server) await server.stop(true);
  await db.db.dropDatabase();
  await db.client.close();
  if (rate.client.isOpen) rate.client.destroy();
}
