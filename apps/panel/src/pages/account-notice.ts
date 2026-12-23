import { bffPost, currentSession } from "../lib/supabase";

export type Notice = "sent" | "no_email" | "send_failed";

/** Toast text for a temporary-code notice (doc §6). */
export const NOTICE: Record<Notice, { title: string; description: string; ok: boolean }> = {
  sent: { title: "Geçici kod gönderildi", description: "Kod 7 gün geçerli.", ok: true },
  no_email: {
    title: "Bildirim gönderilemedi: e-posta yok",
    description: "Hesap açıldı. Kod için karta e-posta ekleyip yeniden gönderin.",
    ok: false,
  },
  send_failed: {
    title: "Bildirim gönderilemedi",
    description: "Hesap açıldı. Karttan yeni geçici kod gönderebilirsiniz.",
    ok: false,
  },
};

export const ACCOUNT_ERRORS: Record<string, string> = {
  "0": "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  "403": "Bu işlem için yetkiniz yok.",
  "429": "Kısa sürede çok fazla istek gönderildi. Biraz sonra tekrar deneyin.",
  "503": "Hesap işlemleri şu an kullanılamıyor. Biraz sonra tekrar deneyin.",
  account_conflict: "Bu e-posta veya telefon başka bir hesaba ait.",
  phone_missing: "Önce karta cep telefonu ekleyip kaydedin.",
  phone_taken: "Karttaki numara başka bir hesapta kayıtlı. Numarayı kontrol edin.",
};

/** POST to the BFF with the panel session. */
export async function accountPost<T>(path: string, body: unknown = {}) {
  return bffPost<T & { error?: string }>(path, body, (await currentSession())?.access_token);
}
