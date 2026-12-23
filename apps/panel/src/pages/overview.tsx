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
} from "@motivera/ui";
import {
  Building2,
  Cake,
  CalendarDays,
  ChevronRight,
  Inbox,
  type LucideIcon,
  PartyPopper,
  TreePalm,
} from "lucide-react";
import { useCallback } from "react";
import { Link } from "react-router";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

interface Data {
  me?: {
    approvals: number;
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

interface Row {
  to: keyof typeof MODULE_ICONS;
  text: string;
  warn?: boolean;
}

const CELEBRATION: Record<string, { label: string; icon: LucideIcon }> = {
  birthday: { label: "Doğum günü", icon: Cake },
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
  const mine: Row[] = [];
  if (me?.approvals) mine.push({ to: "onaylar", text: `${me.approvals} onayınız bekliyor` });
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

  const firm: Row[] = [];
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
    <div className="flex flex-col gap-6">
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
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="flex min-w-0 flex-col gap-6">
          {me && (
            <Block title="Sizi bekleyenler" icon={Inbox}>
              {mine.length === 0 ? (
                <EmptyState
                  illustration="clear"
                  title="Hepsi tamam"
                  description="Şu an sizi bekleyen bir iş yok."
                />
              ) : (
                <Rows rows={mine} slug={slug} />
              )}
            </Block>
          )}
          {managesFirm && (
            <Block title="Firmada dikkat gerekenler" icon={Building2}>
              {firm.length === 0 ? (
                <p className="py-2 text-sm text-foreground-muted">Dikkat gerektiren bir şey yok.</p>
              ) : (
                <Rows rows={firm} slug={slug} />
              )}
            </Block>
          )}
        </div>
        {leave && (
          <Block title="Bugün" icon={CalendarDays}>
            {celebrations.length > 0 && (
              <ul className="mb-3 flex flex-col gap-1">
                {celebrations.map((c) => {
                  const kind = CELEBRATION[c.kind];
                  return (
                    <li key={c.name + c.kind} className="flex min-h-11 items-center gap-3 text-sm">
                      <IconTile icon={kind?.icon ?? PartyPopper} tone="accent" />
                      <span className="min-w-0">
                        <span className="block font-medium">{c.name}</span>
                        <span className="block text-foreground-muted">{kind?.label ?? c.kind}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            {leave.length > 0 && (
              <ul className="flex flex-col gap-1">
                {leave.map((name) => (
                  <li key={name} className="flex min-h-11 items-center gap-3 text-sm">
                    <Avatar name={name} id={name} />
                    <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
                    <span className="flex items-center gap-1.5 text-foreground-muted">
                      <TreePalm aria-hidden className="size-4" strokeWidth={1.5} />
                      İzinde
                    </span>
                  </li>
                ))}
                {leave.length === LEAVE_LIMIT && (
                  <li className="pt-1 text-xs text-foreground-muted">
                    İlk {LEAVE_LIMIT} kişi gösteriliyor.
                  </li>
                )}
              </ul>
            )}
            {leave.length === 0 && celebrations.length === 0 && (
              <p className="py-2 text-sm text-foreground-muted">
                Bugün izinde olan veya kutlaması olan kimse yok.
              </p>
            )}
          </Block>
        )}
      </div>
    </div>
  );
}

function Rows({ rows, slug }: { rows: Row[]; slug: string }) {
  return (
    <ul className="divide-y divide-border">
      {rows.map((r) => (
        <li key={r.text}>
          <Link
            to={`/${slug}/${r.to}`}
            className="group -mx-2 flex min-h-13 items-center gap-3 rounded-control px-2 py-2 text-sm hover:bg-surface"
          >
            <IconTile icon={MODULE_ICONS[r.to]} tone={r.warn ? "warning" : "neutral"} />
            <span className="min-w-0 flex-1 font-medium">{r.text}</span>
            {r.warn && <Badge tone="warning">Dikkat</Badge>}
            <ChevronRight
              aria-hidden
              strokeWidth={1.5}
              className="size-4 shrink-0 text-foreground-muted transition-transform duration-(--duration-micro) group-hover:translate-x-0.5"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
