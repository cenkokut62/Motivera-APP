import { Block } from "@motivera/ui";
import { BarList, TimeChart } from "@motivera/ui/charts";
import { ChartColumn, Headphones, House, Layers } from "@motivera/ui/icons";

/** hq_overview_charts: a part is missing when the person may not open the page behind it. */
export interface HqCharts {
  signups?: { month: string; count: number }[];
  support?: { week: string; opened: number; closed: number }[];
  packages?: { name: string; count: number }[];
}

const at = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`);
const month = new Intl.DateTimeFormat("tr-TR", { month: "short" });
const day = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short" });

export default function OverviewCharts({
  charts,
  status,
}: {
  charts: HqCharts;
  /** From hq_overview, which already counts them. */
  status?: { trial: number; active: number; locked: number };
}) {
  const { signups, support, packages } = charts;
  return (
    <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-6">
      {signups && (
        <Block
          title="Yeni firma kayıtları"
          note="Son 12 ay"
          icon={ChartColumn}
          className="lg:col-span-4 lg:only:col-span-6"
        >
          <TimeChart
            caption="Aylara göre yeni firma kayıtları"
            empty="Bu dönemde yeni kayıt yok."
            series={[{ key: "count", label: "Firma" }]}
            data={signups.map((s) => ({ x: month.format(at(s.month)), count: s.count }))}
          />
        </Block>
      )}
      {status && (
        <Block title="Firma durumu" icon={House} className="lg:col-span-2 lg:only:col-span-6">
          <BarList
            empty="Henüz kayıtlı firma yok."
            rows={[
              { name: "Aktif", count: status.active },
              { name: "Denemede", count: status.trial },
              { name: "Kilitli", count: status.locked },
            ]}
          />
        </Block>
      )}
      {support && (
        <Block
          title="Destek yükü"
          note="Son 8 hafta, açılan ve kapanan kayıt"
          icon={Headphones}
          className="lg:col-span-4 lg:only:col-span-6"
        >
          <TimeChart
            stacked={false}
            caption="Haftalara göre açılan ve kapanan destek kaydı"
            empty="Bu dönemde destek kaydı yok."
            series={[
              { key: "opened", label: "Açılan" },
              { key: "closed", label: "Kapanan" },
            ]}
            data={support.map(({ week, ...s }) => ({ x: day.format(at(week)), ...s }))}
          />
        </Block>
      )}
      {packages && (
        <Block title="Paket dağılımı" icon={Layers} className="lg:col-span-2 lg:only:col-span-6">
          <BarList rows={packages} empty="Henüz abonelik yok." />
        </Block>
      )}
    </div>
  );
}
