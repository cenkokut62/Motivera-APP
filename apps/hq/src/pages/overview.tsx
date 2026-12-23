import {
  Alert,
  Avatar,
  Badge,
  Block,
  EmptyState,
  Figure,
  Figures,
  IconTile,
  type IconTone,
  OverviewSkeleton,
  Page,
  cn,
  formatKurus,
  usePolled,
} from "@motivera/ui";
import {
  Activity,
  BellRing,
  Building2,
  CalendarX,
  ChevronRight,
  CreditCard,
  EyeOff,
  Hourglass,
  LifeBuoy,
  Lock,
  type LucideIcon,
  MailWarning,
  MessageCircleReply,
  TimerReset,
  TriangleAlert,
  UserRoundX,
  Wallet,
  Workflow,
} from "lucide-react";
import { type ReactNode, useCallback } from "react";
import { Link } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import { STATUS, type Tenant } from "./tenants";

type Kind = "past_due" | "anonymization_ready" | "trial_ending" | "canceling" | "locked";

/** private.hq_overview: a part is missing when the person may not open the page behind it. */
interface Overview {
  firms?: { trial: number; active: number; locked: number; new: number };
  income?: { monthly: number; subscriptions: number; seats: number };
  attention?: { id: string; name: string; kind: Kind; at: string | null }[];
  recent?: {
    id: string;
    name: string;
    status: Tenant["status"];
    created_at: string;
    setup_done: number;
  }[];
  system?: {
    failed_messages: number;
    late_messages: number;
    late_steps: number;
    failed_flows: number;
  };
  support?: {
    open: number;
    waiting: number;
    mine: number;
    unassigned: number;
    oldest: string | null;
  };
}

const HOUR = 3_600_000;
const dayFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long" });
const day = (at: string | null) => (at ? dayFmt.format(new Date(at)) : null);

const REASON: Record<
  Kind,
  { icon: LucideIcon; tone: IconTone; text: (at: string | null) => string }
> = {
  past_due: { icon: CreditCard, tone: "danger", text: () => "Ödemesi alınamadı" },
  anonymization_ready: {
    icon: EyeOff,
    tone: "warning",
    text: () => "Anonimleştirme onayı bekliyor",
  },
  trial_ending: {
    icon: Hourglass,
    tone: "warning",
    text: (at) =>
      at && new Date(at).getTime() < Date.now()
        ? "Deneme süresi doldu"
        : `Denemesi ${day(at) ?? "yakında"} bitiyor`,
  },
  canceling: {
    icon: CalendarX,
    tone: "warning",
    text: (at) => `Aboneliği ${day(at) ?? "dönem sonunda"} sona eriyor`,
  },
  locked: { icon: Lock, tone: "neutral", text: () => "Hesap kilitli" },
};

/** Steps of a firm's own setup list (setup_steps). */
const SETUP_STEPS = 6;

/** "3 saattir", "2 gündür": how long the firm that waits longest has waited. */
function waited(since: string) {
  const hours = Math.floor((Date.now() - new Date(since).getTime()) / HOUR);
  if (hours < 1) return "1 saatten az süredir";
  return hours < 48 ? `${hours} saattir` : `${Math.floor(hours / 24)} gündür`;
}

/** / — what needs attention today, the firms, the income and whether the background work runs (doc §18). */
export function OverviewPage() {
  const hq = useHq();
  // A changed role reloads at once: the parts depend on it.
  const load = useCallback(() => {
    void hq.revision;
    return supabase.rpc("hq_overview");
  }, [hq.revision]);
  const { data, failed } = usePolled<Overview>(load);

  const first = hq.fullName.split(" ")[0];
  const { firms, income, attention, recent, system, support } = data ?? {};
  const firmLists = Boolean(attention || recent);
  return (
    <Page
      title={first ? `Merhaba ${first}` : "Genel bakış"}
      description="İlgilenmeniz gerekenler ve Motivera'nın bugünkü durumu. Sayfa dakikada bir yenilenir."
      illustration="firms"
    >
      {failed && (
        <Alert tone="danger">
          Genel bakış yüklenemedi.
          {data ? " Aşağıdaki bilgi eski olabilir." : " Sayfayı yenileyin."}
        </Alert>
      )}
      {!data && !failed && <OverviewSkeleton />}
      {data && (
        <div className="flex flex-col gap-6">
          {(firms || support) && (
            <Figures>
              {income && (
                <Figure
                  icon={Wallet}
                  label="Aylık gelir"
                  value={formatKurus(income.monthly)}
                  note={`${income.subscriptions} abonelik, ${income.seats} çalışan. Bugünkü paket fiyatlarıyla.`}
                />
              )}
              {firms && (
                <>
                  <Figure
                    icon={Building2}
                    label="Aktif firma"
                    value={firms.active}
                    note={firms.locked ? `${firms.locked} firma kilitli` : "Kilitli firma yok"}
                  />
                  <Figure
                    icon={Hourglass}
                    label="Denemedeki firma"
                    value={firms.trial}
                    note={`Son 30 günde ${firms.new} yeni kayıt`}
                  />
                </>
              )}
              {support && (
                <Figure
                  icon={LifeBuoy}
                  label="Yanıt bekleyen destek kaydı"
                  value={support.waiting}
                  note={
                    support.oldest
                      ? `En eskisi ${waited(support.oldest)} bekliyor`
                      : "Bekleyen firma yok"
                  }
                />
              )}
            </Figures>
          )}

          <div
            className={cn(
              "grid grid-cols-1 items-start gap-6",
              firmLists && (support || system) && "xl:grid-cols-[3fr_2fr]",
            )}
          >
            {firmLists && (
              <div className="flex min-w-0 flex-col gap-6">
                {attention && (
                  <Block
                    title="İlgilenilecek firmalar"
                    icon={BellRing}
                    action={<More to="/firmalar">Tüm firmalar</More>}
                  >
                    {attention.length === 0 ? (
                      <EmptyState
                        illustration="clear"
                        title="Her şey yolunda"
                        description="Ödemesi geciken, denemesi biten veya kilitli firma yok."
                      />
                    ) : (
                      <ul className="divide-y divide-border">
                        {attention.map((a) => {
                          const { icon, tone, text } = REASON[a.kind];
                          return (
                            <li key={a.id + a.kind}>
                              <Row
                                to={`/firmalar/${a.id}`}
                                lead={<IconTile icon={icon} tone={tone} />}
                                name={a.name}
                                detail={text(a.at)}
                              />
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </Block>
                )}
                {recent && (
                  <Block title="Son katılan firmalar" icon={Building2}>
                    {recent.length === 0 ? (
                      <Empty>Henüz kayıtlı firma yok.</Empty>
                    ) : (
                      <ul className="divide-y divide-border">
                        {recent.map((r) => (
                          <li key={r.id}>
                            <Row
                              to={`/firmalar/${r.id}`}
                              lead={<Avatar name={r.name} id={r.id} />}
                              name={r.name}
                              detail={`Katılım ${day(r.created_at)}, kurulum ${r.setup_done}/${SETUP_STEPS}`}
                            >
                              <span className="flex items-center justify-end gap-4">
                                <SetupProgress done={r.setup_done} />
                                <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                              </span>
                            </Row>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Block>
                )}
              </div>
            )}
            <div className="flex flex-col gap-6 empty:hidden">
              {support && (
                <Block
                  title="Destek"
                  icon={LifeBuoy}
                  action={<More to="/destek">Destek kayıtları</More>}
                >
                  <Facts
                    rows={[
                      [LifeBuoy, "Açık kayıt", support.open],
                      [MessageCircleReply, "Sizden yanıt bekleyen", support.mine],
                      [UserRoundX, "Kimseye atanmamış", support.unassigned, support.unassigned > 0],
                    ]}
                  />
                </Block>
              )}
              {system && (
                <Block
                  title="Arka plan işleri"
                  icon={Activity}
                  action={
                    hq.permissions.has("hq.system.view") && <More to="/sistem">Sistem izleme</More>
                  }
                >
                  <Facts
                    rows={[
                      [
                        TimerReset,
                        "Geciken bildirim",
                        system.late_messages,
                        system.late_messages > 0,
                      ],
                      [Workflow, "Geciken akış adımı", system.late_steps, system.late_steps > 0],
                      [
                        MailWarning,
                        "Gönderilemeyen bildirim (7 gün)",
                        system.failed_messages,
                        system.failed_messages > 0,
                      ],
                      [
                        TriangleAlert,
                        "Hata veren akış (7 gün)",
                        system.failed_flows,
                        system.failed_flows > 0,
                      ],
                    ]}
                  />
                </Block>
              )}
            </div>
          </div>

          {!firms && !support && (
            <Empty>Rolünüzde bu sayfada gösterilecek bir bilgi yok. Sol menüden devam edin.</Empty>
          )}
        </div>
      )}
    </Page>
  );
}

function More({ to, children }: { to: string; children: string }) {
  return (
    <Link to={to} className={linkClass}>
      {children}
    </Link>
  );
}

function Row({
  to,
  lead,
  name,
  detail,
  children,
}: {
  to: string;
  lead: ReactNode;
  name: string;
  detail: string;
  children?: ReactNode;
}) {
  return (
    <Link
      to={to}
      className="-mx-2 flex min-h-13 items-center gap-3 rounded-control px-2 py-2 text-sm hover:bg-surface"
    >
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{name}</span>
        <span className="block text-foreground-muted">{detail}</span>
      </span>
      {children && <span className="shrink-0 text-foreground-muted">{children}</span>}
      <ChevronRight
        aria-hidden
        strokeWidth={1.5}
        className="size-4 shrink-0 text-foreground-muted"
      />
    </Link>
  );
}

/** The row's text says the same number. */
function SetupProgress({ done }: { done: number }) {
  return (
    <span aria-hidden className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-border sm:block">
      <span
        className="block h-full rounded-full bg-primary"
        style={{ width: `${(done / SETUP_STEPS) * 100}%` }}
      />
    </span>
  );
}

/** Label and value lines; `warn` marks a value that needs somebody. */
export function Facts({
  rows,
}: {
  rows: [icon: LucideIcon, label: string, value: ReactNode, warn?: boolean][];
}) {
  return (
    <dl className="divide-y divide-border text-sm">
      {rows.map(([icon, label, value, warn]) => (
        <div key={label} className="flex min-h-12 items-center justify-between gap-4 py-2">
          <dt className="flex min-w-0 items-center gap-3 text-foreground-muted">
            <IconTile icon={icon} tone={warn ? "warning" : "neutral"} />
            {label}
          </dt>
          <dd className="flex items-center gap-2 font-medium tabular-nums">
            {warn && <Badge tone="warning">Dikkat</Badge>}
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-2 text-sm text-foreground-muted">{children}</p>;
}
