import type { ChurchEntitlementView } from "../api/entitlements/contracts";

export const canUseFeature = (access: ChurchEntitlementView | undefined, id: string) =>
  !access ||
  access.mode === "legacy" ||
  access.features.some((feature) => feature.id === id && feature.available);
