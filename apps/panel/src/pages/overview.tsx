import { Badge } from "@motivera/ui";
import { useEffect, useState } from "react";
import { Link } from "react-router";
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
  to: string;
  text: string;
  warn?: boolean;
}

const CELEBRATION: Record<string, string> = {
  birthday: "doğum günü",
  hire: "işe giriş günü",
  anniversary: "iş yıldönümü",
};

/** Özet: what waits for me, and what the firm looks like today. Rows appear only when there is something to say. */
export function Overview() {
  const panel = usePanel();
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    supabase.rpc("overview", { p_tenant_id: panel.tenantId }).then(({ data: d }) => {
      setData((d as Data | null) ?? null);
    });
  }, [panel.tenantId]);
  if (!data) return null;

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
  if (f.requests_waiting)
    firm.push({ to: "talepler", text: `${f.requests_waiting} talep onay bekliyor` });
  if (f.checklists_overdue)
    firm.push({
      to: "surecler",
      text: `${f.checklists_overdue} süreç görevi gecikmiş`,
      warn: true,
    });
  if (f.checklists_open)
    firm.push({ to: "surecler", text: `${f.checklists_open} açık işe giriş/çıkış listesi` });
  if (f.assets_with_leavers)
    firm.push({
      to: "zimmet",
      text: `Ayrılan kişilerde ${f.assets_with_leavers} zimmet duruyor`,
      warn: true,
    });
  if (f.assets_unconfirmed)
    firm.push({ to: "zimmet", text: `${f.assets_unconfirmed} zimmet teslim onayı bekliyor` });
  if (f.documents_expiring)
    firm.push({
      to: "evrak",
      text: `${f.documents_expiring} evrakın süresi 30 gün içinde doluyor`,
      warn: true,
    });
  if (f.documents_unconfirmed)
    firm.push({ to: "evrak", text: `${f.documents_unconfirmed} evrak onayı eksik` });
  if (f.probation_ending)
    firm.push({
      to: "personel",
      text: `${f.probation_ending} kişinin deneme süresi 30 gün içinde bitiyor`,
    });

  const today = [
    ...(f.on_leave?.length ? [`İzinde: ${f.on_leave.join(", ")}`] : []),
    ...(f.celebrations ?? []).map((c) => `${c.name}: ${CELEBRATION[c.kind] ?? c.kind}`),
  ];
  const nothing = mine.length === 0 && firm.length === 0;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Block title="Sizi bekleyenler" rows={mine} empty="Şu an sizi bekleyen bir iş yok." />
      {(firm.length > 0 || f.headcount !== undefined) && (
        <Block
          title="Firma durumu"
          rows={firm}
          empty={
            nothing ? "Dikkat gerektiren bir şey yok." : "Dikkat gerektiren başka bir şey yok."
          }
          note={
            f.headcount !== undefined
              ? `${f.headcount} aktif çalışan${f.joined ? ` · son 30 günde ${f.joined} yeni` : ""}`
              : undefined
          }
        />
      )}
      {today.length > 0 && (
        <section className="rounded-card border border-border bg-background p-4 lg:col-span-2">
          <h2 className="font-heading text-sm font-semibold">Bugün</h2>
          <ul className="mt-2 flex flex-col gap-1 text-sm text-foreground-muted">
            {today.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Block({
  title,
  rows,
  empty,
  note,
}: {
  title: string;
  rows: Row[];
  empty: string;
  note?: string | undefined;
}) {
  const panel = usePanel();
  return (
    <section className="rounded-card border border-border bg-background p-4">
      <h2 className="font-heading text-sm font-semibold">{title}</h2>
      {note && <p className="mt-1 text-xs text-foreground-muted">{note}</p>}
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-foreground-muted">{empty}</p>
      ) : (
        <ul className="mt-2 flex flex-col divide-y divide-border">
          {rows.map((r) => (
            <li key={r.text}>
              <Link
                to={`/${panel.slug}/${r.to}`}
                className="flex items-center justify-between gap-3 py-2 text-sm hover:underline"
              >
                {r.text}
                {r.warn && <Badge>Dikkat</Badge>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
