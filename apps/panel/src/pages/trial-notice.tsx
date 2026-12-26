import { t } from "@motivera/ui/i18n";
import { cn } from "@motivera/ui";
import { ArrowRight, Hourglass } from "@motivera/ui/icons";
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
    <div className="mx-auto w-full max-w-[90rem] px-4 pt-2 sm:px-6">
      <section
        aria-label={t("Deneme süresi")}
        className={cn(
          "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card px-3 py-1 text-[0.8125rem]",
          last ? "bg-warning/10" : "bg-accent-soft",
        )}
      >
        <Hourglass
          aria-hidden
          className={cn("size-4 shrink-0", last ? "text-warning" : "text-on-accent-soft")}
        />
        <p className="min-w-0 flex-1 basis-56">
          <strong className="font-semibold">
            {days === 1
              ? t("Denemeniz 24 saat içinde bitiyor")
              : t("Denemenizin bitmesine {count} gün var", { count: days })}
          </strong>{" "}
          <span className="text-foreground-muted max-lg:hidden">
            {t("Deneme {date} günü bitince ekibiniz panele ve mobil uygulamaya giremez.", {
              date: dateFmt.format(new Date(panel.trialEndsAt!)),
            })}
          </span>{" "}
          {!panel.isOwner && t("Devam etmek için firma sahibinizin aboneliği başlatması gerekir.")}
        </p>
        {panel.isOwner && (
          <Link to={billing} className="flex min-h-8 items-center gap-1 font-semibold text-primary">
            {t("Paketleri görün")}
            <ArrowRight className="size-4" />
          </Link>
        )}
      </section>
    </div>
  );
}
