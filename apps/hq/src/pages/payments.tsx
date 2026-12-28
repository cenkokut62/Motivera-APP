import {
  BANKS,
  type BankAccountInput,
  bankAccountSchema,
  ibanBank,
  lastPaidDay,
  transferInvoiceSchema,
  transferRejectSchema,
  formatIban,
} from "@motivera/shared";
import {
  Alert,
  Avatar,
  Badge,
  type BadgeTone,
  BankMark,
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  FileDrop,
  IconTile,
  Input,
  Page,
  Row,
  Rows,
  SearchSelect,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  formatKurus,
  toast,
  type AnimatedIcon,
  IbanInput,
} from "@motivera/ui";
import {
  Check,
  CircleCheck,
  CircleX,
  Clock,
  CreditCard,
  Eye,
  FileText,
  Pencil,
  Plus,
  Send,
  TriangleAlert,
  Users,
} from "@motivera/ui/icons";
import { CopyButton } from "@motivera/ui/tenant-profile";
import { Landmark } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useHq } from "../lib/hq";
import { Chip, type Kind, LedgerList, Overview, useLedger } from "./payments-ledger";
import { AccountingExport } from "./payments-export";
import { RefundDialog, Refunds } from "./refunds";
import { Statement } from "./payments-statement";
import { bffPost, fieldErrors, supabase } from "../lib/supabase";

const BankIcon = Landmark as unknown as AnimatedIcon;

type Status = "pending" | "review" | "approved" | "rejected";
type Filter = "open" | "approved" | "rejected";

/** One row of private.hq_transfers. Amounts in kuruş, days as yyyy-mm-dd. */
interface Notice {
  id: string;
  status: Status;
  tenant_id: string;
  tenant: string;
  code: string;
  plan: string;
  months: number;
  seats: number;
  expected: number;
  discount: number;
  amount: number;
  paid_on: string;
  paid_time: string | null;
  sender: string;
  sending_bank: string;
  receipt_path: string;
  code_written: boolean;
  note: string | null;
  invoice: {
    legal_name: string | null;
    tax_no: string | null;
    tax_office: string | null;
    billing_email: string | null;
    province: string | null;
    district: string | null;
    address: string | null;
  };
  national_id_mask: string | null;
  submitted_at: string;
  hold_until: string | null;
  decided_at: string | null;
  decided_by: string | null;
  reject_reason: string | null;
  invoice_no: string | null;
  invoice_path: string | null;
  invoice_sent_at: string | null;
  voided: boolean;
  card_running: boolean;
  next_from: string;
  staff: number;
}

interface Transfers {
  counts: { open: number; approved: number; rejected: number; uninvoiced: number };
  items: Notice[];
}

const STATUS: Record<Status, [string, BadgeTone]> = {
  pending: ["Beklemede", "warning"],
  review: ["İnceleniyor", "accent"],
  approved: ["Onaylandı", "success"],
  rejected: ["Reddedildi", "danger"],
};

const REASONS = [
  "Tutar eksik",
  "Dekont okunamıyor",
  "Ödeme hesabımıza ulaşmadı",
  "Aynı ödeme daha önce bildirilmiş",
];

const ERRORS: Record<string, string> = {
  forbidden: "Bu işlem için yetkiniz yok.",
  network: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  validation: "Girilen bilgileri kontrol edin.",
  "already handled": "Bu bildirim bu arada sonuçlandırılmış. Sayfayı yenileyin.",
  "a card subscription is running":
    "Firma bu arada kartla ödemiş. Havale tutarını iade edip bildirimi reddedin.",
  "the period changed meanwhile":
    "Firmanın dönemi bu arada değişti. Kontrol edip tekrar onaylayın.",
  "invalid transfer":
    "Ödeme kaydedilemedi: paket artık yok ya da ödeme tarihi bir yıldan eski. Firma sayfasından elle girin.",
  iban: "IBAN geçerli değil.",
  exists: "Bu IBAN zaten kayıtlı ya da onay bekliyor.",
  own: "Kendi isteğinizi onaylayamazsınız.",
  handled: "Bu istek bu arada değişti. Sayfayı yenileyin.",
};
const errorText = (code?: string) =>
  ERRORS[code ?? ""] ?? "İşlem yapılamadı. Biraz sonra tekrar deneyin.";

const dayFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeZone: "UTC" });
const day = (d: string) => dayFmt.format(new Date(d));
const timeFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });

const post = async <T,>(path: string, body: unknown) => {
  const { data } = await supabase.auth.getSession();
  return bffPost<T & { error?: string }>(path, body, data.session?.access_token);
};

async function openFile(path: string) {
  // Opened before the wait, or the browser takes it for a pop-up.
  const tab = window.open("", "_blank");
  const { data, error } = await supabase.storage.from("billing-files").createSignedUrl(path, 60);
  if (error || !tab) {
    tab?.close();
    toast.error("Dosya açılamadı");
    return;
  }
  tab.opener = null;
  tab.location.replace(data.signedUrl);
}

function Line({
  icon: Icon,
  label,
  value,
  copy,
}: {
  icon: AnimatedIcon;
  label: string;
  value: ReactNode;
  copy?: string;
}) {
  return (
    <div className="flex min-h-11 items-center gap-3 border-b border-border/60 py-1.5">
      <Icon aria-hidden className="size-4 shrink-0 text-primary" />
      <dt className="w-28 shrink-0 text-sm text-foreground-muted">{label}</dt>
      <dd className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere] tabular-nums">
        {value}
      </dd>
      {copy && <CopyButton value={copy} label={label} />}
    </div>
  );
}

/** /odemeler — reported bank transfers and the accounts they go to. */
export function PaymentsPage() {
  const hq = useHq();
  const billing = hq.permissions.has("hq.billing.manage") && hq.permissions.has("hq.tenants.view");
  const banks = hq.permissions.has("hq.bank.manage") || hq.permissions.has("hq.bank.approve");
  const refunds =
    hq.permissions.has("hq.tenants.view") &&
    (hq.permissions.has("hq.refunds.open") || hq.permissions.has("hq.refunds.approve"));
  const statements =
    hq.permissions.has("hq.bank.statements") && hq.permissions.has("hq.tenants.view");
  const exports =
    hq.permissions.has("hq.accounting.export") && hq.permissions.has("hq.tenants.view");
  if (!billing && !banks && !refunds && !statements && !exports)
    return (
      <Page title="Ödemeler">
        <p className="text-sm text-foreground-muted">Ödemeleri görme yetkiniz yok.</p>
      </Page>
    );
  return (
    <Page
      title="Ödemeler"
      description="Tahsilatlar, havale bildirimleri, iadeler ve banka hesapları."
    >
      {billing ? (
        <Billing refunds={refunds} statements={statements} />
      ) : (
        <Tabs
          defaultValue={
            statements ? "statement" : refunds ? "refunds" : banks ? "accounts" : "export"
          }
        >
          <TabsList>
            {statements && <StatementTab />}
            {refunds && <RefundsTab />}
            {banks && <AccountsTab />}
            {exports && (
              <TabsTrigger value="export">
                <FileText />
                Muhasebe dökümü
              </TabsTrigger>
            )}
          </TabsList>
          {statements && (
            <TabsContent value="statement" className="pt-5">
              <Statement />
            </TabsContent>
          )}
          {refunds && (
            <TabsContent value="refunds" className="pt-5">
              <Refunds />
            </TabsContent>
          )}
          {exports && (
            <TabsContent value="export" className="pt-5">
              <AccountingExport />
            </TabsContent>
          )}
          {banks && (
            <TabsContent value="accounts" className="pt-5">
              <Accounts />
            </TabsContent>
          )}
        </Tabs>
      )}
    </Page>
  );
}

const StatementTab = () => (
  <TabsTrigger value="statement">
    <FileText />
    Ekstre eşleştirme
  </TabsTrigger>
);
const RefundsTab = () => (
  <TabsTrigger value="refunds">
    <Send />
    İadeler
  </TabsTrigger>
);
const AccountsTab = () => (
  <TabsTrigger value="accounts">
    <Users />
    Banka hesapları
  </TabsTrigger>
);

const LEDGER_FILTERS: [Kind | "notices" | undefined, string][] = [
  [undefined, "Tümü"],
  ["paid", "Ödendi"],
  ["waiting", "Bekleniyor"],
  ["late", "Gecikti"],
  ["uninvoiced", "Faturası eksik"],
  ["notices", "Havale bildirimleri"],
];

/** The tabs of who may see billing: overview and ledger read the same data. */
function Billing({ refunds, statements }: { refunds: boolean; statements: boolean }) {
  const exports = useHq().permissions.has("hq.accounting.export");
  const ledger = useLedger();
  const [tab, setTab] = useState("overview");
  const [kind, setKind] = useState<Kind | "notices">();
  // The report a ledger line asked for.
  const [start, setStart] = useState<{ filter: Filter; id: string }>();
  const filterBy = (next: Kind | "notices" | undefined) => {
    setStart(undefined);
    setKind(next);
    // Reports and refunds are decided on other screens of this page.
    void ledger.load();
  };
  return (
    <Tabs
      value={tab}
      onValueChange={(next) => {
        setTab(next);
        void ledger.load();
      }}
    >
      <TabsList>
        <TabsTrigger value="overview">
          <CircleCheck />
          Genel bakış
        </TabsTrigger>
        <TabsTrigger value="ledger">
          <CreditCard />
          Tahsilatlar
        </TabsTrigger>
        {statements && <StatementTab />}
        {refunds && <RefundsTab />}
        <AccountsTab />
      </TabsList>
      <TabsContent value="overview" className="pt-5">
        <Overview
          ledger={ledger}
          open={(to, filter) => {
            filterBy(filter);
            setTab(to);
          }}
        />
      </TabsContent>
      <TabsContent value="ledger" className="flex flex-col gap-5 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="radiogroup" aria-label="Süzgeç" className="flex flex-wrap gap-2">
            {LEDGER_FILTERS.map(([v, text]) => (
              <Chip key={text} on={v === kind} onClick={() => filterBy(v)}>
                {text}
              </Chip>
            ))}
          </div>
          {exports && <AccountingExport />}
        </div>
        {kind === "notices" ? (
          <Notices key={start?.id} start={start} />
        ) : (
          <LedgerList
            ledger={ledger}
            kind={kind}
            open={(filter, id) => {
              setStart({ filter, id });
              setKind("notices");
            }}
          />
        )}
      </TabsContent>
      {statements && (
        <TabsContent value="statement" className="pt-5">
          <Statement
            review={(filter, id) => {
              setStart({ filter, id });
              setKind("notices");
              setTab("ledger");
            }}
          />
        </TabsContent>
      )}
      {refunds && (
        <TabsContent value="refunds" className="pt-5">
          <Refunds />
        </TabsContent>
      )}
      <TabsContent value="accounts" className="pt-5">
        <Accounts />
      </TabsContent>
    </Tabs>
  );
}

function Notices({ start }: { start?: { filter: Filter; id: string } }) {
  const { revision } = useHq();
  const [filter, setFilter] = useState<Filter>(start?.filter ?? "open");
  const [data, setData] = useState<Transfers & { filter: Filter }>();
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState(start?.id);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("hq_transfers", { p_status: filter });
    setFailed(Boolean(error));
    if (!error) setData({ ...(data as Transfers), filter });
  }, [filter]);
  useEffect(() => void load(), [load, revision]);

  const items = data?.filter === filter ? data.items : undefined;
  const notice = items?.find((x) => x.id === picked) ?? items?.[0];
  const filters: [Filter, string][] = [
    ["open", `Bekleyen (${data?.counts.open ?? 0})`],
    ["approved", `Onaylanan (${data?.counts.approved ?? 0})`],
    ["rejected", `Reddedilen (${data?.counts.rejected ?? 0})`],
  ];

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div role="radiogroup" aria-label="Durum" className="flex flex-wrap gap-2">
          {filters.map(([v, text]) => (
            <Button
              key={v}
              size="sm"
              role="radio"
              aria-checked={v === filter}
              variant={v === filter ? "primary" : "secondary"}
              onClick={() => setFilter(v)}
            >
              {text}
            </Button>
          ))}
        </div>
        {!!data?.counts.uninvoiced && (
          <Badge dot tone="warning">
            {data.counts.uninvoiced} onaylı ödemenin faturası bekliyor
          </Badge>
        )}
      </div>
      {failed && <Alert>Bildirimler yüklenemedi. Sayfayı yenileyin.</Alert>}
      {!items ? (
        !failed && (
          <p role="status" className="text-sm text-foreground-muted">
            Yükleniyor…
          </p>
        )
      ) : !notice ? (
        <EmptyState illustration="clear" title="Bu listede bildirim yok" />
      ) : (
        <div className="grid gap-8 lg:grid-cols-[24rem_minmax(0,1fr)]">
          <ul className="flex flex-col gap-1">
            {items.map((x) => (
              <li key={x.id}>
                <button
                  type="button"
                  onClick={() => setPicked(x.id)}
                  aria-current={x.id === notice.id}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-card px-3 py-3 text-left hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring",
                    x.id === notice.id && "bg-surface-muted",
                  )}
                >
                  <Avatar square name={x.tenant} id={x.tenant_id} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{x.tenant}</span>
                    <span className="block text-xs text-foreground-muted tabular-nums">
                      {x.code} · {day(x.paid_on)}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <span className="text-sm font-medium tabular-nums">
                      {formatKurus(x.amount)}
                    </span>
                    <Badge dot tone={STATUS[x.status][1]}>
                      {STATUS[x.status][0]}
                    </Badge>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Detail key={notice.id} n={notice} reload={load} />
        </div>
      )}
    </>
  );
}

function Detail({ n, reload }: { n: Notice; reload: () => Promise<void> }) {
  const { permissions } = useHq();
  const [refund, setRefund] = useState(false);
  const [dialog, setDialog] = useState<"approve" | "reject">();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [nationalId, setNationalId] = useState<string>();
  const open = n.status === "pending" || n.status === "review";
  const diff = n.amount - n.expected;
  const until = lastPaidDay(n.next_from, n.months);
  const i = n.invoice;
  const otherSender =
    !!i.legal_name &&
    !n.sender.toLocaleLowerCase("tr").includes(i.legal_name.slice(0, 6).toLocaleLowerCase("tr"));

  async function review() {
    setBusy(true);
    const { error } = await supabase.rpc("hq_review_transfer", { p_notice_id: n.id });
    setBusy(false);
    if (error) toast.error("Durum değiştirilemedi");
    await reload();
  }

  async function decide(action: "approve" | "reject") {
    let body: unknown = { from: n.next_from };
    if (action === "reject") {
      const parsed = transferRejectSchema.safeParse({ reason });
      if (!parsed.success) return setError(parsed.error.issues[0]!.message);
      body = parsed.data;
    }
    setBusy(true);
    setError(undefined);
    const res = await post<{ mailed?: boolean }>(`/v1/hq/transfers/${n.id}/${action}`, body);
    setBusy(false);
    if (res.status !== 200) {
      // A toast: reloading may take this notice, and its window, off the screen.
      if (res.data.error === "already handled") toast.error(errorText(res.data.error));
      else setError(errorText(res.data.error));
      return void reload();
    }
    setDialog(undefined);
    toast.success(action === "approve" ? "Ödeme onaylandı" : "Bildirim reddedildi");
    if (!res.data.mailed) toast.error("Firma sahibine e-posta gönderilemedi");
    await reload();
  }

  async function reveal() {
    const { data, error } = await supabase.rpc("hq_transfer_national_id", { p_notice_id: n.id });
    if (error) return void toast.error("TCKN açılamadı");
    setNationalId(data as string);
  }

  return (
    <div className="flex min-w-0 flex-col gap-5 lg:border-l lg:border-border lg:pl-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-semibold">
            <Link
              to={`/firmalar/${n.tenant_id}`}
              className="rounded-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {n.tenant}
            </Link>
          </h2>
          <p className="text-sm text-foreground-muted">
            {n.plan} · {n.seats} kişi · {n.months} ay
            {open && ` (${day(n.next_from)} – ${day(until)})`}
          </p>
        </div>
        <Badge dot tone={STATUS[n.status][1]}>
          {STATUS[n.status][0]}
        </Badge>
      </div>

      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr))]">
        {(
          [
            ["Beklenen", formatKurus(n.expected), CreditCard, "accent"],
            ["Bildirilen", formatKurus(n.amount), CreditCard, "accent"],
            [
              "Fark",
              diff === 0 ? "Yok" : `${diff > 0 ? "+" : ""}${formatKurus(diff)}`,
              diff === 0 ? CircleCheck : TriangleAlert,
              diff === 0 ? "success" : "danger",
            ],
          ] as const
        ).map(([label, value, icon, tone]) => (
          <div key={label} className="flex items-center gap-3 rounded-card bg-surface-muted p-3">
            <IconTile icon={icon} tone={tone} size="md" />
            <div className="min-w-0">
              <p className="text-sm text-foreground-muted">{label}</p>
              <p
                className={cn(
                  "font-heading text-xl font-semibold whitespace-nowrap tabular-nums",
                  tone === "danger" && "text-danger",
                )}
              >
                {value}
              </p>
            </div>
          </div>
        ))}
      </div>

      {open && n.card_running && (
        <Alert title="Firma kartla ödüyor">
          Bu havale onaylanamaz. Tutarı iade edip bildirimi reddedin.
        </Alert>
      )}
      {open && n.staff > n.seats && (
        <Alert tone="info" title={`Personel sayısı ${n.staff} oldu`}>
          Onaylarsanız dönem {n.staff} kişiyle açılır; sipariş {n.seats} kişi içindi.
        </Alert>
      )}
      {open && otherSender && (
        <p className="flex items-center gap-2 text-sm text-warning">
          <TriangleAlert aria-hidden className="size-4 shrink-0" />
          Gönderen adı firma unvanından farklı.
        </p>
      )}
      {n.voided && <Alert>Bu ödemenin kaydı firma sayfasından geri alındı.</Alert>}
      {n.status === "approved" && !n.voided && <Invoice n={n} reload={reload} />}

      <dl>
        <Line icon={FileText} label="Referans kodu" value={n.code} copy={n.code} />
        <Line
          icon={Users}
          label="Gönderen"
          value={n.code_written ? n.sender : `${n.sender} (açıklamaya kod yazılmamış)`}
        />
        <Line icon={BankIcon} label="Banka" value={n.sending_bank} />
        <Line
          icon={Clock}
          label="İşlem zamanı"
          value={`${day(n.paid_on)}${n.paid_time ? ` ${n.paid_time.slice(0, 5)}` : ""}`}
        />
        <Line icon={Send} label="Bildirildi" value={timeFmt.format(new Date(n.submitted_at))} />
        {open && n.hold_until && (
          <Line
            icon={Clock}
            label="Kilit bekliyor"
            value={`${timeFmt.format(new Date(n.hold_until))} tarihine kadar`}
          />
        )}
        {n.discount > 0 && (
          <Line icon={CreditCard} label="Kupon indirimi" value={formatKurus(n.discount)} />
        )}
        <Line icon={Pencil} label="Ticari unvan" value={i.legal_name} />
        <Line
          icon={Pencil}
          label={n.national_id_mask && !i.tax_no ? "TCKN" : "Vergi no"}
          value={
            i.tax_no ?? (
              <span className="flex flex-wrap items-center gap-2">
                {nationalId ?? n.national_id_mask}
                {!nationalId && (
                  <Button size="sm" variant="secondary" onClick={() => void reveal()}>
                    <Eye />
                    Göster
                  </Button>
                )}
              </span>
            )
          }
          copy={i.tax_no ?? nationalId}
        />
        <Line icon={Pencil} label="Vergi dairesi" value={i.tax_office} />
        <Line icon={Pencil} label="Adres" value={`${i.address}, ${i.district} / ${i.province}`} />
        <Line
          icon={Send}
          label="Fatura adresi"
          value={i.billing_email}
          copy={i.billing_email ?? undefined}
        />
        {n.note && <Line icon={Pencil} label="Firma notu" value={n.note} />}
        {n.reject_reason && <Line icon={CircleX} label="Ret gerekçesi" value={n.reject_reason} />}
        {n.decided_at && (
          <Line
            icon={Check}
            label="Sonuçlandıran"
            value={`${n.decided_by ?? "Silinen kullanıcı"} · ${timeFmt.format(new Date(n.decided_at))}`}
          />
        )}
      </dl>

      <Button
        variant="secondary"
        className="self-start"
        onClick={() => void openFile(n.receipt_path)}
      >
        <FileText />
        Dekontu aç
      </Button>

      {!open && permissions.has("hq.refunds.open") && (
        <Button variant="secondary" className="self-start" onClick={() => setRefund(true)}>
          <Send />
          İade kaydı aç
        </Button>
      )}
      {refund && (
        <RefundDialog
          notice={{
            id: n.id,
            tenantId: n.tenant_id,
            tenant: n.tenant,
            amount: n.amount,
            expected: n.expected,
            rejected: n.status === "rejected",
          }}
          onClose={() => setRefund(false)}
        />
      )}

      {open && (
        <div className="flex flex-wrap gap-2 border-t border-border pt-4">
          {n.status === "pending" && (
            <Button variant="secondary" disabled={busy} onClick={() => void review()}>
              İncelemeye al
            </Button>
          )}
          <Button disabled={n.card_running} onClick={() => setDialog("approve")}>
            <Check />
            Onayla
          </Button>
          <Button variant="secondary" onClick={() => setDialog("reject")}>
            Reddet
          </Button>
        </div>
      )}

      <Dialog
        open={dialog === "approve"}
        onOpenChange={(o) => {
          if (!o) setDialog(undefined);
          setError(undefined);
        }}
      >
        <DialogContent
          icon={CircleCheck}
          title="Ödeme onaylansın mı?"
          footer={
            <>
              <Button variant="secondary" onClick={() => setDialog(undefined)}>
                Vazgeç
              </Button>
              <Button disabled={busy} onClick={() => void decide("approve")}>
                Onayla ve dönemi uzat
              </Button>
            </>
          }
        >
          {error && <Alert>{error}</Alert>}
          <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
            <li>
              {n.tenant} aboneliği {day(n.next_from)} – {day(until)} arası için açılır.
            </li>
            <li>{formatKurus(n.amount)} havale ödemesi olarak kaydedilir.</li>
            <li>Firma sahibine onay e-postası gider.</li>
          </ul>
          {diff !== 0 && (
            <Alert title="Tutar beklenenden farklı">
              Onaylarsanız dönem yine tam açılır. Eksik tutarı kabul etmiyorsanız reddedin.
            </Alert>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialog === "reject"}
        onOpenChange={(o) => {
          if (!o) setDialog(undefined);
          setError(undefined);
        }}
      >
        <DialogContent
          icon={CircleX}
          title="Bildirim reddedilsin mi?"
          description="Gerekçe firmaya e-posta ile ve Abonelik sayfasında gösterilir."
          footer={
            <>
              <Button variant="secondary" onClick={() => setDialog(undefined)}>
                Vazgeç
              </Button>
              <Button disabled={busy || !reason.trim()} onClick={() => void decide("reject")}>
                Reddet ve bildir
              </Button>
            </>
          }
        >
          <div className="flex flex-wrap gap-2">
            {REASONS.map((r) => (
              <Button key={r} size="sm" variant="secondary" onClick={() => setReason(r)}>
                {r}
              </Button>
            ))}
          </div>
          <Field label="Gerekçe" error={error}>
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Invoice({ n, reload }: { n: Notice; reload: () => Promise<void> }) {
  const [number, setNumber] = useState(n.invoice_no ?? "");
  const [pdf, setPdf] = useState<File>();
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const sent = !!n.invoice_sent_at;

  async function send() {
    if (!pdf) return;
    const path = `${n.tenant_id}/invoice/${crypto.randomUUID()}.pdf`;
    const parsed = transferInvoiceSchema.safeParse({ number, path });
    if (!parsed.success) return setError(parsed.error.issues[0]!.message);
    setBusy(true);
    setError(undefined);
    const upload = await supabase.storage
      .from("billing-files")
      .upload(path, pdf, { contentType: "application/pdf" });
    if (upload.error) {
      setBusy(false);
      return setError("Dosya yüklenemedi. PDF olduğundan ve 10 MB'ı geçmediğinden emin olun.");
    }
    const res = await post<{ mailed?: boolean }>(`/v1/hq/transfers/${n.id}/invoice`, parsed.data);
    setBusy(false);
    if (res.status !== 200) return setError(errorText(res.data.error));
    if (res.data.mailed) toast.success("Fatura gönderildi");
    else toast.error("Fatura kaydedildi ama e-posta gönderilemedi. Tekrar deneyin.");
    setReplace(false);
    setPdf(undefined);
    await reload();
  }

  return (
    <div className="flex flex-col gap-3 rounded-card border-2 border-primary/50 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <IconTile icon={FileText} tone={sent ? "success" : "warning"} size="md" />
        <p className="min-w-0 flex-1 font-heading font-semibold">
          {sent
            ? `Fatura gönderildi: ${n.invoice_no}`
            : n.invoice_no
              ? `Fatura ${n.invoice_no} gönderilemedi`
              : "Fatura bekliyor"}
        </p>
        {n.invoice_path && (
          <Button size="sm" variant="secondary" onClick={() => void openFile(n.invoice_path!)}>
            <Eye />
            PDF
          </Button>
        )}
        {sent && !replace && (
          <Button size="sm" variant="secondary" onClick={() => setReplace(true)}>
            Değiştir
          </Button>
        )}
      </div>
      {(!sent || replace) && (
        <>
          <Field label="Fatura numarası" error={error}>
            {(p) => <Input {...p} value={number} onChange={(e) => setNumber(e.target.value)} />}
          </Field>
          <FileDrop
            files={pdf ? [{ key: "i", name: pdf.name, size: pdf.size, state: "ready" }] : []}
            onAdd={(f) => setPdf(f[0])}
            onRemove={() => setPdf(undefined)}
            accept="application/pdf"
            hint="Fatura PDF'i · en fazla 10 MB"
          />
          <Button
            className="self-start"
            disabled={busy || !number.trim() || !pdf}
            onClick={() => void send()}
          >
            <Send />
            Faturayı gönder
          </Button>
        </>
      )}
    </div>
  );
}

interface Account {
  id: string;
  iban: string;
  bank_name: string;
  branch: string | null;
  holder: string;
  active: boolean;
}

const short = (name: string) => Object.values(BANKS).find((b) => b.name === name)?.short;
const bankOptions = Object.values(BANKS).map((b) => ({ value: b.name, label: b.name }));

interface Change {
  id: string;
  account_id: string | null;
  iban: string;
  bank_name: string;
  holder: string;
  requested_by: string | null;
  can_approve: boolean;
}

function Accounts() {
  const { permissions, revision } = useHq();
  const manage = permissions.has("hq.bank.manage");
  const [accounts, setAccounts] = useState<Account[]>();
  const [failed, setFailed] = useState(false);
  const [edit, setEdit] = useState<BankAccountInput>();
  const [changes, setChanges] = useState<Change[]>([]);
  const [busy, setBusy] = useState<string>();
  const approves = permissions.has("hq.bank.approve");

  const load = useCallback(async () => {
    const [list, waiting] = await Promise.all([
      supabase.rpc("hq_bank_accounts"),
      manage || approves ? supabase.rpc("hq_bank_changes") : null,
    ]);
    setFailed(Boolean(list.error || waiting?.error));
    if (!list.error) setAccounts(list.data as Account[]);
    if (waiting && !waiting.error) setChanges(waiting.data as Change[]);
  }, [manage, approves]);
  useEffect(() => void load(), [load, revision]);

  const input = (a: Account): BankAccountInput => ({
    id: a.id,
    iban: a.iban,
    bankName: a.bank_name,
    branch: a.branch ?? "",
    holder: a.holder,
    active: a.active,
  });

  async function toggle(a: Account, active: boolean) {
    const res = await post("/v1/hq/bank-accounts", { ...input(a), active });
    if (res.status !== 200) toast.error(errorText(res.data.error));
    await load();
  }

  async function decide(c: Change, approve: boolean) {
    setBusy(c.id);
    let failure: string | null = null;
    if (approve) {
      const res = await post(`/v1/hq/bank-accounts/changes/${c.id}/approve`, {});
      if (res.status !== 200) failure = errorText(res.data.error);
    } else {
      const { error } = await supabase.rpc("hq_withdraw_bank_change", { p_id: c.id });
      if (error) failure = "İstek geri alınamadı. Sayfayı yenileyin.";
    }
    setBusy(undefined);
    if (failure) toast.error(failure);
    else toast.success(approve ? "IBAN onaylandı" : "İstek geri alındı");
    await load();
  }

  return (
    <section className="flex flex-col gap-4">
      {!!changes.length && (
        <>
          <Alert tone="info" title="IBAN ikinci onay bekliyor">
            Onaylanana kadar firmalar eski IBAN'ı görür. Yeni hesap ise hiç görünmez.
          </Alert>
          <Rows framed>
            {changes.map((c) => (
              <Row
                key={c.id}
                lead={<BankMark short={short(c.bank_name)} />}
                title={`${c.bank_name} · ${c.account_id ? "IBAN değişikliği" : "yeni hesap"}`}
                detail={`${formatIban(c.iban)} · ${c.holder} · isteyen: ${c.requested_by ?? "HQ"}`}
              >
                {c.can_approve && (
                  <Button size="sm" disabled={busy === c.id} onClick={() => void decide(c, true)}>
                    Onayla
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy === c.id}
                  onClick={() => void decide(c, false)}
                >
                  Geri al
                </Button>
                {!c.can_approve && <Badge>Başka bir yetkili onaylar</Badge>}
              </Row>
            ))}
          </Rows>
        </>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-sm text-foreground-muted">
          Açık hesaplar firmaların Abonelik sayfasında görünür. Açık hesap yoksa havale seçeneği
          gösterilmez.
        </p>
        {manage && (
          <Button
            onClick={() =>
              setEdit({ id: null, iban: "", bankName: "", branch: "", holder: "", active: true })
            }
          >
            <Plus />
            Hesap ekle
          </Button>
        )}
      </div>
      {failed && <Alert>Hesaplar yüklenemedi. Sayfayı yenileyin.</Alert>}
      {accounts && !accounts.length && (
        <EmptyState illustration="inbox" title="Henüz banka hesabı yok" />
      )}
      {!!accounts?.length && (
        <Rows framed>
          {accounts.map((a) => (
            <Row
              key={a.id}
              lead={<BankMark short={short(a.bank_name)} />}
              title={[a.bank_name, a.branch].filter(Boolean).join(" · ")}
              detail={`${formatIban(a.iban)} · ${a.holder}`}
            >
              {manage ? (
                <>
                  <label className="flex items-center gap-2 text-sm">
                    <Switch checked={a.active} onCheckedChange={(v) => void toggle(a, v)} />
                    {a.active ? "Açık" : "Kapalı"}
                  </label>
                  <Button size="sm" variant="secondary" onClick={() => setEdit(input(a))}>
                    <Pencil />
                    Düzenle
                  </Button>
                </>
              ) : (
                <Badge>{a.active ? "Açık" : "Kapalı"}</Badge>
              )}
            </Row>
          ))}
        </Rows>
      )}
      {edit && <AccountDialog start={edit} onClose={() => setEdit(undefined)} reload={load} />}
    </section>
  );
}

function AccountDialog({
  start,
  onClose,
  reload,
}: {
  start: BankAccountInput;
  onClose: () => void;
  reload: () => Promise<void>;
}) {
  const [a, setA] = useState(start);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string>();
  const [busy, setBusy] = useState(false);
  const patch = (p: Partial<BankAccountInput>) => setA((x) => ({ ...x, ...p }));
  const known = ibanBank(a.iban);
  // A bank that is not on the list stays choosable under its own name.
  const options =
    !a.bankName || short(a.bankName)
      ? bankOptions
      : [...bankOptions, { value: a.bankName, label: a.bankName }];

  async function save() {
    const parsed = bankAccountSchema.safeParse(a);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    setBusy(true);
    const res = await post<{ pending?: boolean }>("/v1/hq/bank-accounts", parsed.data);
    setBusy(false);
    if (res.status !== 200) return setAlert(errorText(res.data.error));
    toast.success(res.data.pending ? "Kaydedildi. IBAN ikinci onay bekliyor." : "Hesap kaydedildi");
    onClose();
    await reload();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={CreditCard}
        title={a.id ? "Hesabı düzenle" : "Banka hesabı ekle"}
        description="Yeni ya da değişen IBAN, başka bir yetkili onaylayınca geçerli olur. Onay yetkisi olanlara e-posta gider."
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button disabled={busy} onClick={() => void save()}>
              Hesabı kaydet
            </Button>
          </>
        }
      >
        {alert && <Alert>{alert}</Alert>}
        <Field label="IBAN" hint="Yazdıkça banka IBAN'dan tanınır." error={errors.iban}>
          {(p) => (
            <IbanInput
              {...p}
              value={a.iban}
              onChange={(iban) => patch({ iban, bankName: ibanBank(iban)?.name ?? a.bankName })}
            />
          )}
        </Field>
        <div className="flex items-end gap-3">
          <BankMark short={known?.short ?? short(a.bankName)} />
          <Field label="Banka" className="flex-1" error={errors.bankName}>
            {(p) => (
              <SearchSelect
                {...p}
                options={options}
                value={a.bankName}
                onChange={(bankName) => patch({ bankName })}
                placeholder="Banka seçin"
                label="Banka"
                searchPlaceholder="Banka ara"
                empty="Banka bulunamadı"
              />
            )}
          </Field>
        </div>
        <Field label="Şube adı / kodu" error={errors.branch}>
          {(p) => (
            <Input {...p} value={a.branch} onChange={(e) => patch({ branch: e.target.value })} />
          )}
        </Field>
        <Field label="Hesap sahibi (resmi unvan)" error={errors.holder}>
          {(p) => (
            <Input {...p} value={a.holder} onChange={(e) => patch({ holder: e.target.value })} />
          )}
        </Field>
        <Field label="Para birimi" hint="Şimdilik yalnızca TRY vadesiz ticari hesap.">
          {(p) => <Input {...p} value="TRY" readOnly />}
        </Field>
      </DialogContent>
    </Dialog>
  );
}
