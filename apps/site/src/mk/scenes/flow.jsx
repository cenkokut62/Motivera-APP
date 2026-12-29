"use client";
// The text under a scene: what goes wrong today, the rule, what you get; then the ready template.
import { Cta } from "../fx";
import { link } from "../i18n/core";
import { k, t } from "./say";

const FLOW = {
  avans: [
    k("Avans isteyen kim, hak ediyor mu? Her seferinde dosyadan bakılıyor."),
    k("Şartlar ve sınırlar yönetmelik değerlerinizden okunur."),
    k("Talep doğru onaya gider ya da gerekçesiyle döner."),
    k("Maaş avansı akış şablonu panelde hazır."),
  ],
  izin: [
    k("Kaç günüm kaldı sorusu İK'ya geliyor."),
    k("Çalışma günü sayılır, bakiye yetmeyen talep gerekçesiyle döner."),
    k("Yönetici ekip takvimini görerek karar verir."),
    k("Yıllık izin akış şablonu panelde hazır."),
  ],
  zimmet: [
    k("Eşyanın kimde olduğu bir Excel satırında."),
    k("Teslimi alan onaylar. Hasarlı ya da eksik iadede not zorunlu."),
    k("Her kalemin güncel sahibi ve durumu kayıtta."),
    k("Toplu ekleme ve etiket basımı var."),
  ],
};

export function Flow({ id }) {
  if (!FLOW[id]) return null;
  const [problem, rule, result, ready] = FLOW[id];
  return (
    <section className="wrap sx-after">
      <div className="sx-flow3">
        {[
          [t("İş problemi"), problem],
          [t("Kural"), rule],
          [t("Çıktı"), result],
        ].map(([title, text]) => (
          <div key={title}>
            <h2>{title}</h2>
            <p>{t(text)}</p>
          </div>
        ))}
      </div>
      <div className="sx-end">
        <p>{t(ready)}</p>
        <Cta primary className="big-btn" href={link("kayit")}>
          {t("14 gün ücretsiz deneyin")}
        </Cta>
      </div>
    </section>
  );
}
