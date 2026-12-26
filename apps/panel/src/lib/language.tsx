import { LanguageSelect, toast } from "@motivera/ui";
import { type Locale, isLocale, storeLocale, storedLocale, t } from "@motivera/ui/i18n";
import { supabase } from "./supabase";

/** Every label is read at load time, so a new language means a reload. */
function apply(locale: Locale) {
  storeLocale(locale);
  if (storedLocale() === locale) window.location.reload();
}

async function choose(locale: Locale, userId?: string) {
  if (userId) {
    const { error } = await supabase.from("user_profiles").update({ locale }).eq("user_id", userId);
    if (error) return toast.error(t("Dil kaydedilemedi, tekrar deneyin"));
  }
  apply(locale);
}

export function PanelLanguage({ userId, className }: { userId?: string; className?: string }) {
  return <LanguageSelect className={className} onChange={(l) => void choose(l, userId)} />;
}

/** The person's saved language wins over what this browser last showed. */
export async function followSavedLanguage(userId: string) {
  const { data } = await supabase
    .from("user_profiles")
    .select("locale")
    .eq("user_id", userId)
    .maybeSingle<{ locale: string | null }>();
  if (isLocale(data?.locale)) {
    if (data.locale !== storedLocale()) apply(data.locale);
  } else if (data && storedLocale() !== "tr") {
    // Chosen on the sign-in screen, before there was anyone to save it for.
    await supabase.from("user_profiles").update({ locale: storedLocale() }).eq("user_id", userId);
  }
}
