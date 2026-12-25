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
      // All runs share one queue worker: a hanging request must not hold up the next ones.
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify(messages.map((m) => ({ ...m, sound: "default", priority: "high" }))),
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

/** Expo takes at most 100 messages per request and 600 per second per project. */
export const PUSH_BATCH = 100;
const BATCH_MS = 200;

/** Sends any number of messages in batches; one result per message, a failed batch as its error. */
export async function sendAll(sendPush: SendPush, messages: PushMessage[]): Promise<string[]> {
  const send = async (batch: PushMessage[]): Promise<string[]> => {
    try {
      return await sendPush(batch);
    } catch (err) {
      const error = (err as Error).message;
      // Expo refuses a whole request for one bad message (e.g. a token of another project): halve it to spare the rest.
      if (batch.length === 1 || !/HTTP 400$/.test(error)) return batch.map(() => error);
      const half = batch.length >> 1;
      return [...(await send(batch.slice(0, half))), ...(await send(batch.slice(half)))];
    }
  };
  const results: string[] = [];
  for (let i = 0; i < messages.length; i += PUSH_BATCH) {
    if (i > 0) await new Promise((r) => setTimeout(r, BATCH_MS));
    results.push(...(await send(messages.slice(i, i + PUSH_BATCH))));
  }
  return results;
}

interface TextData {
  decision?: string;
  /** flow_message: false when it is about somebody else's request. */
  own?: boolean;
}

/** Lock-screen text per notification kind: the firm's flow name at most, never a person or a form value. */
const TEXT: Record<string, (flow: string, d: TextData) => [string, string]> = {
  approval_requested: (f) => ["Onayınız bekleniyor", f],
  approval_reminder: (f) => ["Onay süreniz dolmak üzere", f],
  approval_escalated: (f) => [
    "Onay size devredildi",
    `${f}: önceki onaylayıcı süresinde karar vermedi`,
  ],
  approval_decided: (f, d) => [
    d.decision === "approved" ? "Talebiniz onaylandı" : "Talebiniz reddedildi",
    f,
  ],
  exception_offered: (f) => [
    "Talebiniz şartlara uymuyor",
    `${f}: istisna isteyebilir ya da vazgeçebilirsiniz`,
  ],
  rules_rejected: (f) => ["Talebiniz reddedildi", `${f}: şartlar sağlanmadı`],
  // The firm's own words may hold personal data: they are read in the app, not on the lock screen.
  // No flow name: a flow the person did not start, so nothing about a request.
  flow_message: (f, d) =>
    f
      ? [
          d.own === false ? "Bir taleple ilgili mesaj var" : "Talebinizle ilgili mesaj var",
          `${f}: mesajı uygulamada okuyun`,
        ]
      : ["Yeni mesajınız var", "Mesajı uygulamada okuyun"],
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
  flow_failed: (f) => ["Bir akış durdu", `${f}: kontrol etmeniz gerekiyor`],
  announcement: (t) => ["Yeni duyuru", t],
  document_expiring: (t) => ["Evrakın geçerlilik süresini kontrol edin", t],
  document_reminder: (t) => ["Okumanız gereken evrak (hatırlatma)", t],
  checklist_task: (t) => ["Size yeni görev atandı", t],
  // The firm's own title stays out of the lock screen.
  task_assigned: () => ["Sizden bir işlem bekleniyor", "Ayrıntı uygulamada"],
  task_reminder: () => ["Bir görev sizi bekliyor", "Süre dolmadan yanıtlayın"],
  checklist_overdue: (t) => ["Geciken görevleriniz var", t],
  checklist_comment: (t) => ["Bir süreç görevine yorum yazıldı", t],
  // The name is the person's own text, so it stays out of the push.
  report_ready: () => ["Raporunuz hazır", "Panelde Raporlar sayfasından açabilirsiniz"],
  support_session: () => [
    "Destek ekibi panelinize girdi",
    "Ne yapıldığını panelde Destek erişimi sayfasından görebilirsiniz",
  ],
  document_ack: (t) => ["Okumanız gereken evrak", t],
  policy_published: (t) => ["Yönetmelik yayınlandı", t],
  advance_reminder: () => ["Seyahat avansı kapatılmayı bekliyor", "Ayrıntı uygulamada"],
  advance_payment: () => ["Avans ödemesi bekliyor", "Ayrıntı panelde"],
  performance_stage: (t) => ["Performans döneminde yeni aşama", t],
  survey_open: (t) => ["Yanıtınızı bekleyen bir anket var", t],
  training_expiring: (t) => ["Sertifika süresini kontrol edin", t],
  advance_converted: () => ["Seyahat avansı maaş avansına dönüştü", "Ayrıntı uygulamada"],
  advance_document: () => ["Avans belgesi bekleniyor", "Ayrıntı uygulamada"],
  iban_requested: () => [
    "IBAN değişikliği onay bekliyor",
    "Panelde Onay kutusundan bakabilirsiniz",
  ],
  iban_decided: () => ["IBAN talebiniz sonuçlandı", "Ayrıntı uygulamada"],
  advance_paid: () => ["Avansınız ödendi olarak işaretlendi", "Ayrıntı uygulamada"],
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

export function pushText(kind: string, flowName: string, data: TextData) {
  return TEXT[kind]?.(flowName, data) ?? null;
}
