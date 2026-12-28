import { recordLink } from "../lib/asked-record";
import { dateLocale, t } from "@motivera/ui/i18n";
export type NotificationKind =
  | "approval_requested"
  | "approval_reminder"
  | "defence_requested"
  | "request_message"
  | "approval_escalated"
  | "approval_decided"
  | "flow_failed"
  | "exception_offered"
  | "rules_rejected"
  | "test"
  | "announcement"
  | "celebration"
  | "announcement_reminder"
  | "asset_assigned"
  | "advance_paid"
  | "advance_reminder"
  | "advance_converted"
  | "advance_document"
  | "advance_payment"
  | "chat_mention"
  | "chat_reminder"
  | "chat_task"
  | "training_expiring"
  | "survey_open"
  | "survey_reminder"
  | "performance_stage"
  | "performance_reminder"
  | "quota_over"
  | "iban_requested"
  | "iban_decided"
  | "document_ack"
  | "checklist_task"
  | "checklist_overdue"
  | "checklist_comment"
  | "report_ready"
  | "document_expiring"
  | "document_reminder"
  | "support_session"
  | "flow_message"
  | "request_completed"
  | "account_deletion"
  | "owner_offer"
  | "owner_declined"
  | "owner_changed"
  | "request_withdrawn"
  | "congratulation"
  | "policy_published"
  | "policy_reminder"
  | "policy_review"
  | "task_assigned"
  | "task_reminder";

const CELEBRATION_TEXT: Record<string, string> = {
  birthday: t("Bugün doğum günü olan çalışma arkadaşlarınız var"),
  hire: t("Aramıza yeni katılan çalışma arkadaşlarınız var"),
  anniversary: t("Bugün çalışma yıl dönümü olan arkadaşlarınız var"),
};

/** The fixed messages a colleague can choose (private.congratulate). */
const CONGRATULATION_TEXT: Record<string, string> = {
  happy_birthday: t("İyi ki doğdun"),
  congrats: t("Tebrikler"),
  welcome: t("Aramıza hoş geldin"),
  best_wishes: t("En iyi dileklerimle"),
};

export interface Notification {
  id: string;
  kind: NotificationKind;
  data: {
    stage?: string;
    expired?: boolean;
    late?: boolean;
    from?: string;
    items?: string;
    team?: boolean;
    approved?: boolean;
    due_on?: string;
    flow_name?: string;
    title?: string;
    celebration?: string;
    message?: string;
    subject_name?: string | null;
    decision?: string;
    auto?: boolean;
    run_id?: string;
    task_id?: string;
    report_id?: string;
    heading?: string;
    text?: string;
    own?: boolean;
    subject_id?: string;
    delete_after?: string;
    /** approval_reminder: the requester pressed "Hatırlat". */
    manual?: boolean;
    conversation?: string;
  };
  created_at: string;
  read_at: string | null;
}

/** "Avans" → "Avans talebiniz", "Avans talebi" → "Avans talebiniz" (the mobile app words it the same way). */
const yours = (flow: string) =>
  dateLocale().startsWith("tr") && /talebi$/i.test(flow)
    ? `${flow}niz`
    : t("{flow} talebiniz", { flow });

/** Title and the panel path a notification opens (doc §12); wording lives here, not in the database. */
export function describe(n: Pick<Notification, "kind" | "data">): {
  title: string;
  text?: string;
  to: string;
} {
  const flow = n.data.flow_name ?? t("Talep");
  const who = n.data.subject_name ? ` · ${n.data.subject_name}` : "";
  switch (n.kind) {
    case "approval_requested":
      return { title: t("Onayınızı bekliyor: {flow}{who}", { flow, who }), to: "onaylar" };
    case "approval_reminder":
      return {
        title: n.data.manual
          ? t("Talep eden hatırlatıyor: {flow}{who}", { flow, who })
          : t("Hatırlatma, süresi doluyor: {flow}{who}", { flow, who }),
        to: "onaylar",
      };
    case "request_message": {
      // The requester reads it on their own request, an approver in the inbox.
      const page = n.data.own ? "talepler" : "onaylar";
      return {
        title: t("Talepte yeni mesaj: {flow}{who}", { flow, who: n.data.own ? "" : who }),
        to: n.data.run_id ? recordLink(page, n.data.run_id) : page,
      };
    }
    case "approval_escalated":
      return {
        title: t("Süresi doldu, üst onaylayıcıya geçti: {flow}{who}", { flow, who }),
        to: "",
      };
    case "approval_decided": {
      const request = yours(flow);
      const decided =
        n.data.decision === "approved"
          ? t("{request} onaylandı", { request })
          : t("{request} reddedildi", { request });
      return {
        title: `${decided}${n.data.auto ? t(" (süre dolduğu için otomatik)") : ""}`,
        to: "",
      };
    }
    case "exception_offered":
      return {
        title: t("{request} şartlara uymuyor. İstisna isteyebilir ya da vazgeçebilirsiniz", {
          request: yours(flow),
        }),
        to: "talepler",
      };
    case "rules_rejected":
      return {
        title: n.data.expired
          ? t("{request}, istisna kararı verilmediği için reddedildi", { request: yours(flow) })
          : t("{request} şartları sağlamadığı için reddedildi", { request: yours(flow) }),
        to: "talepler",
      };
    case "announcement":
      return { title: t("Yeni duyuru: {title}", { title: n.data.title ?? "" }), to: "duyurular" };
    case "document_expiring":
      return {
        title: `${n.data.expired ? t("Evrakın süresi doldu") : t("Evrakın süresi dolmak üzere")}: ${n.data.title ?? ""}`,
        to: "evrak",
      };
    case "document_reminder":
      return {
        title: t("Evrak hatırlatması: {title}", { title: n.data.title ?? "" }),
        to: "evrak",
      };
    case "checklist_task":
      return {
        title: t("Size yeni görev atandı: {title}", { title: n.data.title ?? "" }),
        to: "surecler",
      };
    case "checklist_overdue":
      return {
        title: t("Geciken görevleriniz var: {title}", { title: n.data.title ?? "" }),
        to: "surecler",
      };
    case "checklist_comment":
      return {
        title: t("Bir süreç görevine yorum yazıldı"),
        to: `surecler?gorev=${n.data.task_id ?? ""}&liste=${n.data.run_id ?? ""}`,
      };
    // The person answers in the mobile app; the panel page is for those who run cases.
    case "defence_requested":
      return { title: t("Yazılı yanıtınız bekleniyor. Mobil uygulamadan yükleyin"), to: "" };
    case "report_ready":
      return {
        title: t("Raporunuz hazır: {title}", { title: n.data.title ?? "" }),
        to: `raporlar?kayit=${n.data.report_id ?? ""}`,
      };
    case "document_ack":
      return {
        title: t("Okumanız gereken evrak: {title}", { title: n.data.title ?? "" }),
        to: "evrak",
      };
    case "policy_reminder":
      return {
        title: t("Yönetmelik onayınız bekleniyor: {title}", { title: n.data.title ?? "" }),
        to: "yonetmelikler",
      };
    case "policy_review":
      return {
        title: t("Yönetmeliği gözden geçirme zamanı: {title}", { title: n.data.title ?? "" }),
        to: "yonetmelikler",
      };
    case "policy_published":
      return {
        title: t("Yönetmelik yayınlandı: {title}", { title: n.data.title ?? "" }),
        to: "yonetmelikler",
      };
    case "advance_reminder":
      return n.data.team
        ? {
            title: t("{name}: seyahat avansı kapatılmadı", { name: n.data.subject_name ?? "" }),
            to: "",
          }
        : { title: t("Seyahat avansınızı masraf talebiyle kapatın"), to: "talepler" };
    case "advance_document":
      return n.data.team
        ? {
            title: t("{name}: avans belgesi gecikti", { name: n.data.subject_name ?? "" }),
            to: "",
          }
        : { title: t("Avans belgenizi yükleyin ya da yetkiliye gösterin"), to: "talepler" };
    case "advance_payment":
      return {
        title: n.data.late
          ? t("{name}: avans ödemesinin günü geçti", { name: n.data.subject_name ?? "" })
          : t("{name}: ödenecek avans var", { name: n.data.subject_name ?? "" }),
        to: "avanslar",
      };
    case "training_expiring": {
      const what = n.data.expired
        ? t("{title}: sertifika süresi doldu", { title: n.data.title ?? "" })
        : t("{title}: sertifika süresi doluyor", { title: n.data.title ?? "" });
      return n.data.own
        ? { title: what, to: "" }
        : { title: `${n.data.subject_name}, ${what}`, to: "egitimler" };
    }
    case "performance_reminder":
      return {
        title: t("Performans döneminde sizi bekleyen iş var: {title}", {
          title: n.data.title ?? "",
        }),
        to: "performans",
      };
    case "performance_stage":
      return {
        title: `${n.data.title}: ${n.data.stage === "shared" ? t("sonuçlar paylaşıldı") : t("değerlendirme başladı")}`,
        to: "performans",
      };
    case "survey_open":
      return { title: t("Anket açıldı: {title}", { title: n.data.title ?? "" }), to: "anketler" };
    case "survey_reminder":
      return {
        title: t("Anket yanıtınızı bekliyor: {title}", { title: n.data.title ?? "" }),
        to: "anketler",
      };
    case "quota_over":
      return {
        title: t("Paket sınırı aşıldı: {items}", { items: n.data.items ?? "" }),
        to: "abonelik",
      };
    case "chat_mention":
      return {
        title: t("{name} sizden bahsetti", { name: n.data.from ?? "" }),
        // Older notifications carry no message.
        to: `sohbet/${n.data.conversation ?? ""}${n.data.message ? `?mesaj=${n.data.message}` : ""}`,
      };
    case "chat_reminder":
      return {
        title: t("Hatırlatma: sohbette bir mesaj"),
        to: `sohbet/${n.data.conversation ?? ""}?mesaj=${n.data.message ?? ""}`,
      };
    case "chat_task":
      return {
        title: t("{name} size görev verdi: {title}", {
          name: n.data.from ?? "",
          title: n.data.title ?? "",
        }),
        to: "onaylar",
      };
    case "advance_converted":
      return n.data.team
        ? {
            title: t("{name}: seyahat avansı maaş avansına dönüştü", {
              name: n.data.subject_name ?? "",
            }),
            to: "",
          }
        : { title: t("Seyahat avansınızın kalanı maaş avansına dönüştü"), to: "" };
    case "iban_requested":
      return {
        title: t("{name}: IBAN değişikliği onay bekliyor", { name: n.data.subject_name ?? "" }),
        to: "onaylar",
      };
    case "iban_decided":
      return {
        title: n.data.approved
          ? t("IBAN değişikliğiniz onaylandı")
          : t("IBAN talebiniz reddedildi"),
        to: "profil",
      };
    case "advance_paid":
      return { title: t("Avansınız ödendi olarak işaretlendi"), to: "" };
    case "asset_assigned":
      return {
        title: t("Size zimmet verildi: {title}", { title: n.data.title ?? "" }),
        to: "zimmet",
      };
    case "announcement_reminder":
      return {
        title: t("Duyuru hatırlatması: {title}", { title: n.data.title ?? "" }),
        to: "duyurular",
      };
    case "celebration":
      return {
        title: CELEBRATION_TEXT[n.data.celebration ?? ""] ?? t("Bugün kutlama var"),
        to: "duyurular",
      };
    case "support_session":
      return { title: t("Motivera destek ekibi panelinize girdi"), to: "destek-erisimi" };
    case "test":
      return { title: t("Deneme bildirimi: bildirimler çalışıyor"), to: "" };
    case "task_assigned":
      return {
        title: t("Sizden bir işlem bekleniyor: {title}", { title: n.data.title ?? "" }),
        to: "onaylar",
      };
    case "task_reminder":
      return {
        title: t("Hatırlatma: {title} sizi bekliyor", { title: n.data.title ?? "" }),
        to: "onaylar",
      };
    case "flow_message":
      if (!n.data.flow_name)
        return { title: n.data.heading ?? t("Yeni mesaj"), text: n.data.text, to: "" };
      return {
        title: `${n.data.heading ?? t("Yeni mesaj")} (${flow}${n.data.own ? "" : who})`,
        text: n.data.text,
        to: n.data.own ? "talepler" : "",
      };
    case "request_completed":
      return { title: t("{request} tamamlandı", { request: yours(flow) }), to: "talepler" };
    case "request_withdrawn":
      return { title: t("Talep geri çekildi: {flow}{who}", { flow, who }), to: "onaylar" };
    case "congratulation":
      return {
        title: t("{name} sizi kutladı", {
          name: n.data.subject_name ?? t("Bir çalışma arkadaşınız"),
        }),
        text: CONGRATULATION_TEXT[n.data.message ?? ""],
        to: "",
      };
    case "account_deletion":
      return {
        title: t("Hesabını siliyor: {name}", { name: n.data.subject_name ?? t("Bir çalışan") }),
        text: n.data.delete_after
          ? t("Giriş hesabı {date} tarihinde silinecek. Personel kartı ve talepleri sizde kalır.", {
              date: new Date(n.data.delete_after).toLocaleDateString(dateLocale(), {
                day: "numeric",
                month: "long",
              }),
            })
          : t("Giriş hesabı 7 gün içinde silinecek. Personel kartı ve talepleri sizde kalır."),
        to: `personel/${n.data.subject_id ?? ""}`,
      };
    case "owner_offer":
      return {
        title: t("Firma sahipliği size devredilmek isteniyor"),
        text: t("Kabul etmek ya da reddetmek için Firma profili sayfasını açın."),
        to: "firma",
      };
    case "owner_declined":
      return { title: t("Sahiplik devri kabul edilmedi, firmanın sahibi sizsiniz"), to: "firma" };
    case "owner_changed":
      return {
        title: n.data.own
          ? t("Artık firmanın sahibi sizsiniz")
          : t("Firma sahipliği devredildi: {subject_name}", {
              subject_name: n.data.subject_name ?? t("yeni sahip"),
            }),
        to: "firma",
      };
    case "flow_failed":
      return { title: t("Akış durdu: {flow}. Kontrol etmeniz gerekiyor", { flow }), to: "" };
    default:
      // A kind added on the server after this page was opened.
      return { title: t("Yeni bildirim: {flow}", { flow }), to: "" };
  }
}
