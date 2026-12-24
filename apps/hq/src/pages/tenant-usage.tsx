import {
  FEATURES,
  type FeatureKey,
  HEALTH_LEVEL,
  HEALTH_REASONS,
  PACKAGE_MODULES,
  fileSize,
} from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  EmptyState,
  Fact,
  Facts,
  IconTile,
  OverviewSkeleton,
  Row,
  Rows,
  blockBodyClass,
  cn,
} from "@motivera/ui";
import {
  Activity,
  ChartColumn,
  CircleCheck,
  CircleX,
  Layers,
  LayoutDashboard,
  Smartphone,
  TriangleAlert,
  Users,
} from "@motivera/ui/icons";
import { Gauge } from "lucide-react";
import { useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { type Flow, type Message, StuckLists } from "./system";
import type { Tenant } from "./tenants";

interface Module {
  key: string;
  open: boolean;
  used: boolean;
  /** null: only whether it is used may be known. */
  n: number | null;
  recent: number | null;
}
interface Usage {
  people: {
    employees: number;
    accounts: number;
    seen: number;
    panel: number;
    panel_seen: number;
    app: number;
  };
  days: { day: string; n: number }[];
  modules: Module[];
  quota: {
    storage_bytes: number;
    storage_gb: number | null;
    flows: number;
    flow_limit: number | null;
    sms: number;
    sms_limit: number | null;
  };
  failed_messages: Message[];
  late_messages: Message[];
  failed_flows: Flow[];
  late_steps: Flow[];
}

const count = new Intl.NumberFormat("tr-TR");
const dayFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long" });
const dayName = (day: string) => dayFmt.format(new Date(`${day}T12:00:00`));

/** Why the firm is well or not; the thresholds live in private.tenant_health. */
export function HealthBlock({ tenant }: { tenant: Tenant }) {
  const level = tenant.health && HEALTH_LEVEL[tenant.health];
  if (!level) return null;
  return (
    <Block
      title="Sağlık durumu"
      icon={Activity}
      action={
        <Badge tone={level.tone} dot>
          {level.label}
        </Badge>
      }
    >
      <Rows>
        {tenant.healthReasons.length === 0 ? (
          <Row
            lead={<IconTile icon={CircleCheck} tone="success" />}
            title="Dikkat isteyen bir şey yok"
            detail="Ödeme, kullanım, akış ve bildirimlerde sorun yok."
          />
        ) : (
          tenant.healthReasons.map((key) => {
            const r = HEALTH_REASONS[key];
            return (
              <Row
                key={key}
                lead={
                  <IconTile
                    icon={r?.level === "risk" ? CircleX : TriangleAlert}
                    tone={r?.level === "risk" ? "danger" : "warning"}
                  />
                }
                title={r?.label ?? key}
                detail={r?.detail}
              />
            );
          })
        )}
      </Rows>
    </Block>
  );
}

/** ?bolum=kullanim — who uses what, how much of the package is left, what got stuck. */
export function TenantUsage({ tenantId }: { tenantId: string }) {
  const { revision } = useHq();
  const [usage, setUsage] = useState<Usage | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("hq_tenant_usage", { p_tenant_id: tenantId }).then(({ data, error }) => {
      if (cancelled) return;
      setFailed(Boolean(error));
      if (!error) setUsage(data as Usage | null);
    });
    return () => {
      cancelled = true;
    };
  }, [tenantId, revision]);

  if (!usage)
    return failed || usage === null ? (
      <Alert title="Kullanım bilgisi yüklenemedi">
        Bağlantınızı kontrol edip sayfayı yenileyin.
      </Alert>
    ) : (
      <OverviewSkeleton />
    );
  const { people: p } = usage;
  const share = (n: number, of: number) => (of ? Math.min(1, n / of) : 0);
  return (
    <div className="flex flex-col gap-4">
      <Facts label="Kişiler">
        <Fact
          icon={Users}
          label="Aktif çalışan"
          value={count.format(p.employees)}
          note={`${count.format(p.accounts)} kişinin hesabı var`}
        />
        <Fact
          icon={Activity}
          label="Son 30 günde giren"
          value={`${count.format(p.seen)} kişi`}
          note={`Hesabı olan ${count.format(p.accounts)} kişiden`}
          part={share(p.seen, p.accounts)}
        />
        <Fact
          icon={LayoutDashboard}
          label="Giren panel yetkilisi"
          value={`${count.format(p.panel_seen)} kişi`}
          note={`${count.format(p.panel)} yetkiliden, son 30 gün`}
          part={share(p.panel_seen, p.panel)}
        />
        <Fact
          icon={Smartphone}
          label="Mobil bildirim alan"
          value={`${count.format(p.app)} kişi`}
          note="Telefonunda uygulama ve bildirim açık"
          part={share(p.app, p.accounts)}
        />
      </Facts>
      <DailyChart days={usage.days} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Modules modules={usage.modules} />
        <div className="flex min-w-0 flex-col gap-4">
          <Quota quota={usage.quota} />
          <StuckLists data={usage} />
        </div>
      </div>
    </div>
  );
}

/** One bar a day; the line above names the day under the pointer. */
function DailyChart({ days }: { days: Usage["days"] }) {
  const [at, setAt] = useState<number | null>(null);
  const max = Math.max(...days.map((d) => d.n), 1);
  const total = days.reduce((sum, d) => sum + d.n, 0);
  const active = days.filter((d) => d.n > 0).length;
  const shown = at === null ? undefined : days[at];
  return (
    <Block
      title="Günlük işlem"
      note="Firmanın yetkililerinin yaptığı değişiklikler ve başlatılan talepler, son 30 gün."
      icon={ChartColumn}
      bodyClassName={blockBodyClass}
    >
      {total === 0 ? (
        <EmptyState
          illustration="search"
          title="Son 30 günde işlem yok"
          description="Firma bu sürede kayıt değiştirmedi ve talep başlatmadı."
        />
      ) : (
        <>
          <p className="text-sm tabular-nums">
            {shown ? (
              <>
                <span className="font-medium">{dayName(shown.day)}</span>: {count.format(shown.n)}{" "}
                işlem
              </>
            ) : (
              <>
                <span className="font-medium">{count.format(total)} işlem</span>, {active} günde
              </>
            )}
          </p>
          <div aria-hidden onPointerLeave={() => setAt(null)}>
            <div className="flex h-36 items-end border-b border-border">
              {days.map((d, i) => (
                <div
                  key={d.day}
                  onPointerEnter={() => setAt(i)}
                  onPointerDown={() => setAt(i)}
                  className="flex h-full min-w-0 flex-1 items-end px-px"
                >
                  <span
                    className={cn(
                      "mx-auto block w-full max-w-6 rounded-t-[4px] transition-colors duration-(--duration-micro)",
                      at === null || at === i ? "bg-foreground/80" : "bg-foreground/30",
                    )}
                    style={{ height: d.n ? `max(3px, ${(d.n / max) * 100}%)` : 0 }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2 flex justify-between text-[0.75rem] text-foreground-muted">
              <span>{dayName(days[0]!.day)}</span>
              <span>En çok {count.format(max)}</span>
              <span>Bugün</span>
            </div>
          </div>
          <table className="sr-only">
            <caption>Günlük işlem sayısı</caption>
            <thead>
              <tr>
                <th scope="col">Gün</th>
                <th scope="col">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {days
                .filter((d) => d.n > 0)
                .map((d) => (
                  <tr key={d.day}>
                    <th scope="row">{dayName(d.day)}</th>
                    <td>{d.n}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </>
      )}
    </Block>
  );
}

function moduleNote(m: Module) {
  if (!m.used) return "Hiç kullanılmadı";
  if (m.n === null) return "Kayıt var, sayısı gösterilmez";
  return `${count.format(m.n)} kayıt, son 30 günde ${count.format(m.recent ?? 0)}`;
}

function Modules({ modules }: { modules: Module[] }) {
  const byKey = new Map(modules.map((m) => [m.key, m]));
  const open = modules.filter((m) => m.open);
  return (
    <Block
      title="Modüller"
      note={`Pakette açık ${open.length} özellikten ${open.filter((m) => m.used).length} tanesi kullanılıyor.`}
      icon={Layers}
    >
      <Rows>
        {PACKAGE_MODULES.flatMap((g) => g.features).flatMap((key: FeatureKey) => {
          const m = byKey.get(key);
          if (!m) return [];
          return [
            <Row key={key} title={FEATURES[key].label} detail={moduleNote(m)}>
              {!m.open ? (
                <Badge>Pakette yok</Badge>
              ) : m.used ? (
                <Badge tone="success">Kullanılıyor</Badge>
              ) : (
                <Badge tone="warning">Kullanılmıyor</Badge>
              )}
            </Row>,
          ];
        })}
      </Rows>
    </Block>
  );
}

function Quota({ quota: q }: { quota: Usage["quota"] }) {
  const GB = 1024 ** 3;
  const rows = [
    {
      label: "Depolama",
      used: fileSize(q.storage_bytes),
      limit: q.storage_gb === null ? null : `${count.format(q.storage_gb)} GB`,
      part: q.storage_gb === null ? null : q.storage_bytes / (q.storage_gb * GB),
    },
    {
      label: "Yayındaki akış",
      used: count.format(q.flows),
      limit: q.flow_limit === null ? null : count.format(q.flow_limit),
      part: q.flow_limit === null ? null : q.flows / q.flow_limit,
    },
    {
      label: "Bu ay gönderilen SMS",
      used: count.format(q.sms),
      limit: q.sms_limit === null ? null : count.format(q.sms_limit),
      part: q.sms_limit === null ? null : q.sms / q.sms_limit,
      note: "Giriş ve şifre kodları sayılmaz.",
    },
  ];
  return (
    <Block
      title="Paket sınırları"
      note="Sınır aşılınca sistem firmayı durdurmaz."
      icon={Gauge}
      bodyClassName={blockBodyClass}
    >
      <dl className="flex flex-col gap-4">
        {rows.map((r) => {
          // A limit of 0 with nothing used is not "full".
          const part = r.part === null || Number.isNaN(r.part) ? null : r.part;
          const state = part === null || part < 0.8 ? null : part < 1 ? "near" : "over";
          return (
            <div key={r.label} className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <dt className="text-sm font-medium">{r.label}</dt>
                <dd className="flex items-center gap-2 text-sm tabular-nums">
                  {state && (
                    <Badge tone={state === "over" ? "danger" : "warning"}>
                      {state === "over" ? "Sınır doldu" : "Sınıra yakın"}
                    </Badge>
                  )}
                  {r.used} / {r.limit ?? "sınırsız"}
                </dd>
              </div>
              {part !== null && (
                <span
                  aria-hidden
                  className="block h-1.5 overflow-hidden rounded-full bg-surface-muted"
                >
                  <span
                    className={cn(
                      "block h-full rounded-full",
                      state === "over" ? "bg-danger" : state ? "bg-warning" : "bg-foreground",
                    )}
                    style={{ width: `${Math.min(1, part) * 100}%` }}
                  />
                </span>
              )}
              {r.note && <dd className="text-[0.8125rem] text-foreground-muted">{r.note}</dd>}
            </div>
          );
        })}
      </dl>
    </Block>
  );
}
