export const memberSheetSort = {
  fullName: { field: "nameKey" },
  code: { field: "code" },
  gender: { field: "gender" },
  birthDate: { field: "birthDate", nullable: true },
  age: { field: "birthDate", nullable: true, reverse: true },
  phone: { field: "phone", nullable: true },
  membership: { field: "membership", nullable: true },
  participation: { field: "participation" },
  family: { field: "sheetRelated", relation: "family", nullable: true },
  area: { field: "sheetRelated", relation: "area", nullable: true },
  ageMinistries: { field: "sheetRelated", relation: "age_ministry", nullable: true },
  serviceMinistries: { field: "sheetRelated", relation: "service_ministry", nullable: true },
  baptismStatus: { field: "baptism.status", nullable: true },
  baptismDate: { field: "baptism.date", nullable: true },
  baptismPlace: { field: "baptism.place", nullable: true },
  firstVisit: { field: "visitor.firstVisit", nullable: true },
  believedOn: { field: "visitor.believedOn", nullable: true },
  referrer: { field: "visitor.referrer", nullable: true },
  caregiver: { field: "sheetRelated", relation: "caregiver", nullable: true },
} as const;

export type MemberSheetSort = keyof typeof memberSheetSort;
