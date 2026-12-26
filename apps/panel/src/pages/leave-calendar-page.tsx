import { dateLocale, t } from "@motivera/ui/i18n";
import { Block, Button, EmptyState, Page } from "@motivera/ui";
import { CalendarDays, ChevronLeft, ChevronRight } from "@motivera/ui/icons";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { AbsenceBlock } from "./absence-block";
import { type CalendarRow, type DayMark, buildRows, monthRange } from "./leave-calendar";

const MARK: Record<DayMark["kind"], string> = {
  approved: "bg-primary",
  part: "bg-primary/50",
  pending: "border border-dashed border-primary bg-primary/10",
};
const monthFmt = new Intl.DateTimeFormat(dateLocale(), { month: "long", year: "numeric" });

/** Who is on leave this month: approved (solid), half day or hours (light) and still waiting (dashed). */
export function LeaveCalendarPage() {
  const panel = usePanel();
  const now = new Date();
  const asked = useSearchParams()[0].get("gun");
  const day = asked && /^\d{4}-\d{2}-\d{2}$/.test(asked) ? new Date(`${asked}T00:00:00`) : null;
  const [cur, setCur] = useState({
    y: (day ?? now).getFullYear(),
    m: (day ?? now).getMonth(),
  });
  const marked = day && day.getFullYear() === cur.y && day.getMonth() === cur.m ? day.getDate() : 0;
  const [rows, setRows] = useState<CalendarRow[]>();
  const [error, setError] = useState(false);

  useEffect(() => {
    const { from, to } = monthRange(cur.y, cur.m);
    let off = false;
    supabase
      .rpc("leave_calendar", { p_tenant_id: panel.tenantId, p_from: from, p_to: to })
      .then(({ data, error: e }) => {
        if (off) return;
        setError(!!e);
        setRows((data as CalendarRow[] | null) ?? []);
      });
    return () => {
      off = true;
    };
  }, [panel.tenantId, cur]);

  const people = useMemo(() => buildRows(rows ?? [], cur.y, cur.m), [rows, cur]);
  const { from, to, last } = monthRange(cur.y, cur.m);
  const step = (n: number) => {
    setRows(undefined);
    const d = new Date(cur.y, cur.m + n, 1);
    setCur({ y: d.getFullYear(), m: d.getMonth() });
  };

  return (
    <Page title={t("İzin takvimi")} description={t("Görebildiğiniz çalışanların izinleri.")}>
      <Block
        title={<span className="capitalize">{monthFmt.format(new Date(cur.y, cur.m, 1))}</span>}
        icon={CalendarDays}
        note={t(
          "Dolu: onaylı izin · açık renk: yarım gün ya da saatlik · kesik çizgili: onay bekliyor",
        )}
        action={
          <>
            {" "}
            <Button
              size="sm"
              variant="secondary"
              aria-label={t("Önceki ay")}
              onClick={() => step(-1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              size="sm"
              variant="secondary"
              aria-label={t("Sonraki ay")}
              onClick={() => step(1)}
            >
              <ChevronRight />
            </Button>
          </>
        }
        bodyClassName="overflow-x-auto [scrollbar-width:thin]"
      >
        {error ? (
          <p className="p-3 text-sm text-danger">{t("İzin takvimi yüklenemedi.")}</p>
        ) : rows === undefined ? (
          <p className="p-3 text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
        ) : people.length === 0 ? (
          <EmptyState title={t("Bu ay izinde kimse yok")} />
        ) : (
          <table className="w-full border-collapse text-[0.75rem]">
            <thead>
              <tr>
                <th className="sticky left-0 bg-background px-3 py-2 text-left font-medium">
                  {t("Çalışan")}
                </th>
                {Array.from({ length: last }, (_, i) => {
                  const wd = new Date(cur.y, cur.m, i + 1).getDay();
                  return (
                    <th
                      key={i}
                      aria-current={marked === i + 1 ? "date" : undefined}
                      className={`w-6 min-w-6 px-0 py-2 text-center ${marked === i + 1 ? "rounded-sm bg-accent-soft font-semibold text-on-accent-soft" : "font-normal"} ${wd === 0 || wd === 6 ? "text-foreground-muted" : ""}`}
                    >
                      {i + 1}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id} className="border-t border-border">
                  <th className="sticky left-0 whitespace-nowrap bg-background px-3 py-1.5 text-left font-medium">
                    {p.name}
                  </th>
                  {p.days.map((d, i) => (
                    <td key={i} className={`p-0.5 ${marked === i + 1 ? "bg-accent-soft" : ""}`}>
                      <div className={`h-5 rounded-sm ${d ? MARK[d.kind] : ""}`} title={d?.title} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Block>
      <AbsenceBlock from={from} to={to} />
    </Page>
  );
}
