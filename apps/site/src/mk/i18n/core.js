// Turkish text is the key. shortcut: translation happens in a JSX wrapper, apps/site should call t() explicitly.
import BASE from "./dict";
import { ROWS } from "../help";
import SCENE_ROWS from "../scenes/dict";

const DICT = [...ROWS, ...SCENE_ROWS, ...BASE];

export const LANGS = [
  ["tr", "Türkçe"],
  ["en", "English"],
  ["de", "Deutsch"],
  ["fr", "Français"],
  ["es", "Español"],
];
export const SIGNUP = "https://panel.motivera.app/kayit";
export const LOGIN = "https://panel.motivera.app";

// id: [tr, en, de, fr, es]
const SLUGS = {
  ozellikler: ["ozellikler", "features", "funktionen", "fonctionnalites", "funciones"],
  yolculuk: [
    "nasil-calisir",
    "how-it-works",
    "so-funktionierts",
    "fonctionnement",
    "como-funciona",
  ],
  roller: ["roller", "roles", "rollen", "roles", "roles"],
  guven: ["guven", "trust", "vertrauen", "confiance", "confianza"],
  fiyat: ["fiyatlar", "pricing", "preise", "tarifs", "precios"],
  sss: ["sik-sorulanlar", "faq", "haeufige-fragen", "questions", "preguntas"],
  akis: [
    "onay-akislari",
    "approval-flows",
    "genehmigungsablaeufe",
    "circuits-de-validation",
    "flujos-de-aprobacion",
  ],
  izin: [
    "izin-yonetimi",
    "leave-management",
    "urlaubsverwaltung",
    "gestion-des-conges",
    "gestion-de-vacaciones",
  ],
  avans: ["avans", "advances", "vorschuesse", "avances", "anticipos"],
  masraf: ["masraf", "expenses", "spesen", "notes-de-frais", "gastos"],
  zimmet: ["zimmet", "assets", "inventar", "materiel", "equipos"],
  rapor: ["raporlar", "reports", "berichte", "rapports", "informes"],
  personel: [
    "personel-karti",
    "employee-records",
    "personalakte",
    "dossier-salarie",
    "ficha-de-empleado",
  ],
  organizasyon: ["organizasyon", "organisation", "organigramm", "organigramme", "organigrama"],
  liste: [
    "ise-giris-cikis",
    "onboarding",
    "eintritt-austritt",
    "arrivees-departs",
    "altas-y-bajas",
  ],
  egitim: ["egitim", "training", "schulungen", "formations", "formacion"],
  performans: ["performans", "performance", "leistung", "evaluation", "desempeno"],
  disiplin: ["disiplin", "disciplinary", "disziplinarfaelle", "discipline", "disciplina"],
  duyuru: ["duyurular", "announcements", "mitteilungen", "annonces", "anuncios"],
  evrak: ["evrak", "documents", "dokumente", "bibliotheque", "documentos"],
  anket: ["anket", "surveys", "umfragen", "enquetes", "encuestas"],
  sohbet: ["sohbet", "team-chat", "team-chat", "messagerie", "chat"],
  api: ["firma-api", "api", "api", "api", "api"],
  "y/kvkk-aydinlatma": [
    "kvkk-aydinlatma",
    "kvkk-notice",
    "kvkk-hinweis",
    "information-kvkk",
    "aviso-kvkk",
  ],
  "y/gizlilik-politikasi": [
    "gizlilik-politikasi",
    "privacy-policy",
    "datenschutz",
    "confidentialite",
    "privacidad",
  ],
  "y/cerez-politikasi": [
    "cerez-politikasi",
    "cookie-policy",
    "cookie-richtlinie",
    "cookies",
    "politica-de-cookies",
  ],
  "y/kullanim-kosullari": [
    "kullanim-kosullari",
    "terms",
    "nutzungsbedingungen",
    "conditions",
    "terminos",
  ],
  "y/veri-isleme-sozlesmesi": [
    "veri-isleme-sozlesmesi",
    "data-processing-agreement",
    "auftragsverarbeitung",
    "accord-de-traitement",
    "encargo-de-tratamiento",
  ],
  "y/mesafeli-satis-sozlesmesi": [
    "mesafeli-satis-sozlesmesi",
    "distance-sales-agreement",
    "fernabsatzvertrag",
    "vente-a-distance",
    "contrato-a-distancia",
  ],
  "y/teslimat-iade": [
    "teslimat-iade",
    "delivery-and-refunds",
    "lieferung-erstattung",
    "livraison-remboursement",
    "entrega-y-reembolsos",
  ],
  "y/guvenlik": ["guvenlik", "security", "sicherheit", "securite", "seguridad"],
  "y/guven-merkezi": [
    "guven-merkezi",
    "trust-center",
    "trust-center",
    "centre-de-confiance",
    "centro-de-confianza",
  ],
  "y/islem-rehberi": ["islem-rehberi", "guide", "anleitung", "mode-d-emploi", "guia"],
  "y/hesap-silme": [
    "hesap-silme",
    "account-deletion",
    "kontoloeschung",
    "suppression-de-compte",
    "eliminar-cuenta",
  ],
  "y/iletisim": ["iletisim", "contact", "kontakt", "contact", "contacto"],
};

export let lang = "tr";
export const setLang = (l) => {
  lang = l;
  if (typeof document !== "undefined") document.documentElement.lang = l;
};
const col = (l = lang) => LANGS.findIndex(([x]) => x === l);

export function path(id, l = lang) {
  const i = LANGS.findIndex(([x]) => x === l);
  const base = i ? `/${l}` : "";
  return SLUGS[id] ? `${base}/${SLUGS[id][i]}` : base || "/";
}
export function parse(pathname) {
  const parts = pathname.split("/").filter(Boolean);
  const l = LANGS.some(([x]) => x === parts[0]) ? parts.shift() : "tr";
  const i = LANGS.findIndex(([x]) => x === l);
  const id = Object.keys(SLUGS).find((k) => SLUGS[k][i] === parts[0]);
  return { lang: l, id: id ?? "home" };
}
export const link = (id) => (id === "kayit" ? SIGNUP : path(id));
export const num = (s) =>
  lang === "en"
    ? s.replace(/(\d)\.(?=\d{3})/g, "$1,")
    : lang === "fr"
      ? s.replace(/(\d)\.(?=\d{3})/g, "$1\u202f")
      : s;

const dict = new Map(DICT.map((r) => [r[0], r]));
const known = new Set(DICT.flat());
export const misses = new Set();
export function find(s, l = lang) {
  if (dict.has(s)) return dict.get(s)[col(l)];
  const nums = [];
  const key = s.replace(/\d+(?:[.,]\d+)*/g, (n) => `{${nums.push(n) - 1}}`);
  if (dict.has(key)) return num(dict.get(key)[col(l)].replace(/\{(\d+)\}/g, (_, n) => nums[n]));
  if (s.endsWith(".")) {
    const base = find(s.slice(0, -1), l);
    if (base !== undefined) return `${base}.`;
  }
}
export function tr(s, l = lang) {
  if (l === "tr" || typeof s !== "string") return s;
  const t = s.trim();
  const out = t && find(t, l);
  if (out !== undefined && out !== "") return s.replace(t, () => out);
  if (/\p{L}{2}/u.test(t) && !known.has(t)) misses.add(t);
  return s;
}
export const ROUTES = Object.keys(SLUGS);
