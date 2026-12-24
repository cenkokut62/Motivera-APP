import { Button, cn } from "@motivera/ui";
import { ArrowRight } from "@motivera/ui/icons";
import { Link, useLocation } from "react-router";
import type { PanelState } from "../lib/panel";
import { dateFmt } from "./billing-parts";
import { trialDaysLeft } from "./sales-hero";

/** Last 7 days of the trial (doc §14.3): a strip on every page; the owner gets the way to the packages. */
export function TrialNotice({ panel }: { panel: PanelState }) {
  const { pathname } = useLocation();
  const days = trialDaysLeft(panel);
  const billing = `/${panel.slug}/abonelik`;
  // The billing page says it in its own words.
  if (days > 7 || days < 1 || (panel.isOwner && pathname === billing)) return null;
  const last = days <= 2;
  return (
    <div className="mx-auto w-full max-w-[90rem] px-4 pt-5 sm:px-6">
      <section
        aria-label="Deneme süresi"
        className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-shell border border-border bg-card p-2.5 shadow-shell sm:flex-nowrap"
      >
        <span
          aria-hidden
          className={cn(
            "grid size-14 shrink-0 place-content-center rounded-card text-center",
            last ? "bg-warning/10 text-warning" : "bg-accent-soft text-on-accent-soft",
          )}
        >
          <span className="font-heading text-[1.375rem] leading-none font-semibold tabular-nums">
            {days === 1 ? 24 : days}
          </span>
          <span className="mt-0.5 text-[0.6875rem] leading-none font-medium">
            {days === 1 ? "saat" : "gün"}
          </span>
        </span>
        <div className="min-w-0 flex-1 basis-56">
          <p className="font-heading text-[0.9375rem] leading-snug font-semibold">
            {days === 1
              ? "Denemeniz 24 saat içinde bitiyor"
              : `Denemenizin bitmesine ${days} gün var`}
          </p>
          <p className="text-[0.8125rem] leading-snug text-foreground-muted">
            Deneme {dateFmt.format(new Date(panel.trialEndsAt!))} günü bitince ekibiniz panele ve
            mobil uygulamaya giremez.{" "}
            {!panel.isOwner && "Devam etmek için firma sahibinizin aboneliği başlatması gerekir."}
          </p>
        </div>
        {panel.isOwner && (
          <Button asChild className="w-full sm:mr-1.5 sm:w-auto">
            <Link to={billing}>
              Paketleri görün
              <ArrowRight />
            </Link>
          </Button>
        )}
      </section>
    </div>
  );
}
