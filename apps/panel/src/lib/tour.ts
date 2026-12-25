/** A short walk through the panel frame. Steps whose element is not on screen (narrow window) are left out. */
export async function startTour() {
  const [{ driver }] = await Promise.all([
    import("driver.js"),
    import("driver.js/dist/driver.css"),
  ]);
  const steps = [
    ['nav[aria-label="Ana menü"]', "Menü", "Bütün bölümler burada. Yetkiniz olanları görürsünüz."],
    ['[data-tour="arama"]', "Arama", "Kişi, sayfa ya da kayıt arayın."],
    ['[data-tour="destek"]', "Destek", "Sorunuzu bize yazın, yardım yazılarını okuyun."],
    ['[aria-label^="Hesap:"]', "Hesabınız", "Profiliniz, güvenlik ayarlarınız ve çıkış."],
  ]
    .filter(([selector]) => document.querySelector(selector!)?.getClientRects().length)
    .map(([element, title, description]) => ({ element, popover: { title, description } }));
  driver({
    steps,
    showProgress: true,
    animate: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    nextBtnText: "İleri",
    prevBtnText: "Geri",
    doneBtnText: "Bitti",
    progressText: "{{current}} / {{total}}",
  }).drive();
}
