import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Avatar,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  Field,
  Input,
  SearchSelect,
  Sheet,
  cn,
  MoneyInput,
} from "@motivera/ui";
import { parseMoney } from "@motivera/shared";
import { Plus } from "@motivera/ui/icons";
import { Archive, Ban, Banknote, CalendarClock, FileCheck, ReceiptText } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import {
  type Advance,
  type AdvanceExtra,
  type Installment,
  type Settlement,
  addMonths,
  monthOf,
  nextMonth,
  splitPlan,
} from "./advances";
import { RECORD_LOCALE } from "./pdf-frame";
import { recordPdf } from "./request-view";
import { ImportantSwitch, importantLabel } from "./important";

export const money = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
// A date is kept as it is; a timestamp is shown on the local day, not the UTC one.
const at = (iso: string) =>
  new Date(iso.length > 10 ? iso : `${iso.length === 7 ? `${iso}-01` : iso}T12:00:00`);
export const day = (iso: string) =>
  at(iso).toLocaleDateString(dateLocale(), { day: "numeric", month: "long" });
export const monthName = (iso: string, short = false) =>
  at(iso.slice(0, 7)).toLocaleDateString(dateLocale(), {
    month: short ? "short" : "long",
    year: short ? "2-digit" : "numeric",
  });
export const today = () => new Date().toLocaleDateString("sv-SE");

export type Write = (
  call: PromiseLike<{ error: { message: string; code?: string } | null }>,
  done: string,
) => Promise<boolean>;

export const KIND: Record<Advance["kind"], string> = {
  salary: t("Maaş avansı"),
  travel: t("Seyahat avansı"),
  emergency: t("Acil durum avansı"),
};

export function state(a: Advance): [string, "success" | "warning" | "accent" | "neutral"] {
  if (a.status === "approved") return [t("Ödeme bekliyor"), "warning"];
  if (a.status === "closed") return [t("Kapandı"), "success"];
  if (a.status === "cancelled") return [t("İptal"), "neutral"];
  return a.kind === "travel" ? [t("Kapatılacak"), "accent"] : [t("Kesiliyor"), "neutral"];
}

export function Person({ a, note }: { a: Advance; note?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Avatar name={a.name} id={a.employee_id} size={36} />
      <span className="min-w-0">
        <b className="block truncate text-sm font-medium">{a.name}</b>
        <span className="block truncate text-xs text-foreground-muted">
          {note ?? a.employee_no}
        </span>
      </span>
    </span>
  );
}

export function Bar({ a }: { a: Advance }) {
  const paid = a.status === "cancelled" || a.status === "approved" ? 0 : a.amount - a.remaining;
  return (
    <span className="block">
      <span className="block h-1.5 overflow-hidden rounded-full bg-surface-muted">
        <span
          className="block h-full rounded-full bg-primary"
          style={{ width: `${(paid / a.amount) * 100}%` }}
        />
      </span>
      <span className="mt-1 block text-xs text-foreground-muted tabular-nums">
        {a.status === "cancelled"
          ? t("İptal edildi")
          : a.status === "approved"
            ? t("Henüz ödenmedi")
            : t("Kalan {amount}", { amount: money.format(a.remaining) })}
      </span>
    </span>
  );
}

/** A wallet, coins and the calendar of the coming deductions; drawn like the other scenes. */
function MoneyScene() {
  return (
    <svg viewBox="0 0 240 140" aria-hidden className="h-auto w-56 overflow-visible">
      <ellipse cx="120" cy="128" rx="78" ry="8" className="fill-primary/10" />
      <circle cx="120" cy="72" r="58" className="fill-accent-soft" />
      <rect
        x="66"
        y="52"
        width="92"
        height="62"
        rx="12"
        className="fill-background stroke-border"
      />
      <rect x="66" y="52" width="92" height="16" rx="8" className="fill-tint/50" />
      <rect x="126" y="78" width="40" height="22" rx="8" className="fill-primary" />
      <circle cx="137" cy="89" r="4" className="fill-on-primary" />
      <rect x="80" y="84" width="34" height="5" rx="2.5" className="fill-foreground/60" />
      <rect x="80" y="96" width="24" height="4" rx="2" className="fill-border-strong/40" />
      <g className="motion-safe:animate-[mv-float_6s_ease-in-out_infinite]">
        <circle
          cx="166"
          cy="38"
          r="15"
          className="fill-background stroke-primary"
          strokeWidth="2"
        />
        <text x="166" y="44" textAnchor="middle" fontSize="16" className="fill-primary">
          ₺
        </text>
      </g>
      <circle cx="44" cy="34" r="3" className="fill-primary/30" />
      <circle cx="198" cy="96" r="4" className="fill-tint/50" />
    </svg>
  );
}

/** Person and a figure or two beside every dialog. */
function Aside({ a, figures }: { a?: Advance; figures: [string, string][] }) {
  return (
    <div className="flex w-full flex-col items-center gap-4 text-center">
      {a ? (
        <>
          <Avatar name={a.name} id={a.employee_id} size={72} />
          <span>
            <b className="block font-heading text-base font-semibold">{a.name}</b>
            <span className="text-sm text-foreground-muted">{KIND[a.kind]}</span>
          </span>
        </>
      ) : (
        <MoneyScene />
      )}
      <dl className="w-full divide-y divide-border border-y border-border">
        {figures.map(([label, value]) => (
          <div key={label} className="py-3">
            <dt className="text-xs text-foreground-muted">{label}</dt>
            <dd className="font-heading text-xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Plan({ amount, n, first }: { amount: number; n: number; first: string }) {
  if (!(amount > 0) || !Number.isInteger(n) || n < 1 || n > 36 || !first) return null;
  return (
    <ul className="max-h-48 divide-y divide-border overflow-y-auto border-y border-border">
      {splitPlan(amount, n, first).map((p) => (
        <li key={p.seq} className="flex justify-between py-2 text-sm">
          <span>
            {p.seq}. {monthName(p.month)}
          </span>
          <span className="tabular-nums">{money.format(p.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

function Footer({
  label,
  disabled,
  onClose,
  onSave,
}: {
  label: string;
  disabled: boolean;
  onClose: () => void;
  onSave: () => void;
}) {
  return (
    <>
      <Button variant="ghost" onClick={onClose}>
        {t("Vazgeç")}
      </Button>
      <Button disabled={disabled} onClick={onSave}>
        {label}
      </Button>
    </>
  );
}

interface Saving {
  busy: boolean;
  write: Write;
  onClose: () => void;
}
/** Runs the write and closes the dialog only when it worked. */
const save = async ({ write, onClose }: Saving, call: Parameters<Write>[0], done: string) => {
  if (await write(call, done)) onClose();
};

export function PayDialog({ advance: a, ...s }: Saving & { advance: Advance }) {
  const [paid, setPaid] = useState(today);
  const [first, setFirst] = useState<string>();
  const month = first ?? nextMonth(paid || today()).slice(0, 7);
  return (
    <Dialog open onOpenChange={(o) => !o && s.onClose()}>
      <DialogContent
        icon={Banknote}
        title={t("Ödendi olarak işaretle")}
        description={t(
          "{name}: ödemeyi firma yapar, burada yalnızca işaretlenir. Çalışana bildirim gider.",
          { name: a.name },
        )}
        aside={<Aside a={a} figures={[[t("Ödenen tutar"), money.format(a.amount)]]} />}
        footer={
          <Footer
            label={t("Ödendi")}
            disabled={s.busy || !paid || !month}
            onClose={s.onClose}
            onSave={() =>
              void save(
                s,
                supabase.rpc("pay_advance", {
                  p_id: a.id,
                  p_paid_on: paid,
                  p_first_month: `${month}-01`,
                }),
                t("Ödendi olarak işaretlendi"),
              )
            }
          />
        }
      >
        <div className="flex flex-col gap-4">
          <Field label={t("Ödeme tarihi")}>
            {(p) => (
              <Input
                {...p}
                type="date"
                max={today()}
                value={paid}
                onChange={(e) => setPaid(e.target.value)}
              />
            )}
          </Field>
          {a.kind === "travel" ? (
            <p className="text-sm text-foreground-muted">
              {t("Seyahat avansı kesilmez; dönüşte masraf talebiyle ya da nakitle kapatılır.")}
            </p>
          ) : (
            <>
              <Field label={a.installments > 1 ? t("İlk kesinti ayı") : t("Kesinti ayı")}>
                {(p) => (
                  <Input
                    {...p}
                    type="month"
                    value={month}
                    onChange={(e) => setFirst(e.target.value)}
                  />
                )}
              </Field>
              <Plan amount={a.amount} n={a.installments} first={month} />
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Cancel an unpaid advance, or close by hand one that can no longer be deducted. */
export function ReasonDialog({
  advance: a,
  what,
  ...s
}: Saving & { advance: Advance; what: "cancel" | "close" }) {
  const [text, setText] = useState("");
  const cancel = what === "cancel";
  return (
    <Dialog open onOpenChange={(o) => !o && s.onClose()}>
      <DialogContent
        icon={cancel ? Ban : Archive}
        title={cancel ? t("Avansı iptal et") : t("Avansı elle kapat")}
        description={
          cancel
            ? t("Kayıt silinmez, iptal olarak kalır.")
            : t("Kalan tutar artık kesinti ya da kapatma beklemez. Geri alınamaz.")
        }
        aside={
          <Aside
            a={a}
            figures={[[cancel ? t("Tutar") : t("Kapatılacak kalan"), money.format(a.remaining)]]}
          />
        }
        footer={
          <Footer
            label={cancel ? t("İptal et", undefined, "advance") : t("Kapat", undefined, "advance")}
            disabled={s.busy || !text.trim()}
            onClose={s.onClose}
            onSave={() =>
              void save(
                s,
                supabase.rpc(cancel ? "cancel_advance" : "close_advance", {
                  p_id: a.id,
                  p_reason: text,
                }),
                cancel ? t("Avans iptal edildi") : t("Avans kapatıldı"),
              )
            }
          />
        }
      >
        <Field label={t("Nedeni")}>
          {(p) => (
            <Input {...p} maxLength={200} value={text} onChange={(e) => setText(e.target.value)} />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}

export function PostponeDialog({
  advance: a,
  part,
  ...s
}: Saving & { advance: Advance; part: Installment }) {
  const min = addMonths(part.month.slice(0, 7), 1);
  const [month, setMonth] = useState(min);
  const [text, setText] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && s.onClose()}>
      <DialogContent
        icon={CalendarClock}
        title={t("Taksiti ertele")}
        description={t("Tutar değişmez, yalnızca kesileceği ay ileri alınır.")}
        aside={
          <Aside
            a={a}
            figures={[
              [t("Taksit"), money.format(part.amount)],
              [t("Şimdiki ay"), monthName(part.month)],
            ]}
          />
        }
        footer={
          <Footer
            label={t("Ertele")}
            disabled={s.busy || !text.trim() || month < min}
            onClose={s.onClose}
            onSave={() =>
              void save(
                s,
                supabase.rpc("postpone_advance_installment", {
                  p_id: part.id,
                  p_month: `${month}-01`,
                  p_reason: text,
                }),
                t("Taksit ertelendi"),
              )
            }
          />
        }
      >
        <div className="flex flex-col gap-4">
          <Field label={t("Yeni kesinti ayı")}>
            {(p) => (
              <Input
                {...p}
                type="month"
                min={min}
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("Nedeni")}>
            {(p) => (
              <Input
                {...p}
                maxLength={200}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function SeenDialog({ advance: a, ...s }: Saving & { advance: Advance }) {
  return (
    <Dialog open onOpenChange={(o) => !o && s.onClose()}>
      <DialogContent
        icon={FileCheck}
        title={t("Belgeyi gördünüz mü?")}
        description={t("Bu işaret geri alınamaz; çalışan bu talebe artık belge yükleyemez.")}
        aside={<Aside a={a} figures={[[t("Tutar"), money.format(a.amount)]]} />}
        footer={
          <Footer
            label={t("Evet, gördüm")}
            disabled={s.busy}
            onClose={s.onClose}
            onSave={() =>
              void save(
                s,
                supabase.rpc("mark_advance_document_seen", { p_advance_id: a.id }),
                t("Belge görüldü olarak işaretlendi"),
              )
            }
          />
        }
      />
    </Dialog>
  );
}

function useSettlements(a: Advance | undefined) {
  const [rows, setRows] = useState<Settlement[]>([]);
  const id = a?.id;
  // Read again when the remaining amount moves.
  const left = a?.remaining;
  const load = useCallback(async () => {
    if (!id) return;
    const { data } = await supabase
      .from("advance_settlements")
      .select("id, advance_id, amount, claimed, run_id, note, created_at")
      .eq("advance_id", id)
      .order("created_at");
    setRows((data as Settlement[] | null) ?? []);
  }, [id]);
  useEffect(() => {
    void load();
  }, [load, left]);
  return rows.filter((r) => r.advance_id === id);
}

/** What a travel advance was credited with; can be taken back while it is still open. */
function Used({ rows, onUndo }: { rows: Settlement[]; onUndo?: (id: string) => void }) {
  if (!rows.length) return null;
  return (
    <div>
      <h3 className="mb-1 text-sm font-semibold">{t("Avanstan düşülenler")}</h3>
      <ul className="divide-y divide-border border-y border-border">
        {rows.map((u) => (
          <li key={u.id} className="flex items-center gap-3 py-2.5 text-sm">
            <span className="flex-1">
              {u.run_id ? t("Masraf talebi") : t("Nakit iade")}
              <span className="block text-xs text-foreground-muted">
                {day(u.created_at)}
                {u.claimed > u.amount &&
                  t(" · çalışana {amount} ödenecek", {
                    amount: money.format(u.claimed - u.amount),
                  })}
              </span>
            </span>
            <span className="tabular-nums">{money.format(u.amount)}</span>
            {onUndo && (
              <Button size="sm" variant="ghost" onClick={() => onUndo(u.id)}>
                {t("Geri al")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface Candidate {
  run_id: string;
  title: string;
  started_at: string;
  total: number;
}

export function CloseDialog({ advance: a, ...s }: Saving & { advance: Advance }) {
  const done = useSettlements(a);
  const [claims, setClaims] = useState<Candidate[]>();
  const [used, setUsed] = useState<string[]>([]);
  const [cash, setCash] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void supabase.rpc("settlement_candidates", { p_advance_id: a.id }).then(({ data, error }) => {
      setFailed(Boolean(error));
      setClaims((data as Candidate[] | null) ?? []);
    });
  }, [a.id]);
  const claimed = (claims ?? [])
    .filter((c) => used.includes(c.run_id))
    .reduce((sum, c) => sum + Number(c.total), 0);
  const value = cash.trim() ? (parseMoney(cash) ?? 0) : 0;
  // Cash only covers what the requests leave open.
  const room = Math.max(0, Math.round((a.remaining - claimed) * 100) / 100);
  const bad = !!cash.trim() && !(value > 0 && value <= room);
  const credit = claimed + (bad ? 0 : value);
  return (
    <Dialog open onOpenChange={(o) => !o && s.onClose()}>
      <DialogContent
        icon={ReceiptText}
        title={t("Seyahat avansını kapat")}
        description={t("{name}: onaylı masrafları ve geri verilen nakdi avanstan düşün.", {
          name: a.name,
        })}
        aside={
          <Aside
            a={a}
            figures={[
              [t("Verilen"), money.format(a.amount)],
              [t("Kalan"), money.format(Math.max(0, a.remaining - credit))],
              ...(credit > a.remaining
                ? [[t("Çalışana ödenecek"), money.format(credit - a.remaining)] as [string, string]]
                : []),
            ]}
          />
        }
        footer={
          <Footer
            label={t("Kapatmaya ekle")}
            disabled={s.busy || bad || credit <= 0}
            onClose={s.onClose}
            onSave={() =>
              void save(
                s,
                supabase.rpc("settle_advance_many", {
                  p_advance_id: a.id,
                  p_run_ids: used,
                  p_cash: value || null,
                  p_note: null,
                }),
                t("Kapatmaya eklendi"),
              )
            }
          />
        }
      >
        <div className="flex flex-col gap-4">
          {failed && (
            <p role="alert" className="text-sm text-danger">
              {t("Bilgiler yüklenemedi. Pencereyi kapatıp yeniden açın.")}
            </p>
          )}
          <Used rows={done} />
          <h3 className="text-sm font-semibold">{t("Onaylı masraf talepleri")}</h3>
          {claims?.length ? (
            <ul className="divide-y divide-border border-y border-border">
              {claims.map((c) => (
                <li key={c.run_id}>
                  <label className="flex cursor-pointer items-center gap-3 py-3 text-sm">
                    <Checkbox
                      disabled={!used.includes(c.run_id) && claimed >= a.remaining}
                      checked={used.includes(c.run_id)}
                      onCheckedChange={(on) =>
                        setUsed((u) =>
                          on === true ? [...u, c.run_id] : u.filter((x) => x !== c.run_id),
                        )
                      }
                    />
                    <span className="flex-1">
                      {c.title}
                      <span className="block text-xs text-foreground-muted">
                        {t("{date} tarihli onaylı talep", { date: day(c.started_at) })}
                      </span>
                    </span>
                    <span className="tabular-nums">{money.format(c.total)}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-foreground-muted">
              {claims ? t("Kullanılabilecek onaylı masraf talebi yok.") : t("Yükleniyor…")}
            </p>
          )}
          <Field label={t("Geri verilen nakit (TL)")}>
            {(p) => <MoneyInput {...p} aria-invalid={bad} value={cash} onChange={setCash} />}
          </Field>
          {bad && (
            <p className="text-sm text-danger">
              {t("En çok {amount} girilebilir.", { amount: money.format(room) })}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AddDialog(s: Saving) {
  const panel = usePanel();
  const [people, setPeople] = useState<{ value: string; label: string; detail: string }[]>();
  const [person, setPerson] = useState("");
  const [amount, setAmount] = useState("");
  const [count, setCount] = useState("1");
  const [paid, setPaid] = useState(today);
  const [first, setFirst] = useState(() => monthOf(new Date()));
  const [note, setNote] = useState("");
  useEffect(() => {
    void supabase
      .from("employees")
      .select("id, employee_no, first_name, last_name")
      .eq("tenant_id", panel.tenantId)
      .order("first_name")
      .then(({ data }) =>
        setPeople(
          (data ?? []).map((e) => ({
            value: e.id,
            label: `${e.first_name} ${e.last_name}`,
            detail: e.employee_no,
          })),
        ),
      );
  }, [panel.tenantId]);
  const value = parseMoney(amount) ?? 0;
  const n = Number(count);
  const ready = person && value > 0 && Number.isInteger(n) && n >= 1 && n <= 36 && paid && first;
  const field = (label: string, input: (p: { id: string }) => ReactNode, wide?: boolean) => (
    <div className={cn(wide && "sm:col-span-2")}>
      <Field label={label}>{input}</Field>
    </div>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && s.onClose()}>
      <DialogContent
        icon={Plus}
        title={t("Devreden avans ekle")}
        description={t("Daha önce ödenmiş ve kesintisi süren avansı kaydedin. Kalan tutarı yazın.")}
        aside={<Aside figures={[[t("Kalan tutar"), money.format(value > 0 ? value : 0)]]} />}
        footer={
          <Footer
            label={t("Ekle")}
            disabled={s.busy || !ready}
            onClose={s.onClose}
            onSave={() =>
              void save(
                s,
                supabase.rpc("add_advance", {
                  p_employee_id: person,
                  p_amount: value,
                  p_installments: n,
                  p_paid_on: paid,
                  p_first_month: `${first}-01`,
                  p_note: note,
                }),
                t("Avans eklendi"),
              )
            }
          />
        }
      >
        <div className="flex flex-col gap-4">
          <Field label={t("Kişi")}>
            {(p) => (
              <SearchSelect
                {...p}
                label={t("Kişi")}
                placeholder={t("Kişi seçin")}
                loading={!people}
                options={people ?? []}
                value={person}
                onChange={setPerson}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            {field(t("Kalan tutar (TL)"), (p) => (
              <MoneyInput {...p} value={amount} onChange={setAmount} />
            ))}
            {field(t("Kalan taksit sayısı"), (p) => (
              <Input
                {...p}
                inputMode="numeric"
                value={count}
                onChange={(e) => setCount(e.target.value)}
              />
            ))}
            {field(t("İlk kesinti ayı"), (p) => (
              <Input {...p} type="month" value={first} onChange={(e) => setFirst(e.target.value)} />
            ))}
            {field(t("Ödendiği tarih"), (p) => (
              <Input
                {...p}
                type="date"
                max={today()}
                value={paid}
                onChange={(e) => setPaid(e.target.value)}
              />
            ))}
            {field(
              t("Not (isteğe bağlı)"),
              (p) => (
                <Input
                  {...p}
                  maxLength={200}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              ),
              true,
            )}
          </div>
          <Plan amount={value} n={n} first={first} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export const docNote = () =>
  t("Belgeyi yalnızca özel nitelikli veri yetkisi olanlar açabilir; her açılış kayda geçer.");

/** One advance: progress, timeline, what was credited, installments and the actions that are valid now. */
export function Detail({
  advance: a,
  extra,
  parts,
  busy,
  write,
  onClose,
  onAction,
}: {
  advance: Advance | undefined;
  extra: AdvanceExtra | undefined;
  parts: Installment[];
  busy: boolean;
  write: Write;
  onClose: () => void;
  onAction: (
    what: "pay" | "cancel" | "close" | "settle" | "seen" | "document" | "postpone",
    part?: Installment,
  ) => void;
}) {
  const panel = usePanel();
  const used = useSettlements(a);
  const done = parts.filter((p) => p.deducted_on).length;
  const count = a ? Math.max(a.installments, parts.length) : 0;
  const travel = a?.kind === "travel" && a.status === "paid";
  const steps: [string, string | undefined][] = a
    ? [
        [t("Onaylandı"), day(a.created_at)],
        [t("Ödendi"), a.paid_on ? day(a.paid_on) : undefined],
        a.kind === "travel"
          ? [t("Kapatıldı"), a.status === "closed" ? t("Tamam") : undefined]
          : [t("Kesintiler"), parts.length ? `${done}/${parts.length}` : undefined],
        [t("Kapandı"), a.status === "closed" ? t("Tamam") : undefined],
      ]
    : [];
  const actions =
    a?.can_manage &&
    (a.status === "approved" ||
      (a.status === "paid" && (travel || a.departed || !!a.converted_on)));

  /** A signed paper on the firm's page design; records are kept in Turkish. */
  const receipt = (a: Advance) =>
    void recordPdf(
      panel.tenantId,
      panel.tenantName,
      "Avans ödeme belgesi", // i18n-stored
      [
        ["Personel", `${a.name} (${a.employee_no})`], // i18n-stored
        ["Tutar", money.format(a.amount)], // i18n-stored
        ["Ödeme tarihi", at(a.paid_on!).toLocaleDateString(RECORD_LOCALE)], // i18n-stored
        ...parts.map(
          (p) =>
            [
              `${p.seq}. taksit`, // i18n-stored
              `${at(p.month.slice(0, 7)).toLocaleDateString(RECORD_LOCALE, { month: "long", year: "numeric" })}: ${money.format(p.amount)}`,
            ] as [string, string],
        ),
      ],
      [],
      ["Alan", "Ödeyen"], // i18n-stored
      () => importantLabel(panel.tenantId, "advances", [a.id]),
    );

  return (
    <Sheet
      open={!!a}
      onOpenChange={(o) => !o && onClose()}
      icon={MODULE_ICONS.avanslar}
      title={a ? money.format(a.amount) : ""}
      description={a ? KIND[a.kind] : ""}
      footer={
        a && actions ? (
          <div className="flex w-full justify-between gap-2">
            {a.status === "approved" ? (
              <>
                <Button variant="ghost" onClick={() => onAction("cancel")}>
                  {t("İptal et", undefined, "advance")}
                </Button>
                <Button onClick={() => onAction("pay")}>{t("Ödendi")}</Button>
              </>
            ) : (
              <>
                {a.departed || a.converted_on ? (
                  <Button variant="ghost" onClick={() => onAction("close")}>
                    {t("Elle kapat")}
                  </Button>
                ) : (
                  <span />
                )}
                {travel && (
                  <Button onClick={() => onAction("settle")}>
                    {t("Kapat", undefined, "advance")}
                  </Button>
                )}
              </>
            )}
          </div>
        ) : undefined
      }
    >
      {a && (
        <div className="flex flex-col gap-6">
          <Link
            to={`/${panel.slug}/personel/${a.employee_id}`}
            aria-label={t("{name}: personel kartını aç", { name: a.name })}
            className="self-start rounded-control hover:underline"
          >
            <Person
              a={a}
              note={`${a.employee_no}${a.departed ? t(" · işten ayrıldı") : ""} · ${t("karta git")}`}
            />
          </Link>
          <Bar a={a} />
          {a.status === "cancelled" ? (
            <p className="text-sm text-foreground-muted">
              {t("İptal nedeni: {note}", { note: a.note ?? t("yazılmamış") })}
            </p>
          ) : (
            <>
              <ol className="grid grid-cols-4 gap-2">
                {steps.map(([label, value]) => (
                  <li key={label} className="flex flex-col gap-1">
                    <span
                      className={cn("h-1 rounded-full", value ? "bg-primary" : "bg-surface-muted")}
                    />
                    <span className="text-xs font-medium">{label}</span>
                    <span className="text-xs text-foreground-muted">{value ?? "—"}</span>
                  </li>
                ))}
              </ol>
              {a.note && <p className="text-sm text-foreground-muted">{a.note}</p>}
            </>
          )}
          {a.flag === "over_limit" && (
            <p className="text-sm text-danger">
              {t(
                "Seyahat avansından dönüştü, maaş avansı limitini aşıyor. İşaretlenir, engellenmez.",
              )}
            </p>
          )}
          {a.flag === "no_salary" && (
            <p className="text-sm text-danger">
              {t(
                "Seyahat avansından dönüştü; kişinin maaşı kayıtlı olmadığı için limit denetlenemedi.",
              )}
            </p>
          )}
          {extra?.closed_reason && (
            <p className="text-sm text-foreground-muted">
              {t("Elle kapatıldı: {x}", { x: extra.closed_reason })}
            </p>
          )}
          {a.kind === "emergency" && a.status !== "cancelled" && (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t("Destekleyici belge")}</h3>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={a.doc_status === "waiting" ? "neutral" : "success"}>
                  {a.doc_status === "waiting" ? t("Bekleniyor") : t("Yüklendi")}
                </Badge>
                {a.doc_can_open && a.doc_count > 0 && (
                  <Button size="sm" variant="ghost" onClick={() => onAction("document")}>
                    {t("Belgeyi aç")}
                  </Button>
                )}
                {a.doc_can_mark && a.doc_status !== "seen" && (
                  <Button size="sm" variant="secondary" onClick={() => onAction("seen")}>
                    {t("Belge görüldü")}
                  </Button>
                )}
              </div>
              <p className="text-xs text-foreground-muted">{docNote()}</p>
            </div>
          )}
          <Used
            rows={used}
            onUndo={
              // A closed travel advance reopens when something is taken back.
              a.can_manage &&
              a.kind === "travel" &&
              (a.status === "paid" || a.status === "closed") &&
              !extra?.closed_reason
                ? (id) =>
                    void write(
                      supabase.rpc("remove_advance_settlement", { p_id: id }),
                      t("Kapatmadan çıkarıldı"),
                    )
                : undefined
            }
          />
          {(a.status === "paid" || a.status === "closed") && a.paid_on && (
            <Button size="sm" variant="secondary" className="self-start" onClick={() => receipt(a)}>
              <ReceiptText />
              {t("Ödeme belgesi (PDF)")}
            </Button>
          )}
          {(a.status === "paid" || a.status === "closed") && a.paid_on && (
            <ImportantSwitch
              module="advances"
              recordId={a.id}
              disabled={!panel.permissions.has("advances.manage")}
            />
          )}
          {parts.length > 0 && (
            <ul className="divide-y divide-border border-y border-border">
              {parts.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-x-3 py-2.5 text-sm">
                  <span className="flex-1">
                    {monthName(p.month)}
                    <span className="block text-xs text-foreground-muted">
                      {t("{seq}/{n}. taksit", { seq: p.seq, n: count })} ·{" "}
                      {p.deducted_on
                        ? p.deducted_source === "payroll"
                          ? t("bordroda kesildi")
                          : t("kesildi")
                        : t("bekliyor")}
                      {p.original_month &&
                        ` · ${t("ilk plan {month}", { month: monthName(p.original_month) })}`}
                      {p.moved_reason && ` · ${p.moved_reason}`}
                    </span>
                  </span>
                  <span className="tabular-nums">{money.format(p.amount)}</span>
                  {a.can_manage && p.deducted_source !== "payroll" && (
                    <span className="flex gap-1">
                      {!p.deducted_on && a.status === "paid" && (
                        <Button size="sm" variant="ghost" onClick={() => onAction("postpone", p)}>
                          {t("Ertele")}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          void write(
                            supabase.rpc("deduct_advance_installments", {
                              p_ids: [p.id],
                              p_done: !p.deducted_on,
                            }),
                            p.deducted_on
                              ? t("Kesinti onayı geri alındı")
                              : t("{count} kesinti onaylandı", { count: 1 }),
                          )
                        }
                      >
                        {p.deducted_on ? t("Geri al") : t("Kesildi")}
                      </Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Sheet>
  );
}
