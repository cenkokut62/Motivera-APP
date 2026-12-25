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
import { useCallback } from "react";
import { Link } from "react-router";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

interface Data {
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
  birthday: { label: "Doğum günü", icon: Gift },
  hire: { label: "İşe giriş günü", icon: PartyPopper },
  anniversary: { label: "İş yıldönümü", icon: PartyPopper },
};

/** private.overview returns at most this many names. */
const LEAVE_LIMIT = 8;

/** Özet: what waits for me, and what the firm looks like today. Rows appear only when there is something to say. */
export function Overview() {
  const { tenantId, slug } = usePanel();
  const load = useCallback(() => supabase.rpc("overview", { p_tenant_id: tenantId }), [tenantId]);
  const { data, failed } = usePolled<Data>(load);
  if (!data)
    return failed ? (
      <Alert tone="danger">Genel bakış yüklenemedi. Sayfayı yenileyin.</Alert>
    ) : (
      <OverviewSkeleton />
    );

  const { me, firm: f } = data;
  const mine: Item[] = [];
  if (me?.approvals) mine.push({ to: "onaylar", text: `${me.approvals} onayınız bekliyor` });
  if (me?.flow_tasks) mine.push({ to: "onaylar", text: `${me.flow_tasks} iş yanıtınızı bekliyor` });
  if (me?.tasks)
    mine.push({
      to: "surecler",
      text: `${me.tasks} göreviniz var${me.tasks_overdue ? `, ${me.tasks_overdue} tanesi gecikmiş` : ""}`,
      warn: !!me.tasks_overdue,
    });
  if (me?.documents)
    mine.push({ to: "evrak", text: `${me.documents} evrakı onaylamanız gerekiyor` });
  if (me?.assets)
    mine.push({ to: "zimmet", text: `${me.assets} zimmeti teslim aldığınızı onaylayın` });

  const firm: Item[] = [];
  if (f.checklists_overdue)
    firm.push({
      to: "surecler",
      text: `${f.checklists_overdue} süreç görevi gecikmiş`,
      warn: true,
    });
  if (f.assets_with_leavers)
    firm.push({
      to: "zimmet",
      text: `Ayrılan kişilerde ${f.assets_with_leavers} zimmet duruyor`,
      warn: true,
    });
  if (f.documents_expiring)
    firm.push({
      to: "evrak",
      text: `${f.documents_expiring} evrakın süresi 30 gün içinde doluyor`,
      warn: true,
    });
  if (f.assets_unconfirmed)
    firm.push({ to: "zimmet", text: `${f.assets_unconfirmed} zimmet teslim onayı bekliyor` });
  if (f.documents_unconfirmed)
    firm.push({ to: "evrak", text: `${f.documents_unconfirmed} evrak onayı eksik` });
  if (f.probation_ending)
    firm.push({
      to: "personel",
      text: `${f.probation_ending} kişinin deneme süresi 30 gün içinde bitiyor`,
    });

  const figures: {
    to: keyof typeof MODULE_ICONS;
    label: string;
    value: number | undefined;
    note: string;
  }[] = [
    {
      to: "personel",
      label: "Aktif çalışan",
      value: f.headcount,
      note: f.joined ? `Son 30 günde ${f.joined} yeni` : "Son 30 günde yeni giriş yok",
    },
    {
      to: "talepler",
      label: "Onay bekleyen talep",
      value: f.requests_waiting,
      note: f.requests_waiting ? "Firma genelinde" : "Bekleyen talep yok",
    },
    {
      to: "surecler",
      label: "Açık işe giriş/çıkış listesi",
      value: f.checklists_open,
      note: f.checklists_overdue ? `${f.checklists_overdue} görev gecikmiş` : "Geciken görev yok",
    },
    {
      to: "zimmet",
      label: "Çalışanlardaki zimmet",
      value: f.assets_out,
      note: f.assets_unconfirmed
        ? `${f.assets_unconfirmed} teslim onayı bekliyor`
        : "Teslim onayları tamam",
    },
  ];
  const shown = figures.filter((x) => x.value !== undefined);
  const managesFirm = firm.length > 0 || shown.length > 0;
  const { on_leave: leave, celebrations = [] } = f;

  return (
    <div className="flex flex-col gap-4">
      {failed && (
        <Alert tone="danger">Genel bakış yenilenemedi. Aşağıdaki bilgi eski olabilir.</Alert>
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
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <div className="flex min-w-0 flex-col gap-4">
          {me && (
            <Block title="Sizi bekleyenler" icon={Hourglass}>
              {mine.length === 0 ? (
                <EmptyState
                  illustration="clear"
                  title="Hepsi tamam"
                  description="Şu an sizi bekleyen bir iş yok."
                />
              ) : (
                <Todo rows={mine} slug={slug} />
              )}
            </Block>
          )}
          {managesFirm && (
            <Block title="Firmada dikkat gerekenler" icon={TriangleAlert}>
              {firm.length === 0 ? (
                <p className="p-2.5 text-sm text-foreground-muted">
                  Dikkat gerektiren bir şey yok.
                </p>
              ) : (
                <Todo rows={firm} slug={slug} />
              )}
            </Block>
          )}
        </div>
        {leave && (
          <Block title="Bugün" icon={CalendarDays}>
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
                    detail="İzinde"
                  >
                    <Umbrella className="size-[1.125rem] text-foreground-muted" />
                  </Row>
                ))}
              </Rows>
            )}
            {leave.length === LEAVE_LIMIT && (
              <p className="px-2.5 py-1 text-xs text-foreground-muted">
                İlk {LEAVE_LIMIT} kişi gösteriliyor.
              </p>
            )}
            {leave.length === 0 && celebrations.length === 0 && (
              <p className="p-2.5 text-sm text-foreground-muted">
                Bugün izinde olan veya kutlaması olan kimse yok.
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
              Dikkat
            </Badge>
          )}
          <Button asChild size="sm" variant="secondary">
            <Link to={`/${slug}/${r.to}`} aria-label={`${r.text}: aç`}>
              Aç
            </Link>
          </Button>
        </Row>
      ))}
    </Rows>
  );
}
