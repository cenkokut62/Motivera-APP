// The words of a flow: what each step is called, what it does, and what is still missing (doc §8.4).
import { t } from "@motivera/ui/i18n";
import { type ExprContext, codesIn, describe, findRule, refsIn } from "./expr";
import {
  WAIT_EVENTS,
  type FlowDef,
  type FlowNode,
  type Port,
  portsOf,
  targetOf,
} from "./flow-model";
import { type Lookups, SOURCE_TITLE, dataKeys, isKnown } from "./flow-values";
import type { FormDef } from "./form-model";

type Obj = Record<string, unknown>;

export const OUTCOME: Record<string, string> = {
  approved: t("Onaylandı"),
  rejected: t("Reddedildi"),
  completed: t("Tamamlandı"),
};
export const CHANNEL: Record<string, string> = {
  app: t("Uygulama bildirimi"),
  email: t("E-posta"),
  sms: t("SMS"),
  push: t("Mobil bildirim"),
  webhook: t("Webhook"),
  document: t("Belge", undefined, "document"),
};

/** 172800 → "2 gün", 5400 → "1,5 saat". */
export function duration(seconds: number): string {
  const n = (x: number) => Math.round(x * 10) / 10;
  if (seconds >= 86400 && seconds % 86400 === 0)
    return t("{count} gün", { count: n(seconds / 86400) });
  return seconds < 3600
    ? t("{count} dakika", { count: n(seconds / 60) })
    : t("{count} saat", { count: n(seconds / 3600) });
}

function person(a: Obj, l: Lookups): string {
  const name = (list: { id: string; name: string }[]) => list.find((x) => x.id === a.id)?.name;
  switch (a.kind) {
    case "subject":
      return t("Talep eden");
    case "manager":
      return t("Yönetici");
    case "top_manager":
      return t("En üst yönetici");
    case "department_head":
      return t("Departman müdürü");
    case "role":
      return name(l.roles) ?? t("Seçilmemiş rol");
    case "position":
      return name(l.positions) ?? t("Seçilmemiş pozisyon");
    default:
      return name(l.people) ?? t("Seçilmemiş kişi");
  }
}

function autoTitle(n: FlowNode, l: Lookups): string {
  switch (n.type) {
    case "approval": {
      const list = (n.approvers as Obj[] | undefined) ?? [];
      return list.length === 1
        ? t("{who} onayı", { who: person(list[0]!, l) })
        : t("Birlikte onay");
    }
    case "rules":
      return t("Şartları kontrol et");
    case "task":
    case "ask":
      return String(n.title ?? "").trim() || (n.type === "task" ? t("Görev ata") : t("Bilgi iste"));
    case "update":
      return t("Personel kartını güncelle");
    case "subflow":
      return l.flows?.find((f) => f.id === n.flow_id)?.name ?? t("Başka bir akışı çalıştır");
    case "webhook":
      return t("Başka sisteme gönder");
    case "document":
      return String(n.title ?? "").trim() || t("Belge üret");
    case "condition":
      return t("Duruma göre ayır");
    case "read":
      return SOURCE_TITLE[String(n.source)] ?? t("Bilgi al");
    case "compute":
      return t("Hesapla");
    case "wait":
      return typeof n.seconds === "number"
        ? t("{time} bekle", { time: duration(n.seconds) })
        : n.event
          ? t("Olaya kadar bekle")
          : t("Tarihe kadar bekle");
    case "notify":
      return String(n.title ?? "").trim() || t("Bildirim gönder");
    case "end":
      return OUTCOME[String(n.outcome)] ?? t("Bitiş", undefined, "step");
  }
}

/** The card fields a flow may change; the database holds the same list. */
export const CARD_FIELDS: Record<string, string> = {
  title: t("Unvan"),
  position_id: t("Pozisyon"),
  manager_employee_id: t("Yönetici"),
  work_mode: t("Çalışma şekli"),
  status: t("Durum"),
  probation_end_date: t("Deneme süresi bitişi"),
  contract_end_date: t("Sözleşme bitişi"),
};

/** A name for every step: the one typed, else what it does; equal names get a number. */
export function titlesOf(def: FlowDef, l: Lookups): Record<string, string> {
  const seen: Record<string, number> = {};
  return Object.fromEntries(
    Object.entries(def.nodes).map(([id, n]) => {
      const title = def.editor?.names?.[id]?.trim() || autoTitle(n, l);
      seen[title] = (seen[title] ?? 0) + 1;
      return [id, seen[title] > 1 ? `${title} (${seen[title]})` : title];
    }),
  );
}

/** One line under the title on the canvas. */
export function summaryOf(n: FlowNode, ctx: ExprContext, l: Lookups): string {
  const names = (refs: string[]) =>
    refs.map((r) => ctx.values.find((v) => v.ref === r)?.label ?? "").filter(Boolean);
  switch (n.type) {
    case "rules": {
      const list = (n.checks as { label: string }[] | undefined) ?? [];
      return list.length
        ? list.length === 1
          ? list[0]!.label
          : t("{count} şart: {first}…", { count: list.length, first: list[0]!.label })
        : t("Henüz şart yok");
    }
    case "condition":
      return t("{count} yoldan biri seçilir", {
        count: ((n.branches as unknown[]) ?? []).length + 1,
      });
    case "read":
    case "compute": {
      const keys = Object.keys(((n.type === "read" ? n.fields : n.assign) as Obj) ?? {});
      const list = names(keys.map((k) => `${n.source === "salary" ? "secret" : "vars"}.${k}`));
      return list.join(", ") || t("Henüz bilgi seçilmedi");
    }
    case "approval": {
      const who = ((n.approvers as Obj[]) ?? []).map((a) => person(a, l));
      const sla = n.sla as { hours?: number | { param: string }; mode?: string } | undefined;
      // Templates take the time from the policy: { param: "P-13" }.
      const hours =
        typeof sla?.hours === "object" ? findRule(sla.hours.param, ctx)?.value : sla?.hours;
      const time = hours
        ? within(String(hours), sla?.mode)
        : sla
          ? t("Süre yönetmelikten gelir")
          : t("Süre sınırı yok");
      return who.length > 1 ? `${who.join(", ")} · ${time}` : time;
    }
    case "task":
    case "ask": {
      const who = ((n.assignee as Obj[]) ?? [])
        .map((a) => (a.kind === "subject" ? t("İlgili kişi") : person(a, l)))
        .join(", ");
      const sla = n.sla as { hours?: number; mode?: string } | undefined;
      return `${who || t("seçilmedi")} · ${within(String(sla?.hours ?? "?"), sla?.mode)}`;
    }
    case "update": {
      const list = Object.keys((n.set as Obj) ?? {}).map((k) => CARD_FIELDS[k] ?? k);
      return list.join(", ") || t("Henüz alan seçilmedi");
    }
    case "subflow":
      return t("Bitince devam eder");
    case "webhook": {
      const name = l.endpoints?.find((e) => e.id === n.endpoint_id)?.name;
      const count = ((n.fields as string[] | undefined) ?? []).length;
      return `${name ?? t("Adres seçilmedi")} · ${t("{count} bilgi", { count })}`;
    }
    case "document":
      return t("Çalışanın kartına PDF eklenir");
    case "wait":
      if (n.event) return WAIT_EVENTS[String(n.event)] ?? "";
      return typeof n.seconds === "number"
        ? t("Sonra devam eder")
        : describe(n.seconds ?? n.until, ctx);
    case "notify":
      return n.channel === "app"
        ? t("Kime: {list}", {
            list:
              ((n.recipients as Obj[]) ?? []).map((a) => person(a, l)).join(", ") || t("seçilmedi"),
          })
        : (CHANNEL[String(n.channel)] ?? "");
    case "end": {
      const advance = (n.effect as { advance?: { kind?: string } } | undefined)?.advance;
      if (advance)
        return advance.kind === "travel"
          ? t("Seyahat avansı kaydı açılır")
          : advance.kind === "emergency"
            ? t("Acil durum avansı kaydı açılır")
            : t("Maaş avansı kaydı açılır");
      return n.effect ? t("Günler izin bakiyesinden düşer") : t("Talep burada biter");
    }
  }
}

const within = (hours: string, mode: string | undefined) =>
  mode === "calendar"
    ? t("{hours} saat içinde", { hours })
    : t("{hours} iş saati içinde", { hours });

/** The exits of a step, a branch by the case it stands for. */
export function exitsOf(n: FlowNode, ctx: ExprContext): (Port & { detail?: string })[] {
  return portsOf(n).map((p) => {
    if (!p.id.startsWith("branch:")) return p;
    const b = (n.branches as { when: unknown }[])[Number(p.id.slice(7))];
    return { ...p, detail: b?.when === true ? t("Durum seçilmedi") : describe(b?.when, ctx) };
  });
}

export interface Problem {
  /** The step to open, or "form". */
  at: string;
  text: string;
}

/** No one chosen, or a role, position or person still to be picked. */
const unpicked = (list: unknown) =>
  !(list as Obj[] | undefined)?.length ||
  (list as Obj[]).some((a) => ["role", "position", "person"].includes(String(a.kind)) && !a.id);

/** Every {…} a document text asks to be filled. */
export const placeholders = (text: string) => [...text.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]!);

/** What is missing, in the user's words. The database still has the last word (flow_validate). */
export function problemsOf(
  def: FlowDef,
  ctx: ExprContext,
  titles: Record<string, string>,
): Problem[] {
  const out: Problem[] = [];
  const say = (at: string, text: string) => out.push({ at, text });
  const known = new Set(dataKeys(def).map(([k]) => k));
  for (const f of (def.form as FormDef | undefined)?.fields ?? []) {
    if (!f.label.trim()) say("form", t("Talep formunda adı yazılmamış bir alan var."));
    if ((f.type === "list" || f.type === "expense_lines") && !f.options?.some((o) => o.trim()))
      say("form", t('Talep formunda "{field}" alanının seçenekleri boş.', { field: f.label }));
  }
  for (const [id, n] of Object.entries(def.nodes)) {
    const step = `"${titles[id]}"`;
    if (n.type === "rules") {
      const checks = (n.checks as { label: string; ok: unknown }[]) ?? [];
      if (!checks.length) say(id, t("{step} adımına en az bir şart ekleyin.", { step }));
    }
    if (
      n.type === "condition" &&
      ((n.branches as { when: unknown }[]) ?? []).some((b) => b.when === true)
    )
      say(id, t("{step} adımında durumu seçilmemiş bir yol var.", { step }));
    if (n.type === "read" && !Object.keys((n.fields as Obj) ?? {}).length)
      say(id, t("{step} adımında alınacak bilgiyi seçin.", { step }));
    if (n.type === "compute" && !Object.keys((n.assign as Obj) ?? {}).length)
      say(id, t("{step} adımına bir hesap ekleyin.", { step }));
    if (n.type === "notify" && n.channel === "app") {
      if (unpicked(n.recipients)) say(id, t("{step} adımında kime gideceğini seçin.", { step }));
      if (!String(n.title ?? "").trim()) say(id, t("{step} adımına bir başlık yazın.", { step }));
    }
    if (n.type === "approval") {
      if (unpicked(n.approvers))
        say(id, t("{step} adımında kimin onaylayacağını seçin.", { step }));
    }
    if (n.type === "task" || n.type === "ask") {
      if (unpicked(n.assignee)) say(id, t("{step} adımında kimin yapacağını seçin.", { step }));
      if (!String(n.title ?? "").trim()) say(id, t("{step} adımına bir başlık yazın.", { step }));
      if (n.type === "ask") {
        const fields = (n.fields as { label: string }[] | undefined) ?? [];
        if (!fields.length || fields.some((f) => !f.label.trim()))
          say(id, t("{step} adımında soruyu yazın.", { step }));
      }
    }
    if (n.type === "update") {
      const values = Object.entries((n.set as Obj) ?? {});
      if (!values.length) say(id, t("{step} adımında değiştirilecek alanı seçin.", { step }));
      for (const [k, v] of values)
        if (v === "" || v === null)
          say(id, t('{step} adımında "{field}" değeri boş.', { step, field: CARD_FIELDS[k]! }));
    }
    if (n.type === "subflow" && !n.flow_id)
      say(id, t("{step} adımında çalıştırılacak akışı seçin.", { step }));
    if (n.type === "webhook") {
      if (!n.endpoint_id) say(id, t("{step} adımında gönderilecek adresi seçin.", { step }));
      const chosen = (n.fields as string[] | undefined) ?? [];
      if (!chosen.length) say(id, t("{step} adımında gönderilecek bilgiyi seçin.", { step }));
      if (chosen.some((k) => !known.has(k)))
        say(id, t("{step} adımında silinmiş bir bilgi seçili; işaretini kaldırın.", { step }));
    }
    if (n.type === "document") {
      if (!String(n.title ?? "").trim()) say(id, t("{step} adımına bir başlık yazın.", { step }));
      if (!String(n.text ?? "").trim())
        say(id, t("{step} adımında belgenin metnini yazın.", { step }));
      const bad = placeholders(`${String(n.title ?? "")} ${String(n.text ?? "")}`).find(
        (k) => !known.has(k),
      );
      if (bad !== undefined)
        say(
          id,
          t("{step} adımında {name} diye bir bilgi yok; düğmelerle ekleyin.", {
            step,
            name: `{${bad}}`,
          }),
        );
    }
    for (const p of portsOf(n))
      if (p.id !== "exception" && !def.nodes[targetOf(n, p.id) ?? ""])
        say(id, t('{step} adımının "{way}" yolu bir adıma bağlı değil.', { step, way: p.label }));
    if (n.type === "read") continue;
    for (const ref of refsIn(n))
      if (
        !isKnown(def, ref, id) &&
        !(n.type === "compute" && ref.slice(5) in ((n.assign as Obj) ?? {}))
      ) {
        const v = ctx.values.find((x) => x.ref === ref);
        say(
          id,
          v
            ? t('{step} adımı "{field}" bilgisini kullanıyor, ama bu bilgi daha önce alınmıyor.', {
                step,
                field: v.label,
              })
            : t("{step} adımı silinmiş bir bilgiyi kullanıyor; şartı yeniden seçin.", { step }),
        );
      }
    if (ctx.rules.length)
      for (const c of codesIn(n))
        if (!findRule(c, ctx))
          say(id, t("{step} adımı bağlı yönetmelikte olmayan bir kuralı kullanıyor.", { step }));
  }
  return out;
}

/** The database's message with step and field names in place of their ids. */
export function humanize(message: string, titles: Record<string, string>, form?: FormDef): string {
  const fields = Object.fromEntries((form?.fields ?? []).map((f) => [f.key, f.label]));
  return message
    .replace(
      /(["„«]\s?)([^"“„«»]+?)(\s?["“»])/g,
      (all, open: string, id: string, close: string) => {
        const name = titles[id] ?? fields[id];
        return name ? `${open}${name}${close}` : all;
      },
    )
    .replace(
      /\bdüğüm(\p{L}*)/gu, // i18n-stored
      (_, end: string) => `adım${end.replace(/ü/g, "ı").replace(/e/g, "a")}`, // i18n-stored
    )
    .replace(/\bAkışta düğüm yok/g, "Akışta adım yok"); // i18n-stored
}
