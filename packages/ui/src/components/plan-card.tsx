"use client";
import { t } from "../i18n";

import {
  CORE_FEATURES,
  FEATURES,
  PACKAGE_MODULES,
  type PlanInput,
  discountOf,
} from "@motivera/shared";
import { Check } from "../icons";
import type { ReactNode } from "react";
import { cn } from "../lib";
import { Badge } from "./badge";

const tl = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
/** kuruş → "₺89,00" */
export const formatKurus = (kurus: number) => tl.format(kurus / 100);

const count = (n: number) => n.toLocaleString("tr-TR");

function Line({ title, detail }: { title: ReactNode; detail?: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" strokeWidth={2.5} />
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-medium text-foreground">{title}</span>
        {detail && (
          <span className="text-[0.8125rem] leading-snug text-foreground-muted">{detail}</span>
        )}
      </span>
    </li>
  );
}

/** What a package gives: extras, modules, limits and what every package has. */
export function PlanContents({ plan, className }: { plan: PlanInput; className?: string }) {
  const open = new Set(plan.features);
  const limits = [
    plan.storageGb !== null && t("{size} GB depolama", { size: count(plan.storageGb) }),
    plan.smsPerMonth !== null && t("Ayda {sms} SMS", { sms: count(plan.smsPerMonth) }),
    plan.flowLimit !== null && t("{flows} akış", { flows: count(plan.flowLimit) }),
  ].filter(Boolean);
  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <ul className="flex flex-col gap-2.5">
        {plan.highlights.map((h) => (
          <Line key={h} title={h} />
        ))}
        {PACKAGE_MODULES.map((m) => {
          const features = m.features.filter((f) => open.has(f));
          if (features.length === 0) return null;
          const single = m.features.length === 1;
          return (
            <Line
              key={m.key}
              title={t(single ? FEATURES[features[0]!].label : m.label)}
              detail={
                single
                  ? t(FEATURES[features[0]!].description)
                  : features.map((f) => t(FEATURES[f].label)).join(", ")
              }
            />
          );
        })}
        {limits.length > 0 && <Line title={limits.join(", ")} />}
      </ul>
      <p className="border-t border-border/70 pt-3 text-[0.8125rem] leading-relaxed text-foreground-muted">
        <span className="font-medium text-foreground">{t("Her pakette:")} </span>
        {CORE_FEATURES.map((f) => t(f)).join(", ")}
      </p>
    </div>
  );
}

/** The price of one employee per month; a yearly price is also shown as its monthly share. */
export function PlanPrice({ plan, interval }: { plan: PlanInput; interval: "month" | "year" }) {
  const off = discountOf(plan.monthlyPrice, plan.yearlyPrice);
  return (
    <div className="flex flex-col gap-1">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-heading text-[2rem] leading-none font-semibold tracking-[-0.02em] tabular-nums">
          {formatKurus(interval === "month" ? plan.monthlyPrice : plan.yearlyPrice / 12)}
        </span>
        <span className="text-sm text-foreground-muted">{t("çalışan / ay")}</span>
      </p>
      <p className="text-[0.8125rem] text-foreground-muted">
        {interval === "month"
          ? t("Aylık ödenir")
          : t("Yılda {price} ödenir", { price: formatKurus(plan.yearlyPrice) })}
        {interval !== "month" &&
          off > 0 &&
          `, ${t("aylığa göre %{rate} indirim", { rate: count(off) })}`}
        {plan.minSeats > 1 && `. ${t("En az {seats} çalışan", { seats: count(plan.minSeats) })}`}
      </p>
    </div>
  );
}

/** A package as buyers see it. */
export function PlanCard({
  plan,
  interval,
  action,
}: {
  plan: PlanInput;
  interval: "month" | "year";
  action?: ReactNode;
}) {
  return (
    <article
      className={cn(
        "flex flex-col gap-5 rounded-card bg-background p-6",
        plan.isFeatured ? "ring-2 ring-primary" : "ring-1 ring-border",
      )}
    >
      <header className="flex flex-col gap-1.5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 font-heading text-xl font-semibold break-words">
            {plan.name || t("Paket adı")}
          </h3>
          {plan.badge && <Badge tone="accent">{plan.badge}</Badge>}
        </div>
        {(plan.tagline || plan.description) && (
          <p className="text-sm text-foreground-muted">{plan.tagline || plan.description}</p>
        )}
      </header>
      <PlanPrice plan={plan} interval={interval} />
      {action}
      <PlanContents plan={plan} />
    </article>
  );
}
