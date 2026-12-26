import { t } from "@motivera/ui/i18n";
import {
  Button,
  Dialog,
  DialogContent,
  Field,
  IconTile,
  Illustration,
  Input,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
} from "@motivera/ui";
import {
  ArrowDown,
  ArrowUp,
  ClipboardList,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from "@motivera/ui/icons";
import { useState } from "react";
import type { FormField } from "../request-form";
import { RequestFields } from "../request-fields";
import { Chips, Choose, LimitField, Num, type Option, Pick } from "./controls";
import { type ExprContext, describe, refsIn, renameOption } from "./expr";
import { type FlowDef, omit } from "./flow-model";
import { titlesOf } from "./flow-text";
import { type Lookups, READ_FIELDS, fieldLabel } from "./flow-values";
import { type FormDef, type FormFieldDef, newField, nextOption } from "./form-model";
import { FIELD_ICON } from "./step-icons";

type FieldType = FormFieldDef["type"];
/** Name and what it is for. */
const TYPES: Record<FieldType, [name: string, hint: string]> = {
  text: [t("Yazı"), t("Açıklama, gerekçe")],
  money: [t("Tutar"), "TL olarak para"],
  number: [t("Sayı"), t("Adet, taksit")],
  date: [t("Tarih"), t("Tek bir gün")],
  date_range: [t("Tarih aralığı"), t("Başlangıç ve bitiş")],
  list: [t("Seçenekler"), t("Listeden biri seçilir")],
  person: [t("Kişi"), t("Çalışanlardan biri")],
  file: [t("Dosya"), t("PDF ya da fotoğraf")],
  expense_lines: [t("Masraflar"), t("Tür, tutar ve fiş")],
  consent: [t("Onay kutusu", undefined, "field"), t("Okudum, onaylıyorum")],
};
const CURRENCIES: Option[] = [
  ["TRY", t("Türk lirası")],
  ["USD", t("ABD doları")],
  ["EUR", t("Euro")],
  ["GBP", t("Sterlin")],
];

const refOf = (key: string) => `input.${key}`;
const reads = (x: unknown, key: string) =>
  [...refsIn(x)].some((r) => r === refOf(key) || r.startsWith(`${refOf(key)}.`));

/** Where a field is used, so removing it never breaks a rule silently. */
function usedBy(def: FlowDef, form: FormDef, key: string, titles: Record<string, string>) {
  const step = Object.keys(def.nodes).find((id) => reads(def.nodes[id], key));
  if (step) return t('"{name}" adımı', { name: titles[step] ?? "" });
  const field = form.fields.find((f) => f.key !== key && reads(omit(f, "key"), key));
  return field ? t('"{name}" alanı', { name: field.label }) : null;
}
const optionUsed = (def: FlowDef, key: string, option: string) =>
  JSON.stringify(renameOption(def, refOf(key), option, "\u0000")) !== JSON.stringify(def);

function withKey(x: FormFieldDef, k: keyof FormFieldDef, v: unknown): FormFieldDef {
  const o = omit(x, k) as Record<string, unknown>;
  if (v !== undefined) o[k] = v;
  return o as unknown as FormFieldDef;
}

/** The request form of a flow (doc §9): fields on the left, what the employee sees on the right. */
export function FormDialog({
  def,
  onDef,
  onClose,
  names,
  lookups,
  canEdit,
}: {
  def: FlowDef;
  onDef: (d: FlowDef) => void;
  onClose: () => void;
  names: ExprContext;
  lookups: Lookups;
  canEdit: boolean;
}) {
  const form = (def.form as FormDef | undefined) ?? { fields: [] };
  const { fields } = form;
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [sample, setSample] = useState<Record<string, unknown>>({});
  const titles = titlesOf(def, lookups);
  const set = (patch: Partial<FormDef>) => onDef({ ...def, form: { ...form, ...patch } });
  const put = (key: string, f: FormFieldDef) =>
    set({ fields: fields.map((x) => (x.key === key ? f : x)) });

  function add(type: FieldType) {
    const f = newField(
      type,
      fields.map((x) => x.key),
    );
    set({ fields: [...fields, f] });
    setOpen(f.key);
    setAdding(false);
  }
  function move(i: number, by: number) {
    const l = [...fields];
    [l[i], l[i + by]] = [l[i + by]!, l[i]!];
    set({ fields: l });
  }

  const palette = (
    <ul className="grid gap-2 sm:grid-cols-2">
      {(Object.keys(TYPES) as FieldType[]).map((kind) => (
        <li key={kind}>
          <button
            type="button"
            onClick={() => add(kind)}
            className="flex w-full items-center gap-3 rounded-card border border-border bg-background p-2.5 text-left hover:border-border-strong/60 hover:bg-surface-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <IconTile icon={FIELD_ICON[kind]} />
            <span className="flex min-w-0 flex-col">
              <span className="text-sm font-medium">{TYPES[kind][0]}</span>
              <span className="text-[0.8125rem] text-foreground-muted">{TYPES[kind][1]}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={ClipboardList}
        className="sm:max-w-5xl"
        title={t("Talep formu")}
        description={t("Çalışanın talep açarken dolduracağı alanlar.")}
        footer={<Button onClick={onClose}>{t("Tamam")}</Button>}
      >
        <Tabs defaultValue="fields">
          <TabsList>
            <TabsTrigger value="fields" icon={<ClipboardList />}>
              {t("Alanlar")}
            </TabsTrigger>
            <TabsTrigger value="limits" icon={<ShieldCheck />}>
              {t("Gönderim sınırları")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="fields">
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
              <fieldset disabled={!canEdit} className="flex min-w-0 flex-col gap-3">
                {fields.length === 0 && (
                  <div className="flex flex-col items-center gap-1 py-2 text-center">
                    <Illustration name="form" className="w-48" />
                    <p className="font-medium">{t("Çalışandan ne isteyeceksiniz?")}</p>
                    <p className="text-sm text-foreground-muted">
                      {t("İlk alanı seçin. Form boşken bu akıştan talep açılamaz.")}
                    </p>
                  </div>
                )}
                <ul className="flex flex-col gap-2">
                  {fields.map((f, i) => {
                    const used = usedBy(def, form, f.key, titles);
                    const on = open === f.key;
                    return (
                      <li
                        key={f.key}
                        className={cn(
                          "rounded-card border bg-background",
                          on
                            ? "border-border-strong/60 shadow-(--shadow-control)"
                            : "border-border",
                        )}
                      >
                        <div className="flex items-center gap-1 p-1.5">
                          <button
                            type="button"
                            aria-expanded={on}
                            onClick={() => setOpen(on ? null : f.key)}
                            className="flex min-w-0 flex-1 items-center gap-3 rounded-[8px] px-1.5 py-1 text-left hover:bg-surface-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          >
                            <IconTile icon={FIELD_ICON[f.type]} />
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate text-sm font-medium">
                                {f.label || t("Adsız alan")}
                              </span>
                              <span className="truncate text-[0.8125rem] text-foreground-muted">
                                {TYPES[f.type][0]}
                                {f.required ? t(", zorunlu") : ""}
                                {f.show_if !== undefined ? t(", duruma bağlı") : ""}
                              </span>
                            </span>
                          </button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            disabled={i === 0}
                            aria-label={t("{field}: yukarı taşı", { field: f.label })}
                            onClick={() => move(i, -1)}
                          >
                            <ArrowUp />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            disabled={i === fields.length - 1}
                            aria-label={t("{field}: aşağı taşı", { field: f.label })}
                            onClick={() => move(i, 1)}
                          >
                            <ArrowDown />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            disabled={used !== null}
                            aria-label={`${f.label}: sil`}
                            onClick={() => {
                              const left = fields.filter((x) => x.key !== f.key);
                              if (left.length) set({ fields: left });
                              else onDef(omit(def, "form") as FlowDef);
                            }}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                        {on && (
                          <div className="flex flex-col gap-4 border-t border-border p-4">
                            <FieldSettings
                              field={f}
                              fields={fields}
                              def={def}
                              onDef={onDef}
                              names={names}
                              onChange={(x) => put(f.key, x)}
                            />
                            {used && (
                              <p className="text-[0.8125rem] text-foreground-muted">
                                {t(
                                  "Bu alanı {by} kullanıyor; önce oradan çıkarırsanız silebilirsiniz.",
                                  { by: used },
                                )}
                              </p>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {canEdit &&
                  (fields.length === 0 || adding ? (
                    palette
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      className="self-start"
                      onClick={() => setAdding(true)}
                    >
                      <Plus />
                      {t("Alan ekle")}
                    </Button>
                  ))}
              </fieldset>
              <section
                aria-label={t("Çalışan böyle görür")}
                className="flex flex-col gap-4 rounded-card bg-surface-muted p-4 lg:sticky lg:top-0"
              >
                <h3 className="text-sm font-semibold">{t("Çalışan böyle görür")}</h3>
                <div className="flex flex-col gap-4 rounded-card border border-border bg-background p-4">
                  {fields.length ? (
                    <RequestFields
                      fields={fields as FormField[]}
                      values={sample}
                      onChange={setSample}
                      people={lookups.people}
                    />
                  ) : (
                    <p className="text-sm text-foreground-muted">
                      {t("Eklediğiniz alanlar burada görünür.")}
                    </p>
                  )}
                </div>
              </section>
            </div>
          </TabsContent>
          <TabsContent value="limits">
            <Limits form={form} set={set} disabled={!canEdit || !fields.length} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function Limits({
  form,
  set,
  disabled,
}: {
  form: FormDef;
  set: (patch: Partial<FormDef>) => void;
  disabled: boolean;
}) {
  const cool = form.reject_cooldown;
  return (
    <fieldset disabled={disabled} className="flex max-w-xl flex-col gap-5">
      <Num
        label={t("Aynı talep yeniden gönderilmeden önce kaç dakika geçsin")}
        hint={t("Yanlışlıkla iki kez göndermeyi önler. Boşsa 10 dakika; 0 yazarsanız beklenmez.")}
        min={0}
        max={1440}
        value={form.duplicate_minutes}
        onChange={(v) => set({ duplicate_minutes: v })}
      />
      <Num
        label={t("Bir kişi bir saatte en çok kaç talep açabilsin")}
        hint={t("Boşsa 10.")}
        min={1}
        max={100}
        value={form.limit_per_hour}
        onChange={(v) => set({ limit_per_hour: v })}
      />
      <label className="flex items-center gap-2.5 text-sm font-medium">
        <Switch
          checked={cool !== undefined}
          onCheckedChange={(on) =>
            set({ reject_cooldown: on ? { count: 3, hours: 24 } : undefined })
          }
        />
        {t("Üst üste reddedilen kişi bir süre beklesin")}
      </label>
      {cool && (
        <div className="grid grid-cols-2 gap-3">
          <Num
            label={t("Kaç ret")}
            min={1}
            max={20}
            value={cool.count}
            onChange={(v) => set({ reject_cooldown: { ...cool, count: v ?? 1 } })}
          />
          <Num
            label={t("Kaç saat içinde")}
            min={1}
            max={720}
            value={cool.hours}
            onChange={(v) => set({ reject_cooldown: { ...cool, hours: v ?? 1 } })}
          />
        </div>
      )}
    </fieldset>
  );
}

function FieldSettings({
  field: f,
  fields,
  def,
  onDef,
  names,
  onChange,
}: {
  field: FormFieldDef;
  fields: FormFieldDef[];
  def: FlowDef;
  onDef: (d: FlowDef) => void;
  names: ExprContext;
  onChange: (f: FormFieldDef) => void;
}) {
  const ranged = ["number", "money", "date", "date_range"].includes(f.type);
  const dated = f.type === "date" || f.type === "date_range";
  const unit = f.type === "money" ? "TL" : undefined;
  const options = f.options ?? [];
  const prefill = Object.entries(READ_FIELDS.employee!).filter(
    ([k, i]) => k === f.prefill || (!i.hidden && i.kind === f.type),
  );

  /** Renames in one go: the option, its limit and every rule that names it. */
  function rename(from: string, to: string) {
    const d = renameOption(def, refOf(f.key), from, to);
    const form = d.form as FormDef;
    onDef({
      ...d,
      form: {
        ...form,
        fields: form.fields.map((x) =>
          x.key !== f.key
            ? x
            : {
                ...x,
                options: options.map((o) => (o === from ? to : o)),
                ...(x.limits && {
                  limits: Object.fromEntries(
                    Object.entries(x.limits).map(([k, v]) => [k === from ? to : k, v]),
                  ),
                }),
              },
        ),
      },
    });
  }
  function removeOption(o: string) {
    const next = { ...f, options: options.filter((x) => x !== o) };
    onChange(f.limits ? { ...next, limits: omit(f.limits, o) } : next);
  }
  return (
    <>
      <Field label={t("Alanın adı")}>
        {(p) => (
          <Input
            {...p}
            autoFocus
            maxLength={100}
            value={f.label}
            onFocus={(e) => e.target.select()}
            onChange={(e) => onChange({ ...f, label: e.target.value })}
          />
        )}
      </Field>
      {(f.type === "list" || f.type === "expense_lines") && (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">
            {f.type === "list" ? t("Seçenekler") : t("Masraf türleri")}
          </span>
          <ul className="flex flex-col gap-2">
            {options.map((o, i) => (
              <li key={i} className="flex flex-col gap-2">
                <OptionRow
                  value={o}
                  others={options.filter((_, j) => j !== i)}
                  locked={options.length === 1 || optionUsed(def, f.key, o)}
                  onRename={(to) => rename(o, to)}
                  onRemove={() => removeOption(o)}
                />
                {f.type === "expense_lines" && (
                  <div className="ml-3 border-l border-border pl-3">
                    <LimitField
                      label={t("Bir fişte en çok")}
                      none={t("Sınır yok")}
                      unit="TL"
                      ctx={names}
                      value={f.limits?.[o]}
                      onChange={(v) => {
                        const limits = omit(f.limits ?? {}, o) as Record<string, unknown>;
                        if (v !== undefined) limits[o] = v;
                        onChange({ ...f, limits });
                      }}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="self-start"
            disabled={options.length >= 50}
            onClick={() => onChange({ ...f, options: [...options, nextOption(options)] })}
          >
            <Plus />
            {t("Seçenek ekle")}
          </Button>
        </div>
      )}
      {f.type === "expense_lines" && (
        <>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{t("Para birimleri")}</span>
            <Chips
              label={t("Para birimleri")}
              options={CURRENCIES}
              value={f.currencies ?? ["TRY"]}
              onChange={(v) => onChange({ ...f, currencies: v.length ? v : ["TRY"] })}
            />
            <span className="text-[0.8125rem] text-foreground-muted">
              {t("Döviz tutarları Merkez Bankası kuruyla TL'ye çevrilir.")}
            </span>
          </div>
          <label className="flex items-center gap-2.5 text-sm">
            <Switch
              checked={f.receipt_required !== false}
              onCheckedChange={(c) =>
                onChange(withKey(f, "receipt_required", c ? undefined : false))
              }
            />
            {t("Her harcamada fiş istensin")}
          </label>
        </>
      )}
      <label className="flex items-center gap-2.5 text-sm">
        <Switch
          checked={f.required === true}
          onCheckedChange={(required) => onChange({ ...f, required })}
        />
        {t("Doldurulması zorunlu")}
      </label>
      {ranged &&
        (["min", "max"] as const).map((k) => (
          <LimitField
            key={k}
            label={
              dated
                ? k === "min"
                  ? t("En erken")
                  : t("En geç")
                : k === "min"
                  ? t("En az")
                  : t("En çok")
            }
            none={t("Sınır yok")}
            unit={unit}
            date={dated}
            ctx={names}
            value={f[k]}
            onChange={(v) => onChange(withKey(f, k, v))}
          />
        ))}
      {prefill.length > 0 && (
        <Pick
          label={t("Personel kartından hazır gelsin")}
          value={f.prefill ?? "none"}
          options={[
            ["none", t("Boş gelsin")],
            ...prefill.map(([k, i]): Option => [k, fieldLabel(i.label)]),
          ]}
          onChange={(v) => onChange(withKey(f, "prefill", v === "none" ? undefined : v))}
        />
      )}
      <ShowIf
        field={f}
        fields={fields}
        names={names}
        onChange={(v) => onChange(withKey(f, "show_if", v))}
      />
    </>
  );
}

/** Renamed when the box is left: half-typed text could match another option and mix up the rules. */
function OptionRow({
  value,
  others,
  locked,
  onRename,
  onRemove,
}: {
  value: string;
  others: string[];
  locked: boolean;
  onRename: (to: string) => void;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = (draft ?? value).trim();
  const clash = draft !== null && others.includes(text);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <Input
          aria-label={t("Seçenek")}
          aria-invalid={clash}
          maxLength={100}
          value={draft ?? value}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          onBlur={() => {
            if (text && !clash && text !== value) onRename(text);
            setDraft(null);
          }}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={locked}
          title={locked ? t("Bir şart bu seçeneği kullanıyor ya da tek seçenek bu") : undefined}
          aria-label={t("{name} seçeneğini sil", { name: value })}
          onClick={onRemove}
        >
          <X />
        </Button>
      </div>
      {clash && <p className="text-[0.8125rem] text-danger">{t("Bu seçenek zaten var.")}</p>}
    </div>
  );
}

/** Forms understand one question: is that field this value or not (request-form.ts, mobile). */
function ShowIf({
  field,
  fields,
  names,
  onChange,
}: {
  field: FormFieldDef;
  fields: FormFieldDef[];
  names: ExprContext;
  onChange: (v: unknown) => void;
}) {
  const askable = fields.filter(
    (x) =>
      x.key !== field.key && (x.type === "consent" || (x.type === "list" && x.options?.length)),
  );
  const e = field.show_if as { op?: string; args?: [{ var?: string }, unknown] } | undefined;
  if (e === undefined && !askable.length) return null;
  const source = askable.find((x) => refOf(x.key) === e?.args?.[0]?.var);
  const plain = source && (e?.op === "eq" || e?.op === "ne");
  const first = (x: FormFieldDef) => ({
    op: "eq",
    args: [{ var: refOf(x.key) }, x.type === "consent" ? true : x.options![0]],
  });
  return (
    <div className="flex flex-col gap-2.5">
      <label className="flex items-center gap-2.5 text-sm">
        <Switch
          checked={e !== undefined}
          onCheckedChange={(on) => onChange(on ? first(askable[0]!) : undefined)}
        />
        {t("Yalnızca belirli bir durumda görünsün")}
      </label>
      {e !== undefined && !plain && <p className="text-sm">{describe(e, names)}</p>}
      {plain && (
        <div className="grid gap-2 sm:grid-cols-3">
          <Choose
            label={t("Hangi alan")}
            value={source.key}
            options={askable.map((x): Option => [x.key, x.label])}
            onChange={(k) => onChange(first(askable.find((x) => x.key === k)!))}
          />
          <Choose
            label={t("Durum", undefined, "case")}
            value={e.op!}
            options={
              source.type === "consent"
                ? [
                    ["eq", t("işaretliyse")],
                    ["ne", t("işaretli değilse")],
                  ]
                : [
                    ["eq", t("şu ise")],
                    ["ne", t("şu değilse")],
                  ]
            }
            onChange={(op) => onChange({ ...e, op })}
          />
          {source.type === "list" && (
            <Choose
              label={t("Seçenek")}
              value={String(e.args![1])}
              options={source.options!.map((o): Option => [o, o])}
              onChange={(v) => onChange({ ...e, args: [e.args![0], v] })}
            />
          )}
        </div>
      )}
    </div>
  );
}
