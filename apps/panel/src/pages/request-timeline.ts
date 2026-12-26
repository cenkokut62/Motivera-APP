import { t } from "@motivera/ui/i18n";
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
      if (e.detail?.trigger === "manual")
        return t("Akışı elle başlatan: {x}", { x: who || "yetkili" });
      if (e.detail?.trigger && e.detail.trigger !== "form") return t("Akış kendiliğinden başladı");
      return t("Talep gönderildi");
    case "rules_passed":
      return t("Yönetmelik şartları kontrol edildi, hepsi sağlandı");
    case "rules_failed":
      return t("Sağlanmayan şart: {x}", { x: rules || t("belirtilmemiş") });
    case "exception_offered":
      return t("İstisna isteyebilirsiniz");
    case "exception_requested":
      return t("İstisna istendi");
    case "exception_declined":
      return t("İstisnadan vazgeçildi");
    case "exception_expired":
      return t("İstisna için süre doldu");
    case "approval_requested":
      return t("Onay bekleniyor: {who}", { who });
    case "approval_approved":
      return t("{who} onayladı{x}", {
        who,
        x: e.detail?.auto ? t(" (süre dolduğu için kendiliğinden)") : "",
      });
    case "approval_rejected":
      return `${who} reddetti${e.detail?.auto ? t(" (süre dolduğu için kendiliğinden)") : ""}`;
    case "approval_escalated":
      return t("{name} süresinde karar vermedi, üst onaylayıcıya geçti", { name: who });
    case "task_assigned":
      return t("Görev verildi: {who}", { who });
    case "task_done":
      return t("{name} görevi tamamladı", { name: who });
    case "finished":
      if (e.detail?.status === "cancelled") return t("Talep geri çekildi");
      if (e.detail?.status === "failed") return t("Talep bir sorun nedeniyle durdu");
      if (e.detail?.outcome === "approved") return t("Talep onaylandı");
      if (e.detail?.outcome === "rejected") return t("Talep reddedildi");
      return t("Talep tamamlandı");
    default:
      return e.kind;
  }
}
