import { useEffect, useRef, useState } from "react";
import {
  announcementStates,
  isAnnouncement,
  isRef,
  type SheetColumn,
  type SheetRef,
  type SheetValue,
  valueText,
} from "../api/workbook/columns";
import { Button, Feedback, Field, IconButton, Select, Stack, TextInput } from "./ui/components";

import { WorkbookCellText, WorkbookTextEditor } from "./ui/components/workbook-cell-text";

export type FindChoices = (field: string, q: string, signal: AbortSignal) => Promise<SheetRef[]>;
const dateLabel = (value: string) => {
  const [year, month, day] = value.slice(0, 10).split("-");
  return day ? `${day}/${month}/${year}${value.length > 10 ? ` ${value.slice(11)}` : ""}` : value;
};
const refKey = (item: SheetRef) => item.id || item.label;
const labelOf = (item: SheetRef) =>
  [
    item.label,
    item.kind === "family" ? "Gia đình" : "",
    item.birthDate ? dateLabel(item.birthDate) : "",
    item.detail ?? "",
  ]
    .filter(Boolean)
    .join(" · ");

function valueLabel(column: SheetColumn, value?: SheetValue) {
  const text =
    typeof value === "string" && (column.kind === "date" || column.kind === "appointment")
      ? dateLabel(value)
      : valueText(value, column);
  return text.trim() ? text : "—";
}

function announcementLabels(value: readonly unknown[]) {
  return value.filter(isAnnouncement).map((item) => ({
    day: item.date ? dateLabel(item.date) : "—",
    state: item.state ? announcementStates[item.state as keyof typeof announcementStates] : "—",
    note: item.note || "—",
  }));
}

export function workbookGridValue(column: SheetColumn, value?: SheetValue) {
  if (column.kind === "announcements" && Array.isArray(value) && value.length) {
    const summary = announcementLabels(value)
      .map(({ day, state, note }) => [day, state, note].filter((text) => text !== "—").join(" · "))
      .filter(Boolean)
      .join(" | ");
    return summary || "—";
  }
  return valueLabel(column, value);
}

export function WorkbookValue({
  column,
  value,
  compact,
}: {
  column: SheetColumn;
  value?: SheetValue;
  compact?: "record";
}) {
  if (column.kind === "announcements" && Array.isArray(value) && value.length) {
    const items = announcementLabels(value);
    return (
      <Stack space="compact">
        {items.map((item, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: these entries are ordered within a sheet cell
          <div key={index} className="workbook-announcement">
            <span>
              <strong>Ngày thông báo</strong>{" "}
              {compact ? <WorkbookCellText value={item.day} /> : item.day}
            </span>
            <span>
              <strong>Tình trạng thông báo</strong>{" "}
              {compact ? <WorkbookCellText value={item.state} /> : item.state}
            </span>
            <span>
              <strong>Ghi chú</strong>{" "}
              {compact ? <WorkbookCellText value={item.note} /> : item.note}
            </span>
          </div>
        ))}
      </Stack>
    );
  }
  const display = valueLabel(column, value);
  return compact ? (
    <WorkbookCellText value={display} />
  ) : (
    <span className="workbook-cell-value">{display}</span>
  );
}

interface FieldProps {
  column: SheetColumn;
  value?: SheetValue;
  onChange: (value: SheetValue) => void;
  find: FindChoices;
  disabled?: boolean;
  invalid?: boolean;
  inline?: boolean;
  candidates?: SheetRef[];
}

function LookupField({ column, value, onChange, find, disabled, candidates, inline }: FieldProps) {
  const multiple = ["people", "members"].includes(column.kind);
  const external = ["person", "people"].includes(column.kind);
  const selected = Array.isArray(value) ? value.filter(isRef) : isRef(value) ? [value] : [];
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<{ query: string; items: SheetRef[]; error?: string } | null>(
    null,
  );
  const term = query.trim();
  const ready = result?.query === term;
  useEffect(() => {
    if (!term) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void find(column.id, term, controller.signal)
        .then((items) => {
          if (!controller.signal.aborted) setResult({ query: term, items });
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted)
            setResult({
              query: term,
              items: [],
              error: error instanceof Error ? error.message : "Không tìm được.",
            });
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [column.id, find, term]);
  function select(item: SheetRef) {
    if (inline) search.current?.focus({ preventScroll: true });
    onChange(multiple ? [...selected.filter((x) => refKey(x) !== refKey(item)), item] : item);
    setQuery("");
    setResult(null);
  }

  return (
    <Stack space="compact">
      {selected.map((item) => (
        <div key={refKey(item)} className="profile-choice">
          <span>{item.label}</span>
          <IconButton
            icon="close"
            label={`Bỏ chọn ${item.label}`}
            disabled={disabled}
            onClick={() => {
              if (inline) search.current?.focus({ preventScroll: true });
              onChange(multiple ? selected.filter((x) => refKey(x) !== refKey(item)) : null);
            }}
          />
        </div>
      ))}
      <TextInput
        ref={search}
        aria-label={`Tìm ${column.label.toLocaleLowerCase("vi")}`}
        value={query}
        placeholder={external ? "Tìm hoặc nhập tên" : "Tìm…"}
        maxLength={200}
        disabled={disabled}
        data-workbook-editor={column.id}
        onChange={(event) => setQuery(event.target.value)}
      />
      {term && !ready && <output>Đang tìm…</output>}
      {ready && result.error && <Feedback tone="error">{result.error}</Feedback>}
      {(term ? (ready ? result.items : []) : (candidates ?? []))
        .filter((item, index, list) => list.findIndex((x) => refKey(x) === refKey(item)) === index)
        .map((item) => (
          <Button key={refKey(item)} disabled={disabled} onClick={() => select(item)}>
            {labelOf(item)}
          </Button>
        ))}
      {external && term && (
        <Button disabled={disabled} onClick={() => select({ id: "", label: term })}>
          Dùng tên “{term}”
        </Button>
      )}
      {!external && ready && !result.error && !result.items.length && (
        <small>Không tìm thấy.</small>
      )}
    </Stack>
  );
}

export function WorkbookField(props: FieldProps) {
  const { column, value, onChange, disabled } = props;
  const addAnnouncement = useRef<HTMLButtonElement>(null);
  const shared = { disabled, "aria-label": column.label, "data-workbook-editor": column.id };
  if (["person", "people", "member", "members", "target", "case", "area"].includes(column.kind))
    return <LookupField {...props} />;
  if (column.kind === "select")
    return (
      <Select
        {...shared}
        value={typeof value === "string" ? value : ""}
        onChange={(e) => onChange(e.target.value || null)}
      >
        {!Object.values(column.options ?? {}).includes("—") && <option value="">—</option>}
        {Object.entries(column.options ?? {}).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </Select>
    );
  if (column.kind === "appointment") {
    const [day, time] = typeof value === "string" ? value.split("T") : [];
    return (
      <Stack space="compact">
        <TextInput
          {...shared}
          type="date"
          value={day ?? ""}
          onChange={(e) =>
            onChange(e.target.value ? `${e.target.value}${time ? `T${time}` : ""}` : null)
          }
        />
        <TextInput
          type="time"
          aria-label="Giờ hẹn"
          disabled={disabled || !day}
          value={time ?? ""}
          onChange={(e) => onChange(e.target.value ? `${day}T${e.target.value}` : (day ?? null))}
        />
      </Stack>
    );
  }
  if (column.kind === "announcements") {
    const items = Array.isArray(value) ? value.filter(isAnnouncement) : [];
    return (
      <Stack space="compact">
        {items.map((item, index) => {
          const change = (partial: Partial<typeof item>) =>
            onChange(items.map((entry, at) => (at === index ? { ...entry, ...partial } : entry)));
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: the editor keeps these entries in display order
            <div key={index} className="workbook-announcement">
              <Field label="Ngày thông báo">
                <TextInput
                  type="date"
                  value={item.date ?? ""}
                  disabled={disabled}
                  onChange={(e) => change({ date: e.target.value || null })}
                />
              </Field>
              <Field label="Tình trạng thông báo">
                <Select
                  value={item.state ?? ""}
                  disabled={disabled}
                  onChange={(e) => change({ state: e.target.value || null })}
                >
                  <option value="">—</option>
                  {Object.entries(announcementStates).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Ghi chú">
                <WorkbookTextEditor
                  maxLength={500}
                  value={item.note ?? ""}
                  disabled={disabled}
                  onChange={(value) => change({ note: value || null })}
                />
              </Field>
              <Button
                disabled={disabled}
                onClick={() => {
                  if (props.inline) addAnnouncement.current?.focus({ preventScroll: true });
                  onChange(items.filter((_, i) => i !== index));
                }}
              >
                Bỏ thông báo
              </Button>
            </div>
          );
        })}
        <Button
          {...shared}
          ref={addAnnouncement}
          aria-label="Thêm thông báo lễ thành hôn"
          disabled={disabled || items.length >= 100}
          onClick={() => onChange([...items, { date: null, state: null, note: null }])}
        >
          Thêm thông báo
        </Button>
      </Stack>
    );
  }
  if (column.kind === "text") {
    const long = ["note", "notes", "detail", "description"].includes(column.id);
    return (
      <WorkbookTextEditor
        {...shared}
        aria-invalid={props.invalid || undefined}
        rows={long && !props.inline ? 2 : 1}
        singleLine={!long}
        value={typeof value === "string" ? value : ""}
        maxLength={
          ["notes", "detail"].includes(column.id)
            ? 1000
            : column.id === "title"
              ? 200
              : long
                ? 2000
                : undefined
        }
        onChange={(value) => onChange(value || null)}
      />
    );
  }
  return (
    <TextInput
      {...shared}
      type={column.kind === "date" ? "date" : "number"}
      min={column.kind === "number" ? 0 : undefined}
      value={typeof value === "string" || typeof value === "number" ? value : ""}
      onChange={(e) =>
        onChange(
          e.target.value
            ? column.kind === "number"
              ? Number(e.target.value)
              : e.target.value
            : null,
        )
      }
    />
  );
}
