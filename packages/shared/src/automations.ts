import { z } from "zod";
import { EMPLOYEE_RANGES, SECTORS } from "./signup";

/** HQ automation rules (private.automation_rules): the words and the form. The database checks and runs them. */

export const AUTOMATION_EVENTS = {
  new_firm: { label: "Yeni bir firma deneme kaydı açınca", reason: () => "Yeni firma kaydoldu" },
  trial_ending: {
    label: "Bir firmanın denemesi bitmek üzereyken",
    reason: (n: number) => `Denemenin bitmesine ${n} günden az kaldı`,
    ask: { label: "Bitişe kaç gün kala", min: 1, max: 30, start: 7 },
  },
  at_risk: {
    label: "Bir firma riskli duruma düşünce",
    reason: () => "Firma riskli duruma düştü",
    hint: "Ödeme alınamadı, abonelik iptal edildi, hesap kilitlendi ya da 14 gündür kimse girmedi.",
  },
  payment_failed: {
    label: "Bir firmanın ödemesi alınamayınca",
    reason: () => "Ödeme alınamadı",
  },
  setup_open: {
    label: "Bir firma kurulumu yarım bırakınca",
    reason: (n: number) => `Kayıttan ${n} gün geçti, kurulum yarım`,
    ask: { label: "Kayıttan kaç gün sonra", min: 1, max: 60, start: 7 },
  },
  low_rating: {
    label: "Bir firma desteğe düşük puan verince",
    reason: (n: number) => `Destek kaydına ${n} ya da daha düşük puan verildi`,
    ask: { label: "En çok kaç puan (5 üzerinden)", min: 1, max: 4, start: 2 },
  },
} satisfies Record<
  string,
  {
    label: string;
    reason: (n: number) => string;
    hint?: string;
    ask?: { label: string; min: number; max: number; start: number };
  }
>;
export type AutomationEvent = keyof typeof AUTOMATION_EVENTS;
/** Happen once; the others last until the firm leaves the state. */
export const isMoment = (e: AutomationEvent) => e === "new_firm" || e === "low_rating";
const askOf = (e: AutomationEvent) => {
  const def = AUTOMATION_EVENTS[e];
  return "ask" in def ? def.ask : undefined;
};
export { askOf as automationAsk };

export interface AutomationRule {
  name: string;
  event: AutomationEvent;
  threshold: number | null;
  conditions: {
    /** Plan ids; "none" = no package. */
    plans?: string[];
    sectors?: string[];
    ranges?: string[];
    tags?: string[];
    owner?: "none" | "some";
  };
  actions: {
    /** "turn" or a user id. */
    assign?: string;
    tag?: string;
    /** to: "owner", "none" or a user id. */
    task?: { title: string; days: number; to: string };
    email?: { owner: boolean; roles: string[] };
    /** Template id; goes to the owner of the firm. */
    firm_email?: string;
  };
}

export const automationSchema = z
  .object({
    name: z.string().trim().min(1, "Kurala bir ad verin").max(80, "En çok 80 karakter"),
    event: z.enum(Object.keys(AUTOMATION_EVENTS) as [AutomationEvent, ...AutomationEvent[]]),
    threshold: z.number().int().nullable(),
    conditions: z.object({
      plans: z.array(z.string()).min(1, "En az bir paket seçin").optional(),
      sectors: z.array(z.string()).min(1, "En az bir sektör seçin").optional(),
      ranges: z.array(z.string()).min(1, "En az bir aralık seçin").optional(),
      tags: z.array(z.string()).min(1, "En az bir etiket seçin").optional(),
      owner: z.enum(["none", "some"]).optional(),
    }),
    actions: z.object({
      assign: z.string().min(1, "Kişi seçin").optional(),
      tag: z.string().trim().min(1, "Etiketi yazın").max(30, "En çok 30 karakter").optional(),
      task: z
        .object({
          title: z
            .string()
            .trim()
            .min(3, "Yapılacak işi yazın (en az 3 karakter)")
            .max(200, "En çok 200 karakter"),
          days: z
            .number("Gün sayısını yazın")
            .int("Tam sayı yazın")
            .min(0, "0 ile 60 arasında yazın")
            .max(60, "0 ile 60 arasında yazın"),
          to: z.string().min(1, "Kişi seçin"),
        })
        .optional(),
      email: z.object({ owner: z.boolean(), roles: z.array(z.string()) }).optional(),
      firm_email: z.string().min(1, "Şablon seçin").optional(),
    }),
  })
  .superRefine((r, ctx) => {
    const ask = askOf(r.event);
    const n = r.threshold;
    if (ask ? n === null || !(n >= ask.min && n <= ask.max) : n !== null)
      ctx.addIssue({
        code: "custom",
        path: ["threshold"],
        message: ask ? `${ask.min} ile ${ask.max} arasında yazın` : "Bu olayda sayı yok",
      });
    if (Object.values(r.actions).every((a) => a === undefined))
      ctx.addIssue({ code: "custom", path: ["actions"], message: "Yapılacak en az bir iş seçin" });
    if (r.actions.email && !r.actions.email.owner && r.actions.email.roles.length === 0)
      ctx.addIssue({
        code: "custom",
        path: ["actions", "email"],
        message: "E-postanın kime gideceğini seçin",
      });
  });

export interface AutomationNames {
  plans: { id: string; name: string }[];
  staff: { id: string; name: string | null }[];
  roles: { id: string; name: string }[];
  /** Firm e-mail templates. */
  letters: { id: string; name: string }[];
}

const or = new Intl.ListFormat("tr-TR", { type: "disjunction" });
const and = new Intl.ListFormat("tr-TR", { type: "conjunction" });
const nameIn = (list: { id: string; name: string | null }[], id: string, gone: string) =>
  list.find((x) => x.id === id)?.name ?? gone;

/** The rule in plain words: when, for whom, what. */
export function describeAutomation(r: AutomationRule, names: AutomationNames) {
  const c = r.conditions;
  const who = [
    c.plans &&
      `paketi ${or.format(c.plans.map((p) => (p === "none" ? "olmayan" : nameIn(names.plans, p, "silinmiş paket"))))}`,
    c.sectors &&
      `sektörü ${or.format(c.sectors.map((s) => SECTORS[s as keyof typeof SECTORS] ?? s))}`,
    c.ranges &&
      `çalışan sayısı ${or.format(c.ranges.map((s) => EMPLOYEE_RANGES[s as keyof typeof EMPLOYEE_RANGES] ?? s))}`,
    c.tags && `etiketi ${or.format(c.tags)}`,
    c.owner && (c.owner === "none" ? "sorumlusu olmayan" : "sorumlusu olan"),
  ].filter((x): x is string => Boolean(x));
  const a = r.actions;
  const person = (id: string) => nameIn(names.staff, id, "ekipten ayrılmış kişi");
  const what = [
    a.assign &&
      (a.assign === "turn" ? "sıradaki kişiyi sorumlu ata" : `${person(a.assign)} sorumlu olsun`),
    a.tag && `"${a.tag}" etiketini ekle`,
    a.task &&
      `"${a.task.title}" görevini aç (${a.task.days === 0 ? "aynı gün" : `${a.task.days} gün içinde`}, ${
        a.task.to === "owner"
          ? "firma sorumlusuna"
          : a.task.to === "none"
            ? "kimseye verilmeden"
            : person(a.task.to)
      })`,
    a.email &&
      `e-posta gönder (${and.format([
        ...(a.email.owner ? ["firma sorumlusu"] : []),
        ...a.email.roles.map((x) => nameIn(names.roles, x, "silinmiş rol")),
      ])})`,
    a.firm_email !== undefined &&
      `firma sahibine "${nameIn(names.letters, a.firm_email, "seçilmemiş şablon")}" e-postasını gönder`,
  ].filter((x): x is string => Boolean(x));
  return {
    when: AUTOMATION_EVENTS[r.event].reason(r.threshold ?? 0),
    who: who.length === 0 ? "bütün firmalar" : who.join(", "),
    what,
  };
}

/** What came of each action (private.automation_runs.results), for people. */
export function describeResults(results: Record<string, string | number>) {
  const TEXT: Record<string, Record<string, string>> = {
    assign: {
      done: "sorumlu atandı",
      kept: "sorumlusu zaten vardı",
      nobody: "atanacak kimse yoktu",
    },
    tag: {
      done: "etiket eklendi",
      kept: "etiket zaten vardı",
      full: "10 etiket dolu, eklenemedi",
    },
    task: { done: "görev açıldı", unassigned: "görev açıldı, verilecek kişi yoktu" },
    firm_email: {
      done: "firmaya e-posta sıraya alındı",
      recent: "son 30 günde gönderildiği için firmaya e-posta gitmedi",
      nobody: "firma sahibine ulaşılacak e-posta yoktu",
    },
  };
  return ["assign", "tag", "task", "email", "firm_email"].flatMap((k) => {
    const v = results[k];
    if (v === undefined) return [];
    if (k === "email")
      return [v === 0 ? "e-posta gidecek kimse yoktu" : `${v} kişiye e-posta sıraya alındı`];
    return [TEXT[k]![v] ?? String(v)];
  });
}

/** Ready-made rules; ids of people and roles are chosen by HQ. */
export const AUTOMATION_PRESETS: Record<string, { about: string; rule: AutomationRule }> = {
  karsilama: {
    about: "Yeni firma ilk gün aranır.",
    rule: {
      name: "Yeni firmaya hoş geldin araması",
      event: "new_firm",
      threshold: null,
      conditions: {},
      actions: { task: { title: "Hoş geldin araması yap", days: 0, to: "owner" } },
    },
  },
  deneme: {
    about: "Deneme bitmeden teklif konuşulur.",
    rule: {
      name: "Denemesi biten firmayı ara",
      event: "trial_ending",
      threshold: 5,
      conditions: {},
      actions: {
        tag: "Deneme bitiyor",
        task: { title: "Paket seçimi için ara", days: 1, to: "owner" },
      },
    },
  },
  risk: {
    about: "Kaybetmeden önce haberiniz olur.",
    rule: {
      name: "Riskli firmayı takip et",
      event: "at_risk",
      threshold: null,
      conditions: {},
      actions: {
        task: { title: "Neden kullanmadıklarını öğren", days: 1, to: "owner" },
        email: { owner: true, roles: [] },
      },
    },
  },
  odeme: {
    about: "Ödeme sorunu aynı gün çözülür.",
    rule: {
      name: "Alınamayan ödemeyi takip et",
      event: "payment_failed",
      threshold: null,
      conditions: {},
      actions: {
        task: { title: "Ödeme yöntemi için ara", days: 0, to: "owner" },
        email: { owner: true, roles: [] },
      },
    },
  },
  kurulum: {
    about: "Takılan firmaya yardım edilir.",
    rule: {
      name: "Kurulumu yarım kalana yardım et",
      event: "setup_open",
      threshold: 7,
      conditions: {},
      actions: { task: { title: "Kurulum için yardım öner", days: 1, to: "owner" } },
    },
  },
  puan: {
    about: "Memnun kalmayan firma geri aranır.",
    rule: {
      name: "Düşük puan veren firmayı ara",
      event: "low_rating",
      threshold: 2,
      conditions: {},
      actions: {
        tag: "Memnun değil",
        task: { title: "Destek kaydı hakkında geri ara", days: 1, to: "owner" },
      },
    },
  },
};
