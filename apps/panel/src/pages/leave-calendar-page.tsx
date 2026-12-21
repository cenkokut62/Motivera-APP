import { Button, EmptyState, Page } from "@motivera/ui";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { type CalendarRow, type DayMark, buildRows, monthRange } from "./leave-calendar";

const MARK: Record<DayMark, string> = {
  approved: "bg-primary",
  half: "bg-primary/50",
  pending: "border border-dashed border-primary bg-primary/10",
};
const monthFmt = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric" });

/** Who is on leave this month: approved (solid), half day (light) and still waiting (dashed). */
export function LeaveCalendarPage() {
  const panel = usePanel();
  const now = new Date();
  const [cur, setCur] = useState({ y: now.getFullYear(), m: now.getMonth() });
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
  const { last } = monthRange(cur.y, cur.m);
  const step = (n: number) => {
    setRows(undefined);
    const d = new Date(cur.y, cur.m + n, 1);
    setCur({ y: d.getFullYear(), m: d.getMonth() });
  };

  return (
    <Page title="İzin takvimi" description="Görebildiğiniz çalışanların izinleri.">
      <div className="flex items-center gap-2">
        <Button size="sm" variant="secondary" aria-label="Önceki ay" onClick={() => step(-1)}>
          <ChevronLeft />
        </Button>
        <span className="min-w-36 text-center text-sm font-medium capitalize">
          {monthFmt.format(new Date(cur.y, cur.m, 1))}
        </span>
        <Button size="sm" variant="secondary" aria-label="Sonraki ay" onClick={() => step(1)}>
          <ChevronRight />
        </Button>
      </div>
      {error ? (
        <p className="text-sm text-danger">İzin takvimi yüklenemedi.</p>
      ) : rows === undefined ? (
        <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      ) : people.length === 0 ? (
        <EmptyState title="Bu ay izinde kimse yok" />
      ) : (
        <div className="overflow-x-auto rounded-card border border-border bg-background">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr>
                <th className="sticky left-0 bg-background px-3 py-2 text-left font-medium">
                  Çalışan
                </th>
                {Array.from({ length: last }, (_, i) => {
                  const wd = new Date(cur.y, cur.m, i + 1).getDay();
                  return (
                    <th
                      key={i}
                      className={`w-6 min-w-6 px-0 py-2 text-center font-normal ${wd === 0 || wd === 6 ? "text-foreground-muted" : ""}`}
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
                    <td key={i} className="p-0.5">
                      <div
                        className={`h-5 rounded-sm ${d ? MARK[d] : ""}`}
                        title={
                          d === "pending"
                            ? "Onay bekliyor"
                            : d === "half"
                              ? "Yarım gün"
                              : d
                                ? "İzinli"
                                : undefined
                        }
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[12px] text-foreground-muted">
        Dolu: onaylı izin · açık renk: yarım gün · kesik çizgili: onay bekliyor.
      </p>
    </Page>
  );
}
