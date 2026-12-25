export interface TimelineEvent {
  at: string;
  kind: string;
  actor_name: string | null;
  detail: {
    violations?: { label: string }[];
    outcome?: string | null;
    status?: string;
    auto?: boolean;
    trigger?: string;
  } | null;
}

/** One Turkish sentence per event (the mobile app words them the same way, docs/mobile). */
export function timelineText(e: TimelineEvent): string {
  const who = e.actor_name ?? "";
  const rules = (e.detail?.violations ?? []).map((v) => v.label).join(", ");
  switch (e.kind) {
    case "started":
      if (e.detail?.trigger === "manual") return `Akışı elle başlatan: ${who || "yetkili"}`;
      if (e.detail?.trigger && e.detail.trigger !== "form") return "Akış kendiliğinden başladı";
      return "Talep gönderildi";
    case "rules_passed":
      return "Yönetmelik şartları kontrol edildi, hepsi sağlandı";
    case "rules_failed":
      return `Sağlanmayan şart: ${rules || "belirtilmemiş"}`;
    case "exception_offered":
      return "İstisna isteyebilirsiniz";
    case "exception_requested":
      return "İstisna istendi";
    case "exception_declined":
      return "İstisnadan vazgeçildi";
    case "exception_expired":
      return "İstisna için süre doldu";
    case "approval_requested":
      return `Onay bekleniyor: ${who}`;
    case "approval_approved":
      return `${who} onayladı${e.detail?.auto ? " (süre dolduğu için kendiliğinden)" : ""}`;
    case "approval_rejected":
      return `${who} reddetti${e.detail?.auto ? " (süre dolduğu için kendiliğinden)" : ""}`;
    case "approval_escalated":
      return `${who} süresinde karar vermedi, üst onaylayıcıya geçti`;
    case "task_assigned":
      return `Görev verildi: ${who}`;
    case "task_done":
      return `${who} görevi tamamladı`;
    case "finished":
      if (e.detail?.status === "cancelled") return "Talep geri çekildi";
      if (e.detail?.status === "failed") return "Talep bir sorun nedeniyle durdu";
      if (e.detail?.outcome === "approved") return "Talep onaylandı";
      if (e.detail?.outcome === "rejected") return "Talep reddedildi";
      return "Talep tamamlandı";
    default:
      return e.kind;
  }
}
