import { t } from "../i18n";
import { CalendarCheck2 } from "lucide-react";
import { Check, Clock3, Wallet } from "../icons";
import type { ReactNode } from "react";
import { cn } from "../lib";

// One period of each wave is 720 units wide; the path holds two periods so a -50% shift loops seamlessly.
function wave(amplitude: number, base: number) {
  let d = `M0 ${base}`;
  for (let x = 0; x < 1440; x += 360) {
    d += ` q90 ${-amplitude} 180 0 t180 0`;
  }
  return `${d} V220 H0 Z`;
}

const WAVES = [
  {
    d: wave(26, 120),
    className: "fill-white/[0.06]",
    speed: "motion-safe:animate-[mv-wave_38s_linear_infinite]",
  },
  {
    d: wave(18, 140),
    className: "fill-mv-violet/25",
    speed: "motion-safe:animate-[mv-wave_26s_linear_infinite]",
  },
  {
    d: wave(12, 166),
    className: "fill-tint/20",
    speed: "motion-safe:animate-[mv-wave_18s_linear_infinite]",
  },
];

function Waves() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 bottom-0 h-56 overflow-hidden"
    >
      {WAVES.map((w, i) => (
        <svg
          key={i}
          viewBox="0 0 1440 220"
          preserveAspectRatio="none"
          className={cn("absolute bottom-0 left-0 h-full w-[200%]", w.speed)}
        >
          <path d={w.d} className={w.className} />
        </svg>
      ))}
    </div>
  );
}

const glass =
  "rounded-[16px] bg-white/[0.94] text-mv-navy shadow-[0_18px_40px_-12px_rgb(0_0_0/0.45)] ring-1 ring-white/60";

/** Product-shaped illustration: what a manager sees in Motivera on a normal day. */
function Scene() {
  return (
    <div aria-hidden className="relative mx-auto h-[18.75rem] w-full max-w-[26.25rem] text-left">
      <div
        className={cn(
          glass,
          "absolute top-0 left-0 w-[20rem] p-4 motion-safe:animate-[mv-float_7s_ease-in-out_infinite]",
        )}
      >
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-[10px] bg-accent-soft text-primary">
            <CalendarCheck2 className="size-[1.125rem]" />
          </span>
          <div className="flex min-w-0 flex-col">
            <span className="text-[0.8125rem] font-semibold">{t("Yıllık izin talebi")}</span>
            <span className="text-xs text-foreground-muted">{t("Ayşe Demir · 3 gün")}</span>
          </div>
          <span className="ml-auto inline-flex h-6 items-center gap-1 rounded-full bg-success/10 px-2 text-[0.6875rem] font-semibold text-success">
            <Check className="size-3" strokeWidth={3} />
            {t("Onaylandı")}
          </span>
        </div>
        <div className="mt-3 flex items-center gap-2 text-[0.6875rem] text-foreground-muted">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted">
            <span className="block h-full w-full rounded-full bg-primary" />
          </span>
          {t("2/2 onay")}
        </div>
      </div>

      <div
        className={cn(
          glass,
          "absolute top-[7.375rem] right-0 w-[18.125rem] p-4 motion-safe:animate-[mv-float_7s_ease-in-out_-3.5s_infinite]",
        )}
      >
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-[10px] bg-accent-soft text-primary">
            <Wallet className="size-[1.125rem]" />
          </span>
          <div className="flex flex-col">
            <span className="text-[0.8125rem] font-semibold">{t("Avans talebi")}</span>
            <span className="text-xs text-foreground-muted">{t("Burak Şahin · Üretim")}</span>
          </div>
        </div>
        <div className="mt-3 flex items-end justify-between">
          <span className="font-heading text-xl font-semibold tracking-[-0.02em]">₺12.500</span>
          <span className="inline-flex h-6 items-center gap-1 rounded-full bg-warning/10 px-2 text-[0.6875rem] font-semibold text-warning">
            <Clock3 className="size-3" />
            {t("İK onayında")}
          </span>
        </div>
      </div>

      <div
        className={cn(
          glass,
          "absolute top-[14.75rem] left-6 flex items-center gap-3 py-2.5 pr-4 pl-2.5 motion-safe:animate-[mv-float_7s_ease-in-out_-1.5s_infinite]",
        )}
      >
        <span className="flex -space-x-1.5">
          {["ZÇ", "EA", "SÖ"].map((t, i) => (
            <span
              key={t}
              className="grid size-7 place-items-center rounded-full text-[0.625rem] font-semibold text-white ring-2 ring-white"
              style={{ background: `var(--avatar-${i + 3})` }}
            >
              {t}
            </span>
          ))}
        </span>
        <span className="text-xs">
          <span className="font-semibold">{t("3 talep")}</span>{" "}
          <span className="text-foreground-muted">{t("onayınızı bekliyor")}</span>
        </span>
      </div>
    </div>
  );
}

/**
 * Sign-in, sign-up and e-mail link pages: the form on a floating card, the brand panel beside it
 * (waves + product scene). Below lg only the form shows.
 */
export function AuthShell({
  logo,
  eyebrow,
  title,
  description,
  children,
  footer,
  wide,
}: {
  logo: ReactNode;
  /** Small line above the title, e.g. the tenant name. */
  eyebrow?: ReactNode;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Longer forms (sign-up) get a wider column. */
  wide?: boolean;
}) {
  return (
    <div className="min-h-dvh bg-canvas p-3 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-3 lg:items-start">
      <main className="flex min-h-[calc(100dvh-1.5rem)] flex-col rounded-shell bg-background px-6 py-7 shadow-(--shadow-shell) ring-1 ring-border/70 sm:px-10 lg:px-14">
        <div className="shrink-0">{logo}</div>
        <div
          className={cn(
            "mx-auto flex w-full flex-1 flex-col justify-center py-10",
            wide ? "max-w-xl" : "max-w-[25rem]",
          )}
        >
          <div className="mb-8 flex flex-col gap-2">
            {eyebrow && <p className="text-sm font-medium text-primary">{eyebrow}</p>}
            <h1 className="font-heading text-[1.875rem] leading-tight font-semibold tracking-[-0.025em] sm:text-[2.125rem]">
              {title}
            </h1>
            {description && (
              <p className="text-[0.9375rem] leading-relaxed text-foreground-muted">
                {description}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-6">{children}</div>
        </div>
        {footer && <div className="shrink-0 text-xs text-foreground-muted">{footer}</div>}
      </main>

      <aside
        aria-hidden
        className="relative hidden overflow-hidden rounded-shell bg-mv-navy lg:sticky lg:top-3 lg:flex lg:h-[calc(100dvh-1.5rem)] lg:flex-col lg:justify-center"
      >
        <div className="absolute inset-0 bg-[radial-gradient(80%_60%_at_85%_10%,color-mix(in_oklab,var(--mv-violet-500)_40%,transparent),transparent_70%),radial-gradient(60%_50%_at_10%_90%,color-mix(in_oklab,var(--tint)_22%,transparent),transparent_70%)]" />
        <div className="relative z-10 mx-auto flex w-full max-w-[28.75rem] flex-col gap-12 px-10 pb-40">
          <Scene />
          <div className="flex flex-col gap-3 text-white">
            <p className="font-heading text-[1.75rem] leading-tight font-semibold tracking-[-0.02em]">
              {t("İzin, avans ve talepler")}
              <br />
              {t("tek akışta, tek panelde.")}
            </p>
            <p className="max-w-sm text-[0.9375rem] leading-relaxed text-white/70">
              {t(
                "Onay zincirleri firmanızın kurallarıyla çalışır; kim neyi bekliyor, her an görünür.",
              )}
            </p>
          </div>
        </div>
        <Waves />
      </aside>
    </div>
  );
}
