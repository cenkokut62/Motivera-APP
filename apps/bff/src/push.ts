import { type ServerText, say } from "./i18n";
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
  /** approval_reminder: asked for by the requester, not by the deadline. */
  manual?: boolean;
}

/** Lock-screen text per notification kind: the firm's flow name at most, never a person or a form value. */
type S = (text: ServerText) => string;

const TEXT: Record<string, (flow: string, d: TextData, s: S) => [string, string]> = {
  approval_requested: (f, _d, s) => [s("Onayınız bekleniyor"), f],
  approval_reminder: (f, d, s) => [
    d.manual ? s("Onayınız hatırlatılıyor") : s("Onay süreniz dolmak üzere"),
    f,
  ],
  // What was written is read in the app.
  request_message: (f, _d, s) => [s("Bir talepte yeni mesaj var"), f],
  approval_escalated: (f, _d, s) => [
    s("Onay size devredildi"),
    `${f}: ${s("önceki onaylayıcı süresinde karar vermedi")}`,
  ],
  approval_decided: (f, d, s) => [
    d.decision === "approved" ? s("Talebiniz onaylandı") : s("Talebiniz reddedildi"),
    f,
  ],
  exception_offered: (f, _d, s) => [
    s("Talebiniz şartlara uymuyor"),
    `${f}: ${s("istisna isteyebilir ya da vazgeçebilirsiniz")}`,
  ],
  rules_rejected: (f, _d, s) => [s("Talebiniz reddedildi"), `${f}: ${s("şartlar sağlanmadı")}`],
  // The firm's own words may hold personal data: they are read in the app, not on the lock screen.
  // No flow name: a flow the person did not start, so nothing about a request.
  flow_message: (f, d, s) =>
    f
      ? [
          d.own === false ? s("Bir taleple ilgili mesaj var") : s("Talebinizle ilgili mesaj var"),
          `${f}: ${s("mesajı uygulamada okuyun")}`,
        ]
      : [s("Yeni mesajınız var"), s("Mesajı uygulamada okuyun")],
  request_completed: (f, _d, s) => [s("Talebiniz tamamlandı"), f],
  request_withdrawn: (f, _d, s) => [s("Onayınızı bekleyen talep geri çekildi"), f],
  // Who it is stays out of the lock screen.
  congratulation: (_f, _d, s) => [s("Yeni tebrikleriniz var"), s("Uygulamada okuyabilirsiniz")],
  account_deletion: (_f, _d, s) => [
    s("Hesap silme talebi"),
    s("Bir çalışan Motivera hesabını siliyor"),
  ],
  owner_offer: (_f, _d, s) => [
    s("Firma sahipliği size devredilmek isteniyor"),
    s("Web panelinde Firma profili sayfasından yanıtlayabilirsiniz"),
  ],
  owner_declined: (_f, _d, s) => [
    s("Sahiplik devri kabul edilmedi"),
    s("Firmanın sahibi sizsiniz"),
  ],
  owner_changed: (_f, _d, s) => [s("Firma sahibi değişti"), s("Sahiplik devri tamamlandı")],
  flow_failed: (f, _d, s) => [s("Bir akış durdu"), `${f}: ${s("kontrol etmeniz gerekiyor")}`],
  announcement: (t, _d, s) => [s("Yeni duyuru"), t],
  document_expiring: (t, _d, s) => [s("Evrakın geçerlilik süresini kontrol edin"), t],
  document_reminder: (t, _d, s) => [s("Okumanız gereken evrak (hatırlatma)"), t],
  checklist_task: (t, _d, s) => [s("Size yeni görev atandı"), t],
  // The firm's own title stays out of the lock screen.
  task_assigned: (_f, _d, s) => [s("Sizden bir işlem bekleniyor"), s("Ayrıntı uygulamada")],
  // What it is about stays out of the lock screen.
  defence_requested: (_f, _d, s) => [s("Sizden bir işlem bekleniyor"), s("Ayrıntı uygulamada")],
  task_reminder: (_f, _d, s) => [s("Bir görev sizi bekliyor"), s("Süre dolmadan yanıtlayın")],
  checklist_overdue: (t, _d, s) => [s("Geciken görevleriniz var"), t],
  checklist_comment: (t, _d, s) => [s("Bir süreç görevine yorum yazıldı"), t],
  // The name is the person's own text, so it stays out of the push.
  report_ready: (_f, _d, s) => [
    s("Raporunuz hazır"),
    s("Panelde Raporlar sayfasından açabilirsiniz"),
  ],
  support_session: (_f, _d, s) => [
    s("Destek ekibi panelinize girdi"),
    s("Ne yapıldığını panelde Destek erişimi sayfasından görebilirsiniz"),
  ],
  document_ack: (t, _d, s) => [s("Okumanız gereken evrak"), t],
  policy_published: (t, _d, s) => [s("Yönetmelik yayınlandı"), t],
  policy_reminder: (t, _d, s) => [s("Onayınızı bekleyen bir yönetmelik var"), t],
  policy_review: (t, _d, s) => [s("Yönetmeliği gözden geçirme zamanı"), t],
  advance_reminder: (_f, _d, s) => [
    s("Seyahat avansı kapatılmayı bekliyor"),
    s("Ayrıntı uygulamada"),
  ],
  advance_payment: (_f, _d, s) => [s("Avans ödemesi bekliyor"), s("Ayrıntı panelde")],
  performance_stage: (t, _d, s) => [s("Performans döneminde yeni aşama"), t],
  performance_reminder: (t, _d, s) => [s("Performans döneminde sizi bekleyen iş var"), t],
  survey_open: (t, _d, s) => [s("Yanıtınızı bekleyen bir anket var"), t],
  survey_reminder: (t, _d, s) => [s("Anket yanıtınızı bekliyor"), t],
  training_expiring: (t, _d, s) => [s("Sertifika süresini kontrol edin"), t],
  advance_converted: (_f, _d, s) => [
    s("Seyahat avansı maaş avansına dönüştü"),
    s("Ayrıntı uygulamada"),
  ],
  advance_document: (_f, _d, s) => [s("Avans belgesi bekleniyor"), s("Ayrıntı uygulamada")],
  iban_requested: (_f, _d, s) => [
    s("IBAN değişikliği onay bekliyor"),
    s("Panelde Onay kutusundan bakabilirsiniz"),
  ],
  iban_decided: (_f, _d, s) => [s("IBAN talebiniz sonuçlandı"), s("Ayrıntı uygulamada")],
  advance_paid: (_f, _d, s) => [s("Avansınız ödendi olarak işaretlendi"), s("Ayrıntı uygulamada")],
  asset_assigned: (t, _d, s) => [s("Size zimmet verildi"), t],
  announcement_reminder: (t, _d, s) => [s("Duyuru hatırlatması"), t],
  // data.title carries the kind (birthday | hire | anniversary); texts hold no names.
  celebration: (k, _d, s) => [
    s("Bugün kutlama var"),
    k === "birthday"
      ? s("Bugün doğum günü olan çalışma arkadaşlarınız var")
      : k === "hire"
        ? s("Aramıza yeni katılan çalışma arkadaşlarınız var")
        : s("Bugün çalışma yıl dönümü olan arkadaşlarınız var"),
  ],
  test: (_f, _d, s) => [s("Deneme bildirimi"), s("Motivera bildirimleri bu cihazda çalışıyor")],
};

/** Titles the database fills with its own Turkish words ("3 görev", "Yeni yorum"). */
function ownWords(title: string, lang: string | null | undefined) {
  if (title === "Yeni yorum" || title === "Talep") return say(lang, title);
  return title.replace(/^(\d+) görev$/, (_, n: string) => `${n} ${say(lang, "görev")}`);
}

export function pushText(kind: string, flowName: string, data: TextData, lang?: string | null) {
  const s: S = (text) => say(lang, text);
  return TEXT[kind]?.(ownWords(flowName, lang), data, s) ?? null;
}
