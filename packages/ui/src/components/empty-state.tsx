import type { ReactNode } from "react";
import { cn } from "../lib";

export type IllustrationName =
  | "people"
  | "search"
  | "roles"
  | "inbox"
  | "clear"
  | "firms"
  | "day"
  | "flow"
  | "form"
  | "publish"
  | "assets"
  | "import";

// Slow float for one layer of each scene: it shows the area is alive, nothing more (MASTER §5).
// Foreground layers lift off the backdrop with the brand-tinted shadow.
const lift = "drop-shadow-[0_6px_10px_rgb(0_0_0/0.1)]";
const float = `${lift} motion-safe:animate-[mv-float_6s_ease-in-out_infinite]`;
const floatLate = `${lift} motion-safe:animate-[mv-float_6s_ease-in-out_-3s_infinite]`;

function Backdrop() {
  return (
    <>
      <ellipse cx="120" cy="128" rx="78" ry="8" className="fill-primary/10" />
      <circle cx="120" cy="72" r="58" className="fill-accent-soft" />
      <circle cx="44" cy="34" r="3" className="fill-primary/30" />
      <circle cx="198" cy="46" r="4" className="fill-tint/50" />
      <circle cx="190" cy="108" r="2.5" className="fill-primary/25" />
    </>
  );
}

function Card({ x, y, w = 96, accent }: { x: number; y: number; w?: number; accent?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect
        width={w}
        height="34"
        rx="9"
        className="fill-background stroke-border/80"
        strokeWidth="1"
      />
      <circle cx="17" cy="17" r="9" className={accent ? "fill-primary" : "fill-tint/60"} />
      <rect x="32" y="11" width={w * 0.42} height="5" rx="2.5" className="fill-foreground/70" />
      <rect x="32" y="20" width={w * 0.56} height="4" rx="2" className="fill-border-strong/35" />
    </g>
  );
}

const scenes: Record<IllustrationName, ReactNode> = {
  // The firm's things: a laptop and a phone, each with its label.
  assets: (
    <>
      <Backdrop />
      <g className={float}>
        <rect
          x="62"
          y="36"
          width="94"
          height="62"
          rx="9"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <rect x="69" y="43" width="80" height="48" rx="4" className="fill-tint/60" />
        <rect x="77" y="52" width="34" height="5" rx="2.5" className="fill-foreground/70" />
        <rect x="77" y="62" width="50" height="4" rx="2" className="fill-background" />
        <rect x="77" y="71" width="42" height="4" rx="2" className="fill-background" />
        <path
          d="M52 100h114l-5 10a5 5 0 0 1-4.5 3H61.5a5 5 0 0 1-4.5-3z"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <rect x="98" y="100" width="22" height="4" rx="2" className="fill-border-strong/35" />
      </g>
      <g className={floatLate}>
        <rect
          x="160"
          y="58"
          width="34"
          height="60"
          rx="8"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <rect x="165" y="65" width="24" height="42" rx="3" className="fill-accent-soft" />
        <rect x="172" y="111" width="10" height="2.5" rx="1.25" className="fill-border-strong/40" />
        <path
          d="M154 22h30a6 6 0 0 1 4.5 2l10 11.5a5 5 0 0 1 0 7l-10 11.5a6 6 0 0 1-4.5 2h-30a6 6 0 0 1-6-6V28a6 6 0 0 1 6-6z"
          className="fill-primary"
        />
        <circle cx="189" cy="39" r="3.5" className="fill-background" />
        <rect x="156" y="32" width="22" height="4.5" rx="2.25" className="fill-on-primary" />
        <rect x="156" y="41" width="15" height="4" rx="2" className="fill-on-primary/60" />
      </g>
    </>
  ),
  // A list on its way into the box: rows of a sheet become things.
  import: (
    <>
      <Backdrop />
      <g className={float}>
        <rect
          x="76"
          y="10"
          width="88"
          height="74"
          rx="10"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <path d="M76 20a10 10 0 0 1 10-10h68a10 10 0 0 1 10 10v7H76z" className="fill-tint" />
        {[36, 49, 62].map((y) => (
          <g key={y}>
            <rect
              x="85"
              y={y}
              width="16"
              height="6"
              rx="3"
              className={y === 49 ? "fill-primary" : "fill-foreground/70"}
            />
            <rect x="107" y={y} width="30" height="6" rx="3" className="fill-border-strong/35" />
            <rect x="143" y={y} width="13" height="6" rx="3" className="fill-border-strong/20" />
          </g>
        ))}
      </g>
      <g className={lift}>
        <path d="M70 84h100v32a10 10 0 0 1-10 10H80a10 10 0 0 1-10-10z" className="fill-primary" />
        <path d="M70 84l-13-13h36l13 13z" className="fill-tint" />
        <path d="M170 84l13-13h-36l-13 13z" className="fill-tint" />
        <rect x="102" y="98" width="36" height="14" rx="7" className="fill-on-primary/90" />
      </g>
    </>
  ),
  // A request on its way: one step leads to two ends.
  flow: (
    <>
      <Backdrop />
      <path
        d="M98 72h20c10 0 10-26 22-26h6M118 72c10 0 10 26 22 26h6"
        className="stroke-border-strong/50"
        strokeWidth="2"
        strokeDasharray="4 4"
        strokeLinecap="round"
        fill="none"
      />
      <g className={float}>
        <rect
          x="36"
          y="52"
          width="62"
          height="40"
          rx="11"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <circle cx="54" cy="72" r="9" className="fill-tint" />
        <rect x="69" y="65" width="20" height="5" rx="2.5" className="fill-foreground/70" />
        <rect x="69" y="74" width="14" height="4" rx="2" className="fill-border-strong/35" />
      </g>
      <g className={floatLate}>
        <rect
          x="146"
          y="28"
          width="58"
          height="36"
          rx="11"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <circle cx="163" cy="46" r="9" className="fill-primary" />
        <path
          d="M159 46l3 3 5.5-6"
          className="stroke-on-primary"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <rect x="178" y="43.5" width="16" height="5" rx="2.5" className="fill-foreground/70" />
        <rect
          x="146"
          y="80"
          width="58"
          height="36"
          rx="11"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <circle cx="163" cy="98" r="9" className="fill-border-strong/35" />
        <rect x="178" y="95.5" width="16" height="5" rx="2.5" className="fill-border-strong/40" />
      </g>
    </>
  ),
  // A form being put together: one field is dropped into place.
  form: (
    <>
      <Backdrop />
      <g className={float}>
        <rect
          x="70"
          y="18"
          width="92"
          height="100"
          rx="13"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <rect x="83" y="31" width="38" height="6" rx="3" className="fill-foreground/70" />
        <rect x="83" y="46" width="66" height="14" rx="5" className="fill-border-strong/20" />
        <rect
          x="83"
          y="67"
          width="66"
          height="14"
          rx="5"
          className="fill-none stroke-border-strong/50"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />
        <rect x="83" y="94" width="30" height="12" rx="6" className="fill-primary" />
      </g>
      <g className={floatLate}>
        <rect x="120" y="70" width="72" height="22" rx="8" className="fill-tint" />
        <circle cx="133" cy="81" r="5" className="fill-primary" />
        <rect x="144" y="78.5" width="36" height="5" rx="2.5" className="fill-foreground/60" />
      </g>
    </>
  ),
  // A text going out: the page on the left reaches the people on the right.
  publish: (
    <>
      <Backdrop />
      <g className={float}>
        <rect
          x="58"
          y="20"
          width="76"
          height="96"
          rx="12"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <rect x="71" y="34" width="34" height="6" rx="3" className="fill-foreground/70" />
        <rect x="71" y="50" width="50" height="4" rx="2" className="fill-border-strong/35" />
        <rect x="71" y="60" width="44" height="4" rx="2" className="fill-border-strong/35" />
        <rect x="71" y="70" width="50" height="4" rx="2" className="fill-border-strong/35" />
        <rect x="71" y="90" width="28" height="12" rx="6" className="fill-tint" />
      </g>
      <path
        d="M140 68h14"
        className="stroke-border-strong/50"
        strokeWidth="2"
        strokeDasharray="4 4"
        strokeLinecap="round"
      />
      <g className={floatLate}>
        {[34, 68, 102].map((y) => (
          <g key={y}>
            <circle
              cx="172"
              cy={y}
              r="13"
              className={y === 68 ? "fill-primary" : "fill-background stroke-border/80"}
            />
            <circle
              cx="172"
              cy={y - 3}
              r="4"
              className={y === 68 ? "fill-on-primary" : "fill-foreground/70"}
            />
            <path
              d={`M165 ${y + 8}a7 6 0 0 1 14 0z`}
              className={y === 68 ? "fill-on-primary" : "fill-foreground/70"}
            />
          </g>
        ))}
      </g>
    </>
  ),
  // Everything done: a ticked list.
  clear: (
    <>
      <Backdrop />
      <g className={float}>
        <rect
          x="78"
          y="24"
          width="84"
          height="92"
          rx="12"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <rect x="104" y="18" width="32" height="12" rx="6" className="fill-tint" />
        {[44, 66, 88].map((y) => (
          <g key={y}>
            <circle cx="96" cy={y + 6} r="7" className="fill-accent-soft" />
            <path
              d={`M92.5 ${y + 6}l2.5 2.5 4.5-5`}
              className="stroke-primary"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            <rect
              x="110"
              y={y + 3.5}
              width={y === 66 ? 28 : 38}
              height="5"
              rx="2.5"
              className="fill-border-strong/40"
            />
          </g>
        ))}
      </g>
      <g className={floatLate}>
        <circle cx="168" cy="96" r="17" className="fill-primary" />
        <path
          d="M160 96l6 6 11-12"
          className="stroke-on-primary"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </g>
    </>
  ),
  // The firms Motivera serves: a street of buildings.
  firms: (
    <>
      <Backdrop />
      <g className={lift}>
        <rect
          x="60"
          y="62"
          width="40"
          height="64"
          rx="6"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <rect x="140" y="52" width="42" height="74" rx="6" className="fill-tint" />
        <rect x="94" y="28" width="52" height="98" rx="8" className="fill-primary" />
        {[72, 86, 100].map((y) =>
          [68, 84].map((x) => (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width="8"
              height="7"
              rx="2"
              className="fill-border-strong/35"
            />
          )),
        )}
        {[40, 56, 72, 88].map((y) =>
          [104, 116, 128].map((x) => (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width="8"
              height="9"
              rx="2"
              className={(x + y) % 3 === 0 ? "fill-on-primary" : "fill-on-primary/35"}
            />
          )),
        )}
        {[64, 80, 96].map((y) =>
          [154, 167].map((x) => (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width="7"
              height="8"
              rx="2"
              className="fill-background/70"
            />
          )),
        )}
        <rect x="113" y="108" width="14" height="18" rx="3" className="fill-on-primary" />
      </g>
      <g className={floatLate}>
        <Card x={134} y={14} w={84} accent />
      </g>
    </>
  ),
  // A working day: calendar and a done request.
  day: (
    <>
      <Backdrop />
      <g className={float}>
        <rect
          x="70"
          y="26"
          width="88"
          height="84"
          rx="12"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <path d="M70 48V38a12 12 0 0 1 12-12h64a12 12 0 0 1 12 12v10z" className="fill-primary" />
        <path
          d="M92 20v12M136 20v12"
          className="stroke-foreground/70"
          strokeWidth="4"
          strokeLinecap="round"
        />
        {[60, 76, 92].map((y) =>
          [82, 98, 114, 130].map((x) => (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width="11"
              height="9"
              rx="2.5"
              className={x === 114 && y === 76 ? "fill-tint" : "fill-border-strong/25"}
            />
          )),
        )}
      </g>
      <g className={floatLate}>
        <Card x={118} y={88} w={92} accent />
      </g>
    </>
  ),
  people: (
    <>
      <Backdrop />
      <g className={floatLate}>
        <Card x={86} y={30} />
      </g>
      <g className={float}>
        <Card x={62} y={62} w={112} accent />
      </g>
      <g className={float}>
        <circle cx="176" cy="62" r="13" className="fill-primary" />
        <path
          d="M176 56v12M170 62h12"
          className="stroke-on-primary"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </g>
    </>
  ),
  search: (
    <>
      <Backdrop />
      <g transform="translate(70 30)" className={lift}>
        <rect
          width="92"
          height="74"
          rx="11"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <rect x="14" y="16" width="52" height="5" rx="2.5" className="fill-foreground/70" />
        <rect x="14" y="30" width="64" height="4" rx="2" className="fill-border-strong/30" />
        <rect x="14" y="42" width="44" height="4" rx="2" className="fill-border-strong/30" />
        <rect x="14" y="54" width="56" height="4" rx="2" className="fill-border-strong/30" />
      </g>
      <g className={float}>
        <circle
          cx="152"
          cy="84"
          r="20"
          className="fill-background/70 stroke-primary"
          strokeWidth="5"
        />
        <path d="M166 98l14 14" className="stroke-primary" strokeWidth="7" strokeLinecap="round" />
      </g>
    </>
  ),
  roles: (
    <>
      <Backdrop />
      <g className={float}>
        <path
          d="M120 26l38 13v28c0 24-16 40-38 48-22-8-38-24-38-48V39z"
          className="fill-background stroke-border"
          strokeWidth="1.2"
        />
        <path d="M120 38l26 9v20c0 17-11 28-26 34z" className="fill-accent-soft" />
        <path
          d="M106 70l10 10 19-20"
          className="stroke-primary"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </g>
      <g className={floatLate}>
        <rect x="160" y="86" width="40" height="22" rx="11" className="fill-primary" />
        <circle cx="171" cy="97" r="5" className="fill-on-primary" />
      </g>
    </>
  ),
  inbox: (
    <>
      <Backdrop />
      <g className={floatLate}>
        <rect
          x="92"
          y="24"
          width="56"
          height="40"
          rx="8"
          className="fill-background stroke-border/80"
          strokeWidth="1"
        />
        <rect x="102" y="34" width="28" height="4" rx="2" className="fill-foreground/60" />
        <rect x="102" y="44" width="36" height="4" rx="2" className="fill-border-strong/30" />
      </g>
      <g className={float}>
        <path
          d="M72 74l14-20h68l14 20v34a8 8 0 0 1-8 8H80a8 8 0 0 1-8-8z"
          className="fill-background stroke-border"
          strokeWidth="1.2"
        />
        <path
          d="M72 74h30l6 10h24l6-10h30v34a8 8 0 0 1-8 8H80a8 8 0 0 1-8-8z"
          className="fill-accent-soft"
        />
      </g>
    </>
  ),
};

/** Drawing for empty areas; decorative, the text beside it carries the meaning. */
export function Illustration({ name, className }: { name: IllustrationName; className?: string }) {
  return (
    <svg
      viewBox="0 0 240 140"
      aria-hidden
      className={cn("h-auto w-64 overflow-visible", className)}
    >
      {scenes[name]}
    </svg>
  );
}

/** Empty area: drawing, one sentence on what belongs here, one next step (MASTER §8). */
export function EmptyState({
  illustration = "inbox",
  title,
  description,
  action,
  className,
}: {
  illustration?: IllustrationName;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex max-w-sm flex-col items-center gap-2 py-6 text-center",
        className,
      )}
    >
      <Illustration name={illustration} className="mb-3" />
      <p className="font-heading text-base font-semibold tracking-[-0.01em] text-foreground">
        {title}
      </p>
      {description && (
        <p className="text-sm leading-relaxed text-foreground-muted">{description}</p>
      )}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
