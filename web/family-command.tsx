import { useEffect, useRef, useState } from "react";
import {
  emptyFamily,
  type FamilyCommand,
  type FamilyDto,
  type FamilyInput,
  type FamilyPeople,
} from "./families-api";
import { FamilyFields } from "./family-form";
import { FamilyPicker } from "./member-form";
import { participationLabels } from "./members-api";
import type { UnitDto } from "./organization-api";
import { type TenantRealm, tenantRequest } from "./tenant-mutation";
import { Button, Choice, DialogActions, Feedback, Loading, TableFrame } from "./ui/components";

type Person = {
  id: string;
  fullName: string;
  version: number;
  participation: string;
};
export type FamilyAction = "transfer" | "split" | "merge";
export const familyActionLabels = {
  transfer: "Chuyển người",
  split: "Tách gia đình",
  merge: "Gộp gia đình",
};
export function FamilyCommandForm({
  source,
  kind,
  realm,
  base,
  units,
  unitLabel,
  today,
  locked,
  error,
  onPreview,
  onClose,
  onReload,
  onError,
}: {
  source: FamilyDto;
  kind: FamilyAction;
  realm: TenantRealm;
  base: string;
  units: UnitDto[];
  unitLabel: string;
  today: string;
  locked: boolean;
  error: string;
  onPreview: (command: FamilyCommand) => void;
  onClose: () => void;
  onReload: () => void;
  onError: (e: unknown) => void;
}) {
  const [people, setPeople] = useState<Person[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [loading, setLoading] = useState(false),
    [chosen, setChosen] = useState<string[]>([]),
    [target, setTarget] = useState<FamilyDto | null>(null),
    [picker, setPicker] = useState<Parameters<typeof FamilyPicker>[0]["value"]>(null),
    [meta, setMeta] = useState<FamilyInput>(emptyFamily);
  const guard = useRef(false),
    generation = useRef(0);
  async function load(next?: string) {
    if (guard.current) return;
    guard.current = true;
    setLoading(true);
    try {
      const r = await tenantRequest<FamilyPeople>(
        realm,
        `${base}/families/${source.id}/members?${new URLSearchParams({ limit: "100", ...(next ? { cursor: next } : {}) })}`,
      );
      setPeople((old) => {
        const rows = next
          ? [...old, ...r.data.items.filter((m) => !old.some((o) => o.id === m.id))]
          : r.data.items;
        return rows;
      });
      setCursor(r.data.nextCursor);
    } catch (e) {
      onError(e);
    } finally {
      guard.current = false;
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [source.id, source.version]);
  async function choose(f: typeof picker) {
    setPicker(f);
    setTarget(null);
    const request = ++generation.current;
    if (!f) return;
    setLoading(true);
    try {
      const r = await tenantRequest<FamilyDto>(realm, `${base}/families/${f.id}`);
      if (request === generation.current) setTarget(r.data);
    } catch (e) {
      onError(e);
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }
  function preview() {
    const moving = kind === "merge" ? people : people.filter((m) => chosen.includes(m.id));
    const moves = moving.map(({ id, version }) => ({ id, version }));
    if (kind === "split")
      onPreview({
        kind,
        newFamily: Object.fromEntries(
          Object.entries(meta).map(([k, v]) => [k, typeof v === "string" ? v.trim() || null : v]),
        ) as FamilyInput,
        moves,
      });
    else if (target)
      onPreview({
        kind,
        targetFamilyId: target.id,
        targetVersion: target.version,
        moves,
      });
  }
  const tooLarge = kind === "merge" && source.count > 100;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        preview();
      }}
    >
      <p>
        Gia đình nguồn <strong>{source.name ?? "Chưa đặt tên"}</strong> · {source.count} hồ sơ
      </p>
      {tooLarge && (
        <Feedback tone="error">
          Gia đình có hơn 100 hồ sơ. Kiểm tra danh sách thành viên trước khi tiếp tục.
        </Feedback>
      )}
      {kind === "split" ? (
        <FamilyFields
          value={meta}
          onChange={setMeta}
          units={units}
          unitLabel={unitLabel}
          today={today}
          locked={locked}
        />
      ) : (
        <FamilyPicker
          realm={realm}
          base={base}
          locked={locked}
          value={picker}
          onChange={(f) => void choose(f)}
        />
      )}
      {target && (
        <p>
          Gia đình đích {target.name ?? "Chưa đặt tên"} · {target.areaName ?? "Chưa phân khu vực"} ·{" "}
          {target.count} hồ sơ
        </p>
      )}
      {!tooLarge && people.length > 0 && (
        <TableFrame label="Chọn thành viên">
          <table className="family-command-table">
            <thead>
              <tr>
                <th>Chuyển</th>
                <th>Thành viên</th>
              </tr>
            </thead>
            <tbody>
              {people.map((m) => (
                <tr key={m.id}>
                  <td>
                    {kind === "merge" ? (
                      "Tất cả"
                    ) : (
                      <Choice
                        label={`Chuyển ${m.fullName}`}
                        checked={chosen.includes(m.id)}
                        disabled={locked || (chosen.length >= 100 && !chosen.includes(m.id))}
                        onChange={(e) =>
                          setChosen((old) =>
                            e.target.checked ? [...old, m.id] : old.filter((id) => id !== m.id),
                          )
                        }
                      />
                    )}
                  </td>
                  <td>
                    {m.fullName}
                    <div className="small muted">
                      {participationLabels[m.participation as keyof typeof participationLabels]}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      )}
      {loading && <Loading />}
      {cursor && kind !== "merge" && (
        <Button disabled={locked || loading} onClick={() => void load(cursor)}>
          Tải thêm thành viên
        </Button>
      )}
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
        <Button
          variant="primary"
          type="submit"
          disabled={
            locked ||
            loading ||
            tooLarge ||
            ((kind === "transfer" || kind === "merge") && !target) ||
            ((kind === "transfer" || kind === "split") && !chosen.length)
          }
        >
          Xem trước
        </Button>
      </DialogActions>
    </form>
  );
}
