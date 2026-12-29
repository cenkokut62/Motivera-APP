import { t } from "@motivera/ui/i18n";
/** Top level of the card's navigation; the tabs under each keep their own ids (?sekme=…). */
const SECTIONS_OF_CARD = [
  { id: "ozet", label: t("Özet"), tabs: ["ozet"] },
  {
    id: "bilgiler",
    label: t("Bilgiler"),
    tabs: ["kimlik", "iletisim", "kisisel", "yasal", "egitim", "ek"],
  },
  {
    id: "is",
    label: t("İş"),
    tabs: ["organizasyon", "istihdam", "surecler", "zimmet", "kayitlar"],
  },
  { id: "hak", label: t("İzin ve ücret"), tabs: ["izin", "ucret", "avans"] },
  {
    id: "dosya",
    label: t("Dosya", undefined, "section"),
    tabs: ["belgeler", "saglik", "disiplin"],
  },
];

/** The sections holding at least one of the tabs this viewer has, each in its own order. */
export function cardSections(tabIds: string[]) {
  return SECTIONS_OF_CARD.map((s) => ({
    ...s,
    tabs: s.tabs.filter((t) => tabIds.includes(t)),
  })).filter((s) => s.tabs.length);
}
