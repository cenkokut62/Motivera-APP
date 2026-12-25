export type NotificationKind =
  | "approval_requested"
  | "approval_reminder"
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
  | "training_expiring"
  | "survey_open"
  | "performance_stage"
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
  | "task_assigned"
  | "task_reminder";

const CELEBRATION_TEXT: Record<string, string> = {
  birthday: "Bugün doğum günü olan çalışma arkadaşlarınız var",
  hire: "Aramıza yeni katılan çalışma arkadaşlarınız var",
  anniversary: "Bugün çalışma yıl dönümü olan arkadaşlarınız var",
};

/** The fixed messages a colleague can choose (private.congratulate). */
const CONGRATULATION_TEXT: Record<string, string> = {
  happy_birthday: "İyi ki doğdun",
  congrats: "Tebrikler",
  welcome: "Aramıza hoş geldin",
  best_wishes: "En iyi dileklerimle",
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
  };
  created_at: string;
  read_at: string | null;
}

/** "Avans" → "Avans talebiniz", "Avans talebi" → "Avans talebiniz" (the mobile app words it the same way). */
const yours = (flow: string) => (/talebi$/i.test(flow) ? `${flow}niz` : `${flow} talebiniz`);

/** Title and the panel path a notification opens (doc §12); wording lives here, not in the database. */
export function describe(n: Pick<Notification, "kind" | "data">): {
  title: string;
  text?: string;
  to: string;
} {
  const flow = n.data.flow_name ?? "Talep";
  const who = n.data.subject_name ? ` · ${n.data.subject_name}` : "";
  switch (n.kind) {
    case "approval_requested":
      return { title: `Onayınızı bekliyor: ${flow}${who}`, to: "onaylar" };
    case "approval_reminder":
      return { title: `Hatırlatma, süresi doluyor: ${flow}${who}`, to: "onaylar" };
    case "approval_escalated":
      return { title: `Süresi doldu, üst onaylayıcıya geçti: ${flow}${who}`, to: "" };
    case "approval_decided":
      return {
        title: `${yours(flow)} ${n.data.decision === "approved" ? "onaylandı" : "reddedildi"}${n.data.auto ? " (süre dolduğu için otomatik)" : ""}`,
        to: "",
      };
    case "exception_offered":
      return {
        title: `${yours(flow)} şartlara uymuyor. İstisna isteyebilir ya da vazgeçebilirsiniz`,
        to: "talepler",
      };
    case "rules_rejected":
      return {
        title: n.data.expired
          ? `${yours(flow)}, istisna kararı verilmediği için reddedildi`
          : `${yours(flow)} şartları sağlamadığı için reddedildi`,
        to: "talepler",
      };
    case "announcement":
      return { title: `Yeni duyuru: ${n.data.title ?? ""}`, to: "duyurular" };
    case "document_expiring":
      return {
        title: `${n.data.expired ? "Evrakın süresi doldu" : "Evrakın süresi dolmak üzere"}: ${n.data.title ?? ""}`,
        to: "evrak",
      };
    case "document_reminder":
      return { title: `Evrak hatırlatması: ${n.data.title ?? ""}`, to: "evrak" };
    case "checklist_task":
      return { title: `Size yeni görev atandı: ${n.data.title ?? ""}`, to: "surecler" };
    case "checklist_overdue":
      return { title: `Geciken görevleriniz var: ${n.data.title ?? ""}`, to: "surecler" };
    case "checklist_comment":
      return {
        title: "Bir süreç görevine yorum yazıldı",
        to: `surecler?gorev=${n.data.task_id ?? ""}&liste=${n.data.run_id ?? ""}`,
      };
    case "report_ready":
      return {
        title: `Raporunuz hazır: ${n.data.title ?? ""}`,
        to: `raporlar?kayit=${n.data.report_id ?? ""}`,
      };
    case "document_ack":
      return { title: `Okumanız gereken evrak: ${n.data.title ?? ""}`, to: "evrak" };
    case "policy_published":
      return { title: `Yönetmelik yayınlandı: ${n.data.title ?? ""}`, to: "yonetmelikler" };
    case "advance_reminder":
      return n.data.team
        ? { title: `${n.data.subject_name}: seyahat avansı kapatılmadı`, to: "" }
        : { title: "Seyahat avansınızı masraf talebiyle kapatın", to: "talepler" };
    case "advance_document":
      return n.data.team
        ? { title: `${n.data.subject_name}: avans belgesi gecikti`, to: "" }
        : { title: "Avans belgenizi yükleyin ya da yetkiliye gösterin", to: "talepler" };
    case "advance_payment":
      return {
        title: n.data.late
          ? `${n.data.subject_name}: avans ödemesinin günü geçti`
          : `${n.data.subject_name}: ödenecek avans var`,
        to: "avanslar",
      };
    case "training_expiring": {
      const what = `${n.data.title}: sertifika süresi ${n.data.expired ? "doldu" : "doluyor"}`;
      return n.data.own
        ? { title: what, to: "" }
        : { title: `${n.data.subject_name}, ${what}`, to: "egitimler" };
    }
    case "performance_stage":
      return {
        title: `${n.data.title}: ${n.data.stage === "shared" ? "sonuçlar paylaşıldı" : "değerlendirme başladı"}`,
        to: "performans",
      };
    case "survey_open":
      return { title: `Anket açıldı: ${n.data.title}`, to: "anketler" };
    case "quota_over":
      return {
        title: `Paket sınırı aşıldı: ${n.data.items}`,
        to: "abonelik",
      };
    case "chat_mention":
      return { title: `${n.data.from} sizden bahsetti`, to: "sohbet" };
    case "advance_converted":
      return n.data.team
        ? { title: `${n.data.subject_name}: seyahat avansı maaş avansına dönüştü`, to: "" }
        : { title: "Seyahat avansınızın kalanı maaş avansına dönüştü", to: "" };
    case "iban_requested":
      return { title: `${n.data.subject_name}: IBAN değişikliği onay bekliyor`, to: "onaylar" };
    case "iban_decided":
      return {
        title: n.data.approved ? "IBAN değişikliğiniz onaylandı" : "IBAN talebiniz reddedildi",
        to: "profil",
      };
    case "advance_paid":
      return { title: "Avansınız ödendi olarak işaretlendi", to: "" };
    case "asset_assigned":
      return { title: `Size zimmet verildi: ${n.data.title ?? ""}`, to: "zimmet" };
    case "announcement_reminder":
      return { title: `Duyuru hatırlatması: ${n.data.title ?? ""}`, to: "duyurular" };
    case "celebration":
      return {
        title: CELEBRATION_TEXT[n.data.celebration ?? ""] ?? "Bugün kutlama var",
        to: "duyurular",
      };
    case "support_session":
      return { title: "Motivera destek ekibi panelinize girdi", to: "destek-erisimi" };
    case "test":
      return { title: "Deneme bildirimi: bildirimler çalışıyor", to: "" };
    case "task_assigned":
      return { title: `Sizden bir işlem bekleniyor: ${n.data.title ?? ""}`, to: "onaylar" };
    case "task_reminder":
      return { title: `Hatırlatma: ${n.data.title ?? ""} sizi bekliyor`, to: "onaylar" };
    case "flow_message":
      if (!n.data.flow_name)
        return { title: n.data.heading ?? "Yeni mesaj", text: n.data.text, to: "" };
      return {
        title: `${n.data.heading ?? "Yeni mesaj"} (${flow}${n.data.own ? "" : who})`,
        text: n.data.text,
        to: n.data.own ? "talepler" : "",
      };
    case "request_completed":
      return { title: `${yours(flow)} tamamlandı`, to: "talepler" };
    case "request_withdrawn":
      return { title: `Talep geri çekildi: ${flow}${who}`, to: "onaylar" };
    case "congratulation":
      return {
        title: `${n.data.subject_name ?? "Bir çalışma arkadaşınız"} sizi kutladı`,
        text: CONGRATULATION_TEXT[n.data.message ?? ""],
        to: "",
      };
    case "account_deletion":
      return {
        title: `Hesabını siliyor: ${n.data.subject_name ?? "Bir çalışan"}`,
        text: `Giriş hesabı ${n.data.delete_after ? new Date(n.data.delete_after).toLocaleDateString("tr-TR", { day: "numeric", month: "long" }) + " tarihinde" : "7 gün içinde"} silinecek. Personel kartı ve talepleri sizde kalır.`,
        to: `personel/${n.data.subject_id ?? ""}`,
      };
    case "owner_offer":
      return {
        title: "Firma sahipliği size devredilmek isteniyor",
        text: "Kabul etmek ya da reddetmek için Firma profili sayfasını açın.",
        to: "firma",
      };
    case "owner_declined":
      return { title: "Sahiplik devri kabul edilmedi, firmanın sahibi sizsiniz", to: "firma" };
    case "owner_changed":
      return {
        title: n.data.own
          ? "Artık firmanın sahibi sizsiniz"
          : `Firma sahipliği devredildi: ${n.data.subject_name ?? "yeni sahip"}`,
        to: "firma",
      };
    case "flow_failed":
      return { title: `Akış durdu: ${flow}. Kontrol etmeniz gerekiyor`, to: "" };
    default:
      // A kind added on the server after this page was opened.
      return { title: `Yeni bildirim: ${flow}`, to: "" };
  }
}
