import { Button, Dialog, DialogContent, Field, Input, Switch } from "@motivera/ui";
import { type ExprContext, ExprField } from "./expr";
import { type FormDef, type FormFieldDef, slug, uniqueKey } from "./form-model";
import { Num, Pick, READ_FIELDS, Rows } from "./node-forms";

const TYPES: [string, string][] = [
  ["text", "Metin"],
  ["number", "Sayı"],
  ["money", "Tutar (TL)"],
  ["date", "Tarih"],
  ["date_range", "Tarih aralığı"],
  ["list", "Liste (seçenekli)"],
  ["person", "Kişi seçimi"],
  ["file", "Dosya / fotoğraf (PDF, görsel)"],
  ["expense_lines", "Masraf satırları (tür, tutar, fiş)"],
  ["consent", "Onay kutusu (okudum, onaylıyorum)"],
];

/** Prefill needs a field a flow may read; kept to the plain ones a requester expects. */
const PREFILL = READ_FIELDS.employee!.filter((f) => !f.endsWith("_id"));

const BLANK: FormFieldDef = { key: "", label: "", type: "text", required: true };

/** The request form of a flow (doc §9): fields, rules and the abuse guards (§8.5). */
export function FormDialog({
  form,
  onChange,
  onClose,
  ctx,
  canEdit,
}: {
  form: FormDef | undefined;
  onChange: (f: FormDef | undefined) => void;
  onClose: () => void;
  ctx: ExprContext;
  canEdit: boolean;
}) {
  const f: FormDef = form ?? { fields: [] };
  const set = (patch: Partial<FormDef>) => onChange({ ...f, ...patch });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="max-w-2xl"
        title="Talep formu"
        description="Çalışanın talep açarken dolduracağı alanlar. Form boşsa bu akıştan talep açılamaz."
        footer={
          <>
            {canEdit && form && (
              <Button variant="ghost" onClick={() => onChange(undefined)}>
                Formu kaldır
              </Button>
            )}
            <Button onClick={onClose}>Tamam</Button>
          </>
        }
      >
        <fieldset disabled={!canEdit} className="flex flex-col gap-5">
          <Rows
            items={f.fields}
            blank={BLANK}
            add="Alan ekle"
            onChange={(fields) =>
              set({
                fields: fields.map((x, i) =>
                  x.key
                    ? x
                    : {
                        ...x,
                        key: uniqueKey(
                          slug(x.label),
                          fields.filter((_, j) => j !== i).map((y) => y.key),
                        ),
                      },
                ),
              })
            }
          >
            {(x, put, i) => {
              const others = f.fields.filter((_, j) => j !== i).map((y) => y.key);
              return (
                <>
                  <Field label="Alanın adı">
                    {(p) => (
                      <Input
                        {...p}
                        value={x.label}
                        onChange={(e) =>
                          put({
                            ...x,
                            label: e.target.value,
                            // The code follows the label until it is set by hand.
                            key:
                              x.key === "" || x.key === uniqueKey(slug(x.label), others)
                                ? uniqueKey(slug(e.target.value), others)
                                : x.key,
                          })
                        }
                      />
                    )}
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Pick
                      label="Tür"
                      value={x.type}
                      options={TYPES}
                      onChange={(type) => put({ ...x, type: type as FormFieldDef["type"] })}
                    />
                    <Field label="Kod" hint="Akışta bu adla kullanılır">
                      {(p) => (
                        <Input
                          {...p}
                          value={x.key}
                          onChange={(e) =>
                            put({
                              ...x,
                              key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""),
                            })
                          }
                        />
                      )}
                    </Field>
                  </div>
                  {(x.type === "list" || x.type === "expense_lines") && (
                    <Field
                      label={x.type === "list" ? "Seçenekler" : "Masraf türleri"}
                      hint="Her satıra bir seçenek"
                    >
                      {(p) => (
                        <textarea
                          {...p}
                          rows={3}
                          className="rounded-control border border-border-input bg-background px-3 py-2 text-sm"
                          key={x.key}
                          defaultValue={(x.options ?? []).join("\n")}
                          // Uncontrolled: trimming the shown text while typing would eat spaces and new lines.
                          onChange={(e) =>
                            put({
                              ...x,
                              options: e.target.value
                                .split("\n")
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                          onBlur={() =>
                            x.limits && put({ ...x, limits: pickKeys(x.limits, x.options ?? []) })
                          }
                        />
                      )}
                    </Field>
                  )}
                  {x.type === "expense_lines" && (
                    <ExpenseOptions field={x} ctx={ctx} onChange={put} />
                  )}
                  <label className="flex items-center gap-2 text-sm">
                    <Switch
                      checked={x.required === true}
                      onCheckedChange={(required) => put({ ...x, required })}
                    />
                    Doldurulması zorunlu
                  </label>
                  {(x.type === "number" ||
                    x.type === "money" ||
                    x.type === "date" ||
                    x.type === "date_range") && (
                    <>
                      <OptionalExpr
                        label="En az"
                        value={x.min}
                        ctx={ctx}
                        onChange={(min) => put(withKey(x, "min", min))}
                      />
                      <OptionalExpr
                        label="En çok"
                        value={x.max}
                        ctx={ctx}
                        onChange={(max) => put(withKey(x, "max", max))}
                      />
                    </>
                  )}
                  <OptionalExpr
                    label="Yalnızca şu durumda göster"
                    value={x.show_if}
                    ctx={ctx}
                    onChange={(v) => put(withKey(x, "show_if", v))}
                  />
                  {x.type === "text" ||
                  x.type === "date" ||
                  x.type === "number" ||
                  x.type === "money" ||
                  x.type === "list" ? (
                    <Pick
                      label="Personel kartından doldur"
                      value={x.prefill ?? "none"}
                      options={[
                        ["none", "Doldurma"],
                        ...PREFILL.map((k): [string, string] => [k, k]),
                      ]}
                      onChange={(v) => put(withKey(x, "prefill", v === "none" ? undefined : v))}
                    />
                  ) : null}
                </>
              );
            }}
          </Rows>
          <h3 className="font-heading text-sm font-semibold">Kötüye kullanım korumaları</h3>
          <Num
            label="Aynı talebi tekrar göndermek için bekleme (dakika)"
            hint="Boşsa 10; 0 ise kapalı"
            value={f.duplicate_minutes}
            onChange={(v) => set({ duplicate_minutes: v })}
          />
          <Num
            label="Kişi başına saatte en çok talep"
            hint="Boşsa 10"
            value={f.limit_per_hour}
            onChange={(v) => set({ limit_per_hour: v })}
          />
          <div className="grid grid-cols-2 gap-2">
            <Num
              label="Ret sonrası bekleme: ret sayısı"
              hint="Boşsa kapalı"
              value={f.reject_cooldown?.count}
              onChange={(count) =>
                set({
                  reject_cooldown:
                    count === undefined
                      ? undefined
                      : { count, hours: f.reject_cooldown?.hours ?? 24 },
                })
              }
            />
            <Num
              label="…kaç saat içinde"
              value={f.reject_cooldown?.hours}
              onChange={(hours) =>
                f.reject_cooldown &&
                set({ reject_cooldown: { ...f.reject_cooldown, hours: hours ?? 24 } })
              }
            />
          </div>
        </fieldset>
      </DialogContent>
    </Dialog>
  );
}

function withKey(x: FormFieldDef, k: keyof FormFieldDef, v: unknown): FormFieldDef {
  const o = { ...x } as Record<string, unknown>;
  if (v === undefined) delete o[k];
  else o[k] = v;
  return o as unknown as FormFieldDef;
}

/** A limit of a type that was renamed or removed goes with it. */
const pickKeys = (o: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(Object.entries(o).filter(([k]) => keys.includes(k)));

/** Currencies, the limit of one receipt per type, and whether a receipt is needed. */
function ExpenseOptions({
  field,
  onChange,
  ctx,
}: {
  field: FormFieldDef;
  onChange: (f: FormFieldDef) => void;
  ctx: ExprContext;
}) {
  const limits = field.limits ?? {};
  return (
    <>
      <Field label="Para birimleri" hint="Virgülle ayırın: TRY, USD, EUR. Kur TCMB'den alınır.">
        {(p) => (
          <Input
            {...p}
            key={field.key}
            defaultValue={(field.currencies ?? ["TRY"]).join(", ")}
            onChange={(e) =>
              onChange({
                ...field,
                currencies: e.target.value.toUpperCase().match(/[A-Z]{3}/g) ?? ["TRY"],
              })
            }
            onBlur={(e) => {
              e.target.value = (field.currencies ?? ["TRY"]).join(", ");
            }}
          />
        )}
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <Switch
          checked={field.receipt_required !== false}
          onCheckedChange={(c) =>
            onChange(withKey(field, "receipt_required", c ? undefined : false))
          }
        />
        Her harcamada fiş zorunlu
      </label>
      {(field.options ?? []).map((t) => (
        <OptionalExpr
          key={t}
          label={`${t}: tek fiş limiti (TL)`}
          value={limits[t]}
          ctx={ctx}
          onChange={(v) =>
            onChange({
              ...field,
              limits:
                v === undefined
                  ? pickKeys(
                      limits,
                      Object.keys(limits).filter((k) => k !== t),
                    )
                  : { ...limits, [t]: v },
            })
          }
        />
      ))}
    </>
  );
}

/** An expression that may be absent: a switch turns it on. */
function OptionalExpr({
  label,
  value,
  onChange,
  ctx,
}: {
  label: string;
  value: unknown;
  onChange: (v: unknown) => void;
  ctx: ExprContext;
}) {
  const on = value !== undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex items-center gap-2 text-sm font-medium">
        <Switch
          checked={on}
          onCheckedChange={(c) => onChange(c ? true : undefined)}
          aria-label={label}
        />
        {label}
      </label>
      {on && <ExprField label={label} value={value} ctx={ctx} onChange={onChange} />}
    </div>
  );
}
