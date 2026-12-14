import type { ReactNode } from "react";
import { cn } from "../lib";

export type IllustrationName = "people" | "search" | "roles" | "inbox";

// Slow float for one layer of each scene: it shows the area is alive, nothing more (MASTER §5).
// Foreground layers lift off the backdrop with the brand-tinted shadow.
const lift = "drop-shadow-[0_6px_10px_rgb(60_43_135/0.16)]";
const float = `${lift} motion-safe:animate-[mv-float_6s_ease-in-out_infinite]`;
const floatLate = `${lift} motion-safe:animate-[mv-float_6s_ease-in-out_-3s_infinite]`;

function Backdrop() {
  return (
    <>
      <ellipse cx="120" cy="128" rx="78" ry="8" className="fill-primary/10" />
      <circle cx="120" cy="72" r="58" className="fill-accent-soft" />
      <circle cx="44" cy="34" r="3" className="fill-primary/30" />
      <circle cx="198" cy="46" r="4" className="fill-mv-orchid/50" />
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
      <circle cx="17" cy="17" r="9" className={accent ? "fill-primary" : "fill-mv-orchid/60"} />
      <rect x="32" y="11" width={w * 0.42} height="5" rx="2.5" className="fill-foreground/70" />
      <rect x="32" y="20" width={w * 0.56} height="4" rx="2" className="fill-border-strong/35" />
    </g>
  );
}

const scenes: Record<IllustrationName, ReactNode> = {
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
