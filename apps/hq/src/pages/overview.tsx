import { Alert, Badge, Page, formatKurus } from "@motivera/ui";
import { type ReactNode, useEffect, useState } from "react";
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

const REASON: Record<Kind, (at: string | null) => string> = {
  past_due: () => "Ödemesi alınamadı",
  anonymization_ready: () => "Anonimleştirme onayı bekliyor",
  trial_ending: (at) =>
    at && new Date(at).getTime() < Date.now()
      ? "Deneme süresi doldu"
      : `Denemesi ${day(at) ?? "yakında"} bitiyor`,
  canceling: (at) => `Aboneliği ${day(at) ?? "dönem sonunda"} sona eriyor`,
  locked: () => "Hesap kilitli",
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
  const [data, setData] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let on = true;
    supabase.rpc("hq_overview").then(({ data: d, error }) => {
      if (!on) return;
      setFailed(Boolean(error));
      if (!error) setData(d as Overview);
    });
    return () => {
      on = false;
    };
  }, [hq.revision]);

  const first = hq.fullName.split(" ")[0];
  const { firms, income, attention, recent, system, support } = data ?? {};
  return (
    <Page
      title={first ? `Merhaba ${first}` : "Genel bakış"}
      description="İlgilenmeniz gerekenler ve Motivera'nın bugünkü durumu."
    >
      {failed && <Alert tone="danger">Genel bakış yüklenemedi. Sayfayı yenileyin.</Alert>}
      {data && (
        <div className="flex flex-col gap-6">
          {(firms || support) && (
            <dl className="flex flex-wrap gap-px overflow-hidden rounded-card border border-border bg-border">
              {income && (
                <Figure
                  label="Aylık gelir"
                  value={formatKurus(income.monthly)}
                  note={`${income.subscriptions} abonelik, ${income.seats} çalışan. Bugünkü paket fiyatlarıyla.`}
                />
              )}
              {firms && (
                <>
                  <Figure
                    label="Aktif firma"
                    value={firms.active}
                    note={firms.locked ? `${firms.locked} firma kilitli` : "Kilitli firma yok"}
                  />
                  <Figure
                    label="Denemedeki firma"
                    value={firms.trial}
                    note={`Son 30 günde ${firms.new} yeni kayıt`}
                  />
                </>
              )}
              {support && (
                <Figure
                  label="Yanıt bekleyen destek kaydı"
                  value={support.waiting}
                  note={
                    support.oldest
                      ? `En eskisi ${waited(support.oldest)} bekliyor`
                      : "Bekleyen firma yok"
                  }
                />
              )}
            </dl>
          )}

          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[3fr_2fr]">
            {attention && (
              <Block
                title="İlgilenilecek firmalar"
                more={{ to: "/firmalar", label: "Tüm firmalar" }}
              >
                {attention.length === 0 ? (
                  <Empty>Ödemesi geciken, denemesi biten veya kilitli firma yok.</Empty>
                ) : (
                  <ul className="divide-y divide-border">
                    {attention.map((a) => (
                      <li key={a.id + a.kind}>
                        <Row to={`/firmalar/${a.id}`} name={a.name}>
                          {REASON[a.kind](a.at)}
                        </Row>
                      </li>
                    ))}
                  </ul>
                )}
              </Block>
            )}
            <div className="flex flex-col gap-6">
              {support && (
                <Block title="Destek" more={{ to: "/destek", label: "Destek kayıtları" }}>
                  <Facts
                    rows={[
                      ["Açık kayıt", support.open],
                      ["Sizden yanıt bekleyen", support.mine],
                      ["Kimseye atanmamış", support.unassigned, support.unassigned > 0],
                    ]}
                  />
                </Block>
              )}
              {system && (
                <Block
                  title="Arka plan işleri"
                  {...(hq.permissions.has("hq.system.view") && {
                    more: { to: "/sistem", label: "Sistem izleme" },
                  })}
                >
                  <Facts
                    rows={[
                      ["Geciken bildirim", system.late_messages, system.late_messages > 0],
                      ["Geciken akış adımı", system.late_steps, system.late_steps > 0],
                      [
                        "Gönderilemeyen bildirim (7 gün)",
                        system.failed_messages,
                        system.failed_messages > 0,
                      ],
                      ["Hata veren akış (7 gün)", system.failed_flows, system.failed_flows > 0],
                    ]}
                  />
                </Block>
              )}
            </div>
          </div>

          {recent && (
            <Block title="Son katılan firmalar">
              {recent.length === 0 ? (
                <Empty>Henüz kayıtlı firma yok.</Empty>
              ) : (
                <ul className="divide-y divide-border">
                  {recent.map((r) => (
                    <li key={r.id}>
                      <Row to={`/firmalar/${r.id}`} name={r.name}>
                        <span className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
                          <span className="hidden sm:inline">{day(r.created_at)}</span>
                          <span>Kurulum {r.setup_done}/6</span>
                          <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                        </span>
                      </Row>
                    </li>
                  ))}
                </ul>
              )}
            </Block>
          )}
          {!firms && !support && (
            <Empty>Rolünüzde bu sayfada gösterilecek bir bilgi yok. Sol menüden devam edin.</Empty>
          )}
        </div>
      )}
    </Page>
  );
}

function Figure({ label, value, note }: { label: string; value: ReactNode; note: string }) {
  return (
    <div className="flex grow basis-[45%] flex-col gap-1 bg-background p-4 sm:p-5 lg:basis-0">
      <dt className="text-sm text-foreground-muted">{label}</dt>
      <dd className="font-heading text-2xl font-semibold tabular-nums">{value}</dd>
      <dd className="text-xs text-foreground-muted">{note}</dd>
    </div>
  );
}

export function Block({
  title,
  more,
  children,
}: {
  title: string;
  more?: { to: string; label: string };
  children: ReactNode;
}) {
  return (
    <section className="rounded-card border border-border bg-background p-4 sm:p-5">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="font-heading text-base font-semibold">{title}</h2>
        {more && (
          <Link to={more.to} className={`${linkClass} text-sm`}>
            {more.label}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

function Row({ to, name, children }: { to: string; name: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="-mx-2 flex min-h-11 items-center justify-between gap-4 rounded-md px-2 py-2 text-sm hover:bg-surface"
    >
      <span className="min-w-0 truncate font-medium">{name}</span>
      <span className="shrink-0 text-right text-foreground-muted">{children}</span>
    </Link>
  );
}

export function Facts({ rows }: { rows: [label: string, value: ReactNode, warn?: boolean][] }) {
  return (
    <dl className="divide-y divide-border text-sm">
      {rows.map(([label, value, warn]) => (
        <div key={label} className="flex items-center justify-between gap-4 py-2">
          <dt className="text-foreground-muted">{label}</dt>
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
