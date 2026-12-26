import { t } from "@motivera/ui/i18n";
import {
  Alert,
  Avatar,
  Badge,
  Block,
  EmptyState,
  Figure,
  Figures,
  IconTile,
  OverviewSkeleton,
  figureLinkClass,
  usePolled,
  cn,
  Button,
  Row,
  Rows,
} from "@motivera/ui";
import {
  CalendarDays,
  Gift,
  Hourglass,
  PartyPopper,
  Umbrella,
  TriangleAlert,
} from "@motivera/ui/icons";
import type { AnimatedIcon } from "@motivera/ui";
import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import type { Charts } from "./overview-charts";

// The chart library loads only when there is something to draw.
const OverviewCharts = lazy(() => import("./overview-charts"));

export interface Data {
  me?: {
    approvals: number;
    flow_tasks?: number;
    tasks: number;
    tasks_overdue: number;
    documents: number;
    assets: number;
  };
  firm: {
    on_leave?: string[];
    celebrations?: { name: string; kind: string }[];
    headcount?: number;
    joined?: number;
    probation_ending?: number;
    requests_waiting?: number;
    documents_expiring?: number;
    documents_unconfirmed?: number;
    checklists_open?: number;
    checklists_overdue?: number;
    assets_out?: number;
    assets_unconfirmed?: number;
    assets_with_leavers?: number;
  };
}

interface Item {
  to: keyof typeof MODULE_ICONS;
  text: string;
  warn?: boolean;
}

const CELEBRATION: Record<string, { label: string; icon: AnimatedIcon }> = {
  birthday: { label: t("Doğum günü"), icon: Gift },
  hire: { label: t("İşe giriş günü"), icon: PartyPopper },
  anniversary: { label: t("İş yıldönümü"), icon: PartyPopper },
};

/** private.overview returns at most this many names. */
const LEAVE_LIMIT = 8;

/** Özet: what waits for me, and what the firm looks like today. Rows appear only when there is something to say. */
export function Overview({
  initial,
}: {
  /** Dev preview only: sample numbers instead of a load. */
  initial?: { data: Data; charts: Charts };
}) {
  const { tenantId, slug } = usePanel();
  const load = useCallback(() => supabase.rpc("overview", { p_tenant_id: tenantId }), [tenantId]);
  const polled = usePolled<Data>(initial ? null : load);
  const data = initial?.data ?? polled.data;
  const { failed } = polled;
  // History moves slowly: once per visit, not with the minute refresh. Without an answer no charts show.
  const [charts, setCharts] = useState(initial?.charts);
  useEffect(() => {
    if (initial) return;
    let on = true;
    void supabase.rpc("overview_charts", { p_tenant_id: tenantId }).then(({ data: d }) => {
      if (on && d) setCharts(d as Charts);
    });
    return () => {
      on = false;
    };
  }, [initial, tenantId]);
  if (!data)
    return failed ? (
      <Alert tone="danger">{t("Genel bakış yüklenemedi. Sayfayı yenileyin.")}</Alert>
    ) : (
      <OverviewSkeleton />
    );

  const { me, firm: f } = data;
  const mine: Item[] = [];
  if (me?.approvals)
    mine.push({ to: "onaylar", text: t("{count} onayınız bekliyor", { count: me.approvals }) });
  if (me?.flow_tasks)
    mine.push({
      to: "onaylar",
      text: t("{count} iş yanıtınızı bekliyor", { count: me.flow_tasks }),
    });
  if (me?.tasks)
    mine.push({
      to: "surecler",
      text: t("{count} göreviniz var{x}", {
        count: me.tasks,
        x: me.tasks_overdue ? t(", {count} tanesi gecikmiş", { count: me.tasks_overdue }) : "",
      }),
      warn: !!me.tasks_overdue,
    });
  if (me?.documents)
    mine.push({
      to: "evrak",
      text: t("{count} evrakı onaylamanız gerekiyor", { count: me.documents }),
    });
  if (me?.assets)
    mine.push({
      to: "zimmet",
      text: t("{count} zimmeti teslim aldığınızı onaylayın", { count: me.assets }),
    });

  const firm: Item[] = [];
  if (f.checklists_overdue)
    firm.push({
      to: "surecler",
      text: t("{count} süreç görevi gecikmiş", { count: f.checklists_overdue }),
      warn: true,
    });
  if (f.assets_with_leavers)
    firm.push({
      to: "zimmet",
      text: t("Ayrılan kişilerde {count} zimmet duruyor", {
        count: f.assets_with_leavers,
      }),
      warn: true,
    });
  if (f.documents_expiring)
    firm.push({
      to: "evrak",
      text: t("{count} evrakın süresi 30 gün içinde doluyor", { count: f.documents_expiring }),
      warn: true,
    });
  if (f.assets_unconfirmed)
    firm.push({
      to: "zimmet",
      text: t("{count} zimmet teslim onayı bekliyor", { count: f.assets_unconfirmed }),
    });
  if (f.documents_unconfirmed)
    firm.push({
      to: "evrak",
      text: t("{count} evrak onayı eksik", { count: f.documents_unconfirmed }),
    });
  if (f.probation_ending)
    firm.push({
      to: "personel",
      text: t("{count} kişinin deneme süresi 30 gün içinde bitiyor", { count: f.probation_ending }),
    });

  const figures: {
    to: keyof typeof MODULE_ICONS;
    label: string;
    value: number | undefined;
    note: string;
  }[] = [
    {
      to: "personel",
      label: t("Aktif çalışan"),
      value: f.headcount,
      note: f.joined
        ? t("Son 30 günde {count} yeni", { count: f.joined })
        : t("Son 30 günde yeni giriş yok"),
    },
    {
      to: "talepler",
      label: t("Onay bekleyen talep"),
      value: f.requests_waiting,
      note: f.requests_waiting ? t("Firma genelinde") : t("Bekleyen talep yok"),
    },
    {
      to: "surecler",
      label: t("Açık işe giriş/çıkış listesi"),
      value: f.checklists_open,
      note: f.checklists_overdue
        ? t("{count} görev gecikmiş", { count: f.checklists_overdue })
        : t("Geciken görev yok"),
    },
    {
      to: "zimmet",
      label: t("Çalışanlardaki zimmet"),
      value: f.assets_out,
      note: f.assets_unconfirmed
        ? t("{count} teslim onayı bekliyor", { count: f.assets_unconfirmed })
        : t("Teslim onayları tamam"),
    },
  ];
  const shown = figures.filter((x) => x.value !== undefined);
  const managesFirm = firm.length > 0 || shown.length > 0;
  const { on_leave: leave, celebrations = [] } = f;

  return (
    <div className="flex flex-col gap-4">
      {failed && (
        <Alert tone="danger">{t("Genel bakış yenilenemedi. Aşağıdaki bilgi eski olabilir.")}</Alert>
      )}
      {shown.length > 0 && (
        <Figures>
          {shown.map((x) => (
            <Figure
              key={x.to}
              icon={MODULE_ICONS[x.to]}
              label={
                <Link to={`/${slug}/${x.to}`} className={figureLinkClass}>
                  {x.label}
                </Link>
              }
              value={x.value ?? 0}
              note={x.note}
            />
          ))}
        </Figures>
      )}
      {charts && (
        <Suspense fallback={<div className="h-72 rounded-shell bg-surface-muted" />}>
          <OverviewCharts charts={charts} slug={slug} />
        </Suspense>
      )}
      <div className={cn("grid grid-cols-1 items-start gap-4", leave && "lg:grid-cols-[3fr_2fr]")}>
        <div className="flex min-w-0 flex-col gap-4">
          {me && (
            <Block title={t("Sizi bekleyenler")} icon={Hourglass}>
              {mine.length === 0 ? (
                <EmptyState
                  illustration="clear"
                  title={t("Hepsi tamam")}
                  description={t("Şu an sizi bekleyen bir iş yok.")}
                />
              ) : (
                <Todo rows={mine} slug={slug} />
              )}
            </Block>
          )}
          {managesFirm && (
            <Block title={t("Firmada dikkat gerekenler")} icon={TriangleAlert}>
              {firm.length === 0 ? (
                <p className="p-2.5 text-sm text-foreground-muted">
                  {t("Dikkat gerektiren bir şey yok.")}
                </p>
              ) : (
                <Todo rows={firm} slug={slug} />
              )}
            </Block>
          )}
        </div>
        {leave && (
          <Block title={t("Bugün")} icon={CalendarDays}>
            {leave.length + celebrations.length > 0 && (
              <Rows>
                {celebrations.map((c) => {
                  const kind = CELEBRATION[c.kind];
                  return (
                    <Row
                      key={c.name + c.kind}
                      lead={<IconTile icon={kind?.icon ?? PartyPopper} size="md" />}
                      title={c.name}
                      detail={kind?.label ?? c.kind}
                    />
                  );
                })}
                {leave.map((name) => (
                  <Row
                    key={name}
                    lead={<Avatar name={name} id={name} size={40} />}
                    title={name}
                    detail={t("İzinde")}
                  >
                    <Umbrella className="size-[1.125rem] text-foreground-muted" />
                  </Row>
                ))}
              </Rows>
            )}
            {leave.length === LEAVE_LIMIT && (
              <p className="px-2.5 py-1 text-xs text-foreground-muted">
                {t("İlk {count} kişi gösteriliyor.", { count: LEAVE_LIMIT })}
              </p>
            )}
            {leave.length === 0 && celebrations.length === 0 && (
              <p className="p-2.5 text-sm text-foreground-muted">
                {t("Bugün izinde olan veya kutlaması olan kimse yok.")}
              </p>
            )}
          </Block>
        )}
      </div>
    </div>
  );
}

function Todo({ rows, slug }: { rows: Item[]; slug: string }) {
  return (
    <Rows>
      {rows.map((r) => (
        <Row
          key={r.text}
          lead={
            <IconTile icon={MODULE_ICONS[r.to]} tone={r.warn ? "warning" : "neutral"} size="md" />
          }
          title={r.text}
        >
          {r.warn && (
            <Badge tone="warning" dot>
              {t("Dikkat")}
            </Badge>
          )}
          <Button asChild size="sm" variant="secondary">
            <Link to={`/${slug}/${r.to}`} aria-label={t("{text}: aç", { text: r.text })}>
              {t("Aç")}
            </Link>
          </Button>
        </Row>
      ))}
    </Rows>
  );
}
