import { t } from "@motivera/ui/i18n";
import { Block, EmptyState, blockBodyClass } from "@motivera/ui";
import { CalendarDays } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { absenceDay } from "./absence-block";
import { ABSENCE_COLUMNS, ABSENCE_KINDS, type Absence, absenceDetail } from "./absence-kinds";
import { lasts } from "./leave-calendar";

/** This year's absences on the personnel card. */
export function AbsenceSection({ employeeId }: { employeeId: string }) {
  const panel = usePanel();
  /** undefined: loading; null: could not be read. A failed read must not look like a clean record. */
  const [rows, setRows] = useState<Absence[] | null>();
  const year = new Date().getFullYear();

  useEffect(() => {
    let off = false;
    supabase
      .from("absences")
      .select(ABSENCE_COLUMNS)
      .eq("employee_id", employeeId)
      .gte("ends_on", `${year}-01-01`)
      .lte("on_date", `${year}-12-31`)
      .order("on_date", { ascending: false })
      .returns<Absence[]>()
      .then(({ data, error }) => {
        if (!off) setRows(error ? null : (data ?? []));
      });
    return () => {
      off = true;
    };
  }, [employeeId, year, panel.revision]);

  const of = (kind: Absence["kind"]) => (rows ?? []).filter((r) => r.kind === kind);
  const sum = (list: Absence[], key: "days" | "minutes") =>
    list.reduce((n, r) => n + (r[key] ?? 0), 0);
  const totals = [
    {
      label: ABSENCE_KINDS.no_show,
      count: sum(of("no_show"), "days"),
      note: t("gün"),
    },
    ...(["late", "left_early"] as const).map((kind) => ({
      label: ABSENCE_KINDS[kind],
      count: of(kind).length,
      note: lasts(sum(of(kind), "minutes")),
    })),
  ];

  return (
    <Block
      title={t("Devamsızlık ({year})", { year: String(year) })}
      icon={CalendarDays}
      bodyClassName={blockBodyClass}
    >
      {!rows ? (
        <p className={rows === null ? "text-sm text-danger" : "text-sm text-foreground-muted"}>
          {rows === null ? t("Devamsızlık kayıtları yüklenemedi.") : t("Yükleniyor…")}
        </p>
      ) : rows.length === 0 ? (
        <EmptyState title={t("Bu yıl devamsızlık kaydı yok")} />
      ) : (
        <>
          <dl className="grid grid-cols-3 divide-x divide-border text-sm">
            {totals.map((x) => (
              <div key={x.label} className="px-3 first:pl-0">
                <dt className="text-foreground-muted">{x.label}</dt>
                <dd className="font-heading text-2xl font-semibold tabular-nums">{x.count}</dd>
                <dd className="text-xs text-foreground-muted">{x.note}</dd>
              </div>
            ))}
          </dl>
          <ul className="divide-y divide-border border-t border-border">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-x-3 py-2.5 text-sm">
                <span>
                  {absenceDay(r)} · {ABSENCE_KINDS[r.kind]}
                </span>
                <span className="text-foreground-muted">{absenceDetail(r)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Block>
  );
}
