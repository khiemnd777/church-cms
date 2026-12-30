import type { Document, ObjectId } from "mongodb";

export function familyAreaStages(churchId: ObjectId): Document[] {
  return [
    {
      $lookup: {
        from: "organization_units",
        localField: "areaId",
        foreignField: "_id",
        pipeline: [
          { $match: { churchId, kind: "area" } },
          { $project: { _id: 0, id: { $toString: "$_id" }, label: "$name" } },
        ],
        as: "areas",
      },
    },
    { $set: { "cells.area": { $ifNull: [{ $first: "$areas" }, null] } } },
    { $unset: "areas" },
  ];
}

export function familyMemberStages(churchId: ObjectId): Document[] {
  return [
    {
      $lookup: {
        from: "members",
        localField: "_id",
        foreignField: "familyId",
        pipeline: [
          { $match: { churchId } },
          { $sort: { nameKey: 1, _id: 1 } },
          { $limit: 7 },
          { $project: { _id: 0, fullName: 1 } },
        ],
        as: "people",
      },
    },
    {
      $set: {
        "cells.members": {
          $concat: [
            {
              $reduce: {
                input: { $slice: ["$people.fullName", 6] },
                initialValue: "",
                in: {
                  $concat: ["$$value", { $cond: [{ $eq: ["$$value", ""] }, "", ", "] }, "$$this"],
                },
              },
            },
            { $cond: [{ $gt: [{ $size: "$people" }, 6] }, ", …", ""] },
          ],
        },
      },
    },
    { $unset: "people" },
  ];
}
