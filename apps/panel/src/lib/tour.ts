import { t } from "@motivera/ui/i18n";
/** A short walk through the panel frame. Steps whose element is not on screen (narrow window) are left out. */
export async function startTour() {
  const [{ driver }] = await Promise.all([
    import("driver.js"),
    import("driver.js/dist/driver.css"),
  ]);
  const steps = [
    [
      `nav[aria-label="${t("Ana menü")}"]`,
      t("Menü"),
      t("Bütün bölümler burada. Yetkiniz olanları görürsünüz."),
    ],
    ['[data-tour="arama"] > *', t("Arama"), t("Kişi, sayfa ya da kayıt arayın.")],
    ['[aria-label^="Hesap:"]', t("Hesabınız"), t("Profiliniz, güvenlik ayarlarınız ve çıkış.")],
  ]
    .filter(([selector]) => document.querySelector(selector!)?.getClientRects().length)
    .map(([element, title, description]) => ({ element, popover: { title, description } }));
  driver({
    steps,
    showProgress: true,
    animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    nextBtnText: t("İleri"),
    prevBtnText: t("Geri"),
    doneBtnText: t("Bitti"),
    progressText: "{{current}} / {{total}}",
  }).drive();
}
