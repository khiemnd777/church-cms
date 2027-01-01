export function profileFeature(type: unknown) {
  return type === "believer" ? "believers" : type === "visitor" ? "visitors" : null;
}

export const workbookFeatures = {
  cases: "visits",
  entries: "visits",
  needs: "care",
  suggestions: "care",
  rites: "rites",
  marriage: "marriage",
  funeral: "funeral",
  families: "families",
} as const;
