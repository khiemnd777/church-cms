import { useEffect, useState } from "react";
import {
  baptismLabels,
  type FamilyPage,
  genderLabels,
  type MemberDto,
  membershipLabels,
} from "./members-api";
import type { UnitDto } from "./organization-api";
import { type TenantRealm, tenantRequest } from "./tenant-mutation";
import {
  Button,
  Choice,
  DialogActions,
  Feedback,
  Field,
  Select,
  Stack,
  TextInput,
} from "./ui/components";

export function MemberForm({
  original,
  units,
  realm,
  base,
  locked,
  error,
  fields,
  onSubmit,
  onClose,
  onReload,
}: {
  original: MemberDto | null;
  units: UnitDto[];
  realm: TenantRealm;
  base: string;
  locked: boolean;
  error: string;
  fields: Record<string, string>;
  onSubmit: (body: object) => void;
  onClose: () => void;
  onReload: () => void;
}) {
  const [name, setName] = useState(original?.fullName ?? "");
  const [gender, setGender] = useState(original?.gender ?? "unknown");
  const [birth, setBirth] = useState(original?.birthDate ?? "");
  const [phone, setPhone] = useState(original?.phone ?? "");
  const [type, setType] = useState(original?.type ?? "believer");
  const [membership, setMembership] = useState(original?.membership ?? "");
  const [family, setFamily] = useState<FamilyPage["items"][number] | null>(
    original?.family.id
      ? {
          id: original.family.id,
          name: original.family.name,
          people: [],
          areaId: original.family.areaId,
          areaName: original.family.areaName,
        }
      : null,
  );
  const [familyName, setFamilyName] = useState("");
  const [area, setArea] = useState("");
  const [ids, setIds] = useState(original?.assignment.unitIds ?? []);
  const [baptism, setBaptism] = useState(original?.baptism.status ?? "unknown");
  const [baptismDate, setBaptismDate] = useState(original?.baptism.date ?? "");
  const [place, setPlace] = useState(original?.baptism.place ?? "");
  const [firstVisit, setFirstVisit] = useState(original?.visitor?.firstVisit ?? "");
  const [believed, setBelieved] = useState(original?.visitor?.believedOn ?? "");
  const [referrer, setReferrer] = useState(original?.visitor?.referrer ?? "");
  const [caregiver, setCaregiver] = useState(original?.visitor?.caregiverId ?? "");
  const choices = [
    ...new Map([...units, ...(original?.units ?? [])].map((u) => [u.id, u])).values(),
  ];
  const typeFields =
    type === "believer"
      ? {
          membership: membership || null,
          baptism: { status: baptism, date: baptismDate || null, place: place.trim() || null },
        }
      : {};
  return (
    <form
      className="member-form"
      aria-busy={locked}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({
          ...(!original ? { type } : {}),
          fullName: name,
          gender,
          birthDate: birth || null,
          phone: phone.trim() || null,
          ...typeFields,
          visitor: {
            firstVisit: firstVisit || null,
            ...(type === "believer" ? { believedOn: believed || null } : {}),
            referrer: referrer.trim() || null,
            caregiverId: caregiver || null,
          },
          family: family
            ? { kind: "existing", id: family.id }
            : familyName.trim()
              ? { kind: "new", name: familyName.trim(), areaId: area || null }
              : null,
          assignment: { unitIds: ids },
        });
      }}
    >
      <div className="form">
        <Field label="Họ và tên" error={fields.fullName}>
          <TextInput
            required
            maxLength={200}
            value={name}
            disabled={locked}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {!original && (
          <Field label="Loại hồ sơ">
            <Select
              value={type}
              disabled={locked}
              onChange={(e) => setType(e.target.value === "visitor" ? "visitor" : "believer")}
            >
              <option value="believer">Thuộc viên</option>
              <option value="visitor">Thân hữu</option>
            </Select>
          </Field>
        )}
        <Field label="Giới tính">
          <Select
            value={gender}
            disabled={locked}
            onChange={(e) => setGender(e.target.value as typeof gender)}
          >
            {Object.entries(genderLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Ngày sinh" error={fields.birthDate} optional>
          <TextInput
            type="date"
            value={birth}
            disabled={locked}
            onChange={(e) => setBirth(e.target.value)}
          />
        </Field>
        <Field label="Điện thoại" error={fields.phone} optional>
          <TextInput
            type="tel"
            maxLength={40}
            value={phone}
            disabled={locked}
            onChange={(e) => setPhone(e.target.value)}
          />
        </Field>
        {type === "believer" && (
          <>
            <Field label="Tình trạng tín hữu" error={fields.membership} optional>
              <Select
                value={membership}
                disabled={locked}
                onChange={(e) => setMembership(e.target.value as typeof membership)}
              >
                <option value="">—</option>
                {Object.entries(membershipLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Tình trạng Báp-têm" optional>
              <Select
                value={baptism}
                disabled={locked}
                onChange={(e) => setBaptism(e.target.value as typeof baptism)}
              >
                {Object.entries(baptismLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Ngày Báp-têm" optional>
              <TextInput
                type="date"
                value={baptismDate}
                disabled={locked}
                onChange={(e) => setBaptismDate(e.target.value)}
              />
            </Field>
            <Field label="Nơi Báp-têm" optional>
              <TextInput
                maxLength={200}
                value={place}
                disabled={locked}
                onChange={(e) => setPlace(e.target.value)}
              />
            </Field>
            <Field label="Ngày tin Chúa" optional>
              <TextInput
                type="date"
                value={believed}
                disabled={locked}
                onChange={(e) => setBelieved(e.target.value)}
              />
            </Field>
          </>
        )}
        <Field label="Ngày đầu đến Hội Thánh" optional>
          <TextInput
            type="date"
            value={firstVisit}
            disabled={locked}
            onChange={(e) => setFirstVisit(e.target.value)}
          />
        </Field>
        <Field label="Người giới thiệu" optional>
          <TextInput
            maxLength={200}
            value={referrer}
            disabled={locked}
            onChange={(e) => setReferrer(e.target.value)}
          />
        </Field>
      </div>
      <CaregiverPicker
        realm={realm}
        base={base}
        locked={locked}
        value={caregiver}
        label={original?.caregiverName ?? null}
        onChange={setCaregiver}
      />
      <FamilyPicker realm={realm} base={base} locked={locked} value={family} onChange={setFamily} />
      {!family && (
        <div className="form">
          <Field label="Tên gia đình mới" optional>
            <TextInput
              maxLength={200}
              value={familyName}
              disabled={locked}
              onChange={(e) => setFamilyName(e.target.value)}
            />
          </Field>
          {familyName.trim() && (
            <Field label="Khu vực" optional>
              <Select value={area} disabled={locked} onChange={(e) => setArea(e.target.value)}>
                <option value="">Chưa phân khu vực</option>
                {units
                  .filter((u) => u.kind === "area" && u.status === "active")
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
              </Select>
            </Field>
          )}
        </div>
      )}
      <div className="form">
        {(["age_ministry", "service_ministry"] as const).map((kind) => (
          <fieldset key={kind} disabled={locked}>
            <legend>{kind === "age_ministry" ? "Ban sinh hoạt" : "Ban phục vụ"}</legend>
            <Stack space="compact">
              {choices
                .filter((u) => u.kind === kind && (u.status === "active" || ids.includes(u.id)))
                .map((u) => (
                  <Choice
                    key={u.id}
                    label={u.name}
                    checked={ids.includes(u.id)}
                    onChange={(e) =>
                      setIds((old) =>
                        e.target.checked ? [...old, u.id] : old.filter((id) => id !== u.id),
                      )
                    }
                  />
                ))}
            </Stack>
          </fieldset>
        ))}
      </div>
      {error && <Feedback tone="error">{error}</Feedback>}
      <DialogActions>
        <Button disabled={locked} onClick={onClose}>
          Hủy
        </Button>
        {error && (
          <Button disabled={locked} onClick={onReload}>
            Tải bản mới
          </Button>
        )}
        <Button variant="primary" type="submit" disabled={locked}>
          Lưu hồ sơ
        </Button>
      </DialogActions>
    </form>
  );
}
export function FamilyPicker({
  realm,
  base,
  locked,
  value,
  onChange,
}: {
  realm: TenantRealm;
  base: string;
  locked: boolean;
  value: FamilyPage["items"][number] | null;
  onChange: (f: FamilyPage["items"][number] | null) => void;
}) {
  const [query, setQuery] = useState(""),
    [page, setPage] = useState<FamilyPage | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function load(cursor?: string) {
    setBusy(true);
    setError("");
    try {
      const r = await tenantRequest<FamilyPage>(
        realm,
        `${base}/families?${new URLSearchParams({ q: query, ...(cursor ? { cursor } : {}) })}`,
      );
      setPage((old) => ({
        ...r.data,
        items: cursor ? [...(old?.items ?? []), ...r.data.items] : r.data.items,
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được gia đình.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <div className="member-form-group">
      <div className="member-picker">
        <Field label="Tìm gia đình">
          <TextInput
            maxLength={100}
            value={query}
            disabled={locked || busy}
            onChange={(e) => setQuery(e.target.value)}
          />
        </Field>
        <Button disabled={locked || busy} onClick={() => void load()}>
          Tìm
        </Button>
      </div>
      <Field label="Gia đình có sẵn" optional>
        <Select
          value={value?.id ?? ""}
          disabled={locked || busy}
          onChange={(e) => onChange(page?.items.find((f) => f.id === e.target.value) ?? null)}
        >
          <option value="">Chưa chọn gia đình</option>
          {page?.items.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name ?? (f.people.join(", ") || "Gia đình chưa đặt tên")} ·{" "}
              {f.areaName ?? "Chưa phân khu vực"}
            </option>
          ))}
        </Select>
      </Field>
      {page?.nextCursor && (
        <Button disabled={locked || busy} onClick={() => void load(page.nextCursor as string)}>
          Xem thêm gia đình
        </Button>
      )}
      {error && <Feedback tone="error">{error}</Feedback>}
    </div>
  );
}
function CaregiverPicker({
  realm,
  base,
  locked,
  value,
  label,
  onChange,
}: {
  realm: TenantRealm;
  base: string;
  locked: boolean;
  value: string;
  label: string | null;
  onChange: (id: string) => void;
}) {
  const [query, setQuery] = useState(""),
    [items, setItems] = useState<{ id: string; fullName: string; code: string }[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true);
    setError("");
    try {
      const r = await tenantRequest<{ items: typeof items }>(
        realm,
        `${base}/members?${new URLSearchParams({ q: query, limit: "25" })}`,
      );
      setItems(r.data.items);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được hồ sơ.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="member-form-group">
      <div className="member-picker">
        <Field label="Tìm người chăm sóc">
          <TextInput
            maxLength={100}
            value={query}
            disabled={locked || busy}
            onChange={(e) => setQuery(e.target.value)}
          />
        </Field>
        <Button disabled={locked || busy} onClick={() => void load()}>
          Tra cứu người
        </Button>
      </div>
      <Field label="Người chăm sóc" optional>
        <Select value={value} disabled={locked || busy} onChange={(e) => onChange(e.target.value)}>
          <option value="">Chưa giao</option>
          {value && !items.some((m) => m.id === value) && (
            <option value={value}>{label ?? "Người đã chọn"}</option>
          )}
          {items.map((m) => (
            <option key={m.id} value={m.id}>
              {m.fullName}
            </option>
          ))}
        </Select>
      </Field>
      {error && <Feedback tone="error">{error}</Feedback>}
    </div>
  );
}
