export const entitlementPath = "/owner/entitlements";
export const featureCatalogPath = "owner/entitlements/features";
export const featureCatalogCapability = "entitlements:catalog:manage";
export const featureNameLimit = 100;

export interface FeatureCatalogItem {
  id: string;
  group: string;
  displayName: string;
  description: string;
  surface: "Excel-like" | "Cổng tín hữu" | "Màn Owner" | "API Owner";
  scope: "church" | "platform";
}

export interface FeatureCatalogView {
  version: number;
  items: FeatureCatalogItem[];
}

export const entitlementPackagesPath = "owner/entitlements/packages";
export const entitlementPackagesCapability = "entitlements:packages:manage";
export const catalogueReviewPath = `${entitlementPath}?view=features`;
export const packageNameLimit = 48;
export const packagePriceLimit = 999_999_999;
// A complete matrix must fit the existing JSON request limit, including Unicode names.
export const packageLimit = 20;
export const packageStates = ["draft", "ready"] as const;
export type PackageState = (typeof packageStates)[number];

export interface EntitlementPackage {
  id: string;
  name: string;
  priceVnd: number;
  state: PackageState;
  featureIds: string[];
}

export interface EntitlementPackageView {
  version: number;
  packages: EntitlementPackage[];
}

export function normalizeEntitlementName(value: string) {
  return value.normalize("NFC").trim().replace(/\s+/gu, " ");
}

export const entitlementAssignmentCapability = "entitlements:assignments:manage";

export const churchEntitlementPath = (churchId: string) => `owner/churches/${churchId}/entitlement`;

export interface ChurchPackageAssignment {
  version: number;
  packageId: string | null;
}

export interface ChurchPackageStatus {
  mode: "legacy" | "unassigned" | "assigned";
  package: { id: string; name: string; priceVnd: number } | null;
  featureCount: number;
}

export interface ChurchEntitlementView extends ChurchPackageStatus {
  features: { id: string; displayName: string; available: boolean }[];
}
