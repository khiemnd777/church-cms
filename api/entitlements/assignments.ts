import type { ClientSession, ObjectId } from "mongodb";
import { z } from "zod";
import type { Audit } from "../audit/service";
import type { OwnerGrant } from "../authorization/owner-grant";
import { requireCondition } from "../errors";
import { parse, version } from "../http-validation";
import type { Database } from "../infrastructure/database";
import type { Operations } from "../operations/service";
import type { ChurchAccess } from "../tenancy/access";
import type { ChurchPackageAssignment, ChurchPackageStatus, EntitlementPackage } from "./contracts";
import type { EntitlementPackages } from "./packages";
import {
  churchEntitlementCollection,
  churchEntitlementHistoryCollection,
  packageIdPattern,
} from "./schema";

type AssignmentDocument = ChurchPackageAssignment & { _id: ObjectId };
export type PackageAccess = { mode: ChurchPackageStatus["mode"]; plan: EntitlementPackage | null };

const assignmentInput = z.strictObject({
  packageId: z.string().regex(new RegExp(packageIdPattern)).nullable(),
});

export function packageStatus({ mode, plan }: PackageAccess): ChurchPackageStatus {
  return {
    mode,
    package: plan && { id: plan.id, name: plan.name, priceVnd: plan.priceVnd },
    featureCount: plan?.featureIds.length ?? 0,
  };
}

export class EntitlementAssignments {
  constructor(
    private readonly db: Database,
    private readonly access: ChurchAccess,
    private readonly packages: EntitlementPackages,
    private readonly operations: Operations,
    private readonly audit: Audit,
    private readonly now: () => Date,
  ) {}

  private get collection() {
    return this.db.db.collection<AssignmentDocument>(churchEntitlementCollection);
  }

  async resolve(churchId: ObjectId, session?: ClientSession): Promise<PackageAccess> {
    const binding = await this.collection.findOne({ _id: churchId }, { session });
    if (!binding) return { mode: "legacy", plan: null };
    if (!binding.packageId) return { mode: "unassigned", plan: null };

    const matrix = await this.packages.list(session);
    const plan = matrix.packages.find(
      (item) => item.id === binding.packageId && item.state === "ready",
    );
    return plan ? { mode: "assigned", plan } : { mode: "unassigned", plan: null };
  }

  async statuses(churchIds: ObjectId[]) {
    const assignments = await this.collection.find({ _id: { $in: churchIds } }).toArray();
    const { packages } = await this.packages.list();
    const byChurch = new Map(assignments.map((binding) => [binding._id.toHexString(), binding]));
    const ready = new Map(
      packages.filter(({ state }) => state === "ready").map((plan) => [plan.id, plan]),
    );

    return new Map(
      churchIds.map((id) => {
        const key = id.toHexString();
        const binding = byChurch.get(key);
        const plan = binding?.packageId ? (ready.get(binding.packageId) ?? null) : null;
        return [
          key,
          packageStatus({ plan, mode: plan ? "assigned" : binding ? "unassigned" : "legacy" }),
        ];
      }),
    );
  }

  async listFilter(key: string | null) {
    if (key === null) return undefined;
    const { packages } = await this.packages.list();
    requireCondition(
      key === "legacy" ||
        key === "unassigned" ||
        packages.some((plan) => plan.id === key && plan.state === "ready"),
      400,
      "INVALID_REQUEST",
    );
    return {
      key,
      stages: [
        {
          $lookup: {
            from: churchEntitlementCollection,
            localField: "_id",
            foreignField: "_id",
            as: "packageAssignment",
          },
        },
        {
          $match:
            key === "legacy"
              ? { "packageAssignment.0": { $exists: false } }
              : key === "unassigned"
                ? { "packageAssignment.0.packageId": { $type: "null" } }
                : { "packageAssignment.0.packageId": key },
        },
        { $unset: "packageAssignment" },
      ],
    };
  }

  async get(churchId: ObjectId) {
    const church = await this.access.byId(churchId);
    requireCondition(church, 404, "NOT_FOUND");

    const assignment = await this.collection.findOne({ _id: churchId });
    const { packages } = await this.packages.list();
    return {
      church: { id: churchId.toHexString(), name: church.name, status: church.status },
      assignment: { version: assignment?.version ?? 1, packageId: assignment?.packageId ?? null },
      managed: !!assignment,
      packages,
    };
  }

  async save(
    grant: OwnerGrant,
    churchId: ObjectId,
    raw: unknown,
    key: string | null,
    match: string | null,
    requestId: string,
  ) {
    const { packageId } = parse(assignmentInput, raw);
    const expectedVersion = version(match);

    return this.operations.execute(
      grant,
      "PATCH",
      `entitlement-church/${churchId.toHexString()}`,
      key,
      { packageId },
      expectedVersion,
      async (session, operationId) => {
        await this.access.fence(churchId, session, false);
        const current = await this.collection.findOne({ _id: churchId }, { session });
        requireCondition((current?.version ?? 1) === expectedVersion, 412, "VERSION_CONFLICT");

        if (packageId) {
          const { packages } = await this.packages.list(session);
          requireCondition(
            packages.some((plan) => plan.id === packageId && plan.state === "ready"),
            422,
            "PACKAGE_NOT_ASSIGNABLE",
          );
        }

        if (current?.packageId === packageId) {
          return { safeResult: { version: current.version }, resourceRefs: [] };
        }

        const nextVersion = expectedVersion + 1;
        await this.collection.updateOne(
          { _id: churchId },
          { $set: { version: nextVersion, packageId } },
          { session, upsert: true },
        );
        await this.db.db.collection(churchEntitlementHistoryCollection).insertOne(
          {
            churchId,
            actorId: grant.actorId,
            version: nextVersion,
            before: current?.packageId ?? null,
            after: packageId,
            occurredAt: this.now(),
          },
          { session },
        );
        await this.audit.church(
          "entitlement.assignment_changed",
          requestId,
          grant.actorId,
          churchId,
          operationId,
          ["packageId"],
          session,
        );

        return {
          safeResult: { version: nextVersion },
          resourceRefs: [{ type: "church_entitlement", id: churchId.toHexString() }],
        };
      },
      200,
      true,
    );
  }
}
