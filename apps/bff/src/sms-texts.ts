/**
 * SMS in the reader's language. The four translations stay inside the GSM 7-bit alphabet (no ç, ê, ô,
 * á, í, ó, ú, curly quotes): one letter outside it cuts a segment from 160 to 70 characters.
 */
type Lang = string | null | undefined;

const of = <T>(lang: Lang, tr: T, others: Record<"en" | "de" | "fr" | "es", T>): T =>
  others[lang as keyof typeof others] ?? tr;

export const resetCodeSms = (lang: Lang, firm: string, code: string) =>
  of(
    lang,
    `${firm} personel hesabınız için şifre yenileme kodunuz: ${code} (30 dakika geçerli). Kodu kimseyle paylaşmayın.`,
    {
      en: `${firm}: your password reset code is ${code} (valid 30 minutes). Do not share it.`,
      de: `${firm}: Ihr Code zum Zurücksetzen des Passworts: ${code} (30 Minuten gültig). Nicht weitergeben.`,
      fr: `${firm}: votre code de réinitialisation: ${code} (valable 30 minutes). Ne le partagez pas.`,
      es: `${firm}: su clave para cambiar la contraseña: ${code} (30 minutos). No la comparta.`,
    },
  );

export const tempCodeSms = (lang: Lang, firm: string, code: string) =>
  of(
    lang,
    `${firm} personel hesabınız için yeni geçici kodunuz: ${code} (7 gün geçerli). Kodu kimseyle paylaşmayın.`,
    {
      en: `${firm}: your new temporary code is ${code} (valid 7 days). Do not share it.`,
      de: `${firm}: Ihr neuer vorläufiger Code: ${code} (7 Tage gültig). Nicht weitergeben.`,
      fr: `${firm}: votre nouveau code provisoire: ${code} (valable 7 jours). Ne le partagez pas.`,
      es: `${firm}: su nueva clave temporal: ${code} (vale una semana). No la comparta.`,
    },
  );

export const accountDeletedSms = (lang: Lang) =>
  of(lang, "Motivera hesabınız talebiniz üzerine silindi. Personel kaydınız firmanızda kalır.", {
    en: "Your Motivera account was deleted at your request. Your employee record stays with your company.",
    de: "Ihr Motivera-Konto wurde auf Ihren Wunsch gelöscht. Ihre Personalakte bleibt bei Ihrer Firma.",
    fr: "Votre compte Motivera a été supprimé à votre demande. Votre fiche salarié reste dans votre entreprise.",
    es: "Su cuenta de Motivera se ha eliminado por solicitud suya. Su ficha sigue en su empresa.",
  });

export const approvalSms = (lang: Lang, who: string, flow: string, url: string) =>
  of(lang, `Motivera: ${who} için "${flow}" onayınızı bekliyor. ${url}`, {
    en: `Motivera: "${flow}" for ${who} is waiting for your approval. ${url}`,
    de: `Motivera: "${flow}" für ${who} wartet auf Ihre Genehmigung. ${url}`,
    fr: `Motivera: "${flow}" pour ${who} attend votre validation. ${url}`,
    es: `Motivera: "${flow}" de ${who} espera su visto bueno. ${url}`,
  });

export const reminderSms = (lang: Lang, flow: string, url: string) =>
  of(lang, `Motivera: "${flow}" için yanıt süresi doluyor. ${url}`, {
    en: `Motivera: the time to answer "${flow}" is running out. ${url}`,
    de: `Motivera: die Frist für "${flow}" läuft ab. ${url}`,
    fr: `Motivera: le délai pour "${flow}" arrive à sa fin. ${url}`,
    es: `Motivera: vence el plazo para responder "${flow}". ${url}`,
  });
