// The words of a flow: what each step is called, what it does, and what is still missing (doc §8.4).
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
  approved: "Onaylandı",
  rejected: "Reddedildi",
  completed: "Tamamlandı",
};
export const CHANNEL: Record<string, string> = {
  app: "Uygulama bildirimi",
  email: "E-posta",
  sms: "SMS",
  push: "Mobil bildirim",
  webhook: "Webhook",
  document: "Belge",
};

/** 172800 → "2 gün", 5400 → "1,5 saat". */
export function duration(seconds: number): string {
  const n = (x: number) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 }).format(x);
  if (seconds >= 86400 && seconds % 86400 === 0) return `${n(seconds / 86400)} gün`;
  return seconds < 3600 ? `${n(seconds / 60)} dakika` : `${n(seconds / 3600)} saat`;
}

function person(a: Obj, l: Lookups): string {
  const name = (list: { id: string; name: string }[]) => list.find((x) => x.id === a.id)?.name;
  switch (a.kind) {
    case "subject":
      return "Talep eden";
    case "manager":
      return "Yönetici";
    case "top_manager":
      return "En üst yönetici";
    case "department_head":
      return "Departman müdürü";
    case "role":
      return name(l.roles) ?? "Seçilmemiş rol";
    case "position":
      return name(l.positions) ?? "Seçilmemiş pozisyon";
    default:
      return name(l.people) ?? "Seçilmemiş kişi";
  }
}

function autoTitle(n: FlowNode, l: Lookups): string {
  switch (n.type) {
    case "approval": {
      const list = (n.approvers as Obj[] | undefined) ?? [];
      return list.length === 1 ? `${person(list[0]!, l)} onayı` : "Birlikte onay";
    }
    case "rules":
      return "Şartları kontrol et";
    case "task":
    case "ask":
      return String(n.title ?? "").trim() || (n.type === "task" ? "Görev ata" : "Bilgi iste");
    case "update":
      return "Personel kartını güncelle";
    case "subflow":
      return l.flows?.find((f) => f.id === n.flow_id)?.name ?? "Başka bir akışı çalıştır";
    case "webhook":
      return "Başka sisteme gönder";
    case "document":
      return String(n.title ?? "").trim() || "Belge üret";
    case "condition":
      return "Duruma göre ayır";
    case "read":
      return SOURCE_TITLE[String(n.source)] ?? "Bilgi al";
    case "compute":
      return "Hesapla";
    case "wait":
      return typeof n.seconds === "number"
        ? `${duration(n.seconds)} bekle`
        : n.event
          ? "Olaya kadar bekle"
          : "Tarihe kadar bekle";
    case "notify":
      return String(n.title ?? "").trim() || "Bildirim gönder";
    case "end":
      return OUTCOME[String(n.outcome)] ?? "Bitiş";
  }
}

/** The card fields a flow may change; the database holds the same list. */
export const CARD_FIELDS: Record<string, string> = {
  title: "Unvan",
  position_id: "Pozisyon",
  manager_employee_id: "Yönetici",
  work_mode: "Çalışma şekli",
  status: "Durum",
  probation_end_date: "Deneme süresi bitişi",
  contract_end_date: "Sözleşme bitişi",
};

/** A name for every step: the one typed, else what it does; equal names get a number. */
export function titlesOf(def: FlowDef, l: Lookups): Record<string, string> {
  const seen: Record<string, number> = {};
  return Object.fromEntries(
    Object.entries(def.nodes).map(([id, n]) => {
      const t = def.editor?.names?.[id]?.trim() || autoTitle(n, l);
      seen[t] = (seen[t] ?? 0) + 1;
      return [id, seen[t] > 1 ? `${t} (${seen[t]})` : t];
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
          : `${list.length} şart: ${list[0]!.label}…`
        : "Henüz şart yok";
    }
    case "condition":
      return `${((n.branches as unknown[]) ?? []).length + 1} yoldan biri seçilir`;
    case "read":
    case "compute": {
      const keys = Object.keys(((n.type === "read" ? n.fields : n.assign) as Obj) ?? {});
      const list = names(keys.map((k) => `${n.source === "salary" ? "secret" : "vars"}.${k}`));
      return list.join(", ") || "Henüz bilgi seçilmedi";
    }
    case "approval": {
      const who = ((n.approvers as Obj[]) ?? []).map((a) => person(a, l));
      const sla = n.sla as { hours?: number | { param: string }; mode?: string } | undefined;
      // Templates take the time from the policy: { param: "P-13" }.
      const hours =
        typeof sla?.hours === "object" ? findRule(sla.hours.param, ctx)?.value : sla?.hours;
      const time = hours
        ? `${String(hours)} ${sla?.mode === "calendar" ? "saat" : "iş saati"} içinde`
        : sla
          ? "Süre yönetmelikten gelir"
          : "Süre sınırı yok";
      return who.length > 1 ? `${who.join(", ")} · ${time}` : time;
    }
    case "task":
    case "ask": {
      const who = ((n.assignee as Obj[]) ?? [])
        .map((a) => (a.kind === "subject" ? "İlgili kişi" : person(a, l)))
        .join(", ");
      const sla = n.sla as { hours?: number; mode?: string } | undefined;
      return `${who || "seçilmedi"} · ${sla?.hours ?? "?"} ${sla?.mode === "calendar" ? "saat" : "iş saati"} içinde`;
    }
    case "update": {
      const list = Object.keys((n.set as Obj) ?? {}).map((k) => CARD_FIELDS[k] ?? k);
      return list.join(", ") || "Henüz alan seçilmedi";
    }
    case "subflow":
      return "Bitince devam eder";
    case "webhook": {
      const name = l.endpoints?.find((e) => e.id === n.endpoint_id)?.name;
      const count = ((n.fields as string[] | undefined) ?? []).length;
      return `${name ?? "Adres seçilmedi"} · ${count} bilgi`;
    }
    case "document":
      return "Çalışanın kartına PDF eklenir";
    case "wait":
      if (n.event) return WAIT_EVENTS[String(n.event)] ?? "";
      return typeof n.seconds === "number"
        ? "Sonra devam eder"
        : describe(n.seconds ?? n.until, ctx);
    case "notify":
      return n.channel === "app"
        ? `Kime: ${((n.recipients as Obj[]) ?? []).map((a) => person(a, l)).join(", ") || "seçilmedi"}`
        : (CHANNEL[String(n.channel)] ?? "");
    case "end":
      return (n.effect as { advance?: { kind?: string } } | undefined)?.advance
        ? ((n.effect as { advance: { kind?: string } }).advance.kind === "travel"
            ? "Seyahat"
            : (n.effect as { advance: { kind?: string } }).advance.kind === "emergency"
              ? "Acil durum"
              : "Maaş") + " avansı kaydı açılır"
        : n.effect
          ? "Günler izin bakiyesinden düşer"
          : "Talep burada biter";
  }
}

/** The exits of a step, a branch by the case it stands for. */
export function exitsOf(n: FlowNode, ctx: ExprContext): (Port & { detail?: string })[] {
  return portsOf(n).map((p) => {
    if (!p.id.startsWith("branch:")) return p;
    const b = (n.branches as { when: unknown }[])[Number(p.id.slice(7))];
    return { ...p, detail: b?.when === true ? "Durum seçilmedi" : describe(b?.when, ctx) };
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
    if (!f.label.trim()) say("form", "Talep formunda adı yazılmamış bir alan var.");
    if ((f.type === "list" || f.type === "expense_lines") && !f.options?.some((o) => o.trim()))
      say("form", `Talep formunda "${f.label}" alanının seçenekleri boş.`);
  }
  for (const [id, n] of Object.entries(def.nodes)) {
    const t = `"${titles[id]}"`;
    if (n.type === "rules") {
      const checks = (n.checks as { label: string; ok: unknown }[]) ?? [];
      if (!checks.length) say(id, `${t} adımına en az bir şart ekleyin.`);
    }
    if (
      n.type === "condition" &&
      ((n.branches as { when: unknown }[]) ?? []).some((b) => b.when === true)
    )
      say(id, `${t} adımında durumu seçilmemiş bir yol var.`);
    if (n.type === "read" && !Object.keys((n.fields as Obj) ?? {}).length)
      say(id, `${t} adımında alınacak bilgiyi seçin.`);
    if (n.type === "compute" && !Object.keys((n.assign as Obj) ?? {}).length)
      say(id, `${t} adımına bir hesap ekleyin.`);
    if (n.type === "notify" && n.channel === "app") {
      if (unpicked(n.recipients)) say(id, `${t} adımında kime gideceğini seçin.`);
      if (!String(n.title ?? "").trim()) say(id, `${t} adımına bir başlık yazın.`);
    }
    if (n.type === "approval") {
      if (unpicked(n.approvers)) say(id, `${t} adımında kimin onaylayacağını seçin.`);
    }
    if (n.type === "task" || n.type === "ask") {
      if (unpicked(n.assignee)) say(id, `${t} adımında kimin yapacağını seçin.`);
      if (!String(n.title ?? "").trim()) say(id, `${t} adımına bir başlık yazın.`);
      if (n.type === "ask") {
        const fields = (n.fields as { label: string }[] | undefined) ?? [];
        if (!fields.length || fields.some((f) => !f.label.trim()))
          say(id, `${t} adımında soruyu yazın.`);
      }
    }
    if (n.type === "update") {
      const values = Object.entries((n.set as Obj) ?? {});
      if (!values.length) say(id, `${t} adımında değiştirilecek alanı seçin.`);
      for (const [k, v] of values)
        if (v === "" || v === null) say(id, `${t} adımında "${CARD_FIELDS[k]}" değeri boş.`);
    }
    if (n.type === "subflow" && !n.flow_id) say(id, `${t} adımında çalıştırılacak akışı seçin.`);
    if (n.type === "webhook") {
      if (!n.endpoint_id) say(id, `${t} adımında gönderilecek adresi seçin.`);
      const chosen = (n.fields as string[] | undefined) ?? [];
      if (!chosen.length) say(id, `${t} adımında gönderilecek bilgiyi seçin.`);
      if (chosen.some((k) => !known.has(k)))
        say(id, `${t} adımında silinmiş bir bilgi seçili; işaretini kaldırın.`);
    }
    if (n.type === "document") {
      if (!String(n.title ?? "").trim()) say(id, `${t} adımına bir başlık yazın.`);
      if (!String(n.text ?? "").trim()) say(id, `${t} adımında belgenin metnini yazın.`);
      const bad = placeholders(`${String(n.title ?? "")} ${String(n.text ?? "")}`).find(
        (k) => !known.has(k),
      );
      if (bad !== undefined)
        say(id, `${t} adımında {${bad}} diye bir bilgi yok; düğmelerle ekleyin.`);
    }
    for (const p of portsOf(n))
      if (p.id !== "exception" && !def.nodes[targetOf(n, p.id) ?? ""])
        say(id, `${t} adımının "${p.label}" yolu bir adıma bağlı değil.`);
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
            ? `${t} adımı "${v.label}" bilgisini kullanıyor, ama bu bilgi daha önce alınmıyor.`
            : `${t} adımı silinmiş bir bilgiyi kullanıyor; şartı yeniden seçin.`,
        );
      }
    if (ctx.rules.length)
      for (const c of codesIn(n))
        if (!findRule(c, ctx))
          say(id, `${t} adımı bağlı yönetmelikte olmayan bir kuralı kullanıyor.`);
  }
  return out;
}

/** The database's message with step and field names in place of their ids. */
export function humanize(message: string, titles: Record<string, string>, form?: FormDef): string {
  const fields = Object.fromEntries((form?.fields ?? []).map((f) => [f.key, f.label]));
  return message
    .replace(/"([^"]+)"/g, (all, id: string) => {
      const name = titles[id] ?? fields[id];
      return name ? `"${name}"` : all;
    })
    .replace(
      /\bdüğüm(\p{L}*)/gu,
      (_, end: string) => `adım${end.replace(/ü/g, "ı").replace(/e/g, "a")}`,
    )
    .replace(/\bAkışta düğüm yok/g, "Akışta adım yok");
}
