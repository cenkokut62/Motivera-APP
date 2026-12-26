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
  Button,
  Row,
  Rows,
} from "@motivera/ui";
import { CalendarX, MailWarning, MessageCircleReply, TimerReset, UserRoundX } from "lucide-react";
import {
  Activity,
  BellRing,
  CreditCard,
  EyeOff,
  Headphones,
  Hourglass,
  House,
  Lock,
  TriangleAlert,
  Wallet,
  Zap,
} from "@motivera/ui/icons";
import type { AnimatedIcon } from "@motivera/ui";
import { type ReactNode, Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import type { HqCharts } from "./overview-charts";
import { MyTasks } from "./tenant-care";
import { STATUS, type Tenant } from "./tenants";

// The chart library loads only when there is something to draw.
const OverviewCharts = lazy(() => import("./overview-charts"));

type Kind =
  | "past_due"
  | "transfer_due"
  | "transfer_ending"
  | "anonymization_ready"
  | "trial_ending"
  | "canceling"
  | "locked";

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
    /** Fewer when the package lacks a module of a step. */
    setup_total: number;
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
  { icon: AnimatedIcon; tone: IconTone; text: (at: string | null) => string }
> = {
  past_due: { icon: CreditCard, tone: "danger", text: () => "Ödemesi alınamadı" },
  transfer_due: {
    icon: CreditCard,
    tone: "danger",
    text: (at) => `Havalesi bekleniyor, ${day(at) ?? "yakında"} kilitlenir`,
  },
  transfer_ending: {
    icon: CreditCard,
    tone: "warning",
    text: (at) => `Havale dönemi ${day(at) ?? "yakında"} bitiyor`,
  },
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
  // History moves slowly: once per visit. Without an answer no charts show.
  const [charts, setCharts] = useState<HqCharts>();
  useEffect(() => {
    let on = true;
    void supabase.rpc("hq_overview_charts").then(({ data: d }) => {
      if (on) setCharts((d as HqCharts | null) ?? undefined);
    });
    return () => {
      on = false;
    };
  }, [hq.revision]);

  const first = hq.fullName.split(" ")[0];
  const { firms, income, attention, recent, system, support } = data ?? {};
  const firmLists = Boolean(attention || recent);
  return (
    <Page
      title={first ? `Merhaba ${first}` : "Genel bakış"}
      description="İlgilenmeniz gerekenler ve Motivera'nın bugünkü durumu. Sayfa dakikada bir yenilenir."
    >
      {failed && (
        <Alert tone="danger">
          Genel bakış yüklenemedi.
          {data ? " Aşağıdaki bilgi eski olabilir." : " Sayfayı yenileyin."}
        </Alert>
      )}
      {!data && !failed && <OverviewSkeleton />}
      {data && (
        <div className="flex flex-col gap-4">
          {(firms || support) && (
            <Figures>
              {income && (
                <Figure
                  icon={Wallet}
                  label="Aylık gelir"
                  value={formatKurus(income.monthly)}
                  note={`${income.subscriptions} abonelik, ${income.seats} çalışan. Bugünkü paket fiyatlarıyla, kuponlar düşülmeden.`}
                />
              )}
              {firms && (
                <Figure
                  icon={House}
                  label="Aktif firma"
                  value={firms.active}
                  note={firms.locked ? `${firms.locked} firma kilitli` : "Kilitli firma yok"}
                />
              )}
              {firms && (
                <Figure
                  icon={Hourglass}
                  label="Denemedeki firma"
                  value={firms.trial}
                  note={`Son 30 günde ${firms.new} yeni kayıt`}
                />
              )}
              {support && (
                <Figure
                  icon={Headphones}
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

          {charts && (
            <Suspense fallback={<div className="h-72 rounded-shell bg-surface-muted" />}>
              <OverviewCharts charts={charts} status={firms} />
            </Suspense>
          )}

          <div
            className={cn(
              "grid grid-cols-1 items-start gap-4",
              firmLists && (support || system) && "xl:grid-cols-[3fr_2fr]",
            )}
          >
            {firmLists && (
              <div className="flex min-w-0 flex-col gap-4">
                <MyTasks />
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
                      <Rows>
                        {attention.map((a) => {
                          const { icon, tone, text } = REASON[a.kind];
                          return (
                            <Row
                              key={a.id + a.kind}
                              lead={<IconTile icon={icon} tone={tone} size="md" />}
                              title={a.name}
                              detail={text(a.at)}
                            >
                              <Open to={`/firmalar/${a.id}`} name={a.name} />
                            </Row>
                          );
                        })}
                      </Rows>
                    )}
                  </Block>
                )}
                {recent && (
                  <Block title="Son katılan firmalar" icon={House}>
                    {recent.length === 0 ? (
                      <Empty>Henüz kayıtlı firma yok.</Empty>
                    ) : (
                      <Rows>
                        {recent.map((r) => (
                          <Row
                            key={r.id}
                            lead={<Avatar name={r.name} id={r.id} size={40} />}
                            title={r.name}
                            detail={`Katılım ${day(r.created_at)}, kurulum ${r.setup_done}/${r.setup_total}`}
                          >
                            <SetupProgress done={r.setup_done} total={r.setup_total} />
                            <Badge tone={STATUS[r.status].tone} dot>
                              {STATUS[r.status].label}
                            </Badge>
                            <Open to={`/firmalar/${r.id}`} name={r.name} />
                          </Row>
                        ))}
                      </Rows>
                    )}
                  </Block>
                )}
              </div>
            )}
            <div className="flex flex-col gap-4 empty:hidden">
              {support && (
                <Block
                  title="Destek"
                  icon={Headphones}
                  action={<More to="/destek">Destek kayıtları</More>}
                >
                  <Facts
                    rows={[
                      [Headphones, "Açık kayıt", support.open],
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
                      [Zap, "Geciken akış adımı", system.late_steps, system.late_steps > 0],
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
    <Button asChild size="sm" variant="secondary">
      <Link to={to}>{children}</Link>
    </Button>
  );
}

function Open({ to, name }: { to: string; name: string }) {
  return (
    <Button asChild size="sm" variant="secondary">
      <Link to={to} aria-label={`${name}: aç`}>
        Aç
      </Link>
    </Button>
  );
}

/** The row's text says the same number. */
function SetupProgress({ done, total }: { done: number; total: number }) {
  return (
    <span aria-hidden className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-border sm:block">
      <span
        className="block h-full rounded-full bg-primary"
        style={{ width: `${(done / total) * 100}%` }}
      />
    </span>
  );
}

/** Label and value lines; `warn` marks a value that needs somebody. */
export function Facts({
  rows,
}: {
  rows: [icon: AnimatedIcon, label: string, value: ReactNode, warn?: boolean][];
}) {
  return (
    <Rows>
      {rows.map(([icon, label, value, warn]) => (
        <Row
          key={label}
          lead={<IconTile icon={icon} tone={warn ? "warning" : "neutral"} />}
          title={label}
        >
          {warn && (
            <Badge tone="warning" dot>
              Dikkat
            </Badge>
          )}
          <span className="text-sm font-medium tabular-nums">{value}</span>
        </Row>
      ))}
    </Rows>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="p-2.5 text-sm text-foreground-muted">{children}</p>;
}
