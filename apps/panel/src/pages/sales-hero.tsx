import { t } from "@motivera/ui/i18n";
import type { AnimatedIcon } from "@motivera/ui";
import { Megaphone, Users } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { MODULE_ICONS } from "../lib/module-icons";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { dateFmt } from "./billing-parts";
import { Band } from "./billing-ui";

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
    <Band
      art="publish"
      title={
        panel.locked
          ? t("Kaldığınız yerden devam edin")
          : t("Kurduğunuz düzen bir gün bile durmasın")
      }
      note={[
        panel.locked
          ? t("Hesabınız kilitli, kayıtlarınız duruyor")
          : days > 1
            ? t("Denemenizin bitmesine {count} gün var", { count: days })
            : t("Denemeniz 24 saat içinde bitiyor"),
        panel.locked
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
              ),
      ].join(". ")}
      facts={numbers.slice(0, 4).map(({ label, icon, n }) => ({
        icon,
        label,
        value: n.toLocaleString("tr-TR"),
        note: t("{name} şu ana kadar Motivera'da", { name: panel.tenantName }),
      }))}
    />
  );
}
