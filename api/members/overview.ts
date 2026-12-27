import type { ClientSession, Document } from "mongodb";
import type { AttendanceReporting, ReportingWindow } from "../attendance/reporting";
import type { TenantGrant } from "../authorization/tenant-grant";
import type { Families } from "../families/service";
import type { Database } from "../infrastructure/database";
import type { OverviewDto, OverviewPerson } from "../overview/contracts";
import { birthdayWindow, monthPeriod, shiftDay } from "./dates";
import { MemberQueries } from "./queries";

const current = { $in: ["active", "long_absent"] };
const sumIf = (condition: Document) => ({ $sum: { $cond: [condition, 1, 0] } });
const is = (field: string, value: string) => ({ $eq: [`$${field}`, value] });
export class OverviewMembers {
  constructor(
    private db: Database,
    private families: Families,
    private key: string,
    _now: () => Date,
  ) {}
  private get rows() {
    return this.db.db.collection("members");
  }
  async absent3(
    g: TenantGrant,
    tx: ClientSession,
    w: ReportingWindow,
    reports: AttendanceReporting,
  ) {
    const r = await this.rows
      .aggregate<{ n: number }>(
        [
          { $match: { churchId: g.churchId, participation: { $in: ["active", "long_absent"] } } },
          ...reports.absentStages(g, w),
          { $count: "n" },
        ],
        { session: tx, maxTimeMS: 10000 },
      )
      .next();
    return r?.n ?? 0;
  }
  async read(g: TenantGrant, tx: ClientSession, day: string) {
    const aggregates = await this.rows
      .aggregate<{
        totals: {
          total: number;
          believer: number;
          visitor: number;
          member: number;
          notBaptized: number;
          excommunicated: number;
          male: number;
          female: number;
          unknown: number;
          baptized: number;
          not_baptized: number;
          baptismUnknown: number;
        }[];
        recent: { n: number }[];
        latest: OverviewPerson[];
        families: { n: number }[];
        areas: { _id: unknown; people: number; families: number }[];
      }>(
        [
          { $match: { churchId: g.churchId, participation: current } },
          {
            $facet: {
              totals: [
                {
                  $group: {
                    _id: null,
                    total: { $sum: 1 },
                    believer: sumIf(is("type", "believer")),
                    visitor: sumIf(is("type", "visitor")),
                    member: sumIf(is("membership", "member")),
                    notBaptized: sumIf(is("membership", "not_baptized")),
                    excommunicated: sumIf(is("membership", "excommunicated")),
                    male: sumIf(is("gender", "male")),
                    female: sumIf(is("gender", "female")),
                    unknown: sumIf(is("gender", "unknown")),
                    baptized: sumIf(is("baptism.status", "baptized")),
                    not_baptized: sumIf(is("baptism.status", "not_baptized")),
                    baptismUnknown: sumIf(is("baptism.status", "unknown")),
                  },
                },
              ],
              recent: [
                {
                  $match: {
                    type: "visitor",
                    "visitor.firstVisit": { $gte: shiftDay(day, -29), $lte: day },
                  },
                },
                { $count: "n" },
              ],
              latest: [
                {
                  $match: { type: "visitor", "visitor.firstVisit": { $type: "string", $lte: day } },
                },
                { $sort: { "visitor.firstVisit": -1, _id: -1 } },
                { $limit: 3 },
                {
                  $project: {
                    _id: 0,
                    id: { $toString: "$_id" },
                    code: 1,
                    fullName: 1,
                    type: 1,
                    birthDate: 1,
                    firstVisit: "$visitor.firstVisit",
                    referrer: "$visitor.referrer",
                  },
                },
              ],
              families: [
                { $match: { type: "believer" } },
                ...this.families.overviewLookup(g.churchId),
                { $unwind: "$household" },
                { $group: { _id: "$household._id" } },
                { $count: "n" },
              ],
              areas: [
                ...this.families.overviewLookup(g.churchId),
                { $set: { area: { $ifNull: [{ $first: "$household.areaId" }, null] } } },
                {
                  $group: {
                    _id: "$area",
                    people: { $sum: 1 },
                    familyIds: { $addToSet: "$familyId" },
                  },
                },
                {
                  $project: {
                    people: 1,
                    families: { $size: { $setDifference: ["$familyIds", [null]] } },
                  },
                },
              ],
            },
          },
        ],
        { session: tx, maxTimeMS: 10000 },
      )
      .next();
    const a = aggregates,
      t = a?.totals[0],
      families = a?.families[0]?.n ?? 0;
    const members: OverviewDto["members"] = {
      total: t?.total ?? 0,
      believer: t?.believer ?? 0,
      visitor: t?.visitor ?? 0,
      membership: {
        member: t?.member ?? 0,
        not_baptized: t?.notBaptized ?? 0,
        excommunicated: t?.excommunicated ?? 0,
      },
      gender: { male: t?.male ?? 0, female: t?.female ?? 0, unknown: t?.unknown ?? 0 },
      baptism: {
        baptized: t?.baptized ?? 0,
        not_baptized: t?.not_baptized ?? 0,
        unknown: t?.baptismUnknown ?? 0,
      },
    };
    const conversion = await this.db.db
      .collection("member_history")
      .aggregate<{ n: number }>(
        [
          {
            $match: {
              churchId: g.churchId,
              event: "conversion_changed",
              effectiveOn: { $gte: `${day.slice(0, 4)}-01-01`, $lte: day },
            },
          },
          { $group: { _id: "$memberId" } },
          { $count: "n" },
        ],
        { session: tx, maxTimeMS: 10000 },
      )
      .next();
    const birthday = async (filter: string, withItems = false) => {
      const p = new MemberQueries(this.key, () => new Date(`${day}T05:00:00Z`)).pipeline(
        g,
        new URLSearchParams({ birthday: filter }),
        this.families,
        true,
      );
      const r = await this.rows
        .aggregate<{ count: { n: number }[]; items: OverviewPerson[] }>(
          [
            ...p.stages,
            {
              $facet: {
                count: [{ $count: "n" }],
                items: withItems
                  ? [
                      { $sort: { birthdayKey: 1, _id: 1 } },
                      { $limit: 6 },
                      {
                        $project: {
                          _id: 0,
                          id: { $toString: "$_id" },
                          code: 1,
                          fullName: 1,
                          type: 1,
                          birthDate: 1,
                          birthday: "$birthdayKey",
                          turnAge: {
                            $subtract: [
                              { $toInt: { $substrBytes: ["$birthdayKey", 0, 4] } },
                              { $toInt: { $substrBytes: ["$birthDate", 0, 4] } },
                            ],
                          },
                        },
                      },
                    ]
                  : [{ $match: { _id: null } }],
              },
            },
          ],
          { session: tx, maxTimeMS: 10000 },
        )
        .next();
      return { count: r?.count[0]?.n ?? 0, items: r?.items ?? [] };
    };
    const week = await birthday("week", true),
      month = monthPeriod(day),
      nextMonth = monthPeriod(day, 1),
      thisMonth = await birthday(`month:${month}`),
      following = await birthday(`month:${nextMonth}`),
      range = birthdayWindow(day, "week");
    const areas = (a?.areas ?? []).map((r) => ({
        id: r._id ? String(r._id) : null,
        people: r.people,
        families: r.families,
      })),
      sorted = areas
        .filter((r) => r.id)
        .sort((x, y) => y.people - x.people || String(x.id).localeCompare(String(y.id)));
    return {
      members,
      families: {
        believerFamilies: families,
        believersPerFamily: families ? Math.round((members.believer / families) * 10) / 10 : null,
      },
      visitors: {
        total: members.visitor,
        new30: a?.recent[0]?.n ?? 0,
        latest: a?.latest ?? [],
        convertedYear: conversion?.n ?? 0,
      },
      birthdays: {
        from: range.from,
        to: range.to,
        total: week.count,
        items: week.items,
        month: { period: month, count: thisMonth.count },
        nextMonth: { period: nextMonth, count: following.count },
      },
      areas: sorted.slice(0, 6),
      areaGroupCount: sorted.length,
      unassigned: areas.find((r) => r.id === null) ?? { people: 0, families: 0 },
    };
  }
}
