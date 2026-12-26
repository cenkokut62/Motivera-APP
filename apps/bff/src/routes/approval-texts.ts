/** The approval page's own words. What the firm wrote (flow, field labels, values) stays as written. */
const LANGS = ["en", "de", "fr", "es"] as const;

/** [en, de, fr, es] */
const TEXTS = {
  Onay: ["Approval", "Genehmigung", "Validation", "Aprobación"],
  Onaylandı: ["Confirmed", "Bestätigt", "Confirmé", "Confirmado"],
  "Ek dosya var (panelde açılır)": [
    "Has an attachment (opens in the panel)",
    "Mit Anhang (im Portal zu öffnen)",
    "Pièce jointe (à ouvrir dans l'espace web)",
    "Tiene un archivo adjunto (se abre en el panel)",
  ],
  "limit üstü": ["over the limit", "über dem Limit", "hors plafond", "supera el límite"],
  Toplam: ["Total", "Summe", "Total", "Total"],
  "Bu bağlantı artık geçerli değil": [
    "This link is no longer valid",
    "Dieser Link ist nicht mehr gültig",
    "Ce lien n'est plus valable",
    "Este enlace ya no es válido",
  ],
  "Karar verilmiş, süresi dolmuş ya da bu iş artık onay beklemiyor olabilir. Bekleyen onaylarınızı Motivera panelindeki Onay kutusunda görebilirsiniz.":
    [
      "It may already be decided, expired or no longer waiting. Your pending approvals are in the Approvals inbox of the Motivera panel.",
      "Vielleicht wurde bereits entschieden, die Frist ist abgelaufen oder es wartet nichts mehr. Offene Genehmigungen finden Sie im Genehmigungseingang des Motivera-Portals.",
      "La décision a peut-être déjà été prise, le délai a expiré ou rien n'est plus en attente. Vos validations en attente sont dans la boîte Validations de l'espace Motivera.",
      "Puede que ya esté decidido, haya caducado o no espere aprobación. Sus aprobaciones pendientes están en la bandeja de Aprobaciones del panel de Motivera.",
    ],
  "Bir çalışan": ["An employee", "Eine Person", "Un salarié", "Una persona"],
  "{who} için kararınızı bekliyor": [
    "Waiting for your decision for {who}",
    "Wartet auf Ihre Entscheidung zu {who}",
    "Attend votre décision pour {who}",
    "Espera su decisión sobre {who}",
  ],
  "Açıklama (isteğe bağlı)": [
    "Comment (optional)",
    "Kommentar (optional)",
    "Commentaire (facultatif)",
    "Comentario (opcional)",
  ],
  Onayla: ["Approve", "Genehmigen", "Valider", "Aprobar"],
  Reddet: ["Reject", "Ablehnen", "Refuser", "Rechazar"],
  "Karar verilemedi": [
    "The decision was not saved",
    "Entscheidung nicht möglich",
    "Décision impossible",
    "No se pudo decidir",
  ],
  "Bir sorun oluştu": [
    "Something went wrong",
    "Etwas ist schiefgelaufen",
    "Un problème est survenu",
    "Algo ha fallado",
  ],
  Onayladınız: ["Approved", "Genehmigt", "Validé", "Aprobado"],
  Reddettiniz: ["Rejected", "Abgelehnt", "Refusé", "Rechazado"],
  "Kararınız kaydedildi. Bu sayfayı kapatabilirsiniz.": [
    "Your decision is saved. You can close this page.",
    "Ihre Entscheidung wurde gespeichert. Sie können die Seite schließen.",
    "Votre décision est enregistrée. Vous pouvez fermer cette page.",
    "Su decisión se ha guardado. Puede cerrar esta página.",
  ],
} satisfies Record<string, [string, string, string, string]>;

export function pageLang(value: string | undefined) {
  return LANGS.find((l) => l === value) ?? "tr";
}

export function word(lang: string, text: keyof typeof TEXTS) {
  const i = LANGS.indexOf(lang as (typeof LANGS)[number]);
  return i < 0 ? text : TEXTS[text][i]!;
}
