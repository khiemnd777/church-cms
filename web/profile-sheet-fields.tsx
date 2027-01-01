import { useEffect, useRef, useState } from "react";
import type { MemberSheetSort } from "../api/members/sheet-sort";
import {
  baptismLabels,
  dayLabel,
  genderLabels,
  type MemberPage,
  membershipLabels,
  participationLabels,
} from "./members-api";
import { Button, Feedback, Select, Stack, TextInput } from "./ui/components";
import { WorkbookTextEditor } from "./ui/components/workbook-cell-text";
import type { WorkbookColumn } from "./ui/components/workbook-grid";

export type ProfileSheet = "believer" | "visitor";
export type ProfileRow = MemberPage["items"][number];
export const profileSheetLabels = { believer: "Hồ sơ thuộc viên", visitor: "Hồ sơ thân hữu" };
export const profileSheetTabs = { believer: "Thuộc viên", visitor: "Thân hữu" };
interface Column extends WorkbookColumn {
  id: MemberSheetSort;
  options?: Record<string, string>;
  type?: "text" | "tel" | "date";
  maxLength?: number;
}
const columns: Record<MemberSheetSort, Column> = {
  code: { id: "code", label: "Mã hồ sơ" },
  fullName: { id: "fullName", label: "Họ và tên", type: "text", maxLength: 200 },
  gender: { id: "gender", label: "Giới tính", options: genderLabels },
  birthDate: { id: "birthDate", label: "Ngày sinh", type: "date" },
  age: { id: "age", label: "Tuổi" },
  phone: { id: "phone", label: "Điện thoại", type: "tel", maxLength: 40 },
  membership: {
    id: "membership",
    label: "Tình trạng tín hữu",
    options: { "": "—", ...membershipLabels },
  },
  participation: { id: "participation", label: "Sinh hoạt", options: participationLabels },
  area: { id: "area", label: "Khu vực" },
  family: { id: "family", label: "Gia đình" },
  ageMinistries: { id: "ageMinistries", label: "Ban sinh hoạt" },
  serviceMinistries: { id: "serviceMinistries", label: "Ban phục vụ" },
  baptismStatus: { id: "baptismStatus", label: "Tình trạng Báp-têm", options: baptismLabels },
  baptismDate: { id: "baptismDate", label: "Ngày Báp-têm", type: "date" },
  baptismPlace: { id: "baptismPlace", label: "Nơi Báp-têm", type: "text", maxLength: 200 },
  firstVisit: { id: "firstVisit", label: "Ngày đầu đến Hội Thánh", type: "date" },
  believedOn: { id: "believedOn", label: "Ngày tin Chúa", type: "date" },
  referrer: { id: "referrer", label: "Người giới thiệu", type: "text", maxLength: 200 },
  caregiver: { id: "caregiver", label: "Người chăm sóc" },
};
export type ProfileColumnId = "avatar" | MemberSheetSort;
const profileColumns = (sheet: ProfileSheet): ProfileColumnId[] => [
  "avatar",
  "fullName",
  "gender",
  "birthDate",
  "age",
  "phone",
  ...(sheet === "believer" ? (["membership"] as const) : []),
  "participation",
  "area",
  "family",
  "ageMinistries",
  "serviceMinistries",
  ...(sheet === "believer" ? (["baptismStatus", "baptismDate", "baptismPlace"] as const) : []),
  "firstVisit",
  ...(sheet === "believer" ? (["believedOn"] as const) : []),
  "referrer",
  "caregiver",
];
export type ColumnOrder = Record<ProfileSheet, ProfileColumnId[]>;
export const initialColumnOrder: ColumnOrder = {
  believer: profileColumns("believer"),
  visitor: profileColumns("visitor"),
};
export const getColumn = (id: MemberSheetSort) => columns[id];
export type RowValues = Record<MemberSheetSort, string>;

export function ministryLabels(
  row: ProfileRow | undefined,
  kind: "age_ministry" | "service_ministry",
) {
  return (row?.units ?? [])
    .filter((u) => u.kind === kind)
    .map((u) => ({ id: u.id, label: u.name }))
    .sort((a, b) => a.label.localeCompare(b.label, "vi"));
}
export function rowValues(row?: ProfileRow): RowValues {
  return {
    code: row?.code ?? "",
    fullName: row?.fullName ?? "",
    phone: row?.phone ?? "",
    gender: row?.gender ?? "unknown",
    birthDate: row?.birthDate ?? "",
    age: row?.age == null ? "" : String(row.age),
    membership: row?.membership ?? "",
    participation: row?.participation ?? "active",
    area: row?.family.areaName ?? "",
    family: row?.family.name ?? (row?.family.id ? "Gia đình chưa đặt tên" : ""),
    ageMinistries: ministryLabels(row, "age_ministry")
      .map((u) => u.label)
      .join(", "),
    serviceMinistries: ministryLabels(row, "service_ministry")
      .map((u) => u.label)
      .join(", "),
    baptismStatus: row?.baptism.status ?? "unknown",
    baptismDate: row?.baptism.date ?? "",
    baptismPlace: row?.baptism.place ?? "",
    firstVisit: row?.visitor?.firstVisit ?? "",
    believedOn: row?.visitor?.believedOn ?? "",
    referrer: row?.visitor?.referrer ?? "",
    caregiver: row?.caregiverName ?? "",
  };
}

export function cellLabel(column: Column, value: string) {
  return column.type === "date"
    ? dayLabel(value)
    : (column.options?.[value || ""] ?? (value || "—"));
}

export function ProfileCellInput({
  column,
  value,
  disabled,
  error,
  onChange,
}: {
  column: Column;
  value: string;
  disabled: boolean;
  error?: string;
  onChange: (value: string) => void;
}) {
  const props = {
    "aria-label": column.label,
    "aria-invalid": !!error,
    title: error,
    value,
    disabled,
    "data-workbook-editor": column.id,
  };
  if (column.options)
    return (
      <Select {...props} onChange={(e) => onChange(e.target.value)}>
        {Object.entries(column.options).map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </Select>
    );
  if (column.type === "date")
    return <TextInput {...props} type="date" onChange={(e) => onChange(e.target.value)} />;
  return (
    <WorkbookTextEditor
      {...props}
      singleLine
      inputMode={column.type === "tel" ? "tel" : undefined}
      maxLength={column.maxLength}
      required={column.id === "fullName"}
      onChange={onChange}
    />
  );
}

export interface ProfileChoice {
  id: string;
  label: string;
  inactive?: boolean;
}
export function ProfileLookup<T extends ProfileChoice>({
  column,
  selected,
  disabled,
  inline,
  load,
  onSelect,
  onRemove,
  onAdd,
}: {
  column: Column;
  selected: ProfileChoice[];
  disabled: boolean;
  inline?: boolean;
  load: (q: string, signal: AbortSignal) => Promise<T[]>;
  onSelect: (item: T) => void;
  onRemove: (id: string) => void;
  onAdd?: (name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<{ term: string; items: T[]; error?: string } | null>(null);
  const term = query.trim();
  useEffect(() => {
    if (!term) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      void load(term, abort.signal).then(
        (items) => {
          if (!abort.signal.aborted) setResult({ term, items });
        },
        (error) => {
          if (!abort.signal.aborted)
            setResult({
              term,
              items: [],
              error: error instanceof Error ? error.message : "Không tải được lựa chọn.",
            });
        },
      );
    }, 240);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [term, load]);
  const shown = term && result?.term === term ? result : null;
  return (
    <Stack space="compact">
      {selected.map((item) => (
        <div className="profile-choice" key={item.id}>
          <span>{item.label}</span>
          <Button
            disabled={disabled}
            aria-label={`Bỏ chọn ${item.label}`}
            onClick={() => {
              if (inline) search.current?.focus({ preventScroll: true });
              onRemove(item.id);
            }}
          >
            ×
          </Button>
        </div>
      ))}
      <TextInput
        ref={search}
        aria-label={`Tìm ${column.label.toLocaleLowerCase("vi")}`}
        placeholder={inline ? `Tìm ${column.label.toLocaleLowerCase("vi")}` : "Tìm…"}
        data-workbook-editor={column.id}
        value={query}
        disabled={disabled}
        maxLength={100}
        onChange={(e) => {
          setQuery(e.target.value);
          if (e.target.value.trim() !== term) setResult(null);
        }}
      />
      {term && !shown && <output>Đang tìm…</output>}
      {shown?.error && <Feedback tone="error">{shown.error}</Feedback>}
      {shown?.items.map((item) => (
        <Button
          key={item.id}
          disabled={disabled || item.inactive || selected.some((x) => x.id === item.id)}
          onClick={() => {
            if (inline) search.current?.focus({ preventScroll: true });
            onSelect(item);
            setQuery("");
          }}
        >
          {item.label}
          {item.inactive ? " (đã ngừng)" : ""}
        </Button>
      ))}
      {shown &&
        !shown.error &&
        shown.items.length === 0 &&
        (onAdd ? (
          <Button
            disabled={disabled}
            onClick={() => {
              if (inline) search.current?.focus({ preventScroll: true });
              onAdd(term);
              setQuery("");
            }}
          >
            Thêm {term}
          </Button>
        ) : (
          <small>Không tìm thấy.</small>
        ))}
    </Stack>
  );
}
