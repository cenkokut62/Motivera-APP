import { EMAIL_TEMPLATES, fileSize } from "@motivera/shared";
import {
  Alert,
  Block,
  Button,
  ConfirmDialog,
  EmptyState,
  Figure,
  Figures,
  IconTile,
  OverviewSkeleton,
  Page,
  usePolled,
  Row,
  Rows,
  Switch,
  toast,
} from "@motivera/ui";
import { MailWarning, TimerReset } from "lucide-react";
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
  error?: Failure | null;
  failed_at?: string | null;
}
type Failure = "startup" | "timeout" | "lock" | "error";
type Action = "run" | "pause" | "resume" | "ack";
interface Done {
  job: string;
  action: Action;
  at: string;
  by_name: string | null;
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
  actions?: Done[];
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
const ADVICE: Record<string, string> = {
  no_address: "Firma, çalışanın kartına e-posta adresi eklemeli.",
  no_number: "Firma, çalışanın kartına cep telefonu eklemeli.",
  mail_off: "Sunucuda e-posta servisinin anahtarı eksik.",
  sms_off: "Sunucuda SMS servisinin bilgileri eksik.",
  push_off: "Sunucuda bildirim servisinin ayarı eksik.",
  no_endpoint: "Firma, webhook adresini yeniden tanımlamalı.",
  blocked_address: "Firma, dışarıya açık bir webhook adresi vermeli.",
  timeout: "Karşı taraf düzelince yeniden gönderin.",
  unreachable: "Karşı taraf düzelince yeniden gönderin.",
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

/** What each kind of failure means and what to do about it. */
const FAILURE: Record<Failure, { what: string; todo: string }> = {
  startup: {
    what: "Veritabanı o an işi başlatamadı (kısa süreli yoğunluk).",
    todo: "Sonraki çalışma başarılıysa bir şey yapmanız gerekmez.",
  },
  timeout: {
    what: "İş, süre sınırını aştı.",
    todo: "“Şimdi çalıştır” ile bir kez deneyin. Yine aşıyorsa teknik ekibe iletin.",
  },
  lock: {
    what: "İş, aynı kayıtla çalışan başka bir işlemi bekledi.",
    todo: "Sonraki çalışma başarılıysa bir şey yapmanız gerekmez.",
  },
  error: {
    what: "İş çalışırken hata verdi.",
    todo: "“Şimdi çalıştır” ile deneyin. Yine hata verirse teknik ekibe iş adını ve saatini iletin.",
  },
};

const ACTION: Record<Action, string> = {
  run: "Şimdi çalıştırdı",
  pause: "Durdurdu",
  resume: "Yeniden başlattı",
  ack: "Gördü olarak işaretledi",
};

const jobName = (name: string) => JOBS[name] ?? name;
const WORKERS = ["outbox", "lifecycle"];

/** /sistem — do the scheduled jobs run, what got stuck, and what to do about it (doc §18, §19). */
export function SystemPage() {
  const hq = useHq();
  const allowed = hq.permissions.has("hq.system.view");
  const manage = hq.permissions.has("hq.system.manage");
  const [runs, setRuns] = useState(0);
  // Anything done by hand asks for the page again.
  const load = useCallback(() => loadSystem(), [runs]);
  const { data, failed } = usePolled<System>(allowed ? load : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asked, setAsked] = useState<{ job: CronJob; action: "run" | "pause" } | null>(null);

  async function act(names: string[], action: Action) {
    setBusy(`${names[0]}:${action}`);
    let ok = true;
    for (const name of names) {
      const { error } = await supabase.rpc("hq_job_action", { p_job: name, p_action: action });
      ok = !error;
      if (ok && action === "run" && WORKERS.includes(name)) {
        const { data: auth } = await supabase.auth.getSession();
        const { status } = await bffPost(
          `/v1/hq/workers/${name}/run`,
          {},
          auth.session?.access_token,
        );
        ok = status === 200;
      }
      if (!ok) break;
    }
    setBusy(null);
    setAsked(null);
    setRuns((n) => n + 1);
    if (ok) toast.success(action === "ack" ? "Uyarı kapatıldı" : "Tamamlandı");
    else toast.error("İşlem tamamlanamadı", { description: "Biraz sonra tekrar deneyin." });
  }

  const jobs: CronJob[] = data
    ? [
        ...data.workers.map((w) => ({ ...w, active: true, failed: false, failures: 0 })),
        ...data.jobs,
      ]
    : [];
  const stopped = jobs.filter((j) => !j.active);
  const failing = data ? data.jobs.filter((j) => j.active && j.failures > 0) : [];
  // Failed once but ran fine since: listed together, one click closes them.
  const recovered = failing.filter(
    (j) => !j.failed && (j.error === "startup" || j.error === "lock"),
  );
  const broken = failing.filter((j) => !recovered.includes(j));
  const late = jobs.filter((j) => j.active && j.late);
  const workerTrouble = data?.workers.filter((w) => workerProblem(w)) ?? [];
  const messages = data
    ? [...data.failed_messages, ...data.late_messages].reduce((n, m) => n + m.n, 0)
    : 0;
  const flows = data ? [...data.failed_flows, ...data.late_steps].reduce((n, f) => n + f.n, 0) : 0;
  const todos =
    stopped.length +
    broken.length +
    late.length +
    workerTrouble.length +
    (messages ? 1 : 0) +
    (flows ? 1 : 0);
  const working = jobs.filter((j) => j.active && !j.late && !j.failed).length;

  const run = (job: CronJob) =>
    manage && (
      <Button
        variant="secondary"
        size="sm"
        disabled={busy !== null}
        aria-label={`${jobName(job.name)}: şimdi çalıştır`}
        onClick={() => setAsked({ job, action: "run" })}
      >
        {busy === `${job.name}:run` ? "Çalışıyor…" : "Şimdi çalıştır"}
      </Button>
    );
  const seen = (names: string[]) =>
    manage && (
      <Button size="sm" disabled={busy !== null} onClick={() => void act(names, "ack")}>
        Gördüm, kapat
      </Button>
    );

  return (
    <Page
      title="Sistem izleme"
      description="Arka planda çalışan işler, takılan bildirim ve akışlar. Sayfa dakikada bir yenilenir."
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
      {data && (
        <>
          <Figures>
            <Figure
              icon={todos ? TriangleAlert : CircleCheck}
              tone={todos ? "warning" : "success"}
              label="Sizi bekleyen"
              value={todos}
              note={todos ? "Aşağıda ne yapılacağı yazıyor" : "Her şey yolunda"}
            />
            <Figure
              icon={CalendarClock}
              label="Çalışan iş"
              value={`${working}/${jobs.length}`}
              note="Durmayan, gecikmeyen, hata vermeyen"
            />
            <Figure
              icon={Zap}
              tone={messages + flows ? "warning" : "success"}
              label="Takılan"
              value={messages + flows}
              note={`${messages} bildirim, ${flows} akış`}
            />
            <Figure
              icon={Paperclip}
              label="Depolama"
              value={fileSize(data.database_bytes + data.storage_bytes)}
              note={`Veritabanı ${fileSize(data.database_bytes)}, dosya ${fileSize(data.storage_bytes)}`}
            />
          </Figures>

          <Block
            title="Yapılacaklar"
            icon={todos ? TriangleAlert : CircleCheck}
            note={todos ? "Her satırda ne olduğu ve ne yapılacağı yazar." : undefined}
          >
            {!todos && !recovered.length ? (
              <EmptyState
                illustration="clear"
                title="Yapılacak bir şey yok"
                description="Bütün işler zamanında çalışıyor, takılan bildirim ve akış yok."
              />
            ) : (
              <Rows>
                {stopped.map((j) => (
                  <Todo
                    key={`s-${j.name}`}
                    tone="danger"
                    title={`Durdurulmuş: ${jobName(j.name)}`}
                    text="Bu iş elle durduruldu; açılana kadar hiç çalışmaz."
                  >
                    {manage && (
                      <Button
                        size="sm"
                        disabled={busy !== null}
                        onClick={() => void act([j.name], "resume")}
                      >
                        Yeniden başlat
                      </Button>
                    )}
                  </Todo>
                ))}
                {broken.map((j) => (
                  <Todo
                    key={`f-${j.name}`}
                    tone="danger"
                    title={`${jobName(j.name)}: son 24 saatte ${j.failures} hata`}
                    text={`${FAILURE[j.error ?? "error"].what} ${j.failed_at ? `Son hata ${ago(j.failed_at)}.` : ""} ${FAILURE[j.error ?? "error"].todo}`}
                  >
                    {run(j)}
                    {seen([j.name])}
                  </Todo>
                ))}
                {late.map((j) => (
                  <Todo
                    key={`l-${j.name}`}
                    tone="danger"
                    title={`Gecikti: ${jobName(j.name)}`}
                    text={
                      WORKERS.includes(j.name)
                        ? "Sunucudaki zamanlayıcı bu işi vaktinde çağırmadı. “Şimdi çalıştır” ile çalıştırın; tekrar gecikirse Hostinger zamanlanmış görevlerini kontrol edin."
                        : "İş vaktinde çalışmadı. “Şimdi çalıştır” ile çalıştırın; tekrar gecikirse teknik ekibe iletin."
                    }
                  >
                    {run(j)}
                  </Todo>
                ))}
                {workerTrouble.map((w) => (
                  <Todo
                    key={`w-${w.name}`}
                    tone="warning"
                    title={jobName(w.name)}
                    text={`Son çalışmada ${workerProblem(w)}. Geçiciyse sonraki çalışmada düzelir; “Şimdi çalıştır” ile hemen deneyebilirsiniz.`}
                  >
                    {run({ ...w, active: true, failed: false, failures: 0 })}
                  </Todo>
                ))}
                {recovered.length > 0 && (
                  <Todo
                    tone="info"
                    title={`${recovered.length} iş bir kez aksadı, düzeldi`}
                    text={`${FAILURE[recovered[0]!.error ?? "startup"].what} Sonraki çalışmalar başarılı, bir şey yapmanız gerekmiyor: ${recovered.map((j) => jobName(j.name)).join(", ")}.`}
                  >
                    {seen(recovered.map((j) => j.name))}
                  </Todo>
                )}
                {messages > 0 && (
                  <Todo
                    tone="warning"
                    title={`${messages} bildirim gitmedi ya da gecikti`}
                    text="Aşağıdaki listede nedeni ve firması yazar. E-posta ve mobil bildirim “Yeniden gönder” ile tekrar denenir."
                  />
                )}
                {flows > 0 && (
                  <Todo
                    tone="warning"
                    title={`${flows} akış hata verdi ya da bekliyor`}
                    text="Aşağıdaki listeden firmayı açın. Geciken adımlar için “Akış adımları” işini şimdi çalıştırabilirsiniz."
                  >
                    {data.late_steps.length > 0 &&
                      jobs.filter((j) => j.name === "flow-tick").map((j) => run(j))}
                  </Todo>
                )}
              </Rows>
            )}
          </Block>

          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[3fr_2fr]">
            <Block
              title="Zamanlanmış işler"
              icon={CalendarClock}
              note="Anahtarı kapatılan iş, yeniden açılana kadar çalışmaz."
            >
              <Rows>
                {jobs.map((j) => (
                  <Row
                    key={j.name}
                    lead={<JobIcon job={j} />}
                    title={jobName(j.name)}
                    detail={`${every(j.schedule)}, ${j.last ? `son çalışma ${ago(j.last)}` : "henüz çalışmadı"}`}
                  >
                    {run(j)}
                    {manage && !WORKERS.includes(j.name) && (
                      <Switch
                        checked={j.active}
                        disabled={busy !== null}
                        aria-label={`${jobName(j.name)}: açık`}
                        onCheckedChange={(on) =>
                          on ? void act([j.name], "resume") : setAsked({ job: j, action: "pause" })
                        }
                      />
                    )}
                  </Row>
                ))}
              </Rows>
            </Block>
            <div className="flex flex-col gap-4">
              <StuckLists data={data} />
              {data.lists && <Lists lists={data.lists} onDone={() => setRuns((n) => n + 1)} />}
              {data.actions && data.actions.length > 0 && (
                <Block title="Son müdahaleler" icon={Clock}>
                  <Rows>
                    {data.actions.map((a, i) => (
                      <Row
                        key={i}
                        title={jobName(a.job)}
                        detail={`${a.by_name ?? "Silinmiş kullanıcı"}, ${ACTION[a.action].toLocaleLowerCase("tr-TR")}, ${ago(a.at)}`}
                      />
                    ))}
                  </Rows>
                </Block>
              )}
            </div>
          </div>
        </>
      )}
      <ConfirmDialog
        open={asked !== null}
        onOpenChange={(o) => !o && setAsked(null)}
        title={
          asked?.action === "pause"
            ? `“${jobName(asked.job.name)}” durdurulsun mu?`
            : `“${asked ? jobName(asked.job.name) : ""}” şimdi çalıştırılsın mı?`
        }
        points={
          asked?.action === "pause"
            ? [
                "Bu iş bütün firmalar için durur.",
                "Siz yeniden açana kadar kendiliğinden başlamaz.",
              ]
            : [
                "İş, sırası beklenmeden bir kez çalışır.",
                "Gönderilecek bildirim ya da e-posta varsa hemen gider.",
              ]
        }
        confirmLabel={asked?.action === "pause" ? "Durdur" : "Çalıştır"}
        busy={busy !== null}
        onConfirm={() => asked && void act([asked.job.name], asked.action)}
      />
    </Page>
  );
}

function Todo({
  tone,
  title,
  text,
  children,
}: {
  tone: "danger" | "warning" | "info";
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 px-2.5 py-3 text-sm sm:flex-row sm:items-center">
      <IconTile
        icon={tone === "danger" ? CircleX : tone === "warning" ? TriangleAlert : CircleCheck}
        tone={tone === "info" ? "accent" : tone}
      />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        <span className="block text-foreground-muted">{text}</span>
      </span>
      {children && <span className="flex flex-wrap gap-2">{children}</span>}
    </li>
  );
}

function JobIcon({ job: j }: { job: CronJob }) {
  if (!j.active || j.late || j.failed) return <IconTile icon={CircleX} tone="danger" />;
  if (j.failures) return <IconTile icon={TriangleAlert} tone="warning" />;
  return j.last ? <IconTile icon={CircleCheck} tone="success" /> : <IconTile icon={Clock} />;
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

const message = (m: Message) => {
  const template = (EMAIL_TEMPLATES as Record<string, { name: string }>)[m.template]?.name;
  const channel = CHANNEL[m.channel] ?? m.channel;
  return template ? `${channel}, ${template}` : channel;
};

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
            {ADVICE[m.code ?? ""] && <span className="block">{ADVICE[m.code ?? ""]}</span>}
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
