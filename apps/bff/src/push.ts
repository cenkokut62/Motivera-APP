export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
}

/** Result per message, in order: ok, or the token is dead (drop it), or a short error code. */
export type SendPush = (messages: PushMessage[]) => Promise<("ok" | "dead" | string)[]>;

/** Expo push API; null when disabled. EXPO_ACCESS_TOKEN is optional (needed only if the Expo project enforces it). */
export function createPusher(accessToken: string | undefined, enabled = true): SendPush | null {
  if (!enabled) return null;
  return async (messages) => {
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(messages.map((m) => ({ ...m, sound: "default" }))),
    });
    // Never log tokens or texts (CLAUDE.md rule 10).
    if (!res.ok) throw new Error(`expo push: HTTP ${res.status}`);
    const body = (await res.json()) as {
      data?: { status: string; details?: { error?: string } }[];
    };
    return messages.map((_, i) => {
      const t = body.data?.[i];
      if (t?.status === "ok") return "ok";
      return t?.details?.error === "DeviceNotRegistered"
        ? "dead"
        : (t?.details?.error ?? "no_ticket");
    });
  };
}

/** Lock-screen text per notification kind: the firm's flow name at most, never a person or a form value. */
const TEXT: Record<string, (flow: string, d: { decision?: string }) => [string, string]> = {
  approval_requested: (f) => ["Onayınızı bekleyen talep", f],
  approval_reminder: (f) => ["Onay süreniz dolmak üzere", f],
  approval_escalated: (f) => ["Size devredilen onay", f],
  approval_decided: (f, d) => [
    d.decision === "approved" ? "Talebiniz onaylandı" : "Talebiniz reddedildi",
    f,
  ],
  exception_offered: (f) => ["İstisna isteyebilirsiniz", f],
  rules_rejected: (f) => ["Talebiniz şartlar nedeniyle reddedildi", f],
  // The firm's own words may hold personal data: they are read in the app, not on the lock screen.
  flow_message: (f) => ["Yeni bildiriminiz var", f],
  request_completed: (f) => ["Talebiniz tamamlandı", f],
  request_withdrawn: (f) => ["Onayınızı bekleyen talep geri çekildi", f],
  // Who it is stays out of the lock screen.
  congratulation: () => ["Yeni tebrikleriniz var", "Uygulamada okuyabilirsiniz"],
  account_deletion: () => ["Hesap silme talebi", "Bir çalışan Motivera hesabını siliyor"],
  owner_offer: () => [
    "Firma sahipliği size devredilmek isteniyor",
    "Web panelinde Firma profili sayfasından yanıtlayabilirsiniz",
  ],
  owner_declined: () => ["Sahiplik devri kabul edilmedi", "Firmanın sahibi sizsiniz"],
  owner_changed: () => ["Firma sahibi değişti", "Sahiplik devri tamamlandı"],
  flow_failed: (f) => ["Bir akış durdu", f],
  announcement: (t) => ["Yeni duyuru", t],
  document_expiring: (t) => ["Evrak geçerlilik süresi", t],
  document_reminder: (t) => ["Okumanız gereken evrak (hatırlatma)", t],
  checklist_task: (t) => ["Size yeni görev atandı", t],
  checklist_overdue: (t) => ["Geciken görevleriniz var", t],
  checklist_comment: (t) => ["Bir süreç görevine yorum yazıldı", t],
  // The name is the person's own text, so it stays out of the push.
  report_ready: () => ["Raporunuz hazır", "Panelde Raporlar sayfasından açabilirsiniz"],
  support_session: () => [
    "Destek ekibi panelinize girdi",
    "Ne yapıldığını panelde Destek erişimi sayfasından görebilirsiniz",
  ],
  document_ack: (t) => ["Okumanız gereken evrak", t],
  asset_assigned: (t) => ["Size zimmet verildi", t],
  announcement_reminder: (t) => ["Duyuru hatırlatması", t],
  // data.title carries the kind (birthday | hire | anniversary); texts hold no names.
  celebration: (k) => [
    "Bugün kutlama var",
    k === "birthday"
      ? "Bugün doğum günü olan çalışma arkadaşlarınız var"
      : k === "hire"
        ? "Aramıza yeni katılan çalışma arkadaşlarınız var"
        : "Bugün çalışma yıl dönümü olan arkadaşlarınız var",
  ],
  test: () => ["Deneme bildirimi", "Motivera bildirimleri bu cihazda çalışıyor"],
};

export function pushText(kind: string, flowName: string, data: { decision?: string }) {
  return TEXT[kind]?.(flowName, data) ?? null;
}
