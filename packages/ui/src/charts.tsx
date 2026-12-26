/**
 * Dashboard charts on shadcn's chart (recharts). Import from "@motivera/ui/charts" and load lazily.
 * Series colours are --chart-1..5 in their fixed order; each chart carries its numbers as a hidden table.
 */
import { Bar, BarChart, CartesianGrid, XAxis, YAxis, Area, AreaChart } from "recharts";
import {
  type ChartConfig,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
} from "./shadcn/chart";

export interface Series {
  key: string;
  label: string;
}

/** Numbers over time: bars (stacked when there is more than one series) or a single filled line. */
export function TimeChart({
  data,
  series,
  kind = "bar",
  stacked = true,
  caption,
  empty,
}: {
  /** One row per period; `x` is the already formatted axis label. */
  data: ({ x: string } & Record<string, number | string>)[];
  series: Series[];
  kind?: "bar" | "area";
  stacked?: boolean;
  /** Names the chart for screen readers. */
  caption: string;
  empty: string;
}) {
  if (!data.some((row) => series.some((s) => Number(row[s.key]) > 0)))
    return (
      <p className="flex h-56 items-center justify-center p-4 text-center text-sm text-foreground-muted">
        {empty}
      </p>
    );
  const config = Object.fromEntries(
    series.map((s, i) => [s.key, { label: s.label, color: `var(--chart-${i + 1})` }]),
  ) satisfies ChartConfig;
  const axes = (
    <>
      <CartesianGrid vertical={false} />
      <XAxis dataKey="x" tickLine={false} axisLine={false} tickMargin={8} minTickGap={12} />
      <YAxis width={32} allowDecimals={false} tickLine={false} axisLine={false} />
      <ChartTooltip content={<ChartTooltipContent />} />
      {series.length > 1 && <ChartLegend itemSorter={null} content={<ChartLegendContent />} />}
    </>
  );
  return (
    <figure className="min-w-0 p-3 sm:p-4">
      <ChartContainer config={config} className="aspect-auto h-56 w-full">
        {kind === "area" ? (
          <AreaChart accessibilityLayer data={data} margin={{ left: 0, right: 8, top: 8 }}>
            {axes}
            {series.map((s) => (
              <Area
                key={s.key}
                dataKey={s.key}
                type="monotone"
                stroke={`var(--color-${s.key})`}
                strokeWidth={2}
                fill={`var(--color-${s.key})`}
                fillOpacity={0.12}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        ) : (
          <BarChart accessibilityLayer data={data} margin={{ left: 0, right: 8, top: 8 }}>
            {axes}
            {series.map((s, i) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                stackId={stacked ? "all" : undefined}
                fill={`var(--color-${s.key})`}
                // Only the top of a stack is rounded; the 1px surface line keeps segments apart.
                radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
                stroke="var(--background)"
                strokeWidth={stacked && series.length > 1 ? 1 : 0}
                maxBarSize={28}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        )}
      </ChartContainer>
      <table className="sr-only">
        <caption>{caption}</caption>
        <thead>
          <tr>
            <th />
            {series.map((s) => (
              <th key={s.key}>{s.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.x}>
              <th>{row.x}</th>
              {series.map((s) => (
                <td key={s.key}>{row[s.key]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** A few named amounts, largest first as given: plain bars with the number beside each. */
export function BarList({
  rows,
  empty,
}: {
  rows: { name: string; count: number }[];
  empty: string;
}) {
  const top = Math.max(0, ...rows.map((r) => r.count));
  if (!top) return <p className="p-4 text-sm text-foreground-muted">{empty}</p>;
  return (
    <ul className="flex flex-col gap-3.5 p-4 sm:p-5">
      {rows.map((r) => (
        <li key={r.name} className="flex flex-col gap-1.5">
          <span className="flex justify-between gap-3 text-sm">
            <span className="truncate">{r.name}</span>
            <span className="font-medium tabular-nums">{r.count}</span>
          </span>
          <span aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-muted">
            <span
              className="block h-full rounded-full bg-chart-1"
              style={{ width: `${(r.count / top) * 100}%` }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}
