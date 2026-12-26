import { t } from "@motivera/ui/i18n";
import {
  Badge,
  Button,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@motivera/ui";
import { Plus, Trash2 } from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState } from "react";
import { readReceipt } from "../lib/receipt";
import { supabase } from "../lib/supabase";
import { type ExpenseLine, type FormField, MAX_EXPENSE_LINES } from "./request-form";

/** What the server stores for an `expense_lines` field. */
export interface ExpenseValue {
  total: number;
  over: number;
  items: {
    category: string;
    date: string;
    amount: number;
    vat?: number;
    currency: string;
    rate: number;
    rate_date: string;
    total: number;
    over: boolean;
    file?: string;
    note?: string;
  }[];
}

export const isExpenseValue = (v: unknown): v is ExpenseValue =>
  typeof v === "object" && v !== null && "items" in v && Array.isArray(v.items) && "total" in v;

const money = (n: number, currency: string) =>
  new Intl.NumberFormat("tr-TR", { style: "currency", currency }).format(n);
const day = (iso: string) => iso.split("-").reverse().join(".");

/** Lines of an expense claim in a form. Without `upload` (test mode) no receipt is asked. */
export function ExpenseLinesInput({
  field,
  value,
  onChange,
  upload,
}: {
  field: FormField;
  value: ExpenseLine[] | undefined;
  /** Gets the previous lines, so an upload that ends late does not undo what was typed meanwhile. */
  onChange: (update: (prev: ExpenseLine[] | undefined) => ExpenseLine[]) => void;
  upload?: (f: File) => Promise<string | null>;
}) {
  const currencies = field.currencies ?? ["TRY"];
  const blank: ExpenseLine = { currency: currencies[0]! };
  const orBlank = (v: ExpenseLine[] | undefined) => (v?.length ? v : [blank]);
  const lines = orBlank(value);
  const put = (i: number, patch: Partial<ExpenseLine>) =>
    onChange((prev) => orBlank(prev).map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const [uploading, setUploading] = useState<number>();
  const [reading, setReading] = useState<number>();

  /** Fills amount and date from the photo, only where nothing is typed yet. A wrong or failed read costs nothing. */
  async function fill(i: number, f: File) {
    setReading(i);
    const guess = await readReceipt(f).catch(() => ({}) as Awaited<ReturnType<typeof readReceipt>>);
    setReading(undefined);
    onChange((prev) =>
      orBlank(prev).map((l, j) =>
        j === i
          ? {
              ...l,
              amount: l.amount || (guess.amount ? String(guess.amount) : l.amount),
              date: l.date || guess.date,
            }
          : l,
      ),
    );
  }

  // Rates for the preview only; the server calculates the real amount.
  const [rates, setRates] = useState<Record<string, number | null>>({});
  const wanted = [
    ...new Set(
      lines.filter((l) => l.currency !== "TRY" && l.date).map((l) => `${l.currency} ${l.date}`),
    ),
  ]
    .filter((k) => !(k in rates))
    .join();
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    void Promise.all(
      wanted.split(",").map(async (k) => {
        const [p_currency, p_day] = k.split(" ") as [string, string];
        const { data } = await supabase.rpc("exchange_rate", { p_currency, p_day });
        return [k, (data as { rate: number }[] | null)?.[0]?.rate ?? null] as const;
      }),
    ).then((r) => live && setRates((all) => ({ ...all, ...Object.fromEntries(r) })));
    return () => {
      live = false;
    };
  }, [wanted]);
  const inTl = (l: ExpenseLine) =>
    l.currency === "TRY"
      ? Number(l.amount || 0)
      : Number(l.amount || 0) * (rates[`${l.currency} ${l.date}`] ?? 0);

  return (
    <div className="flex flex-col gap-3" role="group" aria-label={field.label}>
      {lines.map((l, i) => {
        const rate = rates[`${l.currency} ${l.date}`];
        return (
          <fieldset key={i} className="flex flex-col gap-3 rounded-card border border-border p-3">
            <div className="flex min-h-8 items-center justify-between">
              <legend className="contents">
                <span className="text-sm font-medium">{t("{x}. harcama", { x: i + 1 })}</span>
              </legend>
              {lines.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t("{x}. harcamayı kaldır", { x: i + 1 })}
                  disabled={uploading !== undefined || reading !== undefined}
                  onClick={() => onChange((prev) => orBlank(prev).filter((_, j) => j !== i))}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t("Tür")}>
                {(p) => (
                  <Choice
                    id={p.id}
                    value={l.category}
                    options={field.options ?? []}
                    onChange={(category) => put(i, { category })}
                  />
                )}
              </Field>
              <Field label={t("Harcama tarihi")}>
                {(p) => (
                  <Input
                    {...p}
                    type="date"
                    value={l.date ?? ""}
                    onChange={(e) => put(i, { date: e.target.value })}
                  />
                )}
              </Field>
            </div>
            <div className="grid grid-cols-[1fr_6.5rem] gap-3">
              <Field label={t("Tutar")}>
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    step="0.01"
                    min="0.01"
                    inputMode="decimal"
                    value={l.amount ?? ""}
                    onChange={(e) => put(i, { amount: e.target.value })}
                  />
                )}
              </Field>
              <Field label={t("Birim", undefined, "currency")}>
                {(p) => (
                  <Choice
                    id={p.id}
                    value={l.currency}
                    options={currencies}
                    onChange={(currency) => put(i, { currency })}
                  />
                )}
              </Field>
            </div>
            <Field label={t("Tutarın içindeki KDV (isteğe bağlı)")}>
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  step="0.01"
                  min="0"
                  inputMode="decimal"
                  value={l.vat ?? ""}
                  onChange={(e) => put(i, { vat: e.target.value })}
                />
              )}
            </Field>
            {l.currency !== "TRY" && l.date && rate !== undefined && (
              <p className="text-[0.8125rem] text-foreground-muted">
                {rate === null
                  ? t("Bu tarih için TCMB kuru bulunamadı.")
                  : t("1 {currency} = {x} TL (TCMB döviz satış), yaklaşık {x2}", {
                      currency: l.currency,
                      x: rate.toLocaleString("tr-TR", { maximumFractionDigits: 4 }),
                      x2: money(inTl(l), "TRY"),
                    })}
              </p>
            )}
            {upload && (
              <Field
                label={
                  field.receipt_required === false
                    ? t("Fiş ya da fatura (isteğe bağlı)")
                    : t("Fiş ya da fatura")
                }
              >
                {(p) => (
                  <>
                    <Input
                      {...p}
                      key={l.file}
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      disabled={uploading !== undefined || reading !== undefined}
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        setUploading(i);
                        void fill(i, f);
                        const file = await upload(f);
                        setUploading(undefined);
                        if (file) put(i, { file, fileName: f.name });
                      }}
                    />
                    {uploading === i && (
                      <span className="text-[0.8125rem] text-foreground-muted">
                        {t("Yükleniyor…")}
                      </span>
                    )}
                    {reading === i && (
                      <span className="text-[0.8125rem] text-foreground-muted" role="status">
                        {t("Fişten tutar ve tarih okunuyor. Göndermeden önce denetleyin.")}
                      </span>
                    )}
                    {uploading !== i && l.fileName && (
                      <span className="text-[0.8125rem] text-foreground-muted">
                        {t("Yüklendi: {file}", { file: l.fileName })}
                      </span>
                    )}
                  </>
                )}
              </Field>
            )}
            <Field label={t("Not (isteğe bağlı)")}>
              {(p) => (
                <Input
                  {...p}
                  maxLength={200}
                  value={l.note ?? ""}
                  onChange={(e) => put(i, { note: e.target.value })}
                />
              )}
            </Field>
          </fieldset>
        );
      })}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {lines.length < MAX_EXPENSE_LINES ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onChange((prev) => [...orBlank(prev), blank])}
          >
            <Plus />
            {t("Harcama ekle")}
          </Button>
        ) : (
          <span className="text-[0.8125rem] text-foreground-muted">
            {t("Bir talepte en çok {count} harcama olabilir.", { count: MAX_EXPENSE_LINES })}
          </span>
        )}
        <span className="text-sm">
          {t("Toplam:")}{" "}
          <strong className="tabular-nums">
            {money(
              lines.reduce((s, l) => s + inTl(l), 0),
              "TRY",
            )}
          </strong>
        </span>
      </div>
    </div>
  );
}

function Choice({
  id,
  value,
  options,
  onChange,
}: {
  id: string;
  value: string | undefined;
  options: string[];
  onChange: (v: string) => void;
}) {
  return (
    <Select value={value ?? ""} onValueChange={onChange}>
      <SelectTrigger id={id}>
        <SelectValue placeholder={t("Seçin")} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {o}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The claim as the approver reads it. */
export function ExpenseLinesView({
  value,
  file,
}: {
  value: ExpenseValue;
  file: (path: string) => ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <ul className="divide-y divide-border rounded-control border border-border">
        {value.items.map((l, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
            <span className="min-w-0 flex-1 basis-40">
              <span className="font-medium">{l.category}</span>
              <span className="text-foreground-muted"> · {day(l.date)}</span>
              {l.note && <span className="block break-words text-foreground-muted">{l.note}</span>}
              {l.vat !== undefined && (
                <span className="block text-[0.8125rem] text-foreground-muted">
                  {t("KDV: {amount}", { amount: money(l.vat, l.currency) })}
                </span>
              )}
            </span>
            {l.over && <Badge tone="warning">{t("Limit üstü")}</Badge>}
            {l.file && file(l.file)}
            <span className="ml-auto text-right tabular-nums">
              {money(l.total, "TRY")}
              {l.currency !== "TRY" && (
                <span className="block text-[0.8125rem] text-foreground-muted">
                  {money(l.amount, l.currency)} × {l.rate.toLocaleString("tr-TR")} (
                  {day(l.rate_date)})
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-right">
        {t("Toplam:")} <strong className="tabular-nums">{money(value.total, "TRY")}</strong>
      </p>
    </div>
  );
}
