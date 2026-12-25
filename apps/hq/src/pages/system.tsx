import { EMAIL_TEMPLATES, fileSize } from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  Button,
  EmptyState,
  IconTile,
  OverviewSkeleton,
  Page,
  usePolled,
  Rows,
  toast,
} from "@motivera/ui";
import { Database, HardDrive, MailWarning, TimerReset } from "lucide-react";
import {
  CalendarClock,
  CircleCheck,
  CircleX,
  Clock,
  List,
  Paperclip,
  TriangleAlert,
  Zap,
} from "@motivera/ui/icons";
import type { AnimatedIcon } from "@motivera/ui";
import { type ReactNode, useCallback, useState } from "react";
import { Link } from "react-router";
import { useHq } from "../lib/hq";
import { bffPost, supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import { Facts } from "./overview";

interface Job {
  name: string;
  schedule: string;
  last: string | null;
  late: boolean;
}
interface CronJob extends Job {
  active: boolean;
  failed: boolean;
  failures: number;
}
interface Worker extends Job {
  result: {
    failed?: number;
    seats?: { failed: number };
    filesRemoved?: number | null;
    rateDays?: number | null;
    accounts?: { failed: number };
    lists?: { failed: number } | null;
  } | null;
}
interface Stuck {
  /** Missing on the page of the firm itself. */
  tenant_id?: string;
  tenant_name?: string;
  n: number;
  at: string;
}
export interface Message extends Stuck {
  channel: string;
  template: string;
  code?: string;
}
export interface Flow extends Stuck {
  flow: string;
}
interface RefList {
  source: string;
  checked: string | null;
  updated: string | null;
  items: number;
  error: string | null;
}
interface System {
  lists: RefList[] | null;
  jobs: CronJob[];
  workers: Worker[];
  failed_messages: Message[];
  late_messages: Message[];
  failed_flows: Flow[];
  late_steps: Flow[];
  database_bytes: number;
  storage_bytes: number;
}

/** A job missing here shows its database name. */
const JOBS: Record<string, string> = {
  outbox: "E-posta, SMS ve mobil bildirim gönderimi",
  lifecycle: "Deneme hatırlatmaları, koltuk sayısı, dosya ve hesap silme, döviz kurları, listeler",
  "tenant-lifecycle": "Deneme bitişi ve hesap kilidi",
  "flow-tick": "Akış adımları",
  "flow-approval-tick": "Onay süreleri ve hatırlatmaları",
  "flow-exception-tick": "Akış istisnaları",
  "flow-task-tick": "Akış görevlerinin süreleri",
  "flow-starts": "Akışları kendiliğinden başlatma",
  "flow-date-starts": "Tarihe bağlı akış taraması",
  "announcements-scheduled": "Zamanlanmış duyurular",
  "announcement-reminders": "Duyuru hatırlatmaları",
  "document-reminders": "Evrak hatırlatmaları",
  "checklist-reminders": "Görev hatırlatmaları",
  celebrations: "Doğum günü ve yıl dönümü kutlamaları",
  "scheduled-reports": "Zamanlanmış raporlar",
  "notifications-cleanup": "Eski bildirimlerin silinmesi",
  "push-outbox-cleanup": "Eski mobil bildirimlerin silinmesi",
  "expired-temp-codes": "Süresi dolan kodların silinmesi",
  "chat-cleanup": "Saklama süresi dolan sohbetlerin silinmesi",
  "support-auto-close": "Çözülen destek kayıtlarının kapanması",
  "hq-automations": "HQ otomasyon kuralları",
  "cron-history-cleanup": "Eski çalışma kayıtlarının silinmesi",
  "setup-reminders": "Kurulum hatırlatmaları",
};

const CHANNEL: Record<string, string> = {
  email: "E-posta",
  sms: "SMS",
  push: "Mobil bildirim",
  webhook: "Webhook",
  document: "Belge",
};

const CODE: Record<string, string> = {
  no_address: "alıcının e-posta adresi yok",
  no_number: "alıcının telefon numarası yok",
  mail_off: "e-posta servisi bağlı değil",
  sms_off: "SMS servisi bağlı değil",
  push_off: "bildirim servisi bağlı değil",
  unknown_template: "şablon bulunamadı",
  unknown_kind: "bildirim türü bulunamadı",
  no_sms_text: "SMS metni yok",
  no_endpoint: "webhook adresi silinmiş",
  blocked_address: "webhook adresi dışarıya açık değil",
  timeout: "karşı taraf 10 saniyede yanıt vermedi",
  unreachable: "karşı tarafa ulaşılamadı",
  document_failed: "belge üretilemedi",
};
const reason = (code: string) =>
  CODE[code] ??
  (code.startsWith("http_") ? `servis ${code.slice(5)} hatası verdi` : "bilinmeyen hata");

function every(schedule: string) {
  const [minute = "", hour = ""] = schedule.split(" ");
  if (minute === "*") return "Dakikada bir";
  if (minute.startsWith("*/")) return `${minute.slice(2)} dakikada bir`;
  return hour === "*" ? "Saatte bir" : "Günde bir";
}

const timeFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});
function ago(at: string) {
  const min = Math.floor((Date.now() - new Date(at).getTime()) / 60_000);
  if (min < 1) return "az önce";
  return min < 60 ? `${min} dakika önce` : timeFmt.format(new Date(at));
}

/** What went wrong inside the last run; the run itself finished. */
function workerProblem({ result: r }: Worker) {
  if (!r) return null;
  const parts = [
    r.failed ? `${r.failed} gönderim başarısız` : null,
    r.seats?.failed ? `${r.seats.failed} koltuk güncellemesi başarısız` : null,
    r.accounts?.failed ? `${r.accounts.failed} hesap silinemedi` : null,
    r.filesRemoved === null ? "dosyalar silinemedi" : null,
    r.rateDays === null ? "döviz kurları alınamadı" : null,
    r.lists?.failed || r.lists === null ? "bir liste güncellenemedi" : null,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}

const loadSystem = () => supabase.rpc("hq_system");

/** /sistem — do the scheduled jobs run, and which messages and flows got stuck (doc §18, §19). */
export function SystemPage() {
  const hq = useHq();
  const allowed = hq.permissions.has("hq.system.view");
  const [runs, setRuns] = useState(0);
  // A list refreshed by hand asks for the page again.
  const load = useCallback(() => loadSystem(), [runs]);
  const { data, failed } = usePolled<System>(allowed ? load : null);

  const jobs = data && [
    ...data.workers.map((w) => ({
      ...w,
      problem: workerProblem(w),
      bad: w.late,
      badText: "Gecikti",
    })),
    ...data.jobs.map((j) => ({
      ...j,
      problem: j.failures ? `son 24 saatte ${j.failures} hata` : null,
      bad: j.late || j.failed || !j.active,
      badText: !j.active ? "Kapalı" : j.failed ? "Hata verdi" : "Gecikti",
    })),
  ];
  // Trouble first; the rest keeps its order.
  jobs?.sort((a, b) => rank(a) - rank(b));
  const broken = jobs?.filter((j) => rank(j) < 2).length ?? 0;
  const stuck =
    data &&
    [data.failed_messages, data.late_messages, data.failed_flows, data.late_steps].some(
      (l) => l.length > 0,
    );

  return (
    <Page
      title="Sistem izleme"
      description="Zamanlanmış işler çalışıyor mu, hangi bildirim ve akış takıldı. Sayfa dakikada bir yenilenir."
    >
      {!allowed && (
        <p className="text-sm text-foreground-muted">Sistem izlemeyi görüntüleme yetkiniz yok.</p>
      )}
      {failed && (
        <Alert tone="danger">
          Sistem bilgisi alınamadı.
          {data ? " Aşağıdaki bilgi eski olabilir." : " Sayfayı yenileyin."}
        </Alert>
      )}
      {allowed && !data && !failed && <OverviewSkeleton />}
      {data && jobs && (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[3fr_2fr]">
          <Block
            title="Zamanlanmış işler"
            icon={CalendarClock}
            note={
              broken ? `${broken} iş ilgilenmenizi bekliyor.` : "Bütün işler zamanında çalışıyor."
            }
          >
            <Rows>
              {jobs.map((j) => (
                <li key={j.name} className="flex items-center gap-3 px-2.5 py-2.5 text-sm">
                  <JobIcon {...j} />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{JOBS[j.name] ?? j.name}</span>
                    <span className="block text-foreground-muted">
                      {every(j.schedule)},{" "}
                      {j.last ? `son çalışma ${ago(j.last)}` : "henüz çalışmadı"}
                    </span>
                    {j.problem && <span className="block text-warning">{upper(j.problem)}</span>}
                  </span>
                  <JobBadge bad={j.bad} badText={j.badText} problem={j.problem} last={j.last} />
                </li>
              ))}
            </Rows>
          </Block>
          <div className="flex flex-col gap-4">
            {!stuck && (
              <Block title="Takılan işler" icon={CircleCheck}>
                <EmptyState
                  illustration="clear"
                  title="Takılan iş yok"
                  description="Bütün bildirimler gönderildi, akışlar ilerliyor."
                />
              </Block>
            )}
            <StuckLists data={data} />
            {data.lists && <Lists lists={data.lists} onDone={() => setRuns((n) => n + 1)} />}
            <Block title="Depolama" icon={HardDrive}>
              <Facts
                rows={[
                  [Database, "Veritabanı", fileSize(data.database_bytes)],
                  [Paperclip, "Yüklenen dosyalar", fileSize(data.storage_bytes)],
                ]}
              />
            </Block>
          </div>
        </div>
      )}
    </Page>
  );
}

const LISTS: Record<string, string> = {
  address: "İl, ilçe ve mahalleler",
  university: "Üniversiteler",
};
const LIST_ERROR: Record<string, string> = {
  too_short: "gelen liste eksik görünüyor",
  incomplete: "gelen liste eksik görünüyor",
  not_saved: "liste geldi ama kaydedilemedi",
};
const countFmt = new Intl.NumberFormat("tr-TR");

/** Lists the personnel card picks from; read again every month, or here at once. */
function Lists({ lists, onDone }: { lists: RefList[]; onDone: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  async function refresh(source: string) {
    setBusy(source);
    const { data } = await supabase.auth.getSession();
    const { status } = await bffPost(
      `/v1/hq/lists/${source}/refresh`,
      {},
      data.session?.access_token,
    );
    setBusy(null);
    onDone();
    if (status === 200) return toast.success("Liste güncellendi");
    toast.error("Liste güncellenemedi", {
      description:
        status === 429
          ? "Bir saat içinde en çok 6 kez güncellenebilir."
          : "Eski liste kullanılmaya devam ediyor.",
    });
  }
  return (
    <Block
      title="Listeler"
      icon={List}
      note="Personel kartındaki seçimler. Her ay kendiliğinden güncellenir."
    >
      <Rows>
        {lists.map((l) => (
          <li key={l.source} className="flex items-center gap-3 px-2.5 py-2.5 text-sm">
            {l.error ? (
              <IconTile icon={TriangleAlert} tone="warning" />
            ) : l.updated ? (
              <IconTile icon={CircleCheck} tone="success" />
            ) : (
              <IconTile icon={Clock} />
            )}
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{LISTS[l.source] ?? l.source}</span>
              <span className="block text-foreground-muted">
                {l.updated
                  ? `${countFmt.format(l.items)} kayıt, son güncelleme ${ago(l.updated)}`
                  : "Henüz alınmadı"}
              </span>
              {l.error && (
                <span className="block text-warning">
                  Son deneme başarısız: {LIST_ERROR[l.error] ?? "kaynağa ulaşılamadı"}.
                  {l.updated && " Eski liste kullanılıyor."}
                </span>
              )}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={busy !== null}
              aria-label={`${LISTS[l.source] ?? l.source}: güncelle`}
              onClick={() => void refresh(l.source)}
            >
              {busy === l.source ? "Güncelleniyor…" : "Güncelle"}
            </Button>
          </li>
        ))}
      </Rows>
    </Block>
  );
}

const rank = (j: { bad: boolean; problem: string | null }) => (j.bad ? 0 : j.problem ? 1 : 2);
const upper = (s: string) => s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);

const message = (m: Message) => {
  const template = (EMAIL_TEMPLATES as Record<string, { name: string }>)[m.template]?.name;
  const channel = CHANNEL[m.channel] ?? m.channel;
  return template ? `${channel}, ${template}` : channel;
};

function JobIcon(p: { bad: boolean; problem: string | null; last: string | null }) {
  if (p.bad) return <IconTile icon={CircleX} tone="danger" />;
  if (p.problem) return <IconTile icon={TriangleAlert} tone="warning" />;
  return p.last ? <IconTile icon={CircleCheck} tone="success" /> : <IconTile icon={Clock} />;
}

function JobBadge(p: {
  bad: boolean;
  badText: string;
  problem: string | null;
  last: string | null;
}) {
  if (p.bad) return <Badge tone="danger">{p.badText}</Badge>;
  if (p.problem) return <Badge tone="warning">Dikkat</Badge>;
  return p.last ? <Badge tone="success">Çalışıyor</Badge> : <Badge>Bekliyor</Badge>;
}

/** What did not go out or move on; nothing at all when everything did. */
export function StuckLists({
  data,
}: {
  data: Pick<System, "failed_messages" | "late_messages" | "failed_flows" | "late_steps">;
}) {
  return (
    <>
      <StuckList
        title="Gönderilemeyen bildirimler"
        icon={MailWarning}
        note="Son 7 gün"
        rows={data.failed_messages}
      >
        {(m) => (
          <>
            {`${message(m)}: ${reason(m.code ?? "")}`}
            <Retry message={m} />
          </>
        )}
      </StuckList>
      <StuckList title="Geciken bildirimler" icon={TimerReset} rows={data.late_messages}>
        {message}
      </StuckList>
      <StuckList
        title="Hata veren akışlar"
        icon={TriangleAlert}
        note="Son 7 gün"
        rows={data.failed_flows}
      >
        {(f) => f.flow}
      </StuckList>
      <StuckList title="Geciken akış adımları" icon={Zap} rows={data.late_steps}>
        {(f) => f.flow}
      </StuckList>
    </>
  );
}

/** Sends the failed ones of this kind again; SMS is left out on purpose (cost, stale codes). */
function Retry({ message: m }: { message: Message }) {
  const allowed = useHq().permissions.has("hq.tenants.manage");
  const [sent, setSent] = useState(false);
  if (!allowed || (m.channel !== "email" && m.channel !== "push")) return null;
  return (
    <button
      type="button"
      className={`${linkClass} block`}
      disabled={sent}
      onClick={async () => {
        setSent(true);
        const { error } = await supabase.rpc("hq_retry_messages", {
          p_tenant_id: m.tenant_id,
          p_channel: m.channel,
          p_template: m.template,
        });
        if (error) {
          setSent(false);
          toast.error("Yeniden gönderilemedi");
        } else toast.success("Gönderim kuyruğuna alındı");
      }}
    >
      {sent ? "Kuyrukta" : "Yeniden gönder"}
    </button>
  );
}

function StuckList<T extends Stuck>({
  title,
  icon,
  note,
  rows,
  children,
}: {
  title: string;
  icon: AnimatedIcon;
  note?: string;
  rows: T[];
  children: (row: T) => ReactNode;
}) {
  const openFirm = useHq().permissions.has("hq.tenants.view");
  if (rows.length === 0) return null;
  return (
    <Block title={title} icon={icon} note={note}>
      <Rows>
        {rows.map((r, i) => (
          <li key={i} className="flex items-start justify-between gap-4 px-2.5 py-2.5 text-sm">
            <span className="min-w-0">
              {r.tenant_name &&
                (openFirm ? (
                  <Link to={`/firmalar/${r.tenant_id}`} className={linkClass}>
                    {r.tenant_name}
                  </Link>
                ) : (
                  <span className="font-medium">{r.tenant_name}</span>
                ))}
              <span className="block text-foreground-muted">{children(r)}</span>
              <span className="block text-xs text-foreground-muted">{ago(r.at)}</span>
            </span>
            <span className="font-medium tabular-nums">{r.n}</span>
          </li>
        ))}
      </Rows>
    </Block>
  );
}
