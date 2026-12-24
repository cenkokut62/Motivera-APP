export interface MyRequest {
  id: string;
  flow_name: string;
  status: string;
  outcome: string | null;
  started_at: string;
  can_withdraw: boolean;
}

export function requestState(r: Pick<MyRequest, "status" | "outcome">): {
  label: string;
  tone: "neutral" | "success" | "danger" | "warning";
} {
  if (r.outcome === "approved") return { label: "Onaylandı", tone: "success" };
  if (r.outcome === "rejected") return { label: "Reddedildi", tone: "danger" };
  if (r.status === "failed") return { label: "Durdu", tone: "warning" };
  if (r.status === "cancelled") return { label: "Geri çekildi", tone: "neutral" };
  return { label: "Süreçte", tone: "neutral" };
}
