import { BANKS, TERMS_VERSION, parseMoney, formatIban } from "@motivera/shared";
import {
  Alert,
  Badge,
  type BadgeTone,
  BankMark,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  Field,
  FileDrop,
  IconTile,
  Illustration,
  Input,
  SearchSelect,
  Textarea,
  cn,
  formatKurus,
  toast,
  type AnimatedIcon,
  MoneyInput,
} from "@motivera/ui";
import { rich, t } from "@motivera/ui/i18n";
import {
  CircleCheck,
  CircleX,
  Clock,
  CreditCard,
  Download,
  FileText,
  Send,
  Users,
} from "@motivera/ui/icons";
import { CopyButton } from "@motivera/ui/tenant-profile";
import { Landmark } from "lucide-react";
import { type ReactNode, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import {
  ERRORS,
  type Transfer,
  type TransferNotice,
  dateFmt,
  post,
  waitingNotice,
} from "./billing-parts";

export const BankIcon = Landmark as unknown as AnimatedIcon;

const OTHER = "Diğer"; // i18n-stored: the bank's name as HQ reads it
const bankOptions = [
  ...Object.values(BANKS).map((b) => ({ value: b.name, label: b.name })),
  { value: OTHER, label: t("Diğer banka") },
];

const short = (name: string) => Object.values(BANKS).find((b) => b.name === name)?.short;
const day = (d: string) => dateFmt.format(new Date(`${d.slice(0, 10)}T12:00:00`));

const STATUS: Record<TransferNotice["status"], [string, BadgeTone]> = {
  pending: [t("Onay bekliyor"), "warning"],
  review: [t("İnceleniyor"), "accent"],
  approved: [t("Onaylandı"), "success"],
  rejected: [t("Reddedildi"), "danger"],
};

/** What the database answers when an order or a report is refused. */
const REFUSED: Record<string, string> = {
  waiting: t("İncelemede bir bildiriminiz var. Sonuç çıkmadan yenisi gönderilemez."),
  card: t("Kartla süren bir aboneliğiniz var, havale başlatılamaz."),
  invoice: t("Fatura bilgilerinde eksik ya da hatalı alan var."),
  blocked: t("Hesabınız şu an ödemeye kapalı. Destek bölümünden yazın."),
  "no bank": t("Havale şu an kullanılamıyor."),
  order: t("Seçtiğiniz paket ya da kişi sayısı artık geçerli değil. Sayfayı yenileyin."),
  "order paid": t("Bu sipariş için ödeme zaten bildirildi. Sayfayı yenileyin."),
};

export interface Order {
  id: string;
  code: string;
  amount: number;
  discount: number;
}

/** Step 4 of a transfer: the terms, then where to send what, then the report. */
export function TransferPay({
  transfer,
  planId,
  months,
  seats,
  blocked,
  terms,
  order,
  onOrder,
  onReport,
}: {
  transfer: Transfer;
  planId: string;
  months: number;
  seats: number;
  /** Seats or invoice details are not in order yet; the reason is shown above. */
  blocked: string | null;
  /** The sentence with the links to the contract. */
  terms: ReactNode;
  order: Order | null;
  onOrder: (order: Order) => void;
  onReport: () => void;
}) {
  const panel = usePanel();
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const [picked, setPicked] = useState<string>();
  const account = transfer.banks.find((b) => b.id === picked) ?? transfer.banks[0]!;

  async function show() {
    setBusy(true);
    setAlert(null);
    const { data, error } = await supabase.rpc("create_transfer_order", {
      p_tenant_id: panel.tenantId,
      p_plan_id: planId,
      p_months: months,
      p_seats: seats,
      p_terms_version: TERMS_VERSION,
    });
    setBusy(false);
    if (error) return setAlert(REFUSED[error.message] ?? t("İşlem yapılamadı, tekrar deneyin."));
    onOrder(data as Order);
  }

  if (!order || blocked)
    return (
      <div className="flex flex-col items-center gap-3 rounded-card border-2 border-dashed border-border p-8 text-center">
        <Illustration name="form" className="w-40" />
        <label className="flex items-start gap-2.5 text-left text-sm">
          <Checkbox checked={accepted} onCheckedChange={(v) => setAccepted(v === true)} />
          <span>{terms}</span>
        </label>
        {blocked && <p className="text-sm text-danger">{blocked}</p>}
        {alert && <Alert>{alert}</Alert>}
        <Button disabled={!accepted || Boolean(blocked) || busy} onClick={() => void show()}>
          <BankIcon />
          {t("Havale bilgilerini göster")}
        </Button>
        <p className="text-xs text-foreground-muted">
          {t("Tutar ve referans kodu bu siparişe sabitlenir.")}
        </p>
      </div>
    );

  const rows: [AnimatedIcon, string, string][] = [
    [BankIcon, t("Banka / Şube"), [account.bank_name, account.branch].filter(Boolean).join(" · ")],
    [Users, t("Hesap sahibi"), account.holder],
    [CreditCard, "IBAN", formatIban(account.iban)],
    [FileText, t("Tutar"), formatKurus(order.amount)],
  ];
  return (
    <>
      <div role="radiogroup" aria-label={t("Banka hesabı")} className="flex flex-wrap gap-3">
        {transfer.banks.map((b) => (
          <button
            key={b.id}
            type="button"
            role="radio"
            aria-checked={b.id === account.id}
            onClick={() => setPicked(b.id)}
            className={cn(
              "flex w-full items-center gap-3 rounded-card border-2 px-4 py-3 text-left focus-visible:ring-2 focus-visible:ring-ring sm:w-auto sm:min-w-60",
              b.id === account.id ? "border-primary bg-primary/5" : "border-border",
            )}
          >
            <BankMark short={short(b.bank_name)} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">{b.bank_name}</span>
              <span className="block text-xs text-foreground-muted">{b.branch}</span>
            </span>
            {b.id === account.id && <CircleCheck aria-hidden className="size-5 text-primary" />}
          </button>
        ))}
      </div>
      <dl className="divide-y-2 divide-border rounded-card border-2 border-border">
        {rows.map(([Icon, label, value]) => (
          <div key={label} className="flex min-h-14 flex-wrap items-center gap-x-3 px-4 py-2">
            <Icon aria-hidden className="size-5 text-primary" />
            <dt className="w-28 text-sm text-foreground-muted">{label}</dt>
            <dd className="min-w-0 flex-1 basis-40 font-medium tabular-nums [overflow-wrap:anywhere]">
              {value}
            </dd>
            <CopyButton value={label === "IBAN" ? account.iban : value} label={label} />
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-5 rounded-card border-2 border-dashed border-primary bg-primary/5 p-5">
        <Illustration name="publish" className="hidden w-32 lg:block" />
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-sm text-foreground-muted">{t("Banka açıklamasına yazın")}</p>
          <p className="flex flex-wrap items-center gap-2 font-heading text-3xl font-semibold tabular-nums">
            {order.code}
            <CopyButton value={order.code} label={t("Referans kodu")} />
          </p>
        </div>
        <Button size="lg" onClick={onReport}>
          <Send />
          {t("Ödemeyi yaptım, bildir")}
        </Button>
      </div>
    </>
  );
}

const TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

/** The report of a payment that was sent; the receipt is uploaded only when it is submitted. */
export function NoticeDialog({
  order,
  sender: name,
  onClose,
  onSent,
}: {
  order: { id: string; code: string; amount: number };
  sender: string;
  onClose: () => void;
  onSent: () => void;
}) {
  const panel = usePanel();
  // "en-CA" writes yyyy-mm-dd, in the person's own time zone.
  const today = new Intl.DateTimeFormat("en-CA").format(new Date());
  const [amount, setAmount] = useState(String(order.amount / 100));
  const [sender, setSender] = useState(name);
  const [bank, setBank] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [time, setTime] = useState("");
  const [file, setFile] = useState<File>();
  const [wrote, setWrote] = useState(false);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const paid = Math.round((parseMoney(amount) || 0) * 100);
  const diff = paid - order.amount;
  const missing = (v: unknown, text: string) => (tried && !v ? text : undefined);

  function pick(f: File) {
    if (!TYPES[f.type] || f.size > 10 * 1024 * 1024)
      return setAlert(t("Dekont PDF, JPG ya da PNG olmalı ve 10 MB'ı geçmemeli."));
    setAlert(null);
    setFile(f);
  }

  async function send() {
    setTried(true);
    if (paid <= 0 || sender.trim().length < 2 || !bank || !paidOn || !time || !file) return;
    setBusy(true);
    setAlert(null);
    const path = `${panel.tenantId}/receipt/${crypto.randomUUID()}.${TYPES[file.type]}`;
    const upload = await supabase.storage
      .from("billing-files")
      .upload(path, file, { contentType: file.type });
    if (upload.error) {
      setBusy(false);
      return setAlert(t("Dekont yüklenemedi. Bağlantınızı kontrol edip tekrar deneyin."));
    }
    const { status, data } = await post(`/v1/tenants/${panel.slug}/billing/transfer-notice`, {
      orderId: order.id,
      amount: paid,
      sender: sender.trim(),
      sendingBank: bank,
      paidOn,
      paidTime: time,
      receiptPath: path,
      codeWritten: wrote,
      note: note.trim(),
    });
    setBusy(false);
    if (status !== 201)
      return setAlert(
        REFUSED[data.error ?? ""] ?? ERRORS[status] ?? t("Bildirim gönderilemedi, tekrar deneyin."),
      );
    toast.success(t("Bildiriminiz alındı. Onaylanınca e-posta göndeririz."));
    onSent();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        className="sm:max-w-2xl"
        icon={CreditCard}
        title={t("Ödemeyi bildirin")}
        description={`${order.code} · ${formatKurus(order.amount)}`}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button disabled={busy} onClick={() => void send()}>
              {busy ? t("Gönderiliyor…") : t("Bildirimi gönder")}
            </Button>
          </>
        }
      >
        {alert && <Alert>{alert}</Alert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t("Gönderdiğiniz tutar (TRY)")}
            error={missing(paid > 0, t("Tutarı yazın"))}
            hint={
              diff === 0
                ? t("Beklenen tutarla aynı")
                : diff < 0
                  ? t("Beklenenden {x} eksik", { x: formatKurus(-diff) })
                  : t("Beklenenden {x} fazla", { x: formatKurus(diff) })
            }
          >
            {(p) => <MoneyInput {...p} value={amount} onChange={setAmount} />}
          </Field>
          <Field
            label={t("Gönderen adı soyadı / unvanı")}
            error={missing(sender.trim().length >= 2, t("Gönderen adını yazın"))}
            hint={t("Şahsi hesaptan gönderdiyseniz hesap sahibini yazın.")}
          >
            {(p) => <Input {...p} value={sender} onChange={(e) => setSender(e.target.value)} />}
          </Field>
          <Field
            label={t("Gönderdiğiniz banka")}
            error={missing(bank, t("Bankayı seçin"))}
            className="sm:col-span-2"
          >
            {(p) => (
              <SearchSelect
                {...p}
                options={bankOptions}
                value={bank}
                onChange={setBank}
                label={t("Banka")}
                placeholder={t("Banka seçin")}
                searchPlaceholder={t("Banka ara")}
                empty={t("Banka bulunamadı")}
              />
            )}
          </Field>
          <Field label={t("İşlem tarihi")} error={missing(paidOn, t("Tarihi seçin"))}>
            {(p) => (
              <Input
                {...p}
                type="date"
                max={today}
                value={paidOn}
                onChange={(e) => setPaidOn(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("İşlem saati")} error={missing(time, t("Saati yazın"))}>
            {(p) => (
              <Input {...p} type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            )}
          </Field>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{t("Dekont (zorunlu)")}</span>
          <FileDrop
            files={file ? [{ key: "f", name: file.name, size: file.size, state: "ready" }] : []}
            onAdd={(f) => f[0] && pick(f[0])}
            onRemove={() => setFile(undefined)}
            accept="application/pdf,image/jpeg,image/png"
            hint={t("PDF, JPG veya PNG · en fazla 10 MB")}
          />
          {tried && !file && <p className="text-sm text-danger">{t("Dekontu ekleyin")}</p>}
        </div>
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox checked={wrote} onCheckedChange={(v) => setWrote(v === true)} />
          <span>
            {rich("Banka açıklamasına {code} yazdım.", {
              code: <b className="tabular-nums">{order.code}</b>,
            })}
            {!wrote && (
              <span className="block text-foreground-muted">
                {t("Yazmadıysanız da gönderebilirsiniz; eşleştirme biraz uzayabilir.")}
              </span>
            )}
          </span>
        </label>
        <div>
          <Field label={t("Not (isteğe bağlı)")}>
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                maxLength={500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Shown in place of the payment steps while a report waits. */
export function PendingNotice({ notice }: { notice: TransferNotice }) {
  return (
    <section
      role="status"
      className="flex flex-wrap items-center gap-6 rounded-card border-2 border-warning bg-warning/5 p-6"
    >
      <Illustration name="inbox" className="w-40" />
      <div className="min-w-0 flex-1 basis-64">
        <p className="font-heading text-xl font-semibold">{t("Ödeme bildiriminiz inceleniyor")}</p>
        <p className="text-sm text-foreground-muted">
          {notice.code} · {formatKurus(notice.amount)}. {t("Onaylanınca e-posta göndeririz.")}{" "}
          {notice.hold_until && t("İnceleme sürerken erişiminiz en fazla 3 iş günü açık kalır.")}{" "}
          {t("Sonuç çıkana kadar yeni ödeme başlatılamaz.")}
        </p>
      </div>
    </section>
  );
}

async function download(path: string) {
  // Opened before the wait, or the browser takes it for a pop-up.
  const tab = window.open("", "_blank");
  const { data, error } = await supabase.storage.from("billing-files").createSignedUrl(path, 60);
  if (error || !tab) {
    tab?.close();
    return void toast.error(t("Dosya açılamadı"));
  }
  tab.opener = null;
  tab.location.replace(data.signedUrl);
}

export function TransferHistory({
  notices,
  onRetry,
}: {
  notices: TransferNotice[];
  /** Missing while a new report cannot be sent. */
  onRetry?: (notice: TransferNotice) => void;
}) {
  if (!notices.length) return null;
  const waiting = waitingNotice(notices);
  // Only the last report of an order can be sent again, and not once one of them was approved.
  const retryable = new Set(
    notices
      .filter((n, i) => notices.findIndex((x) => x.order_id === n.order_id) === i)
      .filter((n) => n.status === "rejected")
      .map((n) => n.id),
  );
  return (
    <section className="rounded-card border-2 border-border">
      <div className="flex items-center gap-3 border-b-2 border-border px-4 py-3">
        <IconTile icon={FileText} tone="accent" size="md" />
        <h2 className="font-heading font-semibold">{t("Bildirimlerim ve faturalarım")}</h2>
      </div>
      <ul className="divide-y-2 divide-border">
        {notices.map((n) => (
          <li key={n.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <IconTile
              icon={
                n.voided
                  ? CircleX
                  : n.status === "approved"
                    ? CircleCheck
                    : n.status === "rejected"
                      ? CircleX
                      : Clock
              }
              tone={
                n.voided
                  ? "neutral"
                  : n.status === "approved"
                    ? "success"
                    : n.status === "rejected"
                      ? "danger"
                      : "warning"
              }
              size="md"
            />
            <div className="min-w-0 flex-1 basis-56">
              <p className="text-sm font-semibold tabular-nums">
                {n.code} · {formatKurus(n.amount)}
              </p>
              <p className="text-xs text-foreground-muted">
                {t("{plan} · {seats} kişi · {months} ay", {
                  plan: n.plan,
                  seats: n.seats,
                  months: n.months,
                })}{" "}
                · {day(n.paid_on)}
              </p>
              {n.reject_reason && <p className="text-sm text-danger">{n.reject_reason}</p>}
              {n.voided && (
                <p className="text-sm text-foreground-muted">{t("Bu ödeme geri alındı.")}</p>
              )}
            </div>
            <Badge dot tone={n.voided ? "neutral" : STATUS[n.status][1]}>
              {n.voided ? t("Geri alındı") : STATUS[n.status][0]}
            </Badge>
            {n.status === "approved" && n.invoice_path && (
              <Button size="sm" variant="secondary" onClick={() => void download(n.invoice_path!)}>
                <Download />
                {t("Fatura")}
              </Button>
            )}
            {onRetry && !waiting && retryable.has(n.id) && (
              <Button size="sm" variant="secondary" onClick={() => onRetry(n)}>
                {t("Yeniden bildir")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
