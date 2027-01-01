import { useEffect, useState } from "react";
import type { FeatureCatalogItem } from "../api/entitlements/contracts";
import { ApiError } from "./api";
import { Field, Select, TextInput } from "./ui/components";
import "./entitlement-catalog.css";

function searchKey(value: string) {
  return value
    .toLocaleLowerCase("vi")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replaceAll("đ", "d");
}

export function filterEntitlementFeatures(
  items: readonly FeatureCatalogItem[],
  query: string,
  group: string,
) {
  const search = searchKey(query.trim());
  return items.filter(
    (item) =>
      (!group || item.group === group) &&
      searchKey(`${item.displayName} ${item.description}`).includes(search),
  );
}

export function useCompactEntitlement() {
  const [compact, setCompact] = useState(() => matchMedia("(max-width: 900px)").matches);

  useEffect(() => {
    const media = matchMedia("(max-width: 900px)");
    const update = () => setCompact(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return compact;
}

export function entitlementWriteUncertain(error: unknown) {
  return (
    !(error instanceof ApiError) ||
    [
      "NETWORK_ERROR",
      "OUTCOME_UNKNOWN",
      "DEPENDENCY_UNAVAILABLE",
      "OPERATION_IN_PROGRESS",
    ].includes(error.code)
  );
}

export function EntitlementFeatureFilters({
  items,
  query,
  onQuery,
  group,
  onGroup,
}: {
  items: readonly FeatureCatalogItem[];
  query: string;
  onQuery: (value: string) => void;
  group: string;
  onGroup: (value: string) => void;
}) {
  const groups = [...new Set(items.map((item) => item.group))];

  return (
    <div className="entitlement-filters">
      <Field label="Tìm tính năng">
        <TextInput
          type="search"
          placeholder="Tên hoặc nghiệp vụ"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
      </Field>
      <Field label="Nhóm tính năng">
        <Select value={group} onChange={(event) => onGroup(event.target.value)}>
          <option value="">Tất cả nhóm</option>
          {groups.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}
