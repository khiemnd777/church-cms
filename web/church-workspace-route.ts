import { churchPage, churchPagePath, isChurchSection } from "../api/tenancy/church-routes";
import type { Role } from "./accounts-api";

const portalViews = ["profile", "rites", "giving", "prayers"] as const;
export type PortalSection = (typeof portalViews)[number];

export function churchPortalPath(code: string, section: string) {
  const path = churchPagePath(code, "portal");
  return section !== "profile" && portalViews.some((view) => view === section)
    ? `${path}?view=${section}`
    : path;
}

export function requestedChurchPage() {
  const page = churchPage(location.pathname)?.page;
  return page && (page === "portal" || isChurchSection(page))
    ? { page, search: location.search }
    : null;
}

export function churchWorkspaceRoute(
  code: string,
  role: Role | undefined,
  requested: ReturnType<typeof requestedChurchPage>,
) {
  const page = requested?.page;
  const search = new URLSearchParams(requested?.search);
  if (role === "member") {
    const portal =
      portalViews.find((view) => page === "portal" && view === search.get("view")) ?? "profile";
    return { path: churchPortalPath(code, portal), portal, unavailable: false };
  }
  const path = churchPagePath(code, "workbook");
  if (page === "workbook") return { path: path + (requested?.search ?? ""), unavailable: false };

  const next = new URLSearchParams();
  const choose = (sheet: string, finance?: string) => {
    next.set("sheet", sheet);
    if (finance) next.set("financeSheet", finance);
  };
  const keep = (...keys: string[]) => {
    for (const key of keys) {
      const value = search.get(key);
      if (value) next.set(key, value);
    }
  };
  let unavailable = false;
  switch (page) {
    case "members":
      choose(search.get("type") === "visitor" ? "visitor" : "believer");
      keep("q");
      unavailable = search.has("memberId") || search.has("action");
      break;
    case "families":
      choose("families");
      unavailable = search.has("familyId");
      break;
    case "care":
      choose(search.get("careSection") === "prayers" ? "prayers" : "cases");
      unavailable = search.has("prayerId") || search.has("caseId");
      break;
    case "rites": {
      const tab = search.get("tab");
      if (tab === "class" || search.has("courseId")) unavailable = true;
      else {
        choose(tab === "wed" ? "marriage" : tab === "fun" ? "funeral" : "rites");
        unavailable = search.has("riteId");
      }
      break;
    }
    case "worship":
      if (search.get("worshipSection") === "programs" || search.has("programId")) {
        choose("programs");
        keep("programId", "programUnit", "programOccurrence", "programFrom", "programRevision");
      } else {
        choose("schedule");
        keep("from", "week", "scope", "state", "occurrenceId", "view");
      }
      break;
    case "giving":
      choose("finance", "receipts");
      break;
    case "expense":
      choose("finance", "expense-proposals");
      break;
    default:
      unavailable = !!page;
  }
  if (!next.has("sheet") && role === "treasurer") choose("finance");
  return { path: next.size ? `${path}?${next}` : path, unavailable };
}
