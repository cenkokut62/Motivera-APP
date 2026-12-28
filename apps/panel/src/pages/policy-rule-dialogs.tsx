import { t } from "@motivera/ui/i18n";
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
  cn,
  toast,
  MoneyInput,
} from "@motivera/ui";
import { Check, ChevronDown, Plus, X, PencilLine } from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState, type ComponentProps } from "react";
import { supabase } from "../lib/supabase";
import { parseOptions } from "./employee-form";
import { own } from "./payroll-section";
import {
  emptyValue,
  formatValue,
  nextCode,
  optionLabel,
  PARAM_TYPE_LABEL,
  type ParamType,
  type ParamValue,
  type PolicyParameter,
  sentenceParts,
  VALUE_SLOT,
  VALUE_SLOT_TEXT,
  valueError,
} from "./policy-values";

export interface Named {
  id: string;
  name: string;
}

type Shape = Pick<PolicyParameter, "type" | "options" | "unit" | "option_labels">;
type Override = PolicyParameter["overrides"][number];

/** The value inside a rule sentence: the one thing the reader is looking for. */
export function ValueToken({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return (
    <span
      className={cn(
        "inline-block rounded-[7px] px-1.5 py-px font-semibold tabular-nums",
        muted
          ? "bg-surface-muted text-foreground-muted ring-1 ring-border"
          : "bg-accent-soft text-on-accent-soft ring-1 ring-primary/15",
      )}
    >
      {children}
    </span>
  );
}

/** A rule read as a sentence with its value in place. */
export function RuleSentence({
  rule,
  value,
  roles,
  className,
}: {
  rule: Pick<PolicyParameter, "label" | "sentence"> & Shape;
  value: ParamValue;
  roles: ReadonlyMap<string, string>;
  className?: string;
}) {
  const [before, after] = sentenceParts(rule);
  const text = formatValue(rule, value, roles);
  return (
    <p className={cn("text-[0.9375rem] leading-relaxed text-pretty", className)}>
      {before}
      <ValueToken muted={text === "—"}>{text}</ValueToken>
      {after}
    </p>
  );
}

/** Save organization values: upsert first, then drop removed ones, so a failure never loses kept values. */
async function saveOverrides(id: string, tenantId: string, list: Override[], before: Override[]) {
  if (list.length) {
    const { error } = await supabase.from("policy_parameter_overrides").upsert(
      list.map((o) => ({
        parameter_id: id,
        organization_id: o.organization_id,
        tenant_id: tenantId,
        value: o.value,
      })),
    );
    if (error) return error;
  }
  const kept = list.map((o) => o.organization_id);
  if (!before.some((o) => !kept.includes(o.organization_id))) return null;
  return (
    await supabase
      .from("policy_parameter_overrides")
      .delete()
      .eq("parameter_id", id)
      .not("organization_id", "in", `(${kept.join(",") || "00000000-0000-0000-0000-000000000000"})`)
  ).error;
}

const saveError = (e: { code?: string; message: string }) =>
  e.code === "22023" ? e.message : t("Kaydedilemedi. Tekrar deneyin.");

/** Change a rule's value, its organization values and, under "Gelişmiş", its wording. */
export function RuleEditDialog({
  open,
  rule,
  tenantId,
  orgs,
  roles,
  onClose,
  onSaved,
}: {
  open: boolean;
  rule: PolicyParameter | undefined;
  tenantId: string;
  orgs: readonly Named[];
  roles: readonly Named[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [value, setValue] = useState<ParamValue>(null);
  const [overrides, setOverrides] = useState<Override[]>([]);
  const [label, setLabel] = useState("");
  const [sentence, setSentence] = useState("");
  const [help, setHelp] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open && rule) {
      setValue(rule.value);
      setOverrides(rule.overrides);
      setLabel(rule.label);
      setSentence((rule.sentence ?? "").replace(VALUE_SLOT, VALUE_SLOT_TEXT));
      setHelp(rule.help ?? "");
      setAdvanced(false);
      setErrors({});
    }
  }, [open, rule]);
  if (!rule) return null;

  const roleNames = new Map(roles.map((r) => [r.id, r.name]));
  const shown = { ...rule, label: label || rule.label, sentence: toSlot(sentence) };
  const free = orgs.filter((o) => !overrides.some((x) => x.organization_id === o.id));

  async function save() {
    if (!rule) return;
    const e: Record<string, string> = {};
    const bad = valueError(rule, value);
    if (bad) e.value = bad;
    for (const o of overrides) {
      const m = valueError(rule, o.value);
      if (m) e[o.organization_id] = m;
    }
    if (!label.trim()) e.label = t("Kısa adı yazın");
    if (slotCount(sentence) > 1)
      e.sentence = t("{slot} yalnızca bir kez geçebilir", { slot: VALUE_SLOT_TEXT });
    if (Object.keys(e).length) {
      if (e.label || e.sentence) setAdvanced(true);
      return setErrors(e);
    }
    setBusy(true);
    const { error } = await supabase
      .from("policy_parameters")
      .update({
        value,
        label: label.trim(),
        sentence: toSlot(sentence) || null,
        help: help.trim() || null,
      })
      .eq("id", rule.id);
    const err = error ?? (await saveOverrides(rule.id, tenantId, overrides, rule.overrides));
    setBusy(false);
    if (err) return setErrors({ form: saveError(err) });
    toast.success(t("Kural güncellendi"), { description: label.trim() });
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={PencilLine}
        title={rule.label}
        description={rule.topic ?? undefined}
        className="sm:max-w-2xl"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button type="submit" form="rule-edit" disabled={busy}>
              {busy ? t("Kaydediliyor…") : t("Kaydet")}
            </Button>
          </>
        }
      >
        <form id="rule-edit" noValidate onSubmit={own(save)} className="flex flex-col gap-6">
          <Preview>
            <RuleSentence rule={shown} value={value} roles={roleNames} />
            {rule.help && <p className="text-sm text-foreground-muted">{rule.help}</p>}
          </Preview>

          <Field label={t("Firmadaki değer")} error={errors.value}>
            {(p) => (
              <ValueInput id={p.id} shape={rule} roles={roles} value={value} onChange={setValue} />
            )}
          </Field>

          <section aria-labelledby="rule-orgs" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <h3 id="rule-orgs" className="text-sm font-semibold">
                  {t("Organizasyona göre farklı değer")}
                </h3>
                <p className="text-[0.8125rem] text-foreground-muted">
                  {t("Verilmeyen organizasyonlarda firmadaki değer geçerlidir.")}
                </p>
              </div>
              {free.length > 0 && (
                <Select
                  value=""
                  onValueChange={(id) =>
                    setOverrides([...overrides, { organization_id: id, value }])
                  }
                >
                  <SelectTrigger aria-label={t("Organizasyon ekle")} className="h-9 w-auto gap-1.5">
                    <Plus className="size-4" />
                    <span className="text-sm">{t("Organizasyon ekle")}</span>
                  </SelectTrigger>
                  <SelectContent>
                    {free.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            {overrides.length > 0 && (
              <ul className="flex flex-col divide-y divide-border rounded-card border border-border">
                {overrides.map((o, i) => {
                  const name =
                    orgs.find((x) => x.id === o.organization_id)?.name ?? t("Organizasyon");
                  return (
                    <li key={o.organization_id} className="flex flex-col gap-1 px-4 py-3">
                      <div className="grid items-center gap-3 sm:grid-cols-[11rem_minmax(0,1fr)_auto]">
                        <span className="truncate text-sm font-medium">{name}</span>
                        <ValueInput
                          id={`ov-${o.organization_id}`}
                          label={t("{name} için değer", { name })}
                          shape={rule}
                          roles={roles}
                          value={o.value}
                          onChange={(v) =>
                            setOverrides(
                              overrides.map((x, j) => (j === i ? { ...x, value: v } : x)),
                            )
                          }
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t("{name} için değeri kaldır", { name })}
                          onClick={() => setOverrides(overrides.filter((_, j) => j !== i))}
                        >
                          <X />
                        </Button>
                      </div>
                      {errors[o.organization_id] && (
                        <p className="text-[0.8125rem] text-danger">{errors[o.organization_id]}</p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-4 border-t border-border pt-4">
            <button
              type="button"
              aria-expanded={advanced}
              onClick={() => setAdvanced(!advanced)}
              className="flex items-center gap-1.5 self-start rounded-control text-sm font-medium text-foreground-muted hover:text-foreground"
            >
              <ChevronDown
                className={cn("size-4 transition-transform", advanced && "rotate-180")}
              />
              {t("Gelişmiş: kuralın adı ve cümlesi")}
            </button>
            {advanced && (
              <div className="flex flex-col gap-4">
                <Field
                  label={t("Kısa ad")}
                  error={errors.label}
                  hint={t("Listelerde ve akış düzenleyicide bu adla görünür.")}
                >
                  {(p) => (
                    <Input
                      {...p}
                      maxLength={200}
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                    />
                  )}
                </Field>
                <SentenceField value={sentence} onChange={setSentence} error={errors.sentence} />
                <Field
                  label={t("Açıklama (isteğe bağlı)", undefined, "task")}
                  hint={t("Kuralın altında küçük yazıyla görünür.")}
                >
                  {(p) => (
                    <Textarea
                      {...p}
                      rows={2}
                      maxLength={600}
                      value={help}
                      onChange={(e) => setHelp(e.target.value)}
                    />
                  )}
                </Field>
                <p className="text-[0.8125rem] text-foreground-muted">
                  {t("Bu kuralı kullanan akışlar yeni adı ve değeri kendiliğinden gösterir.")}
                </p>
              </div>
            )}
          </section>
          {errors.form && <p className="text-sm text-danger">{errors.form}</p>}
        </form>
      </DialogContent>
    </Dialog>
  );
}

// Saved with the rule and read inside the firm's Turkish sentence, so never translated.
const UNITS = ["gün", "iş günü", "ay", "saat", "%", "TL", "adet", "kez"]; // i18n-stored
const STEPS = [t("Kural"), t("Cevap türü"), t("Değer")] as const;

const toSlot = (s: string) => s.trim().replace(VALUE_SLOT_TEXT, VALUE_SLOT);
const slotCount = (s: string) => s.split(VALUE_SLOT_TEXT).length - 1;

/** "Kendi kuralını ekle": a three-step guide that says what each step is for. */
export function AddRuleDialog({
  open,
  versionId,
  tenantId,
  codes,
  topics,
  sort,
  roles,
  onClose,
  onSaved,
}: {
  open: boolean;
  versionId: string;
  tenantId: string;
  codes: readonly string[];
  topics: readonly string[];
  sort: number;
  roles: readonly Named[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [step, setStep] = useState(0);
  const [topic, setTopic] = useState("");
  const [newTopic, setNewTopic] = useState("");
  const [sentence, setSentence] = useState("");
  const [label, setLabel] = useState("");
  const [type, setType] = useState<ParamType>("number");
  const [unit, setUnit] = useState("gün"); /* i18n-stored */
  const [optionText, setOptionText] = useState("");
  const [value, setValue] = useState<ParamValue>(null);
  const [help, setHelp] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setStep(0);
      setTopic(topics[0] ?? "__new");
      setNewTopic("");
      setSentence("");
      setLabel("");
      setType("number");
      setUnit("gün"); // i18n-stored
      setOptionText("");
      setValue(null);
      setHelp("");
      setErrors({});
    }
  }, [open, topics]);

  const options = type === "choice" || type === "multi_choice" ? parseOptions(optionText) : null;
  const shape: Shape = {
    type,
    options,
    unit: type === "number" || type === "range" ? unit.trim() || null : null,
    option_labels: null,
  };
  const rule = { label: label || t("Yeni kural"), sentence: toSlot(sentence), ...shape };
  const chosenTopic = topic === "__new" ? newTopic.trim() : topic;

  function next() {
    const e: Record<string, string> = {};
    if (step === 0) {
      if (!chosenTopic) e.topic = t("Bir konu seçin ya da yazın");
      if (!sentence.trim()) e.sentence = t("Kuralı bir cümleyle yazın");
      else if (slotCount(sentence) > 1)
        e.sentence = t("{slot} yalnızca bir kez geçebilir", { slot: VALUE_SLOT_TEXT });
      if (!label.trim()) e.label = t("Kısa adı yazın");
    }
    if (step === 1 && options && options.length < 2) e.options = t("En az iki seçenek yazın");
    if (Object.keys(e).length) return setErrors(e);
    setErrors({});
    if (step === 1 && valueError(shape, value)) setValue(emptyValue(type, options ?? []));
    setStep(step + 1);
  }

  async function save() {
    const bad = valueError(shape, value);
    if (bad) return setErrors({ value: bad });
    setBusy(true);
    const code = nextCode(codes);
    const { error } = await supabase.from("policy_parameters").insert({
      tenant_id: tenantId,
      policy_version_id: versionId,
      code,
      label: label.trim(),
      topic: chosenTopic,
      sentence: toSlot(sentence),
      help: help.trim() || null,
      type,
      unit: shape.unit,
      options,
      value,
      sort,
    });
    setBusy(false);
    if (error) return setErrors({ value: saveError(error) });
    toast.success(t("Kural eklendi"), { description: label.trim() });
    onSaved();
  }

  const last = step === STEPS.length - 1;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Plus}
        title={t("Kendi kuralınızı ekleyin")}
        description={t("Üç adımda: kuralı yazın, cevabın türünü seçin, değeri girin.")}
        className="sm:max-w-2xl"
        footer={
          <>
            {step > 0 ? (
              <Button variant="secondary" className="mr-auto" onClick={() => setStep(step - 1)}>
                {t("Geri")}
              </Button>
            ) : (
              <Button variant="secondary" onClick={onClose}>
                {t("Vazgeç")}
              </Button>
            )}
            <Button type="submit" form="rule-add" disabled={busy}>
              {last ? (busy ? t("Ekleniyor…") : t("Kuralı ekle")) : t("Devam")}
            </Button>
          </>
        }
      >
        <Steps current={step} />
        <form
          id="rule-add"
          noValidate
          onSubmit={own(async () => (last ? save() : next()))}
          className="flex flex-col gap-5 pt-5"
        >
          {step === 0 && (
            <>
              <Field
                label={t("Konu", undefined, "topic")}
                error={errors.topic}
                hint={t("Kurallar ekranda konu başlıkları altında listelenir.")}
              >
                {(p) => (
                  <div className="flex flex-col gap-2">
                    <Select value={topic} onValueChange={setTopic}>
                      <SelectTrigger id={p.id}>
                        <SelectValue placeholder={t("Konu seçin")} />
                      </SelectTrigger>
                      <SelectContent>
                        {topics.map((t) => (
                          <SelectItem key={t} value={t}>
                            {t}
                          </SelectItem>
                        ))}
                        <SelectItem value="__new">{t("Yeni konu…")}</SelectItem>
                      </SelectContent>
                    </Select>
                    {topic === "__new" && (
                      <Input
                        aria-label={t("Yeni konunun adı")}
                        maxLength={80}
                        placeholder={t("Örnek: Yemek kartı")}
                        value={newTopic}
                        onChange={(e) => setNewTopic(e.target.value)}
                      />
                    )}
                  </div>
                )}
              </Field>
              <SentenceField value={sentence} onChange={setSentence} error={errors.sentence} />
              <Field
                label={t("Kısa ad")}
                error={errors.label}
                hint={t("Listelerde ve akış düzenleyicide bu adla görünür.")}
              >
                {(p) => (
                  <Input
                    {...p}
                    maxLength={200}
                    placeholder={t("Örnek: Asgari avans tutarı")}
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                  />
                )}
              </Field>
            </>
          )}

          {step === 1 && (
            <>
              <fieldset className="flex flex-col gap-3">
                <legend className="mb-1 text-sm font-medium">
                  {t("Bu kurala nasıl bir cevap verilir?")}
                </legend>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {(Object.keys(PARAM_TYPE_LABEL) as ParamType[]).map((kind) => (
                    <label
                      key={kind}
                      className={cn(
                        "flex cursor-pointer items-start gap-3 rounded-card border bg-background px-4 py-3 transition-colors",
                        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                        type === kind
                          ? "border-primary bg-accent-soft/50"
                          : "border-border hover:border-border-strong",
                      )}
                    >
                      <input
                        type="radio"
                        name="rule-type"
                        className="sr-only"
                        checked={type === kind}
                        onChange={() => {
                          setType(kind);
                          setValue(emptyValue(kind, options ?? []));
                        }}
                      />
                      <span
                        aria-hidden
                        className={cn(
                          "mt-0.5 grid size-[1.125rem] shrink-0 place-items-center rounded-full border",
                          type === kind
                            ? "border-primary bg-primary text-on-primary"
                            : "border-border-input",
                        )}
                      >
                        {type === kind && <Check className="size-3" strokeWidth={3} />}
                      </span>
                      <span className="flex flex-col gap-0.5">
                        <span className="text-sm font-medium">{PARAM_TYPE_LABEL[kind].name}</span>
                        <span className="text-[0.8125rem] text-foreground-muted">
                          {t("Örnek: {example}", { example: PARAM_TYPE_LABEL[kind].example })}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {(type === "number" || type === "range") && (
                <Field
                  label={t("Birim")}
                  hint={t("Değerin yanında yazar. Listede yoksa kendiniz yazın.")}
                >
                  {(p) => (
                    <div className="flex flex-col gap-2.5">
                      <div
                        className="flex flex-wrap gap-1.5"
                        role="group"
                        aria-label={t("Sık kullanılan birimler")}
                      >
                        {UNITS.map((u) => (
                          <button
                            key={u}
                            type="button"
                            aria-pressed={unit === u}
                            onClick={() => setUnit(u)}
                            className="rounded-full border border-border px-3 py-1 text-[0.8125rem] transition-colors hover:border-border-strong aria-pressed:border-primary aria-pressed:bg-accent-soft aria-pressed:text-on-accent-soft"
                          >
                            {u}
                          </button>
                        ))}
                      </div>
                      <Input
                        {...p}
                        maxLength={30}
                        className="max-w-48"
                        placeholder={t("Birimsiz")}
                        value={unit}
                        onChange={(e) => setUnit(e.target.value)}
                      />
                    </div>
                  )}
                </Field>
              )}
              {options && (
                <Field
                  label={t("Seçenekler")}
                  error={errors.options}
                  hint={t("Her satıra bir seçenek.")}
                >
                  {(p) => (
                    <Textarea
                      {...p}
                      rows={4}
                      placeholder={t("İnsan Kaynakları\nGenel müdür")}
                      value={optionText}
                      onChange={(e) => setOptionText(e.target.value)}
                    />
                  )}
                </Field>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <Preview>
                <RuleSentence
                  rule={rule}
                  value={value}
                  roles={new Map(roles.map((r) => [r.id, r.name]))}
                />
              </Preview>
              <Field label={t("Firmadaki değer")} error={errors.value}>
                {(p) => (
                  <ValueInput
                    id={p.id}
                    shape={shape}
                    roles={roles}
                    value={value}
                    onChange={setValue}
                  />
                )}
              </Field>
              <Field
                label={t("Açıklama (isteğe bağlı)", undefined, "task")}
                hint={t("Kuralın altında küçük yazıyla görünür.")}
              >
                {(p) => (
                  <Textarea
                    {...p}
                    rows={2}
                    maxLength={600}
                    placeholder={t("Örnek: Reddedilen talepler sayılmaz.")}
                    value={help}
                    onChange={(e) => setHelp(e.target.value)}
                  />
                )}
              </Field>
              <p className="text-[0.8125rem] text-foreground-muted">
                {t(
                  "Organizasyona göre farklı değeri, kuralı ekledikten sonra Düzenle ile verebilirsiniz.",
                )}
              </p>
            </>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Steps({ current }: { current: number }) {
  return (
    <ol className="flex items-center gap-2" aria-label={t("Adımlar")}>
      {STEPS.map((s, i) => (
        <li
          key={s}
          className="flex flex-1 items-center gap-2"
          aria-current={i === current ? "step" : undefined}
        >
          <span
            className={cn(
              "grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums",
              i < current && "bg-primary text-on-primary",
              i === current && "bg-accent-soft text-on-accent-soft ring-1 ring-primary/30",
              i > current && "bg-surface-muted text-foreground-muted",
            )}
          >
            {i < current ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
          </span>
          <span
            className={cn(
              "text-sm",
              i === current
                ? "font-medium whitespace-nowrap"
                : "text-foreground-muted max-sm:sr-only",
            )}
          >
            {s}
          </span>
          {i < STEPS.length - 1 && <span aria-hidden className="h-px flex-1 bg-border" />}
        </li>
      ))}
    </ol>
  );
}

function Preview({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-card border border-border bg-background px-4 py-3.5">
      <span className="text-xs font-semibold tracking-[0.06em] text-foreground-muted uppercase">
        {t("Önizleme")}
      </span>
      {children}
    </div>
  );
}

function SentenceField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (v: string) => void;
  error?: string;
}) {
  return (
    <Field
      label={t("Kural cümlesi")}
      error={error}
      hint={t("Değerin geleceği yere {slot} yazın. Örnek: Bir avans en az {slot} olabilir.", {
        slot: VALUE_SLOT_TEXT,
      })}
    >
      {(p) => (
        <div className="flex flex-col gap-2">
          <Textarea
            {...p}
            rows={2}
            maxLength={300}
            placeholder={t("Bir avans en az {slot} olabilir.", { slot: VALUE_SLOT_TEXT })}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
          {slotCount(value) === 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => onChange(`${value.trimEnd()} ${VALUE_SLOT_TEXT}`.trimStart())}
            >
              <Plus />
              {t("{slot} ekle", { slot: VALUE_SLOT_TEXT })}
            </Button>
          )}
        </div>
      )}
    </Field>
  );
}

const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));

/** A lira rule is typed as money; days, counts and percentages stay plain. */
function AmountInput({
  money,
  value,
  onChange,
  ...props
}: Omit<ComponentProps<typeof Input>, "value" | "onChange" | "size"> & {
  money: boolean;
  value: number | null | undefined;
  onChange: (v: number | null) => void;
}) {
  if (money)
    return <MoneyInput {...props} value={value} onChange={(v) => onChange(numOrNull(v))} />;
  return (
    <Input
      {...props}
      inputMode="decimal"
      value={typeof value === "number" ? String(value) : ""}
      onChange={(e) => onChange(numOrNull(e.target.value))}
    />
  );
}

function ValueInput({
  id,
  label,
  shape,
  roles,
  value,
  onChange,
}: {
  id: string;
  label?: string;
  shape: Shape;
  roles: readonly Named[];
  value: ParamValue;
  onChange: (v: ParamValue) => void;
}) {
  const aria = label ? { "aria-label": label } : {};
  const unit = shape.unit && (
    <span className="shrink-0 text-sm text-foreground-muted">{shape.unit}</span>
  );
  switch (shape.type) {
    case "number":
      return (
        <div className="flex items-center gap-2.5">
          <AmountInput
            id={id}
            {...aria}
            money={shape.unit === "TL"}
            className="max-w-48 tabular-nums"
            value={typeof value === "number" ? value : null}
            onChange={onChange}
          />
          {unit}
        </div>
      );
    case "boolean":
      return (
        <label className="flex h-10 items-center gap-2.5 text-sm">
          <Switch id={id} {...aria} checked={value === true} onCheckedChange={onChange} />
          {value === true ? t("Evet") : t("Hayır")}
        </label>
      );
    case "choice":
      return (
        <Select value={typeof value === "string" ? value : ""} onValueChange={onChange}>
          <SelectTrigger id={id} {...aria}>
            <SelectValue placeholder={t("Seçin")} />
          </SelectTrigger>
          <SelectContent>
            {(shape.options ?? []).map((o) => (
              <SelectItem key={o} value={o}>
                {optionLabel(shape, o)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    case "multi_choice": {
      const picked = Array.isArray(value) ? (value as string[]) : [];
      return (
        <div id={id} role="group" {...aria} className="flex flex-wrap gap-x-5 gap-y-2.5 py-1">
          {(shape.options ?? []).map((o) => (
            <label key={o} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={picked.includes(o)}
                onCheckedChange={(c) =>
                  onChange(c === true ? [...picked, o] : picked.filter((x) => x !== o))
                }
              />
              {optionLabel(shape, o)}
            </label>
          ))}
        </div>
      );
    }
    case "role":
      return (
        <Select value={typeof value === "string" ? value : ""} onValueChange={onChange}>
          <SelectTrigger id={id} {...aria}>
            <SelectValue placeholder={roles.length ? t("Rol seçin") : t("Firmada rol yok")} />
          </SelectTrigger>
          <SelectContent>
            {roles.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {r.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    case "range": {
      const r = (value ?? {}) as { min?: number | null; max?: number | null };
      const part = (k: "min" | "max", text: string) => (
        <AmountInput
          money={shape.unit === "TL"}
          id={k === "min" ? id : undefined}
          aria-label={
            k === "min"
              ? t("{label}: en az", { label: label ?? t("Değer") })
              : t("{label}: en çok", { label: label ?? t("Değer") })
          }
          className="max-w-28 tabular-nums"
          placeholder={text}
          value={r[k]}
          onChange={(v) => onChange({ ...r, [k]: v })}
        />
      );
      return (
        <div className="flex items-center gap-2">
          {part("min", t("En az"))}
          <span aria-hidden className="text-foreground-muted">
            –
          </span>
          {part("max", t("En çok"))}
          {unit}
        </div>
      );
    }
    case "date_range": {
      const r = (value ?? {}) as { from?: string; to?: string };
      return (
        <div className="flex items-center gap-2">
          <Input
            id={id}
            type="date"
            aria-label={t("{label}: başlangıç", { label: label ?? t("Değer") })}
            value={r.from ?? ""}
            onChange={(e) => onChange({ ...r, from: e.target.value })}
          />
          <span aria-hidden className="text-foreground-muted">
            –
          </span>
          <Input
            type="date"
            aria-label={t("{label}: bitiş", { label: label ?? t("Değer") })}
            value={r.to ?? ""}
            onChange={(e) => onChange({ ...r, to: e.target.value })}
          />
        </div>
      );
    }
  }
}
