import {
  cardCollected,
  type HqPayments as Data,
  istanbulDay,
  type LedgerCardOrder as CardOrder,
  type LedgerFirm as Firm,
  type LedgerKind,
  ledgerEntries,
} from "@motivera/shared";
import {
  Alert,
  Avatar,
  Badge,
  Block,
  Button,
  EmptyState,
  Figure,
  Figures,
  Row,
  Rows,
  formatKurus,
} from "@motivera/ui";
import { Clock, CreditCard, FileText, Send, TriangleAlert } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useHq } from "../lib/hq";
import { bffPost, supabase } from "../lib/supabase";
import { MailDialog } from "./tenant-bulk";

export type Kind = LedgerKind | "uninvoiced";

const day = (d: string) =>
  new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
/** Overview and ledger read the same thing: our database, and Polar for card payments. */
export function useLedger() {
  const { revision } = useHq();
  const [data, setData] = useState<Data>();
  const [cards, setCards] = useState<CardOrder[]>();
  const [failed, setFailed] = useState(false);
  const [cardsFailed, setCardsFailed] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("hq_payments");
    setFailed(Boolean(error));
    if (!error) setData(data as Data);
    const { data: auth } = await supabase.auth.getSession();
    const res = await bffPost<{ orders?: CardOrder[] }>(
      "/v1/hq/payments/card",
      undefined,
      auth.session?.access_token,
      "GET",
    );
    setCardsFailed(!res.data.orders);
    setCards(res.data.orders);
  }, []);
  useEffect(() => void load(), [load, revision]);

  return { data, cards, failed, cardsFailed, load };
}
type Ledger = ReturnType<typeof useLedger>;

const firmLead = (e: Firm) => <Avatar square name={e.tenant} id={e.tenant_id} size={36} />;
const Money = ({ kurus }: { kurus: number | null }) => (
  <span className="text-sm font-semibold whitespace-nowrap tabular-nums">
    {kurus === null ? "—" : formatKurus(kurus)}
  </span>
);

function State({ ledger }: { ledger: Ledger }) {
  if (ledger.failed) return <Alert>Ödemeler yüklenemedi. Sayfayı yenileyin.</Alert>;
  if (!ledger.data)
    return (
      <p role="status" className="text-sm text-foreground-muted">
        Yükleniyor…
      </p>
    );
  if (ledger.cardsFailed)
    return (
      <Alert tone="info">Kart ödemeleri Polar'dan okunamadı. Aşağıda yalnızca havale var.</Alert>
    );
  return null;
}

export function Overview({
  ledger,
  open,
}: {
  ledger: Ledger;
  open: (tab: "ledger" | "refunds", kind?: Kind | "notices") => void;
}) {
  const { data, cards } = ledger;
  if (!data) return <State ledger={ledger} />;
  const all = ledgerEntries(data, cards);
  const late = all.filter((e) => e.kind === "late");
  const sum = (list: { amount: number | null }[]) => list.reduce((t, e) => t + (e.amount ?? 0), 0);
  const upcoming = all.filter((e) => e.due && e.kind === "waiting");
  const month = istanbulDay(Date.now()).slice(0, 7);
  const byCard = cardCollected(cards ?? [], month);
  const total = byCard + data.month_transfer;
  const link = (label: string, tab: "ledger" | "refunds", kind?: Kind | "notices") => (
    <button
      type="button"
      className="rounded-control text-left after:absolute after:inset-0 focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => open(tab, kind)}
    >
      {label}
    </button>
  );
  const waiting = data.pending[0];

  return (
    <div className="flex flex-col gap-6">
      <State ledger={ledger} />
      <Figures>
        <Figure
          className="relative"
          icon={Clock}
          tone="warning"
          label={link("Onay bekleyen havale", "ledger", "notices")}
          value={data.pending.length}
          note={waiting ? `En eskisi: ${day(waiting.paid_on)} ödemesi` : "Bekleyen yok"}
        />
        <Figure
          className="relative"
          icon={TriangleAlert}
          tone="danger"
          label={link("Geciken ödeme", "ledger", "late")}
          value={late.length}
          note={late.length ? `Toplam ${formatKurus(sum(late))}` : "Geciken yok"}
        />
        {data.refunds && (
          <Figure
            className="relative"
            icon={Send}
            label={link("Bekleyen iade", "refunds")}
            value={data.refunds.count}
            note={data.refunds.count ? formatKurus(data.refunds.amount) : "Bekleyen yok"}
          />
        )}
        <Figure
          className="relative"
          icon={FileText}
          tone="warning"
          label={link("Faturası eksik", "ledger", "uninvoiced")}
          value={data.uninvoiced}
          note="Havale ile alınan"
        />
      </Figures>
      <div className="grid gap-6 xl:grid-cols-2">
        <Block title="Önümüzdeki 30 gün" note="Yenilenecek abonelikler" icon={Clock}>
          {upcoming.length ? (
            <Rows>
              {upcoming.map((e) => (
                <Row
                  key={e.key}
                  lead={firmLead(e)}
                  title={<Link to={`/firmalar/${e.tenant_id}`}>{e.tenant}</Link>}
                  detail={`${day(e.on)} · ${e.detail}`}
                >
                  <Money kurus={e.amount} />
                </Row>
              ))}
            </Rows>
          ) : (
            <p className="p-3 text-sm text-foreground-muted">Yaklaşan yenileme yok.</p>
          )}
        </Block>
        <Block
          title="Bu ay tahsil edilen"
          note={new Date().toLocaleDateString("tr-TR", { month: "long", year: "numeric" })}
          icon={CreditCard}
        >
          <dl className="flex flex-col gap-4 p-3">
            {(
              [
                ["Kart (Polar)", cards ? byCard : null],
                ["Havale / EFT / FAST (iadeler düşülmemiş)", data.month_transfer],
              ] as const
            ).map(([label, amount]) => (
              <div key={label} className="flex flex-col gap-1.5">
                <div className="flex justify-between gap-3 text-sm">
                  <dt>{label}</dt>
                  <dd>
                    <Money kurus={amount} />
                  </dd>
                </div>
                <div aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-muted">
                  <div
                    className="h-full bg-primary"
                    style={{ width: `${total && amount ? (amount / total) * 100 : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </dl>
        </Block>
      </div>
    </div>
  );
}

export function LedgerList({
  ledger,
  kind,
  open,
}: {
  ledger: Ledger;
  kind: Kind | undefined;
  /** Shows the reports with this one picked. */
  open: (filter: "open" | "approved", noticeId: string) => void;
}) {
  const { permissions } = useHq();
  const [remind, setRemind] = useState<Firm>();
  const { data, cards } = ledger;
  if (!data) return <State ledger={ledger} />;
  const list = ledgerEntries(data, cards).filter(
    (e) => !kind || (kind === "uninvoiced" ? e.uninvoiced : e.kind === kind),
  );
  const action = (label: string, onClick: () => void) => (
    <Button size="sm" variant="secondary" onClick={onClick}>
      {label}
    </Button>
  );
  return (
    <>
      <State ledger={ledger} />
      {list.length ? (
        <Rows framed>
          {list.map((e) => (
            <Row
              key={e.key}
              lead={firmLead(e)}
              title={
                e.tenant_id ? <Link to={`/firmalar/${e.tenant_id}`}>{e.tenant}</Link> : e.tenant
              }
              detail={`${e.detail} · ${day(e.on)}`}
            >
              <Money kurus={e.amount} />
              <Badge dot tone={e.tone}>
                {e.label}
              </Badge>
              {e.uninvoiced
                ? action("Faturayı gönder", () => open("approved", e.noticeId!))
                : e.noticeId && action("İncele", () => open("open", e.noticeId!))}
              {e.due &&
                permissions.has("hq.tenants.mail") &&
                action("Hatırlat", () => setRemind(e))}
            </Row>
          ))}
        </Rows>
      ) : (
        <EmptyState illustration="clear" title="Bu listede kayıt yok" />
      )}
      {remind && (
        <MailDialog
          firms={[{ id: remind.tenant_id, name: remind.tenant }]}
          onClose={() => setRemind(undefined)}
        />
      )}
    </>
  );
}

/** A filter chip; used by the ledger's row of filters. */
export function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <Button
      size="sm"
      role="radio"
      aria-checked={on}
      variant={on ? "primary" : "secondary"}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
