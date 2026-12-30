import { requireCondition } from "../errors";

export const ledgerLabels = {
  receipt: "Thu",
  payment: "Chi",
  void: "Đảo thu",
  payment_void: "Đảo chi",
};

export function workbookQuery(params: URLSearchParams) {
  const text = (params.get("match") ?? "").normalize("NFC").trim();
  const direction = params.get("direction") ?? "desc";
  requireCondition(
    text.length <= 100 && (direction === "asc" || direction === "desc"),
    400,
    "INVALID_REQUEST",
  );
  return {
    text,
    sort: direction === "asc" ? (1 as const) : (-1 as const),
    comparison: direction === "asc" ? ("$gt" as const) : ("$lt" as const),
    regex: { $regex: text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" },
  };
}
