import { capabilitiesFor } from "../authorization/church-policy";
import { requireCondition } from "../errors";
import type { Role } from "../identity/accounts-model";
import { type PackageAccess, packageStatus } from "./assignments";
import type { ChurchEntitlementView, FeatureCatalogView } from "./contracts";
import { profileFeature, workbookFeatures } from "./feature-bindings";

const profiles = ["believers", "visitors"] as const;
const riteBooks = ["rites", "marriage", "funeral"] as const;

export function riteFeature(kind: unknown) {
  if (kind === "marriage" || kind === "funeral") return kind;
  return ["baptism", "dedication", "communion"].includes(String(kind)) ? "rites" : null;
}

const featureCapabilities: Record<string, readonly string[]> = {
  believers: ["members:read", "members:manage"],
  visitors: ["members:read", "members:manage"],
  families: ["families:read", "families:manage"],
  visits: ["visitation:read", "visitation:manage"],
  care: ["care:read", "care:manage"],
  prayers: ["prayers:read", "prayers:manage", "prayers:private"],
  rites: ["rites:read", "rites:manage"],
  marriage: ["rites:read", "rites:manage"],
  funeral: ["rites:read", "rites:manage"],
  "prep-classes": ["classes:read", "classes:manage", "classes:interview"],
  schedule: ["schedule:read", "schedule:manage"],
  programs: ["programs:read", "programs:manage"],
  attendance: ["attendance:read", "attendance:mark", "attendance:manage"],
  "qr-attendance": ["attendance:scan"],
  "member-cards": ["cards:read", "cards:manage"],
  organization: ["organization:roster", "organization:read", "organization:manage"],
  "board-terms": ["organization:read", "organization:manage"],
  "church-settings": ["organization:read", "organization:manage"],
  funds: [
    "finance:funds:read",
    "finance:settings:read",
    "finance:history:read",
    "finance:funds:manage",
    "finance:settings:manage",
  ],
  receipts: [
    "finance:receipts:read",
    "finance:codes:read",
    "finance:receipts:manage",
    "finance:codes:manage",
  ],
  expenses: ["expense:read", "expense:submit", "expense:decide"],
  payments: ["finance:payments:read", "finance:payments:manage", "finance:payments:void"],
  ledger: ["finance:summary:read"],
  periods: ["finance:periods:read", "finance:periods:close"],
  overview: ["overview:read"],
  certificates: ["certificates:read", "certificates:manage"],
  reports: ["reports:use", "reports:templates:upload", "reports:templates:activate"],
  import: ["data:import"],
  export: ["data:export"],
  "my-profile": ["portal:self"],
  "my-giving": ["portal:self"],
  "my-prayers": ["portal:self"],
};

export function hasFeature(access: PackageAccess, id: string) {
  return access.mode === "legacy" || !!access.plan?.featureIds.includes(id);
}

export function requireFeatures(access: PackageAccess, ids: readonly string[]) {
  requireCondition(
    ids.every((id) => hasFeature(access, id)),
    403,
    "FEATURE_NOT_INCLUDED",
  );
}

export function availableCapabilities(access: PackageAccess, capabilities: readonly string[]) {
  if (access.mode === "legacy") return capabilities;
  const permitted = new Set([
    "context:read",
    "policy:read",
    ...(access.plan?.featureIds.flatMap((id) => featureCapabilities[id] ?? []) ?? []),
  ]);
  return capabilities.filter((capability) => permitted.has(capability));
}

export function entitlementView(
  access: PackageAccess,
  catalog: FeatureCatalogView,
  role: Role,
  capabilities = capabilitiesFor(role),
  subjectLinked = true,
): ChurchEntitlementView {
  return {
    ...packageStatus(access),
    features: access.plan
      ? catalog.items
          .filter(({ id }) => hasFeature(access, id))
          .map(({ id, displayName }) => ({
            id,
            displayName,
            available:
              (role !== "member" || subjectLinked) &&
              !!featureCapabilities[id]?.some((capability) => capabilities.includes(capability)),
          }))
      : [],
  };
}

type Requirement = { all: readonly string[]; any?: readonly string[] };
const all = (...ids: string[]): Requirement => ({ all: ids });
const any = (...ids: string[]): Requirement => ({ all: [], any: ids });

export function requireRoute(access: PackageAccess, requirement: Requirement) {
  requireFeatures(access, requirement.all);
  if (requirement.any)
    requireCondition(
      requirement.any.some((id) => hasFeature(access, id)),
      403,
      "FEATURE_NOT_INCLUDED",
    );
}

export function churchBusinessRequirement(path: string[], query: URLSearchParams, method: string) {
  const [section, action, resource, command] = path;
  switch (section) {
    case "authorization":
      return all();
    case "members": {
      if (resource === "certificates") return all("certificates");
      if (resource === "card" || resource === "cards") return all("member-cards");
      if (resource === "prep-classes") return all("prep-classes");
      if (resource === "rites") {
        const book = riteFeature(query.get("kind"));
        return book ? all(book) : all(...riteBooks);
      }
      if (resource === "conversion") return all(...profiles);
      if (action === "operations") return any(...profiles);
      if (action === "options") return any(...profiles);
      const type = profileFeature(query.get("type"));
      if ((!action || action === "summary") && method === "GET")
        return type ? all(type) : all(...profiles);
      return any(...profiles);
    }
    case "rites": {
      if (action === "baptism-facts") return all("rites");
      if (action === "people") return any(...riteBooks);
      if (action === "records" && (!resource || resource === "preview")) {
        if (method !== "GET") return any(...riteBooks);
        const book = riteFeature(query.get("kind"));
        return book ? all(book) : all(...riteBooks);
      }
      if (action === "operations") return any(...riteBooks);
      return any(...riteBooks);
    }
    case "workbook": {
      const feature = workbookFeatures[action as keyof typeof workbookFeatures];
      if (!feature) return null;
      if (["template", "preview-import", "import-row"].includes(resource ?? ""))
        return all(feature, "import");
      if (resource === "export") return all(feature, "export");
      if (action === "suggestions" && (resource === "options" || method !== "GET"))
        return all(feature, "visits");
      return all(feature);
    }
    case "data-exchange":
      if (action === "operations") return { all: profiles, any: ["import", "export"] };
      return all(...profiles, action === "exports" ? "export" : "import");
    case "care":
      return all(action === "prayers" ? "prayers" : action === "suggestions" ? "care" : "visits");
    case "scheduling":
      if (["template", "preview-import", "import-row"].includes(action ?? ""))
        return all("schedule", "import");
      return action === "export" ? all("schedule", "export") : all("schedule");
    case "programs":
      if (command === "template" || command === "preview-import") return all("programs", "import");
      if (command === "export") return all("programs", "export");
      return all("programs");
    case "finance":
      if (action === "summary" || action === "ledger") return all("ledger");
      if (action === "periods" || action === "period-closures") return all("periods");
      if (action === "payments" || command === "payment" || command === "payment-preview")
        return all("payments");
      if (action === "expense-proposals") return all("expenses");
      if (action === "receipts" || action === "giving-codes" || action === "member-options")
        return all("receipts");
      return all("funds");
    case "attendance":
      if (command === "qr-resolutions" || command === "scans")
        return all("attendance", "qr-attendance");
      return all("attendance");
    case "organization":
      return all(
        action === "board-terms"
          ? "board-terms"
          : action === "settings"
            ? "church-settings"
            : "organization",
      );
    case "portal":
      return all(
        action === "giving" ? "my-giving" : action === "prayers" ? "my-prayers" : "my-profile",
      );
    case "overview":
    case "families":
    case "reports":
    case "certificates":
    case "prep-classes":
      return all(section);
    case "cards":
      return all("member-cards");
    default:
      return null;
  }
}
