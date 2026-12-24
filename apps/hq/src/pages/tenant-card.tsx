import {
  Alert,
  Badge,
  type BadgeTone,
  Block,
  IconTile,
  Row,
  Rows,
  formatKurus,
} from "@motivera/ui";
import { CreditCard, Undo2 } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { bffPost, supabase } from "../lib/supabase";
import { localDay } from "./tenants";
import { dayText } from "./transfer-dialog";

/** Answer of GET /v1/hq/tenants/:id/card, live from Polar. Amounts in kuruş, tax included. */
interface CardBilling {
  orders: {
    id: string;
    at: string;
    status: string;
    reason: string;
    amount: number;
    refunded: number;
    invoice: string | null;
    retryAt: string | null;
  }[];
  declined: string | null;
  leaving: { reason: string | null; comment: string | null } | null;
}

async function token() {
  return (await supabase.auth.getSession()).data.session?.access_token;
}

/** hq_end_transfer's twin for a card subscription: same arguments, done by Polar. */
export async function endCard(args: Record<string, unknown>) {
  return tenantCall(args.p_tenant_id, "card/end", { end: args.p_end, reason: args.p_reason });
}

/** A change to a firm's billing that the BFF makes, answered like a database function. */
export async function tenantCall(tenantId: unknown, path: string, body: unknown) {
  const { status, data } = await bffPost<{ error?: string }>(
    `/v1/hq/tenants/${String(tenantId)}/${path}`,
    body,
    await token(),
  );
  return { error: status === 200 ? null : { code: data.error ?? "" } };
}

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  paid: { label: "Ödendi", tone: "success" },
  pending: { label: "Bekliyor", tone: "warning" },
  refunded: { label: "İade edildi", tone: "neutral" },
  partially_refunded: { label: "Kısmen iade edildi", tone: "neutral" },
  void: { label: "Alınamadı", tone: "danger" },
};
const REASON: Record<string, string> = {
  subscription_create: "Aboneliğin ilk ödemesi",
  subscription_cycle: "Dönem ödemesi",
  subscription_update: "Abonelik değişikliği",
};
/** What the bank said, for the codes a person can act on. */
const DECLINED: Record<string, string> = {
  insufficient_funds: "Kartın bakiyesi veya limiti yetmedi.",
  expired_card: "Kartın süresi dolmuş.",
  authentication_required: "Banka, kart sahibinden onay istiyor.",
  incorrect_cvc: "Kartın güvenlik kodu yanlış.",
  incorrect_number: "Kart numarası yanlış.",
};
/** Polar's fixed answers to "why do you cancel". */
const LEAVING: Record<string, string> = {
  too_expensive: "Fiyatı yüksek buldu",
  missing_features: "Aradığı özellik yok",
  switched_service: "Başka bir hizmete geçti",
  unused: "Yeterince kullanmıyor",
  customer_service: "Destekten memnun değil",
  low_quality: "Kaliteden memnun değil",
  too_complex: "Kullanımı zor buldu",
  other: "Başka bir neden",
};
const day = (at: string) => dayText(localDay(at));

/** What the firm paid by card, why the last charge failed and why it leaves. Nothing for a firm that never did. */
export function CardPayments({
  tenantId,
  onCard,
  status,
}: {
  tenantId: string;
  onCard: boolean;
  status?: string;
}) {
  const { revision } = useHq();
  const [card, setCard] = useState<CardBilling>();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const res = await bffPost<CardBilling & { error?: string }>(
        `/v1/hq/tenants/${tenantId}/card`,
        undefined,
        await token(),
        "GET",
      );
      if (cancelled) return;
      setError(res.status === 200 ? null : (res.data.error ?? "network"));
      if (res.status === 200) setCard(res.data);
    })();
    return () => {
      cancelled = true;
    };
  }, [tenantId, revision]);

  if (error)
    return onCard ? (
      <Alert title="Kart ödemeleri okunamadı">
        {error === "polar_scope"
          ? "Polar anahtarının ödemeleri okuma izni yok. Polar'da anahtara orders:read ve payments:read izinlerini ekleyin."
          : error === "unavailable"
            ? "Ödeme altyapısı henüz bağlı değil (Polar anahtarı eksik)."
            : "Polar'a ulaşılamadı. Aboneliğin kendisi etkilenmez, biraz sonra sayfayı yenileyin."}
      </Alert>
    ) : null;
  if (!card)
    return onCard ? (
      <Block title="Kart ödemeleri" icon={CreditCard}>
        <p role="status" className="p-5 text-sm text-foreground-muted">
          Ödemeler Polar’dan okunuyor…
        </p>
      </Block>
    ) : null;
  if (card.orders.length === 0 && !card.leaving) return null;

  const open = card.orders.find((o) => o.status === "pending");
  return (
    <Block
      title="Kart ödemeleri"
      icon={CreditCard}
      note="Polar’dan okunur, vergi dahildir. İade yalnızca Polar ekranından yapılır."
    >
      {(card.leaving || (onCard && status === "past_due")) && (
        <div className="flex flex-col gap-3 p-4 pb-0 sm:px-5">
          {onCard && status === "past_due" && (
            <Alert title="Son kart ödemesi alınamadı">
              {(card.declined && DECLINED[card.declined]) || "Banka kartı reddetti."}{" "}
              {open?.retryAt
                ? `Polar ${day(open.retryAt)} günü yeniden dener.`
                : "Yeni bir deneme günü görünmüyor."}{" "}
              Firma sahibi kartını kendi panelindeki Abonelik sayfasından değiştirebilir.
            </Alert>
          )}
          {card.leaving && (
            <Alert tone="info" title="Firma aboneliği neden iptal etti">
              {LEAVING[card.leaving.reason ?? ""] ?? "Neden seçmedi"}.
              {card.leaving.comment && (
                <span className="mt-1 block [overflow-wrap:anywhere]">
                  “{card.leaving.comment}”
                </span>
              )}
            </Alert>
          )}
        </div>
      )}
      <Rows>
        {card.orders.map((o) => {
          const s = STATUS[o.status] ?? { label: o.status, tone: "neutral" as const };
          const back = o.refunded > 0;
          return (
            <Row
              key={o.id}
              lead={
                <IconTile
                  icon={back ? Undo2 : CreditCard}
                  tone={s.tone === "accent" ? "neutral" : s.tone}
                />
              }
              title={<span className="tabular-nums">{formatKurus(o.amount)}</span>}
              detail={
                <>
                  <span className="block">
                    {day(o.at)}, {REASON[o.reason] ?? "Kart ödemesi"}
                  </span>
                  {o.invoice && <span className="block">Fatura {o.invoice}</span>}
                  {back && <span className="block">{formatKurus(o.refunded)} iade edildi</span>}
                </>
              }
            >
              <Badge tone={s.tone}>{s.label}</Badge>
            </Row>
          );
        })}
      </Rows>
    </Block>
  );
}
