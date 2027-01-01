import { Binary, type ClientSession, type Document, MongoServerError, ObjectId } from "mongodb";
import type { z } from "zod";
import type { AttendanceReporting, ReportingWindow } from "../attendance/reporting";
import type { Audit } from "../audit/service";
import type { TenantGrant } from "../authorization/tenant-grant";
import { AppError, requireCondition } from "../errors";
import type { Family, LinkChange } from "../families/models";
import type { Families } from "../families/service";
import type { FamilyInput } from "../families/validation";
import { idempotencyKey, objectId, parse, version } from "../http-validation";
import type { Database } from "../infrastructure/database";
import type { Operations } from "../operations/service";
import type { Organization } from "../organization/service";
import { AttendanceMembers } from "./attendance";
import type { AvatarUploadType } from "./avatar-contract";
import { type MemberAvatar, prepareAvatarSource, renderAvatar } from "./avatar-image";
import { CardMembers } from "./cards";
import { CareMembers } from "./care";
import { ageOn, businessDay } from "./dates";
import { ExchangeMembers } from "./exchange";
import { FamilyMembers } from "./families";
import {
  type Member,
  type MemberHistory,
  memberSnapshot,
  phoneKey,
  resourceCode,
  searchName,
} from "./models";
import { OrganizationMembers } from "./organization";
import { OverviewMembers } from "./overview";
import { PrayerMembers } from "./prayers";
import { PrepMembers } from "./prep-classes";
import { ProgramMembers } from "./programs";
import { escaped, MemberQueries } from "./queries";
import { type BaptismChange, RiteMembers } from "./rites";
import { SchedulingMembers } from "./scheduling";
import {
  convertMember,
  createMember,
  participationMember,
  profileWriteInput,
  updateMember,
} from "./validation";
import { VisitationMembers } from "./visitation";

function contact(
  value: {
    firstVisit?: string | null;
    believedOn?: string | null;
    referrer?: string | null;
    caregiverId?: string | null;
  } | null,
) {
  return value
    ? {
        firstVisit: value.firstVisit ?? null,
        believedOn: value.believedOn ?? null,
        referrer: value.referrer ?? null,
        caregiverId: value.caregiverId ? objectId(value.caregiverId) : null,
      }
    : null;
}
function transitionInput(raw: unknown, conversion: boolean): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const fields = { ...(raw as Record<string, unknown>) };
  delete fields.effectiveOn;
  if (conversion) delete fields.reason;
  return fields;
}
export class Members {
  private queries: MemberQueries;
  private avatarUploadsInFlight = 0;
  private reporting?: AttendanceReporting;
  bindAttendanceReports(reports: AttendanceReporting) {
    this.reporting = reports;
  }
  private async reportingWindow(g: TenantGrant, tx: ClientSession, q = new URLSearchParams()) {
    if (
      this.reporting &&
      (g.actorKind === "owner" || g.canReadAttendance) &&
      !g.unitScope &&
      !g.receiptScope
    )
      return this.reporting.window(g, tx, q.get("attendanceUntil"));
    requireCondition(!q.has("attendance") && !q.has("attendanceUntil"), 403, "FORBIDDEN");
    return undefined;
  }
  private reportPlan(g: TenantGrant, w?: ReportingWindow) {
    return w && this.reporting
      ? { stages: this.reporting.absentStages(g, w), fingerprint: w.fingerprint }
      : undefined;
  }
  private baptismChanged: BaptismChange | null = null;
  bindBaptismLedger(handler: BaptismChange) {
    this.baptismChanged = handler;
  }
  carePort() {
    return new CareMembers(this.db);
  }
  prayerPort() {
    return new PrayerMembers(this.db);
  }
  visitationPort() {
    return new VisitationMembers(this.db);
  }
  programPort() {
    return new ProgramMembers(this.db);
  }
  schedulingPort() {
    return new SchedulingMembers(this.db);
  }
  ritesPort() {
    return new RiteMembers(
      this.db,
      async (g, id, expected, fact, reason, tx, op, requestId, riteId) => {
        const old = await this.raw(g, id.toHexString(), tx);
        requireCondition(old.version === expected, 412, "VERSION_CONFLICT");
        const m = {
          ...old,
          baptism: fact,
          version: old.version + 1,
          writeFence: old.writeFence + 1,
          updatedAt: this.now(),
          updatedBy: g.actorId,
        };
        const saved = await this.rows.replaceOne(
          { _id: id, churchId: g.churchId, version: expected },
          m,
          { session: tx },
        );
        requireCondition(saved.matchedCount, 412, "VERSION_CONFLICT");
        await this.record(
          g,
          old,
          m,
          "baptism_corrected",
          ["baptism"],
          businessDay(this.now()),
          fact.date,
          reason,
          tx,
          op,
          requestId,
          riteId,
        );
      },
    );
  }
  constructor(
    private db: Database,
    private ops: Operations,
    private audit: Audit,
    private families: Families,
    private organization: Organization,
    key: string,
    private now: () => Date = () => new Date(),
  ) {
    this.queries = new MemberQueries(key, now);
  }
  prepPort() {
    return new PrepMembers(this.db);
  }
  cardPort() {
    return new CardMembers(this.db);
  }
  attendancePort() {
    return new AttendanceMembers(this.db);
  }
  overviewPort(key: string) {
    return new OverviewMembers(this.db, this.families, key, this.now);
  }
  organizationPort(key: string) {
    return new OrganizationMembers(this.db, (...args) => this.record(...args), key, this.now);
  }
  familyPort(key: string) {
    return new FamilyMembers(this.db, (...args) => this.record(...args), key, this.now);
  }
  async entitlementType(churchId: ObjectId, id: string, session?: ClientSession) {
    const row = await this.rows.findOne(
      { churchId, _id: objectId(id) },
      { session, projection: { type: 1 } },
    );
    requireCondition(row, 404, "NOT_FOUND");
    return row.type;
  }

  private get rows() {
    return this.db.db.collection<Member>("members");
  }
  private get histories() {
    return this.db.db.collection<MemberHistory>("member_history");
  }
  async options(g: TenantGrant, q: URLSearchParams) {
    return this.organization.memberOptions(g, q);
  }
  private async raw(g: TenantGrant, id: string, tx?: ClientSession) {
    const row = await this.rows.findOne(
      { _id: objectId(id), churchId: g.churchId },
      { session: tx },
    );
    requireCondition(row, 404, "NOT_FOUND");
    return row;
  }
  private get avatars() {
    return this.db.db.collection<MemberAvatar>("member_avatars");
  }
  private async currentAvatar(member: Member, avatarId: string, edit: boolean, tx: ClientSession) {
    requireCondition(member.avatarId?.equals(objectId(avatarId)), 404, "NOT_FOUND");
    const avatar = await this.avatars.findOne(
      {
        _id: member.avatarId,
        churchId: member.churchId,
        memberId: member._id,
        expiresAt: { $exists: false },
      },
      { session: tx, projection: edit ? { edit: 1 } : { bytes: 1, type: 1 } },
    );
    requireCondition(avatar, 404, "NOT_FOUND");
    return avatar;
  }
  async stageAvatar(
    g: TenantGrant,
    id: string,
    change:
      | { zoom: number; type: AvatarUploadType; read: () => Promise<Uint8Array> }
      | { zoom: number; sourceAvatarId: string },
  ) {
    requireCondition(g.canWrite, 403, "FORBIDDEN");
    requireCondition(this.avatarUploadsInFlight < 2, 503, "DEPENDENCY_UNAVAILABLE");
    this.avatarUploadsInFlight++;
    try {
      const previous = await this.db.readSnapshot(g.churchId.toHexString(), async (tx) => {
        await g.fence(tx);
        const member = await this.raw(g, id, tx);
        if ("sourceAvatarId" in change) {
          const avatar = await this.currentAvatar(member, change.sourceAvatarId, true, tx);
          requireCondition(avatar.edit, 422, "AVATAR_RESELECT");
          return avatar.edit;
        }
      });
      const source =
        "read" in change ? await prepareAvatarSource(await change.read(), change.type) : undefined;
      const bytes = source ? new Binary(source.bytes) : previous?.bytes;
      const hash = source?.hash ?? previous?.hash;
      requireCondition(bytes && hash, 422, "AVATAR_RESELECT");
      const image = await renderAvatar(bytes.value(), change.zoom);
      const upload = new ObjectId();
      await this.db.transaction(async (tx) => {
        await g.fence(tx);
        const member = await this.raw(g, id, tx);
        if ("sourceAvatarId" in change)
          requireCondition(
            member.avatarId?.equals(objectId(change.sourceAvatarId)),
            412,
            "VERSION_CONFLICT",
          );
        await this.avatars.insertOne(
          {
            _id: upload,
            churchId: g.churchId,
            memberId: member._id,
            actorId: g.actorId,
            bytes: new Binary(image.bytes),
            type: "image/webp",
            hash: image.hash,
            edit: { bytes, hash, zoom: change.zoom },
            expiresAt: new Date(this.now().getTime() + 15 * 60_000),
          },
          { session: tx },
        );
      });
      return { id: upload.toHexString() };
    } finally {
      this.avatarUploadsInFlight--;
    }
  }
  async getAvatar(g: TenantGrant, id: string, avatarId: string, edit: boolean) {
    if (edit) requireCondition(g.canWrite, 403, "FORBIDDEN");
    return this.db.readSnapshot(g.churchId.toHexString(), async (tx) => {
      await g.fence(tx);
      const member = await this.raw(g, id, tx);
      return this.currentAvatar(member, avatarId, edit, tx);
    });
  }
  private async enrich(g: TenantGrant, rows: Member[], tx?: ClientSession, w?: ReportingWindow) {
    // The read window can exceed the per-call limits of the existing lookup ports.
    const readBatch = 100;
    const familyIds = [
      ...new Map(
        rows.flatMap((m) => (m.familyId ? [[m.familyId.toHexString(), m.familyId] as const] : [])),
      ).values(),
    ];
    const fs: Awaited<ReturnType<Families["byIds"]>> = [];
    for (let i = 0; i < familyIds.length; i += readBatch) {
      fs.push(...(await this.families.byIds(g.churchId, familyIds.slice(i, i + readBatch), tx)));
    }
    const ids = [
      ...new Map(
        [
          ...rows.flatMap((m) => m.assignment.unitIds),
          ...fs.flatMap((f) => (f.areaId ? [f.areaId] : [])),
        ].map((id) => [id.toHexString(), id]),
      ).values(),
    ];
    const labels: Awaited<ReturnType<Organization["labels"]>> = [];
    for (let i = 0; i < ids.length; i += 500) {
      labels.push(...(await this.organization.labels(g.churchId, ids.slice(i, i + 500), tx)));
    }
    const today = businessDay(this.now());
    const caregiverIds = rows.flatMap((m) =>
      m.visitor?.caregiverId ? [m.visitor.caregiverId] : [],
    );
    const caregivers = await this.rows
      .find(
        { churchId: g.churchId, _id: { $in: caregiverIds } },
        { session: tx, projection: { _id: 1, fullName: 1 } },
      )
      .toArray();
    let reports: Awaited<ReturnType<AttendanceReporting["members"]>> | null = null;
    if (tx && w && this.reporting) {
      reports = new Map();
      for (let i = 0; i < rows.length; i += readBatch) {
        const batch = await this.reporting.members(
          g,
          rows.slice(i, i + readBatch).map((m) => m._id),
          tx,
          w,
        );
        for (const [id, report] of batch) reports.set(id, report);
      }
    }
    const familyById = new Map(fs.map((f) => [f._id.toHexString(), f]));
    const labelById = new Map(labels.map((label) => [label.id, label]));
    const caregiverById = new Map(caregivers.map((c) => [c._id.toHexString(), c.fullName]));
    return rows.map((m) => {
      const f = m.familyId ? familyById.get(m.familyId.toHexString()) : null,
        area = f?.areaId ? labelById.get(f.areaId.toHexString()) : null;
      return {
        id: m._id.toHexString(),
        churchId: m.churchId.toHexString(),
        ...memberSnapshot(m),
        age: ageOn(m.birthDate, today),
        family: {
          id: m.familyId?.toHexString() ?? null,
          code: f?.code ?? null,
          name: f?.name ?? null,
          areaId: f?.areaId?.toHexString() ?? null,
          areaName: area?.name ?? null,
          areaStatus: area?.status ?? null,
        },
        units: m.assignment.unitIds.flatMap((id) => {
          const label = labelById.get(id.toHexString());
          return label ? [label] : [];
        }),
        caregiverName: m.visitor?.caregiverId
          ? (caregiverById.get(m.visitor.caregiverId.toHexString()) ?? null)
          : null,
        version: m.version,
        createdAt: m.createdAt.toISOString(),
        updatedAt: m.updatedAt.toISOString(),
        attendance: reports?.get(m._id.toHexString()) ?? null,
        availability: {
          attendance: reports ? "available" : "not_available",
          giving: "not_available",
          qr: "available",
        },
      };
    });
  }
  async get(g: TenantGrant, id: string, q = new URLSearchParams()) {
    this.queries.allow(q, ["attendanceUntil"]);
    return this.db.readSnapshot(g.churchId.toHexString(), async (tx) => {
      await g.fence(tx);
      const w = await this.reportingWindow(g, tx, q),
        row = await this.raw(g, id, tx),
        items = await this.enrich(g, [row], tx, w),
        dto = items[0];
      requireCondition(dto, 404, "NOT_FOUND");
      const related = row.familyId
        ? await this.rows
            .find(
              { churchId: g.churchId, familyId: row.familyId, _id: { $ne: row._id } },
              {
                session: tx,
                projection: { _id: 1, code: 1, fullName: 1, participation: 1 },
              },
            )
            .sort({ nameKey: 1, _id: 1 })
            .limit(26)
            .toArray()
        : [];
      return {
        ...dto,
        familyMembers: {
          items: related.slice(0, 25).map((m) => ({
            id: m._id.toHexString(),
            code: m.code,
            fullName: m.fullName,
            participation: m.participation,
          })),
          hasMore: related.length > 25,
        },
      };
    });
  }
  async list(g: TenantGrant, q: URLSearchParams, windowSize?: number) {
    requireCondition(!windowSize || (!q.has("cursor") && !q.has("limit")), 400, "INVALID_REQUEST");
    return this.db.readSnapshot(g.churchId.toHexString(), async (tx) => {
      await g.fence(tx);
      const w = await this.reportingWindow(g, tx, q),
        query = this.queries.pipeline(
          g,
          q,
          this.families,
          false,
          this.reportPlan(g, w),
          windowSize,
        ),
        limit = windowSize ?? this.queries.limit(q),
        rows = await this.rows
          .aggregate<Member & Record<string, string>>(query.stages, {
            session: tx,
            maxTimeMS: 10000,
          })
          .toArray();
      const more = rows.length > limit;
      if (more) rows.pop();
      const last = rows.at(-1);
      return {
        items: await this.enrich(g, rows, tx, w),
        attendanceWindow: w ? { until: w.until, fingerprint: w.fingerprint } : null,
        nextCursor:
          more && last
            ? this.queries.encode(
                query.context,
                last[query.keyField] as string,
                last._id.toHexString(),
              )
            : null,
      };
    });
  }
  async summary(g: TenantGrant, q: URLSearchParams) {
    return this.db.readSnapshot(g.churchId.toHexString(), async (tx) => {
      await g.fence(tx);
      const w = await this.reportingWindow(g, tx, q),
        query = this.queries.pipeline(g, q, this.families, true, this.reportPlan(g, w)),
        counts = await this.rows
          .aggregate<{ _id: string; n: number }>(
            [...query.stages, { $group: { _id: "$type", n: { $sum: 1 } } }],
            { session: tx, maxTimeMS: 10000 },
          )
          .toArray();
      const believer = counts.find((c) => c._id === "believer")?.n ?? 0,
        visitor = counts.find((c) => c._id === "visitor")?.n ?? 0;
      return {
        all: believer + visitor,
        believer,
        visitor,
        attendanceWindow: w ? { until: w.until, fingerprint: w.fingerprint } : null,
      };
    });
  }
  async familyPicker(g: TenantGrant, q: URLSearchParams) {
    this.queries.allow(q, ["q", "limit", "cursor"]);
    const term = searchName(q.get("q") ?? "");
    requireCondition(term.length <= 100, 400, "INVALID_REQUEST");
    const context = this.queries.context(g, "families", term);
    const limit = Math.min(this.queries.limit(q), 50);
    return this.db.readSnapshot(g.churchId.toHexString(), async (tx) => {
      await g.fence(tx);
      const stages: Document[] = [{ $match: { churchId: g.churchId, status: "active" } }];
      if (term) {
        const prefix = `^${escaped(term)}`;
        stages.push(
          ...this.familyPort("").searchStages(g.churchId, term, [
            { name: { $regex: prefix, $options: "i" } },
            { code: { $regex: `^${escaped(term.toUpperCase())}` } },
          ]),
        );
      }
      if (q.has("cursor")) {
        const last = this.queries.decode(q.get("cursor") as string, context);
        stages.push({
          $match: {
            $or: [{ code: { $gt: last.key } }, { code: last.key, _id: { $gt: objectId(last.id) } }],
          },
        });
      }
      stages.push({ $sort: { code: 1, _id: 1 } }, { $limit: limit + 1 });
      const rows = await this.families.cards(stages, tx);
      const more = rows.length > limit;
      if (more) rows.pop();
      const areas = await this.organization.labels(
        g.churchId,
        rows.flatMap((f) => (f.areaId ? [f.areaId] : [])),
        tx,
      );
      const people = await this.familyPort("").summary(
        g.churchId,
        rows.map((f) => f._id),
        tx,
      );
      const last = rows.at(-1);
      return {
        items: rows.map((f) => ({
          id: f._id.toHexString(),
          name: f.name,
          people:
            people.find((p) => p.id === f._id.toHexString())?.people.map((p) => p.fullName) ?? [],
          areaId: f.areaId?.toHexString() ?? null,
          areaName: areas.find((a) => a.id === f.areaId?.toHexString())?.name ?? null,
        })),
        nextCursor:
          more && last ? this.queries.encode(context, last.code, last._id.toHexString()) : null,
      };
    });
  }
  async history(g: TenantGrant, id: string, q: URLSearchParams) {
    return this.db.readSnapshot(g.churchId.toHexString(), async (tx) => {
      await g.fence(tx);
      await this.raw(g, id, tx);
      this.queries.allow(q, ["limit", "cursor"]);
      const context = this.queries.context(g, "history", id.toLowerCase()),
        filter: Document = { churchId: g.churchId, memberId: objectId(id) },
        limit = this.queries.limit(q);
      if (q.has("cursor")) {
        const last = this.queries.decode(q.get("cursor") as string, context),
          time = new Date(last.key);
        requireCondition(Number.isFinite(time.getTime()), 400, "INVALID_CURSOR");
        filter.$or = [
          { occurredAt: { $lt: time } },
          { occurredAt: time, _id: { $lt: objectId(last.id) } },
        ];
      }
      const rows = await this.histories
          .find(filter, { session: tx })
          .sort({ occurredAt: -1, _id: -1 })
          .limit(limit + 1)
          .toArray(),
        more = rows.length > limit;
      if (more) rows.pop();
      const last = rows.at(-1);
      return {
        items: rows.map((h) => ({
          id: h._id.toHexString(),
          event: h.event,
          effectiveOn: h.effectiveOn,
          eventDate: h.eventDate,
          reason: h.reason,
          actorKind: h.actorKind,
          actorId: h.actorId.toHexString(),
          occurredAt: h.occurredAt.toISOString(),
          version: h.version,
          changedFields: h.changedFields,
          before: h.before,
          after: h.after,
        })),
        nextCursor:
          more && last
            ? this.queries.encode(context, last.occurredAt.toISOString(), last._id.toHexString())
            : null,
      };
    });
  }
  private async caregiver(g: TenantGrant, id: ObjectId | null, tx: ClientSession) {
    if (!id) return;
    const r = await this.rows.updateOne(
      { _id: id, churchId: g.churchId },
      { $inc: { writeFence: 1 } },
      { session: tx },
    );
    requireCondition(r.matchedCount, 422, "CAREGIVER_NOT_AVAILABLE");
  }
  private async record(
    g: TenantGrant,
    old: Member | null,
    m: Member,
    event: string,
    changedFields: string[],
    effectiveOn: string,
    eventDate: string | null,
    reason: string | null,
    tx: ClientSession,
    operationId: ObjectId,
    requestId: string,
    originRiteId?: ObjectId,
  ) {
    if (this.baptismChanged && JSON.stringify(old?.baptism) !== JSON.stringify(m.baptism))
      await this.baptismChanged(
        g,
        m._id,
        old?.baptism ?? null,
        m.baptism,
        tx,
        operationId,
        requestId,
        originRiteId,
      );
    await this.histories.insertOne(
      {
        _id: new ObjectId(),
        churchId: g.churchId,
        memberId: m._id,
        event,
        effectiveOn,
        eventDate,
        reason,
        actorKind: g.actorKind,
        actorId: g.actorId,
        occurredAt: this.now(),
        version: m.version,
        before: old ? memberSnapshot(old) : null,
        after: memberSnapshot(m),
        changedFields,
      },
      { session: tx },
    );
    await this.audit.organization(
      `members.${event}`,
      requestId,
      { id: g.actorId, kind: g.actorKind, churchId: g.actorKind === "owner" ? null : g.churchId },
      g.churchId,
      "member",
      m._id,
      changedFields,
      operationId,
      tx,
    );
    return {
      safeResult: { member: { id: m._id.toHexString(), code: m.code, version: m.version } },
      resourceRefs: [{ type: "member", id: m._id.toHexString() }],
    };
  }
  exchangePort(key: string) {
    return new ExchangeMembers(
      this.db,
      this.families,
      this.organization,
      key,
      this.now,
      (g, raw, tx, op, requestId, meta) =>
        this.createInTransaction(
          g,
          parse(createMember, profileWriteInput(raw)),
          tx,
          op,
          requestId,
          meta,
        ),
      this.reporting,
    );
  }
  private async createInTransaction(
    g: TenantGrant,
    body: z.infer<typeof createMember>,
    tx: ClientSession,
    op: ObjectId,
    requestId: string,
    meta?: FamilyInput,
  ) {
    const assignment = await this.organization.assignment(g.churchId, body.assignment, tx);
    const family = await this.selectFamily(g, body.family, tx, meta);
    const visitor = contact(
      body.type === "believer" ? body.visitor : { ...body.visitor, believedOn: null },
    );
    await this.caregiver(g, visitor?.caregiverId ?? null, tx);
    const now = this.now(),
      m: Member = {
        _id: new ObjectId(),
        churchId: g.churchId,
        code: resourceCode("TH"),
        fullName: body.fullName,
        nameKey: searchName(body.fullName),
        nameTokens: this.tokens(body.fullName),
        gender: body.gender,
        birthDate: body.birthDate,
        phone: body.phone,
        phoneKey: phoneKey(body.phone),
        type: body.type,
        membership: body.type === "believer" ? body.membership : null,
        participation: body.participation,
        familyId: family?._id ?? null,
        assignment,
        baptism:
          body.type === "believer" ? body.baptism : { status: "unknown", date: null, place: null },
        visitor,
        version: 1,
        writeFence: 0,
        createdAt: now,
        updatedAt: now,
        createdBy: g.actorId,
        updatedBy: g.actorId,
      };
    await this.rows.insertOne(m, { session: tx });
    const result = await this.record(
      g,
      null,
      m,
      "created",
      Object.keys(memberSnapshot(m)),
      businessDay(now),
      null,
      null,
      tx,
      op,
      requestId,
    );
    if (family) {
      await this.recordFamilyLink(
        g,
        m,
        null,
        family,
        body.family?.kind === "new",
        tx,
        op,
        requestId,
      );
      result.resourceRefs.push({ type: "family", id: family._id.toHexString() });
    }
    return result;
  }
  private async selectFamily(
    g: TenantGrant,
    input: z.infer<typeof createMember>["family"],
    tx: ClientSession,
    meta?: FamilyInput,
  ) {
    if (!input) return null;
    const areaId = input.kind === "new" && input.areaId ? objectId(input.areaId) : null;
    if (input.kind === "new") await this.organization.fenceArea(g.churchId, areaId, tx);
    return input.kind === "existing"
      ? this.families.attach(g, objectId(input.id), tx)
      : this.families.create(
          g,
          areaId,
          tx,
          meta ?? {
            areaId: input.areaId,
            name: input.name,
            address: null,
            notes: null,
            sinceYear: null,
          },
        );
  }
  private async recordFamilyLink(
    g: TenantGrant,
    m: Member,
    from: Family | null,
    to: Family | null,
    created: boolean,
    tx: ClientSession,
    op: ObjectId,
    requestId: string,
  ) {
    const link: LinkChange = {
      id: m._id.toHexString(),
      fullName: m.fullName,
      fromCode: from?.code,
      toCode: to?.code,
      fromFamilyId: from?._id.toHexString() ?? null,
      toFamilyId: to?._id.toHexString() ?? null,
    };
    if (from)
      await this.families.record(
        g,
        { ...from, version: from.version - 1 },
        from,
        "member_left",
        op,
        requestId,
        tx,
        [link],
        to ? [to._id] : [],
      );
    if (to)
      await this.families.record(
        g,
        created ? null : { ...to, version: to.version - 1 },
        to,
        created ? "created" : "member_joined",
        op,
        requestId,
        tx,
        [link],
        from ? [from._id] : [],
      );
  }
  async create(g: TenantGrant, raw: unknown, key: string | null, requestId: string) {
    requireCondition(g.canWrite, 403, "FORBIDDEN");
    const body = parse(createMember, profileWriteInput(raw));
    idempotencyKey(key);
    for (let attempt = 0; attempt < 3; attempt++)
      try {
        return await this.ops.executeTenant(
          g,
          "POST",
          `members/${g.churchId}/members`,
          key,
          body,
          null,
          async (tx, op) => {
            return this.createInTransaction(g, body, tx, op, requestId);
          },
          201,
        );
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) {
          if (error.keyPattern?.code && attempt < 2) continue;
        }
        throw error;
      }
    throw new AppError(503, "DEPENDENCY_UNAVAILABLE");
  }
  private tokens(name: string) {
    const words = searchName(name).split(" ");
    return words.map((_, i) => words.slice(i).join(" "));
  }
  async mutate(
    g: TenantGrant,
    id: string,
    action: "profile" | "conversion" | "participation",
    raw: unknown,
    key: string | null,
    match: string | null,
    requestId: string,
  ) {
    requireCondition(g.canWrite, 403, "FORBIDDEN");
    const expected = version(match);
    objectId(id);
    idempotencyKey(key);
    const body =
      action === "profile"
        ? parse(updateMember, profileWriteInput(raw))
        : action === "conversion"
          ? parse(convertMember, transitionInput(raw, true))
          : parse(participationMember, transitionInput(raw, false));
    return this.ops.executeTenant(
      g,
      action === "conversion" ? "POST" : "PATCH",
      `members/${g.churchId}/members/${id.toLowerCase()}${action === "profile" ? "" : `/${action}`}`,
      key,
      body,
      expected,
      async (tx, op) => {
        const old = await this.raw(g, id, tx);
        requireCondition(old.version === expected, 412, "VERSION_CONFLICT");
        const m: Member = {
          ...old,
          version: old.version + 1,
          writeFence: old.writeFence + 1,
          updatedAt: this.now(),
          updatedBy: g.actorId,
        };
        const effectiveOn = businessDay(this.now());
        let eventDate: string | null = null,
          reason: string | null = null;
        if (action === "profile") {
          const p = body as z.infer<typeof updateMember>;
          if (p.avatarUploadId) {
            const _id = objectId(p.avatarUploadId);
            const scoped = { churchId: g.churchId, memberId: m._id };
            const staged = await this.avatars.updateOne(
              {
                ...scoped,
                _id,
                actorId: g.actorId,
                expiresAt: { $gt: this.now() },
              },
              { $unset: { expiresAt: "" } },
              { session: tx },
            );
            requireCondition(staged.matchedCount, 422, "AVATAR_UNAVAILABLE");
            m.avatarId = _id;
            if (old.avatarId)
              await this.avatars.deleteOne({ ...scoped, _id: old.avatarId }, { session: tx });
          }
          for (const field of [
            "fullName",
            "gender",
            "birthDate",
            "phone",
            "membership",
            "participation",
            "baptism",
          ] as const)
            if (p[field] !== undefined) Object.assign(m, { [field]: p[field] });
          requireCondition(
            m.type === "believer" ||
              (p.membership === undefined &&
                p.baptism === undefined &&
                p.visitor?.believedOn === undefined),
            422,
            "VALIDATION_FAILED",
          );
          m.nameKey = searchName(m.fullName);
          m.nameTokens = this.tokens(m.fullName);
          m.phoneKey = phoneKey(m.phone);
          if (p.visitor) {
            m.visitor = contact({
              ...old.visitor,
              caregiverId: old.visitor?.caregiverId?.toHexString() ?? null,
              ...p.visitor,
            });
            if (!m.visitor?.caregiverId?.equals(old.visitor?.caregiverId ?? undefined))
              await this.caregiver(g, m.visitor?.caregiverId ?? null, tx);
          }
          if (
            p.family !== undefined &&
            (p.family?.kind === "new" ||
              (p.family?.id?.toLowerCase() ?? null) !== (old.familyId?.toHexString() ?? null))
          ) {
            const from = old.familyId ? await this.families.attach(g, old.familyId, tx) : null;
            const to = await this.selectFamily(g, p.family, tx);
            m.familyId = to?._id ?? null;
            await this.recordFamilyLink(
              g,
              m,
              from,
              to,
              p.family?.kind === "new",
              tx,
              op,
              requestId,
            );
          }
          if (p.assignment) {
            m.assignment = await this.organization.assignment(
              g.churchId,
              p.assignment,
              tx,
              old.assignment,
            );
          }
        } else if (action === "conversion") {
          requireCondition(old.type === "visitor", 409, "NOT_A_VISITOR");
          const p = body as z.infer<typeof convertMember>;
          m.type = "believer";
          m.membership = "not_baptized";
          m.visitor = contact({
            ...old.visitor,
            believedOn: p.believedOn ?? old.visitor?.believedOn ?? null,
            caregiverId: old.visitor?.caregiverId?.toHexString() ?? null,
          });
        } else {
          const p = body as z.infer<typeof participationMember>;
          m.participation = p.status;
          eventDate = p.eventDate;
          reason = p.reason;
        }
        const updated = await this.rows.replaceOne(
          { _id: old._id, churchId: g.churchId, version: expected },
          m,
          { session: tx },
        );
        requireCondition(updated.matchedCount, 412, "VERSION_CONFLICT");
        return this.record(
          g,
          old,
          m,
          action === "profile" ? "profile_updated" : `${action.replaceAll("-", "_")}_changed`,
          Object.keys(memberSnapshot(m)).filter(
            (k) =>
              JSON.stringify((memberSnapshot(old) as Record<string, unknown>)[k]) !==
              JSON.stringify((memberSnapshot(m) as Record<string, unknown>)[k]),
          ),
          effectiveOn,
          eventDate,
          reason,
          tx,
          op,
          requestId,
        );
      },
    );
  }
}
