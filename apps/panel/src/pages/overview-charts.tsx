import { Block, Row, Rows, IconTile, Button } from "@motivera/ui";
import { BarList, TimeChart } from "@motivera/ui/charts";
import { dateLocale, t } from "@motivera/ui/i18n";
import {
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  Megaphone,
  Users,
  UsersRound,
} from "@motivera/ui/icons";
import { Link } from "react-router";

/** overview_charts: a part is missing when the person may not see what it counts. */
export interface Charts {
  headcount?: { month: string; total: number }[];
  departments?: { name: string; count: number }[];
  requests?: { week: string; approved: number; waiting: number; rejected: number }[];
  leave?: { month: string; days: number }[];
  announcements?: { id: string; title: string; at: string }[];
  upcoming?: { name: string; from: string; to: string }[];
}

const at = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`);
const month = new Intl.DateTimeFormat(dateLocale(), { month: "short" });
const day = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "short" });

export default function OverviewCharts({ charts, slug }: { charts: Charts; slug: string }) {
  const { headcount, departments, requests, leave, announcements, upcoming } = charts;
  return (
    <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-6">
      {headcount && (
        <Block
          title={t("Çalışan sayısı")}
          note={t("Son 12 ay, ay sonu")}
          icon={Users}
          className="lg:col-span-4"
        >
          <TimeChart
            kind="area"
            caption={t("Çalışan sayısı")}
            empty={t("Henüz gösterilecek kayıt yok.")}
            series={[{ key: "total", label: t("Çalışan") }]}
            data={headcount.map((h) => ({ x: month.format(at(h.month)), total: h.total }))}
          />
        </Block>
      )}
      {departments && (
        <Block title={t("Departmanlar")} icon={UsersRound} className="lg:col-span-2">
          <BarList rows={departments} empty={t("Henüz gösterilecek kayıt yok.")} />
        </Block>
      )}
      {requests && (
        <Block
          title={t("Talepler")}
          note={t("Son 8 hafta, açıldığı haftaya göre")}
          icon={ChartColumn}
          className="lg:col-span-3 lg:only:col-span-6"
        >
          <TimeChart
            caption={t("Talepler")}
            empty={t("Bu dönemde talep yok.")}
            series={[
              { key: "approved", label: t("Onaylanan") },
              { key: "waiting", label: t("Bekleyen") },
              { key: "rejected", label: t("Reddedilen") },
            ]}
            data={requests.map(({ week, ...r }) => ({ x: day.format(at(week)), ...r }))}
          />
        </Block>
      )}
      {leave && (
        <Block
          title={t("Kullanılan izin")}
          note={t("Gün, son 12 ay")}
          icon={CalendarCheck}
          className="lg:col-span-3 lg:only:col-span-6"
        >
          <TimeChart
            caption={t("Kullanılan izin")}
            empty={t("Bu dönemde onaylı izin yok.")}
            series={[{ key: "days", label: t("Gün") }]}
            data={leave.map((l) => ({ x: month.format(at(l.month)), days: l.days }))}
          />
        </Block>
      )}
      {upcoming && (
        <Block
          title={t("Yaklaşan izinler")}
          icon={CalendarDays}
          className="lg:col-span-3 lg:only:col-span-6"
        >
          {upcoming.length === 0 ? (
            <p className="p-2.5 text-sm text-foreground-muted">
              {t("Önümüzdeki 14 günde izin yok.")}
            </p>
          ) : (
            <Rows>
              {upcoming.map((u) => (
                <Row
                  key={u.name + u.from}
                  lead={<IconTile icon={CalendarDays} tone="neutral" size="md" />}
                  title={u.name}
                  detail={
                    u.from === u.to
                      ? day.format(at(u.from))
                      : `${day.format(at(u.from))} – ${day.format(at(u.to))}`
                  }
                />
              ))}
            </Rows>
          )}
        </Block>
      )}
      {announcements && (
        <Block
          title={t("Son duyurular")}
          icon={Megaphone}
          className="lg:col-span-3 lg:only:col-span-6"
          action={
            <Button asChild size="sm" variant="secondary">
              <Link to={`/${slug}/duyurular`}>{t("Tümü")}</Link>
            </Button>
          }
        >
          {announcements.length === 0 ? (
            <p className="p-2.5 text-sm text-foreground-muted">{t("Henüz duyuru yok.")}</p>
          ) : (
            <Rows>
              {announcements.map((a) => (
                <Row
                  key={a.id}
                  lead={<IconTile icon={Megaphone} tone="neutral" size="md" />}
                  title={a.title}
                  detail={day.format(at(a.at))}
                />
              ))}
            </Rows>
          )}
        </Block>
      )}
    </div>
  );
}
