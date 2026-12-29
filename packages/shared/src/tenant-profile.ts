import { z } from "zod";
import { isValidTaxNo } from "./bank-transfer";
import { phrase } from "./say";
import { SECTORS } from "./signup";

export const COMPANY_TYPES = {
  joint_stock: "Anonim şirket",
  limited: "Limited şirket",
  sole: "Şahıs firması",
  partnership: "Adi, kollektif veya komandit ortaklık",
  cooperative: "Kooperatif",
  nonprofit: "Dernek veya vakıf",
  public: "Kamu kurumu",
  branch: "Şube veya irtibat bürosu",
  other: "Diğer",
} as const;

export const HAZARD_CLASSES = {
  low: "Az tehlikeli",
  medium: "Tehlikeli",
  high: "Çok tehlikeli",
} as const;

export const PROVINCES = (
  "Adana,Adıyaman,Afyonkarahisar,Ağrı,Aksaray,Amasya,Ankara,Antalya,Ardahan,Artvin,Aydın,Balıkesir,Bartın,Batman," +
  "Bayburt,Bilecik,Bingöl,Bitlis,Bolu,Burdur,Bursa,Çanakkale,Çankırı,Çorum,Denizli,Diyarbakır,Düzce,Edirne,Elazığ," +
  "Erzincan,Erzurum,Eskişehir,Gaziantep,Giresun,Gümüşhane,Hakkâri,Hatay,Iğdır,Isparta,İstanbul,İzmir,Kahramanmaraş," +
  "Karabük,Karaman,Kars,Kastamonu,Kayseri,Kırıkkale,Kırklareli,Kırşehir,Kilis,Kocaeli,Konya,Kütahya,Malatya,Manisa," +
  "Mardin,Mersin,Muğla,Muş,Nevşehir,Niğde,Ordu,Osmaniye,Rize,Sakarya,Samsun,Siirt,Sinop,Sivas,Şanlıurfa,Şırnak," +
  "Tekirdağ,Tokat,Trabzon,Tunceli,Uşak,Van,Yalova,Yozgat,Zonguldak"
).split(",");

const keys = <T extends Record<string, string>>(o: T) =>
  Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

/** Optional text: blank is stored as null (the database checks refuse empty strings). */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: () => phrase("En çok {count} karakter", { count: max }) })
    .transform((v) => v || null);
const pattern = (clean: (v: string) => string, re: RegExp, message: string | (() => string)) =>
  z
    .string()
    .transform((v) => clean(v.trim()))
    .refine((v) => !v || re.test(v), { error: message })
    .transform((v) => v || null);
const digits = (
  n: number,
  message: string | (() => string) = () => phrase("{count} rakam yazın", { count: n }),
) => pattern((v) => v.replace(/[\s.-]/g, ""), new RegExp(`^\\d{${n}}$`), message);
const mail = pattern(
  (v) => v,
  /^(?=.{1,254}$)[^@\s]+@[^@\s]+\.[^@\s]+$/,
  "Geçerli bir adres yazın",
);
const choice = <T extends Record<string, string>>(o: T) =>
  z.union([z.enum(keys(o)), z.literal("").transform(() => null)]);

/** The profile form (table tenant_profiles). Every field is optional; blanks become null. */
export const tenantProfileSchema = z.object({
  about: text(500),
  sector: choice(SECTORS),
  founded_year: z
    .string()
    .trim()
    .refine(
      (v) => !v || (/^\d{4}$/.test(v) && +v >= 1800 && +v <= new Date().getFullYear()),
      "Yılı dört rakamla yazın",
    )
    .transform((v) => (v ? Number(v) : null)),
  website: pattern(
    (v) =>
      !v || /^https?:\/\//i.test(v)
        ? v.replace(/^https?/i, (p) => p.toLowerCase())
        : `https://${v}`,
    /^(?=.{1,200}$)https?:\/\/[^\s/]+\.[^\s]+$/,
    "Adresi firmaniz.com biçiminde yazın",
  ),
  legal_name: text(250).refine((v) => !v || v.length >= 2, "En az 2 karakter"),
  company_type: choice(COMPANY_TYPES),
  tax_office: text(100),
  tax_no: digits(
    10,
    "Vergi kimlik numarası 10 rakamdır. T.C. numarası için şirket türünden Şahıs firmasını seçin",
  ).refine((v) => !v || isValidTaxNo(v), "Vergi kimlik numarası hatalı. Rakamları kontrol edin"),
  mersis_no: digits(16),
  trade_registry_office: text(100),
  trade_registry_no: text(30),
  kep_address: mail,
  phone: z.string().transform((v) => v || null),
  email: mail,
  address: text(300),
  province: text(40),
  district: text(60),
  neighborhood: text(100),
  postal_code: digits(5),
  sgk_workplace_no: digits(26),
  nace_code: pattern(
    (v) => v.replace(/^(\d{2})\.?(\d{2})\.?(\d{2})$/, "$1.$2.$3"),
    /^\d{2}\.\d{2}\.\d{2}$/,
    "Kodu 62.01.01 biçiminde yazın",
  ),
  hazard_class: choice(HAZARD_CLASSES),
});

export type TenantProfileFields = z.output<typeof tenantProfileSchema>;
export type TenantProfileField = keyof TenantProfileFields;
/** A tenant_profiles row as the panel and HQ read it. */
export type TenantProfile = TenantProfileFields & { logo_path: string | null; updated_at: string };

/** Longest value of each field, as the database checks it; digit fields count digits only. */
export const TENANT_PROFILE_DIGITS = {
  founded_year: 4,
  tax_no: 10,
  mersis_no: 16,
  postal_code: 5,
  sgk_workplace_no: 26,
} as const;
export const TENANT_PROFILE_LENGTHS = {
  about: 500,
  website: 200,
  legal_name: 250,
  trade_registry_office: 100,
  trade_registry_no: 30,
  kep_address: 254,
  email: 254,
  address: 300,
} as const;

/**
 * Digits of what was typed or pasted; null when there are more than the field holds. Never cut: an 11-digit
 * TCKN cut to 10 would pass for a tax number.
 */
export function profileDigits(field: keyof typeof TENANT_PROFILE_DIGITS, typed: string) {
  const digits = typed.replace(/\D/g, "");
  return digits.length > TENANT_PROFILE_DIGITS[field] ? null : digits;
}

export const TENANT_PROFILE_LABELS: Record<TenantProfileField, string> = {
  about: "Kısa tanıtım",
  sector: "Sektör",
  founded_year: "Kuruluş yılı",
  website: "Web sitesi",
  legal_name: "Ticari unvan",
  company_type: "Şirket türü",
  tax_office: "Vergi dairesi",
  tax_no: "Vergi kimlik no",
  mersis_no: "MERSİS no",
  trade_registry_office: "Ticaret sicil müdürlüğü",
  trade_registry_no: "Ticaret sicil no",
  kep_address: "KEP adresi",
  phone: "Telefon",
  email: "E-posta",
  address: "Açık adres",
  province: "İl",
  district: "İlçe",
  neighborhood: "Mahalle",
  postal_code: "Posta kodu",
  sgk_workplace_no: "SGK işyeri sicil no",
  nace_code: "NACE kodu",
  hazard_class: "Tehlike sınıfı",
};

export const TENANT_PROFILE_SECTIONS: {
  id: string;
  title: string;
  note: string;
  fields: TenantProfileField[];
}[] = [
  {
    id: "genel",
    title: "Genel",
    note: "Firmanızı tanıtan bilgiler.",
    fields: ["sector", "founded_year", "website", "about"],
  },
  {
    id: "iletisim",
    title: "İletişim ve adres",
    note: "Merkez adresiniz ve firmaya ulaşılan kanallar.",
    fields: [
      "phone",
      "email",
      "kep_address",
      "province",
      "district",
      "neighborhood",
      "address",
      "postal_code",
    ],
  },
  {
    id: "ticari",
    title: "Ticari bilgiler",
    note: "Ticaret sicilindeki ve vergi levhanızdaki haliyle yazın.",
    fields: [
      "legal_name",
      "company_type",
      "tax_office",
      "tax_no",
      "mersis_no",
      "trade_registry_office",
      "trade_registry_no",
    ],
  },
  {
    id: "isyeri",
    title: "SGK ve iş güvenliği",
    note: "Merkez işyerinin SGK tescilindeki bilgiler.",
    fields: ["sgk_workplace_no", "nace_code", "hazard_class"],
  },
];

export const TENANT_PROFILE_FIELDS = TENANT_PROFILE_SECTIONS.flatMap((s) => s.fields);

/** What a screen shows for a stored value; null when the field is empty. */
export function tenantProfileText(
  field: TenantProfileField,
  p: TenantProfileFields,
): string | null {
  const v = p[field];
  if (v === null || v === undefined || v === "") return null;
  const map: Partial<Record<TenantProfileField, Record<string, string>>> = {
    sector: SECTORS,
    company_type: COMPANY_TYPES,
    hazard_class: HAZARD_CLASSES,
  };
  // Only the fixed choices are translated; what a person typed is shown as typed.
  const choice = map[field]?.[String(v)];
  return choice ? phrase(choice) : String(v);
}
