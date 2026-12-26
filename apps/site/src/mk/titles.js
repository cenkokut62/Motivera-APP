// Page title and description, shared by the server's metadata and the client's navigation.
import { F, DOCS } from "./data";
import { UI } from "./help";
import { tr } from "./i18n/core";

const HOME = [
  "Motivera: İK ve onay süreçleri tek panelde",
  "Personel, talep ve onay süreçleri tek panelde ve telefonda.",
];
const PAGES = {
  fiyat: [UI.priceTitle, UI.priceLead],
  guven: [UI.secTitle, UI.secLead],
  sss: [UI.helpTitle, UI.helpLead],
};

function parts(id, lang) {
  if (F[id]) return [`${tr(F[id].name, lang)} | Motivera`, tr(F[id].lead, lang)];
  if (PAGES[id]) return [`${tr(PAGES[id][0], lang)} | Motivera`, tr(PAGES[id][1], lang)];
  const doc = id.startsWith("y/") && DOCS.find(([k]) => k === id.slice(2));
  return doc
    ? [`${tr(doc[1], lang)} | Motivera`, tr(HOME[1], lang)]
    : [tr(HOME[0], lang), tr(HOME[1], lang)];
}
export const titleOf = (id, lang) => parts(id, lang)[0];
export const descriptionOf = (id, lang) => parts(id, lang)[1];
