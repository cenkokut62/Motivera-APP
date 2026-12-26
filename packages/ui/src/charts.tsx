/**
 * Dashboard charts on shadcn's chart (recharts). Import from "@motivera/ui/charts" and load lazily.
 * Series colours are --chart-1..5 in their fixed order; each chart carries its numbers as a hidden table.
 */
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  XAxis,
  YAxis,
} from "recharts";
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
  flush = false,
  onSelect,
}: {
  /** No padding of its own: the section around it already has the space. */
  flush?: boolean;
  /** A click on a bar or on a point of a line. Give the same destination as a link too (keyboard). */
  onSelect?: () => void;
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
    <figure className={flush ? "min-w-0" : "min-w-0 p-3 sm:p-4"}>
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
                activeDot={onSelect && { r: 6, cursor: "pointer", onClick: onSelect }}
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
                cursor={onSelect && "pointer"}
                onClick={onSelect}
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

export const CHART_COLORS = [1, 2, 3, 4, 5].map((n) => `var(--chart-${n})`);

/** A small trend beside a number: decoration only, the number carries the meaning. */
export function Sparkline({ values }: { values: number[] }) {
  return (
    <ChartContainer
      config={{ v: { color: "var(--chart-5)" } }}
      className="aspect-auto h-10 w-full"
      aria-hidden
    >
      <AreaChart
        data={values.map((v) => ({ v }))}
        margin={{ top: 4, bottom: 0, left: 0, right: 0 }}
      >
        <YAxis hide domain={["dataMin", "dataMax"]} />
        <Area
          dataKey="v"
          type="monotone"
          stroke="var(--color-v)"
          strokeWidth={2}
          fill="var(--color-v)"
          fillOpacity={0.1}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

/** Parts of a whole, at most five. Decoration for the list beside it, which has the same links. */
export function Donut({
  parts,
  active,
  onActive,
  onSelect,
}: {
  parts: { name: string; count: number }[];
  active?: number;
  onActive: (index?: number) => void;
  onSelect: (index: number) => void;
}) {
  return (
    <ChartContainer config={{ count: {} }} className="size-44" aria-hidden>
      <PieChart accessibilityLayer={false}>
        <Pie
          data={parts}
          dataKey="count"
          nameKey="name"
          innerRadius={62}
          outerRadius={84}
          paddingAngle={2}
          cornerRadius={4}
          isAnimationActive={false}
          rootTabIndex={-1}
          cursor="pointer"
          onClick={(_, i) => onSelect(i)}
          onMouseEnter={(_, i) => onActive(i)}
          onMouseLeave={() => onActive(undefined)}
        >
          {parts.map((p, i) => (
            <Cell
              key={p.name}
              fill={CHART_COLORS[i]}
              opacity={active === undefined || active === i ? 1 : 0.3}
            />
          ))}
        </Pie>
      </PieChart>
    </ChartContainer>
  );
}

/** How much of something is done, 0 to 100; the caller writes the number inside. */
export function Ring({ value, color }: { value: number; color: string }) {
  return (
    <ChartContainer config={{ value: {} }} className="size-24" aria-hidden>
      <RadialBarChart
        accessibilityLayer={false}
        data={[{ value }]}
        innerRadius={36}
        outerRadius={46}
        startAngle={90}
        endAngle={-270}
      >
        <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
        <RadialBar
          dataKey="value"
          background
          cornerRadius={8}
          fill={color}
          isAnimationActive={false}
        />
      </RadialBarChart>
    </ChartContainer>
  );
}

/** One bar per day; the caller puts a link for each day underneath, in the same order. */
export function DayBars({
  days,
  label,
  onSelect,
}: {
  days: { x: string; count: number }[];
  label: string;
  onSelect: (index: number) => void;
}) {
  return (
    <ChartContainer
      config={{ count: { label, color: "var(--chart-1)" } }}
      className="aspect-auto h-44 w-full"
      aria-hidden
    >
      <BarChart accessibilityLayer={false} data={days} margin={{ top: 8, left: 0, right: 0 }}>
        <XAxis dataKey="x" hide />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar
          dataKey="count"
          fill="var(--color-count)"
          radius={6}
          maxBarSize={34}
          background={{ fill: "var(--surface-muted)", radius: 6 }}
          cursor="pointer"
          onClick={(_, i) => onSelect(i)}
          isAnimationActive={false}
        />
      </BarChart>
    </ChartContainer>
  );
}
