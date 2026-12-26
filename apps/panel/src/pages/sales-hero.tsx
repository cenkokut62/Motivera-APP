import { t } from "@motivera/ui/i18n";
import { Illustration, type AnimatedIcon } from "@motivera/ui";
import { Megaphone, Users } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { MODULE_ICONS } from "../lib/module-icons";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { dateFmt } from "./billing-parts";

/** 0 without a running trial. */
export const trialDaysLeft = (panel: Pick<PanelState, "trialEndsAt">) =>
  panel.trialEndsAt
    ? Math.max(0, Math.ceil((new Date(panel.trialEndsAt).getTime() - Date.now()) / 86_400_000))
    : 0;

/** What the firm has made so far; only what the owner may read counts, a failed count is left out. */
const MADE: { table: string; label: string; icon: AnimatedIcon }[] = [
  { table: "flow_runs", label: t("talep"), icon: MODULE_ICONS.talepler },
  { table: "announcements", label: t("duyuru"), icon: Megaphone },
  { table: "assets", label: t("zimmet kalemi"), icon: MODULE_ICONS.zimmet },
];

/** Top of the billing page of a firm without a subscription: what is at stake, in its own numbers. */
export function SalesHero({ panel, staff }: { panel: PanelState; staff: number }) {
  const [made, setMade] = useState<number[]>([]);
  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      MADE.map((m) =>
        supabase
          .from(m.table)
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", panel.tenantId),
      ),
    ).then((all) => !cancelled && setMade(all.map((r) => r.count ?? 0)));
    return () => {
      cancelled = true;
    };
  }, [panel.tenantId]);

  const days = trialDaysLeft(panel);
  const numbers = [
    { label: t("personel"), icon: Users as AnimatedIcon, n: staff },
    ...MADE.map((m, i) => ({ ...m, n: made[i] ?? 0 })),
  ].filter((x) => x.n > 0);
  return (
    <section
      aria-labelledby="sales-hero"
      className="grid items-center gap-x-10 gap-y-6 rounded-shell border border-border bg-card p-6 shadow-shell sm:p-8 md:grid-cols-[minmax(0,1fr)_auto]"
    >
      <div className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-col gap-2.5">
          <p className="text-sm font-medium text-primary">
            {panel.locked
              ? t("Hesabınız kilitli, kayıtlarınız duruyor")
              : days > 1
                ? t("Denemenizin bitmesine {count} gün var", { count: days })
                : t("Denemeniz 24 saat içinde bitiyor")}
          </p>
          <h2
            id="sales-hero"
            className="max-w-xl font-heading text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.025em] text-balance sm:text-[2.25rem]"
          >
            {panel.locked
              ? t("Kaldığınız yerden devam edin")
              : t("Kurduğunuz düzen bir gün bile durmasın")}
          </h2>
          <p className="max-w-xl text-[0.9375rem] leading-relaxed text-foreground-muted">
            {panel.locked
              ? t(
                  "Ödeme onaylandığında ekibiniz birkaç dakika içinde yeniden giriş yapar. Hiçbir şeyi baştan kurmazsınız.",
                )
              : panel.trialEndsAt
                ? t(
                    "Deneme {date} günü bitince ekibiniz panele ve mobil uygulamaya giremez. Aboneliği başlattığınızda her şey olduğu gibi sürer.",
                    { date: dateFmt.format(new Date(panel.trialEndsAt)) },
                  )
                : t(
                    "Deneme bitince ekibiniz panele ve mobil uygulamaya giremez. Aboneliği başlattığınızda her şey olduğu gibi sürer.",
                  )}
          </p>
        </div>
        {numbers.length > 0 && (
          <div className="flex flex-col gap-2.5">
            <p className="text-[0.8125rem] text-foreground-muted">
              {t("{name} şu ana kadar Motivera'da", { name: panel.tenantName })}
            </p>
            <ul className="flex flex-wrap gap-2">
              {numbers.map(({ label, icon: Icon, n }) => (
                <li
                  key={label}
                  className="flex items-center gap-2.5 rounded-control border border-border/70 bg-background py-2 pr-4 pl-3"
                >
                  <Icon className="size-[1.125rem] text-primary" />
                  <span className="font-heading text-lg leading-none font-semibold tabular-nums">
                    {n.toLocaleString("tr-TR")}
                  </span>
                  <span className="text-sm text-foreground-muted">{label}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <Illustration name="people" className="hidden w-64 md:block" />
    </section>
  );
}
