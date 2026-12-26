import { t } from "@motivera/ui/i18n";
import { bffPost, currentSession } from "../lib/supabase";

export type Notice = "sent" | "no_email" | "send_failed";

/** Toast text for a temporary-code notice (doc §6). */
export const NOTICE: Record<Notice, { title: string; description: string; ok: boolean }> = {
  sent: { title: t("Geçici kod gönderildi"), description: t("Kod 7 gün geçerli."), ok: true },
  no_email: {
    title: t("Bildirim gönderilemedi: e-posta yok"),
    description: t("Hesap açıldı. Kod için karta e-posta ekleyip yeniden gönderin."),
    ok: false,
  },
  send_failed: {
    title: t("Bildirim gönderilemedi"),
    description: t("Hesap açıldı. Karttan yeni geçici kod gönderebilirsiniz."),
    ok: false,
  },
};

export const ACCOUNT_ERRORS: Record<string, string> = {
  "0": t("Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin."),
  "403": t("Bu işlem için yetkiniz yok."),
  "429": t("Kısa sürede çok fazla istek gönderildi. Biraz sonra tekrar deneyin."),
  "503": t("Hesap işlemleri şu an kullanılamıyor. Biraz sonra tekrar deneyin."),
  account_conflict: t("Bu e-posta veya telefon başka bir hesaba ait."),
  phone_missing: t("Önce karta cep telefonu ekleyip kaydedin."),
  phone_taken: t("Karttaki numara başka bir hesapta kayıtlı. Numarayı kontrol edin."),
};

/** POST to the BFF with the panel session. */
export async function accountPost<T>(path: string, body: unknown = {}) {
  return bffPost<T & { error?: string }>(path, body, (await currentSession())?.access_token);
}
