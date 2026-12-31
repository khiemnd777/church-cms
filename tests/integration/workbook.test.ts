import { afterAll, beforeAll, expect, test } from "bun:test";
import { ObjectId } from "mongodb";
import { createApp } from "../../api/app";
import { config } from "../../api/config";
import { decodeFile, makeFile } from "../../api/data-exchange/files";
import type { Scope } from "../../api/identity/accounts-model";
import { Identity } from "../../api/identity/service";
import { Database, initialize } from "../../api/infrastructure/database";
import { RateLimit } from "../../api/infrastructure/rate-limit";
import { businessDay } from "../../api/members/dates";
import {
  SyntheticClient,
  seedP2,
  syntheticChurch,
  syntheticOwner,
  syntheticUser,
} from "../../scripts/p2-fixtures";
import { p43Fixture } from "../../scripts/p43-fixtures";

const conf = {
  ...config(),
  database: `church_cms_test_g2_${crypto.randomUUID().replaceAll("-", "")}`,
};
if (!["localhost", "127.0.0.1"].includes(new URL(conf.mongoUrl).hostname))
  throw new Error("Local synthetic only");
const db = new Database(conf),
  rate = new RateLimit(conf.redisUrl, conf.csrfKey);
let owner: SyntheticClient, actor: string, app: ReturnType<typeof createApp>;
const client = (realm: "owner" | "church" = "owner") =>
  new SyntheticClient(realm, conf.origin, (request) => app(request, { ip: crypto.randomUUID() }));
const fixture = () => p43Fixture(db, owner, actor);
const root = (c: { id: string }) => `owner/churches/${c.id}/workbook`;
beforeAll(async () => {
  await db.client.connect();
  await initialize(db.db);
  await rate.connect();
  const identity = new Identity(db, rate, conf);
  await identity.initialize();
  app = createApp(identity, conf, { log: () => {} });
  owner = client();
  actor = (await syntheticOwner(db, owner)).id;
});
afterAll(async () => {
  await db.db.dropDatabase();
  await rate.client.quit();
  await db.client.close();
});

test("viewport sort streams the selected range first and anchors the cursor after 500 authorized rows", async () => {
  const church = await syntheticChurch(owner);
  await seedP2(db, church.id, actor, 2104);
  const paths = [
    `owner/churches/${church.id}/members?type=believer&participation=all&sort=birthDate&direction=desc`,
    `${root(church)}/families?sort=name&direction=asc`,
  ];
  for (const path of paths) {
    const stream = await owner.call(path, undefined, {
      headers: { "x-workbook-window": "500,450,480,2,3" },
    });
    expect([path, stream.status, stream.payload.error]).toEqual([path, 200, undefined]);
    expect(stream.headers.get("cache-control")).toBe("private, no-store");
    expect(stream.payload[0]).toMatchObject({
      type: "priority",
      length: 500,
      batches: [{ start: 0 }, { start: 450 }],
    });
    expect(stream.payload[1]).toMatchObject({ type: "rows", start: 480 });
    expect(stream.payload.at(-1).type).toBe("complete");
    const batches = [...stream.payload[0].batches, ...stream.payload.slice(1, -1)];
    const actual = batches
      .sort((a, b) => a.start - b.start)
      .flatMap((batch) => batch.items.map((row: { id: string }) => row.id));
    const expected: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 5; i++) {
      const page = await owner.call(
        `${path}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
      expect(page.status).toBe(200);
      cursor = page.payload.data.nextCursor;
      expected.push(...page.payload.data.items.map((row: { id: string }) => row.id));
    }
    expect(new Set(actual).size).toBe(500);
    expect(actual).toEqual(expected);
    const continuation = await owner.call(
      `${path}&cursor=${encodeURIComponent(stream.payload.at(-1).page.nextCursor)}`,
    );
    expect(continuation.status).toBe(200);
    expect(continuation.payload.data.items).toHaveLength(25);
    expect(
      continuation.payload.data.items.every((row: { id: string }) => !actual.includes(row.id)),
    ).toBe(true);
    expect(
      (await owner.call(path, undefined, { headers: { "x-workbook-window": "2001,0,20,1,0" } }))
        .status,
    ).toBe(400);
    expect((await owner.call(`${path}&limit=501`)).status).toBe(400);
  }
}, 30000);

test("workbook cases support sparse member-only targets, multiple cases, time, stable pagination and corrective visits", async () => {
  const c = await fixture(),
    path = root(c);
  await db.db
    .collection("members")
    .updateOne({ _id: new ObjectId(c.target.id) }, { $set: { familyId: null } });
  const target = { ...c.target, label: c.people[0]?.fullName as string };
  const cells = { target, state: "completed", appointment: "2026-12-02T14:05" };
  const first = await owner.call(`${path}/cases`, { cells });
  expect([first.status, first.payload.error]).toEqual([201, undefined]);
  expect((await owner.call(`${path}/cases`, { cells })).status).toBe(201);
  const one = await owner.call(`${path}/cases?sort=appointment&limit=1`);
  expect(one.status).toBe(200);
  const row = one.payload.data.items[0];
  expect(row.cells).toMatchObject({ state: "completed", appointment: cells.appointment, target });
  const next = await owner.call(
    `${path}/cases?sort=appointment&limit=1&cursor=${one.payload.data.nextCursor}`,
  );
  expect(next.payload.data.items).toHaveLength(1);
  expect(next.payload.data.items[0].id).not.toBe(row.id);
  const options = await owner.call(
    `${path}/entries/options?field=visitCase&q=${encodeURIComponent(target.label)}`,
  );
  const visitCase = options.payload.data.items.find(
    (option: { id: string }) => option.id === row.id,
  );
  expect(visitCase.label).toContain(target.label);
  const key = crypto.randomUUID();
  const made = await owner.call(`${path}/entries`, { cells: { visitCase } }, { key });
  expect(made.status).toBe(200);
  expect(
    (await owner.call(`${path}/entries`, { cells: { visitCase } }, { key })).payload.meta.replayed,
  ).toBe(true);
  expect((await owner.call(`${path}/entries`, { cells: { visitCase } })).status).toBe(200);
  const entries = await owner.call(`${path}/entries?sort=visitCase`);
  expect(entries.status).toBe(200);
  expect(entries.payload.data.items).toHaveLength(2);
  const entry = entries.payload.data.items[0];
  const args = { method: "PATCH", version: entry.version };
  const correction = { cells: { ...entry.cells, note: "Đã ghé thăm" } };
  expect((await owner.call(`${path}/entries/${entry.id}`, correction, args)).status).toBe(200);
  expect((await owner.call(`${path}/entries/${entry.id}`, correction, args)).status).toBe(412);
});

test("rite sheets isolate types, update linked baptism once and leave participation unchanged", async () => {
  const c = await fixture(),
    path = root(c);
  const person = { id: c.target.id, label: c.people[0]?.fullName as string };
  const body = { cells: { kind: "baptism", person, state: "recorded" } };
  const baptism = await owner.call(`${path}/rites`, body);
  expect([baptism.status, baptism.payload.error]).toEqual([201, undefined]);
  const duplicate = await owner.call(`${path}/rites`, body);
  expect(duplicate.status).toBe(409);
  expect(duplicate.payload.error.resourceId).toBe(baptism.payload.data.riteId);
  for (const label of ["Ngoài hội thánh A", "Ngoài hội thánh B"])
    expect(
      (
        await owner.call(`${path}/rites`, {
          cells: { kind: "baptism", person: { id: "", label }, state: "recorded" },
        })
      ).status,
    ).toBe(201);
  const announced = { date: businessDay(), state: "announced", note: 'Thông báo, lần "một"' };
  const wedding = await owner.call(`${path}/marriage`, {
    cells: {
      bride: { id: "", label: "Cô dâu thử" },
      announcements: [announced, { date: null, state: null, note: "Lần sau" }],
    },
  });
  expect(wedding.status).toBe(201);
  expect(
    (await owner.call(`${path}/funeral`, { cells: { person, state: "recorded" } })).status,
  ).toBe(201);
  expect((await owner.call(`${path}/rites`)).payload.data.items).toHaveLength(3);
  const marriages = await owner.call(`${path}/marriage`);
  expect(marriages.payload.data.items[0].cells).toMatchObject({
    groom: null,
    bride: { label: "Cô dâu thử" },
    announcements: [announced, { date: null, state: null, note: "Lần sau" }],
  });
  expect(
    (
      await owner.call(
        `${path}/funeral/${wedding.payload.data.riteId}`,
        { cells: { person } },
        { method: "PATCH", version: 1 },
      )
    ).status,
  ).toBe(404);
  const profile = await db.db.collection("members").findOne({ _id: new ObjectId(c.target.id) });
  expect(profile?.baptism).toMatchObject({ status: "baptized", date: null, place: null });
  expect(profile?.membership).toEqual(c.people[0]?.membership);
  expect(profile?.participation).toEqual(c.people[0]?.participation);
  for (const format of ["csv", "xlsx"] as const) {
    const exported = await owner.call(`${path}/marriage/export?format=${format}`);
    expect(exported.status).toBe(200);
    const sheets = await decodeFile(exported.bytes as Uint8Array, format);
    expect(sheets[0]?.headers).toContain("Thông báo lễ thành hôn");
    const preview = await owner.call(
      `${path}/marriage/preview-import`,
      exported.bytes as Uint8Array,
      { headers: { "x-file-format": format } },
    );
    expect(preview.status).toBe(200);
    expect(preview.payload.data.rows[0].cells.announcements[0]).toEqual(announced);
  }
});

test("workbook file preview checks ambiguous names and import commits replay; grants protect reads", async () => {
  const c = await fixture(),
    path = root(c);
  const other = await fixture();
  const name = c.people[0]?.fullName as string;
  await db.db
    .collection("members")
    .updateOne(
      { _id: c.people[1]?._id },
      { $set: { nameKey: c.people[0]?.nameKey, fullName: name } },
    );
  const bytes = new TextEncoder().encode(
    `Người hoặc gia đình,Nội dung chăm sóc\n"${name}",Nhắc thăm\n`,
  );
  const preview = await owner.call(`${path}/cases/preview-import`, bytes, {
    headers: { "x-file-format": "csv" },
  });
  expect([preview.status, preview.payload.error]).toEqual([200, undefined]);
  const { digest, rows } = preview.payload.data;
  expect(rows[0].choices.target).toHaveLength(2);
  expect(rows[0].issues.target).toBeDefined();
  expect(
    await db.db.collection("visitation_cases").countDocuments({ churchId: new ObjectId(c.id) }),
  ).toBe(0);
  const commit = {
    digest,
    line: rows[0].line,
    cells: { ...rows[0].cells, target: rows[0].choices.target[0] },
  };
  const saved = await owner.call(`${path}/cases/import-row`, commit);
  expect(saved.status).toBe(201);
  expect((await owner.call(`${path}/cases/import-row`, commit)).payload.meta.replayed).toBe(true);
  expect(
    (await owner.call(`${root(other)}/cases?id=${saved.payload.data.caseId}`)).payload.data.items,
  ).toEqual([]);
  const unauthenticated = client("church");
  expect((await unauthenticated.call(`churches/${c.id}/workbook/cases`)).status).toBe(401);
  const lead = client("church");
  await syntheticUser(owner, lead, c, "treasurer");
  expect((await lead.call(`churches/${c.id}/workbook/cases`)).status).toBe(403);
  expect((await lead.call(`churches/${c.id}/workbook/funeral/export`)).status).toBe(403);
  expect((await owner.call(`${path}/suggestions/preview-import`, bytes)).status).toBe(405);
});

test("workbook care need generates a suggestion which can link an existing case without overwriting it", async () => {
  const c = await fixture();
  const path = root(c);
  const target = { ...c.target, label: c.people[0]?.fullName as string };
  expect((await owner.call(`${path}/needs`, { cells: { target, need: "illness" } })).status).toBe(
    201,
  );
  const manual = await owner.call(`${path}/cases`, {
    cells: { target, description: "Giữ nội dung ca" },
  });
  expect(manual.status).toBe(201);
  let cursor: string | null = null;
  do {
    const r = await owner.call(`owner/churches/${c.id}/care/suggestions/evaluate`, {
      cursor,
      limit: 25,
    });
    expect(r.status).toBe(200);
    cursor = r.payload.data.nextCursor;
  } while (cursor);
  const alerts = await owner.call(`${path}/suggestions`);
  expect(alerts.status).toBe(200);
  const row = alerts.payload.data.items.find(
    (item: { cells: { need: string } }) => item.cells.need === "illness",
  );
  expect(row.cells.evidence).toContain("Nhu cầu chăm sóc");
  const linked = await owner.call(
    `${path}/suggestions/${row.id}`,
    {
      action: "link_case",
      visitCase: { id: manual.payload.data.caseId, label: target.label, version: 1 },
    },
    { method: "PATCH", version: row.version },
  );
  expect([linked.status, linked.payload.error]).toEqual([200, undefined]);
  const cases = await owner.call(`${path}/cases`);
  expect(cases.payload.data.items).toHaveLength(1);
  expect(cases.payload.data.items[0]).toMatchObject({
    version: 1,
    cells: { description: "Giữ nội dung ca" },
  });
  const after = await owner.call(`${path}/suggestions?id=${row.id}`);
  expect(after.payload.data.items[0].cells).toMatchObject({
    state: "linked",
    visitCase: { id: manual.payload.data.caseId },
  });
});

test("family workbook searches members and sorts across pages, while edits use the Families version and history", async () => {
  const c = await fixture(),
    path = `${root(c)}/families`,
    member = c.people[0],
    familyId = member?.familyId.toHexString() as string;
  const found = await owner.call(`${path}?q=${encodeURIComponent(member?.fullName ?? "")}`);
  expect(found.status).toBe(200);
  expect(found.payload.data.items).toHaveLength(1);
  const family = found.payload.data.items[0];
  expect(family.id).toBe(familyId);
  expect(family.label).toBe("Gia đình chưa đặt tên");
  expect(family.cells.members).toContain(member?.fullName);
  expect(family.cells.code).toBeUndefined();
  expect(family.code).toBeUndefined();

  const writer = client("church");
  await syntheticUser(owner, writer, c, "secretary");
  const writePath = `churches/${c.id}/workbook/families/${family.id}`;
  const options = { method: "PATCH", version: family.version, key: crypto.randomUUID() };
  const cells = { name: "Gia đình An", notes: "Dòng thứ nhất\nDòng thứ hai", sinceYear: 2022 };
  expect((await writer.call(writePath, { cells }, options)).status).toBe(200);
  expect((await writer.call(writePath, { cells }, options)).payload.meta.replayed).toBe(true);
  expect(
    (await writer.call(writePath, { cells }, { ...options, key: crypto.randomUUID() })).status,
  ).toBe(412);
  expect(
    (await writer.call(writePath, { cells: { members: "Khác" } }, { method: "PATCH", version: 2 }))
      .status,
  ).toBe(422);
  const history = await owner.call(`owner/churches/${c.id}/families/${familyId}/history`);
  expect(history.payload.data.items[0].after).toMatchObject(cells);
  expect(
    history.payload.data.items.filter((item: { event: string }) => item.event === "updated"),
  ).toHaveLength(1);

  for (const name of ["Gia đình Bình", "Gia đình Bình", "Gia đình Vui"]) {
    expect((await owner.call(path, { cells: { name } })).status).toBe(201);
  }
  const query = `${path}?q=Gia%20%C4%91%C3%ACnh&sort=name&direction=desc&limit=2`;
  const one = (await owner.call(query)).payload.data;
  const after = encodeURIComponent(one.nextCursor);
  const two = (await owner.call(`${query}&cursor=${after}`)).payload.data;
  expect([...one.items, ...two.items].map((row) => row.label)).toEqual([
    "Gia đình Vui",
    "Gia đình Bình",
    "Gia đình Bình",
    "Gia đình An",
  ]);
  expect(new Set([...one.items, ...two.items].map((row) => row.id)).size).toBe(4);
  expect((await owner.call(`${query.replace("desc", "asc")}&cursor=${after}`)).status).toBe(400);
  expect((await owner.call(`${path}?sort=code`)).status).toBe(400);

  const other = await fixture();
  expect((await writer.call(`churches/${other.id}/workbook/families`)).status).toBe(404);
  expect((await owner.call(`${root(other)}/families?id=${familyId}`)).payload.data.items).toEqual(
    [],
  );
  const treasurer = client("church");
  await syntheticUser(owner, treasurer, c, "treasurer");
  for (const action of ["", "/export", "/template", "/options?field=area"]) {
    expect((await treasurer.call(`churches/${c.id}/workbook/families${action}`)).status).toBe(403);
  }
});

test("family CSV and XLSX preview resolve the selected area, add rows once and export display fields only", async () => {
  const c = await fixture(),
    path = `${root(c)}/families`;
  const madeArea = await owner.call(`owner/churches/${c.id}/organization/units`, {
    kind: "area",
    name: "An Bình",
  });
  expect(madeArea.status).toBe(201);
  const area = madeArea.payload.data.unit;
  const editor = await owner.call(`${path}/options?field=area&q=${encodeURIComponent(area.name)}`);
  expect(editor.payload.data.items).toContainEqual({
    id: area.id,
    label: area.name,
  });
  for (const format of ["csv", "xlsx"] as const) {
    const name = `Gia đình thử ${format}`;
    const before = await db.db
      .collection("families")
      .countDocuments({ churchId: new ObjectId(c.id) });
    const { bytes } = await makeFile(
      ["Tên gia đình", "Khu vực", "Sinh hoạt từ năm", "Ghi chú"],
      [
        [name, area.name, "2024", "Một\nHai"],
        ["Gia đình chưa rõ", "Không có khu vực này", "9999", ""],
      ],
      format,
    );
    const preview = await owner.call(`${path}/preview-import`, bytes, {
      headers: { "x-file-format": format },
    });
    expect(preview.status).toBe(200);
    const { digest, rows } = preview.payload.data;
    expect(rows[0].cells.area).toEqual({ id: area.id, label: area.name });
    expect(rows[1].issues).toHaveProperty("area");
    expect(rows[1].issues).toHaveProperty("sinceYear");
    expect(
      await db.db.collection("families").countDocuments({ churchId: new ObjectId(c.id) }),
    ).toBe(before);
    const row = { digest, line: 1, cells: rows[0].cells };
    expect((await owner.call(`${path}/import-row`, row)).status).toBe(201);
    const replay = await owner.call(`${path}/import-row`, row);
    expect(replay.payload.meta.replayed).toBe(true);
    expect(
      await db.db.collection("families").countDocuments({ churchId: new ObjectId(c.id) }),
    ).toBe(before + 1);
    const files = await owner.call(`${path}/export?format=${format}&q=${encodeURIComponent(name)}`);
    expect(files.status).toBe(200);
    const [file] = await decodeFile(files.bytes as Uint8Array, format);
    expect(file?.headers).toEqual([
      "Tên gia đình",
      "Khu vực",
      "Thành viên",
      "Sinh hoạt từ năm",
      "Địa chỉ",
      "Ghi chú",
    ]);
    expect(file?.rows).toEqual([[name, area.name, "", "2024", "", "Một\nHai"]]);
    const template = await owner.call(`${path}/template?format=${format}`);
    const [empty] = await decodeFile(template.bytes as Uint8Array, format);
    expect(empty?.headers).toEqual([
      "Tên gia đình",
      "Khu vực",
      "Sinh hoạt từ năm",
      "Địa chỉ",
      "Ghi chú",
    ]);
  }
});

test("workbook schema upgrade requires explicit mode and can be safely rerun", async () => {
  const legacy = db.client.db(`${conf.database}_legacy`);
  try {
    await legacy.createCollection("visitation_cases");
    await legacy.collection("visitation_cases").createIndex(
      { churchId: 1, targetKind: 1, targetId: 1, reasonCode: 1 },
      {
        name: "visitation_open_unique",
        unique: true,
        partialFilterExpression: { state: "open" },
      },
    );
    await legacy.createCollection("rite_records");
    await legacy.collection("rite_records").createIndex(
      { churchId: 1, subjectMemberId: 1 },
      {
        name: "rites_baptism_current",
        unique: true,
        partialFilterExpression: { kind: "baptism", state: "recorded" },
      },
    );
    const c = await fixture();
    const saved = await owner.call(`${root(c)}/funeral`, {
      cells: { person: { id: c.target.id, label: c.people[0]?.fullName }, state: "recorded" },
    });
    expect(saved.status).toBe(201);
    const id = new ObjectId(saved.payload.data.riteId);
    const row = await db.db.collection("rite_records").findOne({ _id: id });
    if (!row) throw Error("Fixture rite");
    await legacy.collection("rite_records").insertOne({
      ...row,
      input: { ...row.input, historical: true },
    });
    await expect(initialize(legacy)).rejects.toThrow("upgrade-workbook-care");
    await initialize(legacy, { upgradeWorkbookCare: true });
    await initialize(legacy);
    expect(await legacy.collection("rite_records").findOne({ _id: id })).toEqual(row);
    expect(
      (await legacy.collection("visitation_cases").listIndexes().toArray()).some(
        (i) => i.name === "visitation_open_unique",
      ),
    ).toBe(false);
    expect(
      (await legacy.collection("rite_records").listIndexes().toArray()).some(
        (i) => i.name === "rites_baptism_linked_current",
      ),
    ).toBe(true);
  } finally {
    await legacy.dropDatabase();
  }
});

test("Users limits search, sorting, scope labels and export to the selected church and full Owner", async () => {
  const c = await fixture(),
    other = await fixture();
  const path = `owner/churches/${c.id}/account-workbook`;
  const opts = await owner.call(`${path}/options?limit=1`);
  expect(opts.status).toBe(200);
  const unit = opts.payload.data.items[0];
  expect(unit?.label).toBeTruthy();
  const make = (displayName: string, email: string, scope: Scope = { kind: "church" }) => ({
    displayName,
    email,
    role: scope.kind === "church" ? "secretary" : "ministry_lead",
    scope,
  });
  const a = await owner.call(
    `owner/churches/${c.id}/accounts`,
    make("An Nội bộ", "zz-g3@example.test"),
  );
  const b = await owner.call(
    `owner/churches/${c.id}/accounts`,
    make("Bình G3", "aa-g3@example.test", { kind: "assigned_units", unitIds: [unit.id] }),
  );
  const foreign = await owner.call(
    `owner/churches/${other.id}/accounts`,
    make("Ngoài Hội Thánh", "zz-g3@example.test"),
  );
  expect([a.status, b.status, foreign.status]).toEqual([201, 201, 201]);
  const first = await owner.call(`${path}?sort=email&limit=1`);
  expect(first.status).toBe(200);
  const priority = await owner.call(`${path}?sort=email`, undefined, {
    headers: { "x-workbook-window": "2,1,2,1,0" },
  });
  expect(priority.status).toBe(200);
  expect(priority.payload[0].batches[0].items[0].id).toBe(a.payload.data.account.id);
  expect(priority.payload[1].items[0].id).toBe(b.payload.data.account.id);
  const row = first.payload.data.items[0];
  expect(row).toMatchObject({ displayName: "Bình G3", scope: "assigned_units", units: [unit] });
  const cursor = first.payload.data.nextCursor;
  expect(
    (await owner.call(`${path}?sort=email&limit=1&cursor=${cursor}`)).payload.data.items[0].id,
  ).toBe(a.payload.data.account.id);
  expect((await owner.call(`${path}?sort=status&limit=1&cursor=${cursor}`)).status).toBe(400);
  expect(
    (await owner.call(`${path}?id=${foreign.payload.data.account.id}`)).payload.data.items,
  ).toEqual([]);
  expect((await owner.call(`${path}?q=zz-g3%40example.test`)).payload.data.items).toHaveLength(1);
  for (const format of ["csv", "xlsx"] as const) {
    const r = await owner.call(`${path}/export?format=${format}&sort=email`);
    expect(r.status).toBe(200);
    const files = await decodeFile(r.bytes as Uint8Array, format);
    expect(files[0]?.headers).toEqual([
      "Họ tên",
      "Email",
      "Vai trò",
      "Phạm vi",
      "Ban/Khu vực được giao",
      "Trạng thái",
      "Hồ sơ liên kết",
    ]);
    expect(files[0]?.rows).toHaveLength(2);
    expect(JSON.stringify(files)).not.toContain(a.payload.data.temporaryCredential.password);
    expect(JSON.stringify(files)).not.toContain(foreign.payload.data.account.id);
  }
  const u = client("church");
  await syntheticUser(owner, u, c, "pastor");
  expect((await u.call(`churches/${c.id}/account-workbook`)).status).toBe(404);
  expect((await u.call(path)).status).toBe(401);
  expect((await u.call(`${path}/export`)).status).toBe(401);
});

test("Users file preview is read-only; duplicate emails and unknown scope are visible and replay carries no credential", async () => {
  const c = await fixture();
  const path = `owner/churches/${c.id}/account-workbook`;
  const existing = await owner.call(`owner/churches/${c.id}/accounts`, {
    displayName: "Đã có",
    email: "old-g3@example.test",
    role: "member",
    scope: { kind: "self" },
  });
  expect(existing.status).toBe(201);
  const bytes = new TextEncoder().encode(
    [
      "Họ tên,Email,Vai trò,Ban/Khu vực được giao",
      "Thu mới,new-g3@example.test,Tín hữu,",
      "Trùng có sẵn,old-g3@example.test,Tín hữu,",
      "Không có ban,team-g3@example.test,Trưởng ban,Ban Chưa Tạo",
      "Trùng file 1,duplicate-g3@example.test,Tín hữu,",
      "Trùng file 2,duplicate-g3@example.test,Tín hữu,",
    ].join("\n"),
  );
  const preview = await owner.call(`${path}/preview-import`, bytes, {
    headers: { "x-file-format": "csv" },
  });
  expect(preview.status).toBe(200);
  const { digest, rows } = preview.payload.data;
  expect(rows[0].issues).toEqual([]);
  expect(rows[1].issues).toContain("Đã có tài khoản.");
  expect(rows[2].issues).toContain("Có ban hoặc khu vực không tìm thấy.");
  expect(rows[3].issues).toContain("Email trùng trong file.");
  expect((await owner.call(path)).payload.data.items).toHaveLength(1);
  const body = {
    digest,
    line: rows[0].line,
    account: {
      displayName: rows[0].displayName,
      email: rows[0].email,
      role: rows[0].role,
      scope: { kind: "self" },
    },
  };
  expect(
    (await owner.call(`${path}/import-row`, body, { headers: { origin: "https://other.test" } }))
      .status,
  ).toBe(403);
  const first = await owner.call(`${path}/import-row`, body);
  expect(first.status).toBe(201);
  expect(first.payload.data.temporaryCredential.password).toBeString();
  const replay = await owner.call(`${path}/import-row`, body);
  expect(replay.payload.meta.replayed).toBe(true);
  expect(replay.payload.data.temporaryCredential).toBeNull();
  expect(replay.payload.data.account.id).toBe(first.payload.data.account.id);
  expect((await owner.call(`${path}?q=new-g3%40example.test`)).payload.data.items).toHaveLength(1);
  const receipt = await owner.call(`owner/operations/${first.payload.data.operationId}`);
  expect(JSON.stringify(receipt.payload)).not.toContain(
    first.payload.data.temporaryCredential.password,
  );
  const workbookFile = await makeFile(
    ["Họ tên", "Email", "Vai trò"],
    [["An XLSX", "xlsx-g3@example.test", "Thủ quỹ"]],
    "xlsx",
  );
  const xlsx = await owner.call(`${path}/preview-import`, workbookFile.bytes, {
    headers: { "x-file-format": "xlsx" },
  });
  expect(xlsx.status).toBe(200);
  expect(xlsx.payload.data.rows[0]).toMatchObject({
    displayName: "An XLSX",
    role: "treasurer",
    issues: [],
  });
});

test("Users shows the linked profile name and keeps Owner account management available during suspension", async () => {
  const c = await fixture();
  const path = `owner/churches/${c.id}/account-workbook`;
  const prefix = `owner/churches/${c.id}/accounts`;
  const created = await owner.call(prefix, {
    role: "member",
    scope: { kind: "self" },
    displayName: "Tài khoản liên kết",
    email: "linked-g3@example.test",
  });
  expect(created.status).toBe(201);
  const account = created.payload.data.account;
  const person = c.people.find((row) => row.type === "believer");
  if (!person) throw Error("Expected test member");
  const linked = await owner.call(
    `${prefix}/${account.id}/subject`,
    {
      memberId: person._id.toHexString(),
      memberVersion: person.version,
      reason: "Đối chiếu synthetic",
      confirm: true,
    },
    { method: "PATCH", version: account.version },
  );
  expect(linked.status).toBe(200);
  const data = await owner.call(`${path}?sort=subject`);
  expect(data.payload.data.items[0]).toMatchObject({ subject: person.fullName });
  expect(data.payload.data.items[0].subjectMemberId).toBeUndefined();
  const info = await owner.call(`owner/churches/${c.id}`);
  const closed = await owner.call(
    `owner/churches/${c.id}/status`,
    {
      status: "suspended",
      reason: "Tạm ngưng synthetic",
    },
    { method: "PATCH", version: info.payload.data.version },
  );
  expect(closed.status).toBe(200);
  expect((await owner.call(`owner/churches/${c.id}/context`)).status).toBe(403);
  expect((await owner.call(`${path}/context`)).payload.data.church.status).toBe("suspended");
  expect((await owner.call(path)).status).toBe(200);
});
