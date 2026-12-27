import { dateLocale, t } from "@motivera/ui/i18n";
import { Avatar, Badge, Button, ConfirmDialog, EmptyState, toast } from "@motivera/ui";
import { CalendarDays, Trash2 } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { ABSENCE_COLUMNS, ABSENCE_KINDS, type Absence, absenceDetail } from "./absence-kinds";

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "long" });
export const absenceDay = (a: Absence) => {
  const day = (v: string) => dateFmt.format(new Date(`${v}T00:00:00`));
  return a.ends_on === a.on_date ? day(a.on_date) : `${day(a.on_date)} – ${day(a.ends_on)}`;
};

type Row = Absence & { employees: { first_name: string; last_name: string } | null };

/** Absences HR writes down by hand for the month on the calendar. `version` reloads after a new one. */
export function AbsenceBlock({ from, to, version }: { from: string; to: string; version: number }) {
  const panel = usePanel();
  const canEdit = panel.permissions.has("employees.leave.edit");
  /** undefined: loading; null: could not be read. */
  const [rows, setRows] = useState<Row[] | null>();
  const [removing, setRemoving] = useState<Row>();

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("absences")
      .select(`${ABSENCE_COLUMNS}, employees(first_name, last_name)`)
      .eq("tenant_id", panel.tenantId)
      .lte("on_date", to)
      .gte("ends_on", from)
      .order("on_date")
      .returns<Row[]>();
    setRows(error ? null : (data ?? []));
  }, [panel.tenantId, from, to]);
  useEffect(() => {
    void load();
  }, [load, panel.revision, version]);

  async function remove(id: string) {
    const { error } = await supabase.from("absences").delete().eq("id", id);
    if (error) toast.error(t("Silinemedi"));
    setRemoving(undefined);
    await load();
  }

  const name = (r: Row) =>
    r.employees ? `${r.employees.first_name} ${r.employees.last_name}` : t("Çalışan");

  return (
    <section className="flex flex-col gap-2 border-t border-border pt-5">
      <h2 className="flex items-center gap-2 font-heading text-base font-semibold">
        <CalendarDays className="size-4" />
        {t("Devamsızlık")}
      </h2>
      {!rows ? (
        <p className={rows === null ? "text-sm text-danger" : "text-sm text-foreground-muted"}>
          {rows === null ? t("Devamsızlık kayıtları yüklenemedi.") : t("Yükleniyor…")}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState title={t("Bu ay devamsızlık kaydı yok")} />
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center gap-3 py-2.5">
              <Avatar name={name(r)} id={r.employee_id} size={32} />
              <span className="flex min-w-0 flex-1 flex-col">
                {r.employees && panel.permissions.has("employees.view") ? (
                  <Link
                    to={`/${panel.slug}/personel/${r.employee_id}?sekme=izin`}
                    className="truncate text-sm font-medium hover:text-primary"
                  >
                    {name(r)}
                  </Link>
                ) : (
                  <span className="truncate text-sm font-medium">{name(r)}</span>
                )}
                <span className="text-xs text-foreground-muted">
                  {[absenceDay(r), absenceDetail(r)].filter(Boolean).join(" · ")}
                </span>
              </span>
              <Badge tone="warning">{ABSENCE_KINDS[r.kind]}</Badge>
              {canEdit && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("Kaydı sil")}
                  onClick={() => setRemoving(r)}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        icon={<Trash2 />}
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(undefined)}
        title={t("Devamsızlık kaydı silinsin mi?")}
        description={
          removing &&
          `${name(removing)} · ${ABSENCE_KINDS[removing.kind]} · ${absenceDay(removing)}`
        }
        confirmLabel={t("Sil")}
        onConfirm={() => removing && void remove(removing.id)}
      />
    </section>
  );
}
