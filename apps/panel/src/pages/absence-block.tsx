import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Block,
  Button,
  EmptyState,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { CalendarDays } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

export const ABSENCE_KINDS = {
  no_show: t("Gelmedi"),
  late: t("Geç geldi"),
  left_early: t("Erken çıktı"),
} as const;
type Kind = keyof typeof ABSENCE_KINDS;
const dateFmt = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "long" });
const day = (v: string) => dateFmt.format(new Date(`${v}T00:00:00`));

interface Absence {
  id: string;
  kind: Kind;
  on_date: string;
  ends_on: string;
  /** null when the viewer may see the record but not the card. */
  employees: { first_name: string; last_name: string } | null;
}

/** Absences HR writes down by hand for the month on the calendar. */
export function AbsenceBlock({ from, to }: { from: string; to: string }) {
  const panel = usePanel();
  const canEdit = panel.permissions.has("employees.leave.edit");
  const [rows, setRows] = useState<Absence[]>([]);
  const [people, setPeople] = useState<{ id: string; first_name: string; last_name: string }[]>([]);
  const [form, setForm] = useState({ employee: "", kind: "no_show" as Kind, on: "", ends: "" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("absences")
      .select("id, kind, on_date, ends_on, employees(first_name, last_name)")
      .eq("tenant_id", panel.tenantId)
      .lte("on_date", to)
      .gte("ends_on", from)
      .order("on_date")
      .returns<Absence[]>();
    setRows(data ?? []);
  }, [panel.tenantId, from, to]);
  useEffect(() => {
    void load();
  }, [load, panel.revision]);
  useEffect(() => {
    if (!canEdit) return;
    void supabase
      .from("employees")
      .select("id, first_name, last_name")
      .eq("tenant_id", panel.tenantId)
      .neq("status", "left")
      .order("first_name")
      .returns<typeof people>()
      .then(({ data }) => setPeople(data ?? []));
  }, [panel.tenantId, canEdit]);

  async function add() {
    setBusy(true);
    const { error } = await supabase.from("absences").insert({
      tenant_id: panel.tenantId,
      employee_id: form.employee,
      kind: form.kind,
      on_date: form.on,
      ends_on: form.kind === "no_show" && form.ends ? form.ends : form.on,
    });
    setBusy(false);
    if (error)
      return toast.error(
        error.code === "23505"
          ? t("Bu gün için aynı kayıt var")
          : t("Kaydedilemedi. Tarihleri denetleyin."),
      );
    toast.success(t("Devamsızlık kaydedildi"));
    setForm((f) => ({ ...f, employee: "", on: "", ends: "" }));
    await load();
  }

  async function remove(id: string) {
    const { error } = await supabase.from("absences").delete().eq("id", id);
    if (error) toast.error(t("Silinemedi"));
    await load();
  }

  return (
    <Block title={t("Devamsızlık")} icon={CalendarDays} bodyClassName={blockBodyClass}>
      {canEdit && (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Field label={t("Çalışan")} className="min-w-48 flex-1">
            {(control) => (
              <Select
                value={form.employee}
                onValueChange={(v) => setForm({ ...form, employee: v })}
              >
                <SelectTrigger {...control}>
                  <SelectValue placeholder={t("Seçin")} />
                </SelectTrigger>
                <SelectContent>
                  {people.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.first_name} {p.last_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label={t("Tür")}>
            {(control) => (
              <Select
                value={form.kind}
                onValueChange={(v) => setForm({ ...form, kind: v as Kind })}
              >
                <SelectTrigger {...control} className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(ABSENCE_KINDS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label={t("Tarih")}>
            {(control) => (
              <Input
                {...control}
                type="date"
                value={form.on}
                onChange={(e) => setForm({ ...form, on: e.target.value })}
              />
            )}
          </Field>
          {form.kind === "no_show" && (
            <Field label={t("Bitiş (isteğe bağlı)")}>
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  min={form.on}
                  value={form.ends}
                  onChange={(e) => setForm({ ...form, ends: e.target.value })}
                />
              )}
            </Field>
          )}
          <Button type="submit" disabled={busy || !form.employee || !form.on}>
            {t("Kaydet")}
          </Button>
        </form>
      )}
      {rows.length === 0 ? (
        <EmptyState title={t("Bu ay devamsızlık kaydı yok")} />
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm"
            >
              <span>
                <span className="font-medium">
                  {r.employees
                    ? `${r.employees.first_name} ${r.employees.last_name}`
                    : t("Çalışan")}
                </span>{" "}
                <span className="text-foreground-muted">
                  {ABSENCE_KINDS[r.kind]}, {day(r.on_date)}
                  {r.ends_on !== r.on_date && ` – ${day(r.ends_on)}`}
                </span>
              </span>
              {canEdit && (
                <Button size="sm" variant="secondary" onClick={() => void remove(r.id)}>
                  {t("Sil")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}
