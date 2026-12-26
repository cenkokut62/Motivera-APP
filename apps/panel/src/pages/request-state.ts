import { t } from "@motivera/ui/i18n";
export interface MyRequest {
  id: string;
  flow_name: string;
  status: string;
  outcome: string | null;
  started_at: string;
  ended_at: string | null;
  can_withdraw: boolean;
}

export function requestState(r: Pick<MyRequest, "status" | "outcome">): {
  label: string;
  tone: "neutral" | "success" | "danger" | "warning";
} {
  if (r.outcome === "approved") return { label: t("Onaylandı"), tone: "success" };
  if (r.outcome === "rejected") return { label: t("Reddedildi"), tone: "danger" };
  if (r.status === "failed") return { label: t("Durdu"), tone: "warning" };
  if (r.status === "cancelled") return { label: t("Geri çekildi"), tone: "neutral" };
  return { label: t("Süreçte"), tone: "neutral" };
}
