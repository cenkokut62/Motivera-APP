"use client";

import {
  ProgressIndicator,
  Root as ProgressRoot,
} from "@animate-ui/react/primitives/radix-ui/progress";

const fmt = new Intl.NumberFormat("tr-TR");
const plain = (n: number) => fmt.format(n);

/** Bar with its count beside it: 1.102 / 1.248. */
export function Progress({
  value,
  max,
  label,
  format = plain,
}: {
  value: number;
  max: number;
  label: string;
  format?: (n: number) => string;
}) {
  const percent = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <span className="flex min-w-44 items-center gap-3 tabular-nums">
      <ProgressRoot
        value={percent}
        aria-label={label}
        className="relative h-2 w-20 shrink-0 overflow-hidden rounded-full bg-foreground/10"
      >
        <ProgressIndicator
          className="h-full w-full rounded-full bg-primary"
          style={{ transform: `translateX(${percent - 100}%)` }}
        />
      </ProgressRoot>
      <span className="text-[0.8125rem]">
        {format(value)} / {format(max)}
      </span>
    </span>
  );
}
