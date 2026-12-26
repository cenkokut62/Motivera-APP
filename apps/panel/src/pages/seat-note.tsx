import { t } from "@motivera/ui/i18n";
import { Alert } from "@motivera/ui";
import { useEffect, useState } from "react";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";

/** Answer of private.seat_usage; null for people it is not meant for. */
export interface SeatUsage {
  /** Everyone who has not left. */
  staff: number;
  /** Paid for; null without a subscription (trial). */
  seats: number | null;
  interval: "month" | "year" | null;
  /** A card subscription that takes in new people by itself. */
  grows: boolean;
}

export const loadSeatUsage = (tenantId: string) =>
  supabase.rpc("seat_usage", { p_tenant_id: tenantId });

/** What adding people changes in the bill, or nothing while there is room. */
export function seatNote(u: SeatUsage | null, adding: number) {
  if (!u?.grows || u.seats === null || adding < 1) return null;
  const next = u.staff + adding;
  if (next <= u.seats) return null;
  const pay =
    u.interval === "year"
      ? t("dönemin kalan günlerinin farkı kayıtlı karttan alınır")
      : t("dönemin kalan günlerinin farkı sonraki ödemeye eklenir");
  return t(
    "Aboneliğiniz {seats} çalışanlık. Kaydettiğinizde kendiliğinden {next} çalışana çıkar, {pay}.",
    {
      seats: u.seats,
      next,
      pay,
    },
  );
}

/** Said before the save, to whoever adds people: the subscription will grow. */
export function SeatNote({ panel, adding }: { panel: PanelState; adding: number }) {
  const [usage, setUsage] = useState<SeatUsage | null>(null);
  useEffect(() => {
    let cancelled = false;
    // A failed read only leaves the note out: adding people never waits for billing.
    void loadSeatUsage(panel.tenantId).then(
      ({ data }) => !cancelled && setUsage(data as SeatUsage | null),
    );
    return () => {
      cancelled = true;
    };
  }, [panel.tenantId, panel.revision]);
  const note = seatNote(usage, adding);
  return (
    note && (
      <Alert tone="info" title={t("Abonelik büyüyecek")}>
        {note}
      </Alert>
    )
  );
}
