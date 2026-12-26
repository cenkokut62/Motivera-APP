import { cn } from "@motivera/ui";
import { BatteryFull, Signal, Wifi } from "lucide-react";
import type { ReactNode } from "react";

/**
 * A current iPhone drawn in CSS (402×874 pt): island, status bar and home bar. The hardware is black in
 * both themes; the screen follows the theme and scrolls without a visible bar, as a phone does.
 */
export function PhoneFrame({
  label,
  className = "gap-4 px-5 pt-2 pb-6",
  children,
}: {
  label: string;
  /** Spacing of the screen's content; pass "" for a full-bleed one. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto aspect-[402/874] h-[min(42rem,68dvh)] shrink-0 rounded-[3.25rem] bg-black p-2.5 ring-1 ring-border-strong">
      <div className="relative flex size-full flex-col overflow-hidden rounded-[2.65rem] bg-background">
        <div
          aria-hidden
          className="relative flex h-12 shrink-0 items-center justify-between px-5 text-[0.8125rem] font-semibold"
        >
          <span className="tabular-nums">09:41</span>
          <span className="absolute top-2.5 left-1/2 h-6 w-[27%] -translate-x-1/2 rounded-full bg-black" />
          <span className="flex items-center gap-1">
            <Signal className="size-3.5" />
            <Wifi className="size-3.5" />
            <BatteryFull className="size-4" />
          </span>
        </div>
        <div
          role="region"
          aria-label={label}
          tabIndex={0}
          className={cn(
            "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [scrollbar-width:none] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary [&::-webkit-scrollbar]:hidden",
            className,
          )}
        >
          {children}
        </div>
        <div aria-hidden className="flex h-6 shrink-0 items-center justify-center">
          <span className="h-1 w-[36%] rounded-full bg-foreground" />
        </div>
      </div>
    </div>
  );
}
