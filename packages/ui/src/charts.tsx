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
import { cn } from "./lib";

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
  if (!data.some((row) => series.some((s) => Boolean(Number(row[s.key])))))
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
  className,
}: {
  rows: { name: string; count: number }[];
  empty: string;
  /** Lays the bars out differently, for example in columns. */
  className?: string;
}) {
  const top = Math.max(0, ...rows.map((r) => r.count));
  if (!top) return <p className="p-4 text-sm text-foreground-muted">{empty}</p>;
  return (
    <ul className={cn("flex flex-col gap-3.5 p-4 sm:p-5", className)}>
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

/** A small trend beside a number: it draws itself in, and a point tells its month on hover. */
export function Sparkline({ points }: { points: { label: string; value: number }[] }) {
  return (
    <ChartContainer
      config={{ value: { color: "var(--chart-5)" } }}
      className="aspect-auto h-10 w-full"
      aria-hidden
    >
      <AreaChart
        accessibilityLayer={false}
        data={points}
        margin={{ top: 4, bottom: 2, left: 3, right: 3 }}
      >
        <XAxis hide dataKey="label" />
        <YAxis hide domain={["dataMin", "dataMax"]} />
        <ChartTooltip
          allowEscapeViewBox={{ x: false, y: true }}
          wrapperStyle={{ zIndex: 10 }}
          // The figure's name is right above the line: the month and the number are enough.
          content={<ChartTooltipContent formatter={(value) => String(value)} />}
        />
        <Area
          dataKey="value"
          type="monotone"
          stroke="var(--color-value)"
          strokeWidth={2}
          fill="var(--color-value)"
          fillOpacity={0.1}
          activeDot={{ r: 3 }}
          isAnimationActive="auto"
          animationDuration={900}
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

/** Two nested rings: who opened it, and inside it who confirmed. */
export function ReadRings({
  read,
  acked,
  total,
  label,
}: {
  read: number;
  /** undefined when no confirmation was asked for. */
  acked?: number;
  total: number;
  /** Word under the percentage. */
  label: string;
}) {
  const share = (n: number) => (total ? (n / total) * 100 : 0);
  const data = [
    ...(acked === undefined ? [] : [{ value: share(acked), fill: "var(--color-success)" }]),
    { value: share(read), fill: "var(--color-primary)" },
  ];
  return (
    <div className="relative size-44 shrink-0">
      <ChartContainer config={{}} className="aspect-square size-44">
        <RadialBarChart
          data={data}
          innerRadius={acked === undefined ? 68 : 54}
          outerRadius={86}
          startAngle={90}
          endAngle={-270}
          barSize={12}
        >
          <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
          <RadialBar dataKey="value" background cornerRadius={8} />
        </RadialBarChart>
      </ChartContainer>
      <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
        <span className="font-heading text-3xl font-semibold tabular-nums">
          %{Math.round(share(read))}
        </span>
        <span className="text-xs text-foreground-muted">{label}</span>
      </div>
    </div>
  );
}

/** A count piling up over time (reads after publishing). */
export function ReadTimeline({
  data,
  label,
}: {
  data: { x: string; read: number }[];
  label: string;
}) {
  return (
    <>
      <ChartContainer config={{ read: { label } }} className="aspect-auto h-44 w-full">
        <AreaChart data={data} margin={{ left: -20, right: 8, top: 8 }}>
          <defs>
            <linearGradient id="reads" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 4" />
          <XAxis dataKey="x" tickLine={false} axisLine={false} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} width={48} allowDecimals={false} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Area
            dataKey="read"
            type="monotone"
            stroke="var(--color-primary)"
            strokeWidth={2.5}
            fill="url(#reads)"
            activeDot={{ r: 5 }}
          />
        </AreaChart>
      </ChartContainer>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.x}>
              <th scope="row">{d.x}</th>
              <td>{d.read}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
