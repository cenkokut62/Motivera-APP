import { inTurkish, t } from "@motivera/ui/i18n";
import {
  type AnimatedIcon,
  Button,
  Dialog,
  DialogContent,
  Field,
  IconTile,
  Input,
  Switch,
} from "@motivera/ui";
import {
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  ClipboardList,
  FileText,
  Gavel,
  Hourglass,
  Pencil,
  ShieldCheck,
  Umbrella,
  Wallet,
} from "@motivera/ui/icons";
import { Building2, Calculator, Split } from "lucide-react";
import { useState } from "react";
import {
  CalcFields,
  ConditionEditor,
  type EditorContext,
  ValuePicker,
  editorContext,
} from "./condition-editor";
import {
  type Atom,
  type Calc,
  type Cond,
  type Condition,
  type ExprContext,
  type FlowValue,
  build,
  buildCalc,
  calcDone,
  describe,
  isComplete,
  parse,
  parseCalc,
  sayCalc,
  sayCondition,
} from "./expr";
import type { FlowDef } from "./flow-model";
import { type Lookups, facts, namesOf, pickable } from "./flow-values";
import type { FormDef } from "./form-model";

export interface StepContext {
  def: FlowDef;
  /** The step being set up; decides what is already known there. */
  id: string;
  names: ExprContext;
  lookups: Lookups;
}
const envOf = (s: StepContext): EditorContext =>
  editorContext(s.names, pickable(s.def, s.id, s.names, s.lookups));

const BLANK: Condition = { only: null, join: "and", items: [{ a: null, op: "eq" }] };

/** Editing starts from what is stored; a condition the editor cannot take apart starts over on request. */
function useCondition(value: unknown) {
  const [cond, setCond] = useState<Condition | null>(() =>
    value === undefined ? BLANK : parse(value),
  );
  return [cond, setCond] as const;
}

function Unreadable({
  value,
  ctx,
  onReset,
}: {
  value: unknown;
  ctx: ExprContext;
  onReset: () => void;
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-card border border-border p-4 text-sm">
      <p>{describe(value, ctx)}</p>
      <p className="text-foreground-muted">
        {t(
          "Bu şart birkaç şartın iç içe kullanımıyla kurulmuş. Olduğu gibi çalışır; değiştirmek için yeniden kurmanız gerekir.",
        )}
      </p>
      <Button type="button" variant="secondary" size="sm" onClick={onReset}>
        {t("Yeniden kur")}
      </Button>
    </div>
  );
}

/** One case of a "Duruma göre ayır" step, or any other plain yes/no question. */
export function ConditionDialog({
  title,
  description,
  value,
  step,
  onSave,
  onClose,
}: {
  title: string;
  description: string;
  value: unknown;
  step: StepContext;
  onSave: (expr: unknown) => void;
  onClose: () => void;
}) {
  const [cond, setCond] = useCondition(value);
  const env = envOf(step);
  const ready = cond !== null && isComplete(cond);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Split}
        className="sm:max-w-2xl"
        title={title}
        description={description}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button disabled={!ready} onClick={() => ready && onSave(build(cond))}>
              {t("Tamam")}
            </Button>
          </>
        }
      >
        {cond ? (
          <ConditionEditor value={cond} onChange={setCond} env={env} />
        ) : (
          <Unreadable value={value} ctx={env.ctx} onReset={() => setCond(BLANK)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

export interface Check {
  id: string;
  label: string;
  ok: unknown;
  exception?: boolean;
  detail?: unknown;
}

interface Preset {
  icon: AnimatedIcon;
  title: string;
  text: string;
  label: string;
  cond: Condition;
}

const ref = (r: string): Atom => ({ kind: "ref", ref: r });
const one = (r: string): Calc => ({ kind: "one", a: ref(r) });
const n = (v: number | null): Atom => ({ kind: "number", v });
const when = (...items: Cond[]): Condition => ({ only: null, join: "and", items });

/** The rules firms ask for most, ready to adjust. Only those the form and the package allow are offered. */
function presetsFor(step: StepContext, env: EditorContext): Preset[] {
  const all = facts(step.def, step.lookups);
  // Something a step already collects goes by the same name; use that instead of collecting it again.
  const has = (fact: string): string | null => {
    const f = all.find((v) => v.ref === `fact:${fact}`);
    return f ? (env.picks.find((v) => v.label === f.label)?.ref ?? f.ref) : null;
  };
  const fields = (step.def.form as FormDef | undefined)?.fields ?? [];
  const money: FlowValue | undefined = env.picks.find(
    (v) => v.kind === "money" && v.ref.startsWith("input."),
  );
  const range = fields.some((f) => f.type === "date_range");
  const out: (Preset | false | null | undefined)[] = [];
  const contract = has("employee.contract_type");
  const rule = env.ctx.rules.find(
    (r) => r.type === "multi_choice" && r.options?.includes("indefinite"),
  );
  out.push(
    contract !== null && {
      icon: FileText,
      title: t("Sözleşme türü"),
      text: t("Yalnızca seçtiğiniz sözleşme türleri isteyebilir"),
      label: "Sözleşme türü uygun", // i18n-stored
      cond: when({
        a: one(contract),
        op: "in",
        b: rule ? { kind: "param", code: rule.code } : { kind: "list", v: [] },
      }),
    },
  );
  const hired = has("employee.hire_date");
  out.push(
    hired !== null && {
      icon: CalendarClock,
      title: t("En az çalışma süresi"),
      text: t("İşe girişten bu yana belirli bir gün geçmiş olsun"),
      label: "En az çalışma süresi dolmuş", // i18n-stored
      cond: when({ a: { kind: "days", a: ref(hired), b: { kind: "today" } }, op: "gte", b: n(90) }),
    },
  );
  const trial = has("employee.probation_end_date");
  out.push(
    trial !== null && {
      icon: Hourglass,
      title: t("Deneme süresi"),
      text: t("Deneme süresi bitmiş olsun"),
      label: "Deneme süresi bitmiş", // i18n-stored
      cond: {
        only: null,
        join: "or",
        items: [
          { a: one(trial), op: "empty" },
          { a: one(trial), op: "lte", b: { kind: "today" } },
        ],
      },
    },
  );
  const discipline = has("discipline.count:12");
  out.push(
    discipline !== null && {
      icon: Gavel,
      title: t("Disiplin kaydı"),
      text: t("Son 12 ayda disiplin cezası olmasın"),
      label: "Disiplin kaydı yok", // i18n-stored
      cond: when({ a: one(discipline), op: "eq", b: n(0) }),
    },
  );
  const yearly = has("runs.count:365");
  out.push(
    yearly !== null && {
      icon: ClipboardList,
      title: t("Yıllık talep sınırı"),
      text: t("Bir yılda en çok kaç kez istenebilir"),
      label: "Yıllık talep sınırı aşılmamış", // i18n-stored
      cond: when({ a: one(yearly), op: "lt", b: n(3) }),
    },
  );
  const recent = has("runs.count:30");
  out.push(
    recent !== null && {
      icon: CalendarCheck,
      title: t("Talepler arası süre"),
      text: t("Önceki onaylı talebin üzerinden süre geçsin"),
      label: "Önceki talepten yeterli süre geçmiş", // i18n-stored
      cond: when({ a: one(recent), op: "eq", b: n(0) }),
    },
  );
  const net = has("salary.net");
  out.push(
    money && {
      icon: Wallet,
      title: t("Tutar sınırı"),
      text: t("{field} belirli bir tutarı aşmasın", { field: money.label }),
      label: "Tutar sınırı aşılmamış", // i18n-stored
      cond: when({ a: one(money.ref), op: "lte", b: n(null) }),
    },
    money &&
      net !== null && {
        icon: ChartColumn,
        title: t("Maaşa oran"),
        text: t("Tutar, net maaşın belirli bir yüzdesini aşmasın"),
        label: "Net maaşa oranı sınırı aşmıyor", // i18n-stored
        cond: when({
          a: { kind: "ratio", a: ref(money.ref), b: ref(net), digits: 1 },
          op: "lte",
          b: n(50),
        }),
      },
  );
  const [days, left, waiting, clash] = ["days", "balance", "pending", "overlap"].map((f) =>
    has(`leave.${f}`),
  );
  if (range && days && left && waiting && clash)
    out.push(
      {
        icon: Umbrella,
        title: t("Kalan izin"),
        text: t("İstenen gün, kalan izinden çok olmasın"),
        label: "Kalan izin yeterli", // i18n-stored
        cond: when({
          a: { kind: "math", op: "sub", a: ref(left), b: ref(waiting) },
          op: "gte",
          b: ref(days),
        }),
      },
      {
        icon: CalendarDays,
        title: t("Tarih çakışması"),
        text: t("Aynı tarihlerde başka talep olmasın"),
        label: "Aynı tarihlerde başka talep yok", // i18n-stored
        cond: when({ a: one(clash), op: "eq", b: n(0) }),
      },
    );
  const team = has("employee.department_id");
  out.push(
    team !== null && {
      icon: Building2,
      title: t("Departman"),
      text: t("Yalnızca seçtiğiniz departmanlar isteyebilir"),
      label: "Departman uygun", // i18n-stored
      cond: when({ a: one(team), op: "in", b: { kind: "list", v: [] } }),
    },
  );
  return out.filter((p): p is Preset => !!p);
}

/** One rule of a "Şartları kontrol et" step: pick a ready one or build your own. */
export function CheckDialog({
  value,
  step,
  canExempt,
  onSave,
  onClose,
}: {
  /** Absent: a new rule. */
  value?: Check;
  step: StepContext;
  /** The step has somewhere to send exceptions. */
  canExempt: boolean;
  onSave: (c: Omit<Check, "id">) => void;
  onClose: () => void;
}) {
  const env = envOf(step);
  const [cond, setCond] = useCondition(value?.ok);
  const [label, setLabel] = useState(value?.label ?? "");
  const [exception, setException] = useState(value ? value.exception === true : canExempt);
  const [picking, setPicking] = useState(!value);
  const ready = cond !== null && isComplete(cond);
  // Saved and read by employees, so it is worded in Turkish whatever language the editor is in.
  const auto =
    cond && isComplete(cond)
      ? inTurkish(() => {
          const names = namesOf(step.def, step.names.rules, step.lookups);
          return sayCondition(cond, envOf({ ...step, names }).ctx).slice(0, 200);
        })
      : "";

  function save() {
    // A rule that cannot be taken apart keeps its shape when only its name changes.
    const ok = cond ? build(cond) : value!.ok;
    onSave({ label: label.trim() || auto || "Şart", ok, ...(exception ? { exception } : {}) }); // i18n-stored
  }
  const presets = picking ? presetsFor(step, env) : [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={ShieldCheck}
        className="sm:max-w-2xl"
        title={value ? t("Şartı düzenle") : picking ? t("Hangi şart aransın?") : t("Şartı ayarla")}
        description={
          picking
            ? t("Hazır bir şart seçip değerini değiştirin ya da kendiniz kurun.")
            : t("Talep, bu şart sağlanıyorsa devam eder.")
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            {!picking && (
              <Button disabled={cond !== null && !ready} onClick={save}>
                {value ? t("Tamam") : t("Şartı ekle")}
              </Button>
            )}
          </>
        }
      >
        {picking ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {[
              ...presets,
              {
                icon: Pencil,
                title: t("Kendim kurayım"),
                text: t("Formdan ya da personel kartından bir bilgi seçin"),
                label: "",
                cond: BLANK,
              },
            ].map((p) => (
              <li key={p.title}>
                <button
                  type="button"
                  className="flex h-full w-full items-start gap-3 rounded-card border border-border bg-background p-3 text-left hover:border-border-strong/60 hover:bg-surface-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  onClick={() => {
                    setCond(p.cond);
                    setLabel(p.label);
                    setPicking(false);
                  }}
                >
                  <IconTile icon={p.icon} />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-sm font-medium">{p.title}</span>
                    <span className="text-[0.8125rem] text-foreground-muted">{p.text}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col gap-5">
            {cond ? (
              <ConditionEditor value={cond} onChange={setCond} env={env} />
            ) : (
              <Unreadable value={value?.ok} ctx={env.ctx} onReset={() => setCond(BLANK)} />
            )}
            <Field
              label={t("Çalışanın göreceği ad")}
              hint={t(
                "Şart sağlanmazsa çalışan bu cümleyi görür. Boş bırakırsanız yukarıdaki cümle kullanılır.",
              )}
            >
              {(p) => (
                <Input
                  {...p}
                  maxLength={200}
                  value={label}
                  placeholder={auto}
                  onChange={(e) => setLabel(e.target.value)}
                />
              )}
            </Field>
            {canExempt && (
              <label className="flex items-start gap-2.5 text-sm">
                <Switch className="mt-0.5" checked={exception} onCheckedChange={setException} />
                <span className="flex flex-col">
                  {t("Bu şart için istisna istenebilsin")}
                  <span className="text-[0.8125rem] text-foreground-muted">
                    {t("Çalışan gerekçesini yazar, talep istisna yolundan onaya gider.")}
                  </span>
                </span>
              </label>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** One calculated value of a "Hesapla" step. */
export function CalcDialog({
  value,
  name: given,
  step,
  onSave,
  onClose,
}: {
  value?: unknown;
  name: string;
  step: StepContext;
  onSave: (expr: unknown, name: string) => void;
  onClose: () => void;
}) {
  const env = envOf(step);
  const [calc, setCalc] = useState<Calc | null>(() =>
    value === undefined ? null : parseCalc(value),
  );
  const [name, setName] = useState(given);
  const ready = calc !== null && calcDone(calc);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Calculator}
        className="sm:max-w-xl"
        title={t("Ne hesaplansın?")}
        description={t("Sonuç, sonraki adımların şartlarında kullanılabilir.")}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button disabled={!ready} onClick={() => ready && onSave(buildCalc(calc), name.trim())}>
              {t("Tamam")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <ValuePicker
            label={t("Hesap", undefined, "calc")}
            value={calc}
            env={env}
            onChange={setCalc}
          />
          {calc && <CalcFields value={calc} env={env} onChange={setCalc} />}
          <p aria-live="polite" className="rounded-control bg-surface-muted px-3.5 py-2.5 text-sm">
            {calc ? sayCalc(calc, env.ctx) : t("Bir hesap seçin.")}
          </p>
          <Field label={t("Adı (isteğe bağlı)")} hint={t("Boşsa yukarıdaki cümleyle görünür.")}>
            {(p) => (
              <Input
                {...p}
                maxLength={80}
                value={name}
                placeholder={calc ? sayCalc(calc, env.ctx) : undefined}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
