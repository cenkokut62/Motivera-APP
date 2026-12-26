import { t } from "@motivera/ui/i18n";
/** A readable name for a sign-in from its User-Agent. The mobile app sends its HTTP library's, not a device model. */
export function deviceName(ua: string | null): { name: string; phone: boolean } {
  const s = ua ?? "";
  if (/^okhttp\//.test(s)) return { name: t("Motivera mobil, Android"), phone: true };
  if (/CFNetwork/.test(s)) return { name: t("Motivera mobil, iPhone"), phone: true };
  const os = /iPhone/.test(s)
    ? "iPhone"
    : /iPad/.test(s)
      ? "iPad"
      : /Android/.test(s)
        ? "Android"
        : /Windows/.test(s)
          ? "Windows"
          : /Mac OS X/.test(s)
            ? "Mac"
            : /Linux/.test(s)
              ? "Linux"
              : null;
  const browser = /Edg(e|A|iOS)?\//.test(s)
    ? "Edge"
    : /OPR\//.test(s)
      ? "Opera"
      : /Firefox\/|FxiOS/.test(s)
        ? "Firefox"
        : /Chrome\/|CriOS/.test(s)
          ? "Chrome"
          : /Safari\//.test(s)
            ? "Safari"
            : null;
  return {
    name: [browser, os].filter(Boolean).join(", ") || t("Bilinmeyen cihaz"),
    phone: /iPhone|Android.*Mobile/.test(s),
  };
}
