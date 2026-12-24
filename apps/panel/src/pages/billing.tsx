import {
  type PlanRecord,
  SUBSCRIPTION_STATUS,
  couponText,
  planFromRecord,
  restOfPeriod,
} from "@motivera/shared";
import {
  Alert,
  Block,
  Button,
  ConfirmDialog,
  Fact,
  Facts,
  Field,
  Input,
  OverviewSkeleton,
  Page,
  blockBodyClass,
  formatKurus,
  toast,
} from "@motivera/ui";
import { CalendarClock, CreditCard, ShieldCheck, Tag, Users } from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { usePanel } from "../lib/panel";
import { BFF_URL, supabase } from "../lib/supabase";
import { type Coupon, ERRORS, type Plan, dateFmt, post } from "./billing-parts";
import { PlanPicker } from "./plan-picker";
import { SalesHero } from "./sales-hero";
import { type SeatUsage, loadSeatUsage } from "./seat-note";

interface Subscription {
  /** transfer: HQ enters what arrives at the bank. */
  provider: "polar" | "transfer";
  planName: string;
  interval: "month" | "year";
  seats: number;
  /** Card: the smaller count that starts with the next renewal. */
  nextSeats: number | null;
  status: string;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  /** transfer: when the account locks after an unpaid period. */
  locksAt: string | null;
}

const ENDED = ["canceled", "unpaid", "incomplete_expired"];

/** /:slug/abonelik — the owner's subscription: pick a package and pay (Polar), or manage it. */
export function BillingPage() {
  const panel = usePanel();
  const [params, setParams] = useSearchParams();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [sub, setSub] = useState<Subscription | null | undefined>();
  const [coupon, setCoupon] = useState<Coupon | null>(null);
  const [usage, setUsage] = useState<SeatUsage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!panel.isOwner) return;
    let cancelled = false;
    void (async () => {
      const [p, s, k, u] = await Promise.all([
        // "*": this page must also open in the minutes between a deploy and its migration.
        supabase.from("plans").select("*").order("monthly_price"),
        supabase
          .from("tenant_subscriptions")
          .select(
            "provider, billing_interval, seats, next_seats, status, current_period_end, cancel_at_period_end, locks_at, plans(name)",
          )
          .eq("tenant_id", panel.tenantId)
          .maybeSingle(),
        supabase.rpc("my_coupon", { p_tenant_id: panel.tenantId }),
        loadSeatUsage(panel.tenantId),
      ]);
      if (cancelled) return;
      if (p.error || s.error || k.error || u.error) return setFailed(true);
      setCoupon(k.data as Coupon | null);
      setUsage(u.data as SeatUsage | null);
      setPlans(
        ((p.data ?? []) as PlanRecord[])
          .map(planFromRecord)
          .sort((a, b) => a.sortOrder - b.sortOrder),
      );
      const row = s.data as unknown as {
        provider: "polar" | "transfer";
        locks_at: string | null;
        billing_interval: "month" | "year";
        seats: number;
        next_seats: number | null;
        status: string;
        current_period_end: string | null;
        cancel_at_period_end: boolean;
        plans: { name: string } | null;
      } | null;
      setSub(
        row && {
          provider: row.provider,
          locksAt: row.locks_at,
          planName: row.plans?.name ?? "Paket",
          interval: row.billing_interval,
          seats: row.seats,
          nextSeats: row.next_seats,
          status: row.status,
          periodEnd: row.current_period_end,
          cancelAtPeriodEnd: row.cancel_at_period_end,
        },
      );
    })();
    return () => {
      cancelled = true;
    };
    // revision grows when the subscription or tenant status changes (realtime)
  }, [panel.isOwner, panel.tenantId, panel.revision]);

  if (!panel.isOwner)
    return (
      <Page title="Abonelik">
        <Alert tone="info" title="Bu sayfa Firma Sahibi içindir">
          Paket ve ödeme işlemlerini yalnızca Firma Sahibi yapabilir.
        </Alert>
      </Page>
    );

  const live = sub && !ENDED.includes(sub.status);
  // A card subscription starts the day it is paid, so days already paid by transfer are not sold twice.
  const canSwitch =
    live &&
    sub.provider === "transfer" &&
    (sub.status === "past_due" ||
      !sub.periodEnd ||
      new Date(sub.periodEnd).getTime() - Date.now() < 14 * 86_400_000);
  // Paid, and the webhook has not arrived: no second payment on a running transfer.
  const paid = params.get("odeme") === "tamam" && (!live || canSwitch);
  return (
    <Page
      title="Abonelik"
      description={
        live
          ? "Paketiniz, kişi sayınız ve sonraki ödemeniz."
          : "Paketinizi seçin, ekibiniz devam etsin."
      }
    >
      {paid && (
        <Alert tone="success" title="Ödemeniz alındı">
          Onay birkaç saniye içinde burada görünecek.
        </Alert>
      )}
      {failed && <Alert title="Abonelik bilgisi yüklenemedi">Sayfayı yenileyin.</Alert>}
      {!failed && (sub === undefined || !plans) && <OverviewSkeleton />}
      {sub === null && !paid && <SalesHero panel={panel} staff={usage?.staff ?? 1} />}
      {sub &&
        (sub.provider === "transfer" ? (
          <TransferSubscription sub={sub} coupon={coupon} staff={usage?.staff ?? 1} />
        ) : (
          <CurrentSubscription sub={sub} coupon={coupon} staff={usage?.staff ?? 1} />
        ))}
      {canSwitch && !paid && (
        <Alert tone="info" title="Kartla da ödeyebilirsiniz">
          Kart aboneliği ödediğiniz gün başlar ve havale aboneliğinizin yerine geçer. Havaleyle
          ödediğiniz dönemden kalan günler karta aktarılmaz.
        </Alert>
      )}
      {sub !== undefined && (!live || canSwitch) && !(canSwitch && paid) && plans && (
        <PlanPicker
          plans={plans}
          staff={usage?.staff ?? 1}
          seats={canSwitch ? sub.seats : undefined}
          // Same rule as public.checkout_coupon: months partly used on transfers do not move to the card.
          coupon={
            coupon && (coupon.state === "waiting" || coupon.duration === "forever") ? coupon : null
          }
          onPaid={() => setParams({ odeme: "tamam" })}
        />
      )}
    </Page>
  );
}

/** The firm's discount while it has a subscription. */
function CouponNote({ coupon: c }: { coupon: Coupon }) {
  // Noon: the same calendar day in every time zone near Türkiye.
  const day = (d: string) => dateFmt.format(new Date(`${d}T12:00:00`));
  const starts = c.since && new Date(`${c.since}T00:00:00`) > new Date() ? day(c.since) : null;
  return (
    <p className="flex items-start gap-2.5 rounded-control bg-surface-muted px-3.5 py-3 text-sm">
      <Tag aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="font-medium">{c.name}</span>: {couponText(c)}.{" "}
        {c.state === "waiting"
          ? "Sonraki ödemenizde düşülür."
          : starts
            ? `${starts} günkü ödemenizde başlar.`
            : c.until && `${day(c.until)} gününe kadar geçerli.`}
      </span>
    </p>
  );
}

function SubscriptionFacts({ sub, staff }: { sub: Subscription; staff: number }) {
  const s = SUBSCRIPTION_STATUS[sub.status] ?? { label: sub.status, tone: "neutral" as const };
  const ended = ENDED.includes(sub.status);
  const end = sub.periodEnd ? dateFmt.format(new Date(sub.periodEnd)) : "Belli değil";
  return (
    <Facts label="Aboneliğiniz">
      <Fact
        icon={CreditCard}
        label="Paket"
        value={sub.planName}
        note={`${sub.interval === "month" ? "Aylık" : "Yıllık"} ödeme, ${sub.provider === "polar" ? "kartla" : "havaleyle"}`}
      />
      <Fact
        icon={ShieldCheck}
        tone={s.tone === "accent" ? "neutral" : s.tone}
        label="Durum"
        value={s.label}
        note={
          ended
            ? "Devam etmek için paket seçin"
            : sub.status === "active" && !sub.cancelAtPeriodEnd
              ? "Ekibinizin erişimi açık"
              : "Ayrıntı aşağıda"
        }
      />
      <Fact
        icon={Users}
        label="Kişi"
        value={`${staff} / ${sub.seats}`}
        note={`${staff} personel, ${sub.seats} kişilik abonelik`}
        part={Math.min(1, staff / sub.seats)}
      />
      <Fact
        icon={CalendarClock}
        label={
          ended || sub.cancelAtPeriodEnd
            ? "Bitiş"
            : sub.provider === "polar"
              ? "Sonraki ödeme"
              : "Ödenmiş dönem"
        }
        value={end}
        note={
          ended
            ? "Dönem bitti"
            : sub.cancelAtPeriodEnd
              ? "Yenilenmeyecek"
              : sub.provider === "polar"
                ? "Kendiliğinden yenilenir"
                : "Dönemin son günü"
        }
      />
    </Facts>
  );
}

/** Paid by bank transfer: the dates, and what to do; there is no Polar page to open. */
function TransferSubscription({
  sub,
  coupon,
  staff,
}: {
  sub: Subscription;
  coupon: Coupon | null;
  staff: number;
}) {
  const end = sub.periodEnd && dateFmt.format(new Date(sub.periodEnd));
  return (
    <>
      <SubscriptionFacts sub={sub} staff={staff} />
      <Block
        title="Ödeme"
        icon={CreditCard}
        note="Havale ile ödüyorsunuz."
        bodyClassName={blockBodyClass}
      >
        {sub.status === "past_due" && sub.locksAt ? (
          <Alert title="Ödemeniz bekleniyor">
            Ödenmiş döneminiz {end} günü bitti. Ödeme işlenmezse hesap{" "}
            {dateFmt.format(new Date(sub.locksAt))} günü kilitlenir. Verileriniz silinmez.
          </Alert>
        ) : (
          end && (
            <p className="text-sm">
              {ENDED.includes(sub.status)
                ? `Ödenmiş döneminiz ${end} günü bitti.`
                : sub.cancelAtPeriodEnd
                  ? `Abonelik ${end} günü sona erecek, sonrasında ekibiniz giriş yapamaz.`
                  : `Ödenmiş döneminizin son günü ${end}. Bitmeden önce size e-postayla hatırlatırız.`}
            </p>
          )
        )}
        {coupon && !ENDED.includes(sub.status) && <CouponNote coupon={coupon} />}
        <p className="text-[0.8125rem] text-foreground-muted">
          Yeni dönemin ücretini havaleyle gönderdiğinizde Motivera ekibi işler, dönem kendiliğinden
          uzar. Sorularınız için Destek bölümünden yazabilirsiniz.
        </p>
      </Block>
    </>
  );
}

function CurrentSubscription({
  sub,
  coupon,
  staff,
}: {
  sub: Subscription;
  coupon: Coupon | null;
  staff: number;
}) {
  const { slug } = usePanel();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const canEdit = ["active", "trialing"].includes(sub.status) && !sub.cancelAtPeriodEnd;

  async function manage() {
    setBusy(true);
    const { status, data } = await post<{ url?: string }>(`/v1/tenants/${slug}/billing/portal`, {});
    if (status === 200 && data.url) return window.location.assign(data.url);
    setBusy(false);
    setAlert(
      status === 404
        ? "Firmanın kayıtlı aboneliği bulunamadı. Sayfayı yenileyin."
        : status === 502
          ? "Abonelik yönetimi açılamadı. Biraz sonra tekrar deneyin."
          : (ERRORS[status] ?? "Abonelik yönetimi açılamadı, tekrar deneyin."),
    );
  }

  return (
    <>
      <SubscriptionFacts sub={sub} staff={staff} />
      <Block
        title="Kişi sayısı ve ödeme"
        icon={CreditCard}
        note="Kart bilgisi, faturalar ve iptal Polar sayfasında yönetilir."
        bodyClassName={blockBodyClass}
      >
        {sub.periodEnd && sub.cancelAtPeriodEnd && !ENDED.includes(sub.status) && (
          <Alert title="Abonelik sona erecek">
            {dateFmt.format(new Date(sub.periodEnd))} gününden sonra ekibiniz giriş yapamaz.
            Vazgeçerseniz aboneliği yönetim sayfasından sürdürebilirsiniz.
          </Alert>
        )}
        {coupon && !ENDED.includes(sub.status) && <CouponNote coupon={coupon} />}
        {!ENDED.includes(sub.status) && (
          <p className="flex items-start gap-2.5 rounded-control bg-surface-muted px-3.5 py-3 text-sm">
            <Users aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              <span className="font-medium">
                {sub.seats} kişilik abonelik, {staff} personel.
              </span>{" "}
              {sub.nextSeats && sub.periodEnd
                ? `${dateFmt.format(new Date(sub.periodEnd))} günkü yenilemede ${sub.nextSeats} kişiye iner.`
                : staff > sub.seats && canEdit
                  ? `Abonelik kendiliğinden ${staff} kişiye çıkacak.`
                  : staff < sub.seats
                    ? `${sub.seats - staff} boş yeriniz var, yeni personel ek ücret çıkarmaz.`
                    : canEdit && "Yeni personel eklediğinizde abonelik kendiliğinden büyür."}
            </span>
          </p>
        )}
        {alert && <Alert>{alert}</Alert>}
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Kişi sayısını değiştir
            </Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={manage}>
            {busy ? "Açılıyor…" : "Aboneliği yönet"}
          </Button>
        </div>
        {editing && <SeatsDialog onClose={() => setEditing(false)} />}
      </Block>
    </>
  );
}

/** Answer of GET /v1/tenants/:slug/billing/seats. unitPrice: kuruş, the subscription's own price. */
interface SeatOffer {
  unitPrice: number | null;
  periodStart: string;
  periodEnd: string;
  interval: "month" | "year";
  seats: number;
  nextSeats: number | null;
  staff: number;
  minSeats: number;
}

/** More people now, or fewer from the next renewal; the price is said before the change. */
function SeatsDialog({ onClose }: { onClose: () => void }) {
  const { slug, refresh } = usePanel();
  const [offer, setOffer] = useState<SeatOffer | null>(null);
  const [seats, setSeats] = useState("");
  const [error, setError] = useState<string>();
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      const res = await fetch(`${BFF_URL}/v1/tenants/${slug}/billing/seats`, {
        headers: { authorization: `Bearer ${data.session?.access_token}` },
      }).catch(() => null);
      const body = res?.ok ? ((await res.json().catch(() => null)) as SeatOffer | null) : null;
      if (cancelled) return;
      if (!body) return setAlert("Abonelik bilgisi alınamadı. Pencereyi kapatıp tekrar deneyin.");
      setOffer(body);
      setSeats(String(body.nextSeats ?? body.seats));
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const count = Number(seats);
  const valid = offer && Number.isInteger(count) && count >= offer.minSeats && count <= 100_000;
  const per = offer?.interval === "year" ? "yıl" : "ay";
  const day = offer && dateFmt.format(new Date(offer.periodEnd));
  const same = offer && count === (offer.nextSeats ?? offer.seats);
  const points: ReactNode[] = [];
  if (offer && valid && !same) {
    const more = count - offer.seats;
    const price = offer.unitPrice;
    if (more > 0) {
      points.push(`${more} kişilik yer hemen açılır.`);
      const now = price && restOfPeriod(price * more, offer.periodStart, offer.periodEnd);
      const about = now ? `yaklaşık ${formatKurus(now)}` : "kalan günlerin farkı";
      points.push(
        offer.interval === "year"
          ? `${day} gününe kadar olan fark (${about}) şimdi kayıtlı kartınızdan alınır.`
          : `${day} gününe kadar olan fark (${about}) o günkü ödemenize eklenir.`,
      );
    } else if (more < 0) {
      points.push(`${day} gününe kadar ${offer.seats} kişilik yeriniz sürer, para iadesi olmaz.`);
      points.push(`O günkü yenilemede ${count} kişi üzerinden ödersiniz.`);
      points.push("O güne kadar personel sayınız artarsa abonelik ona göre büyür.");
    } else points.push(`Planlanan azaltma iptal olur, abonelik ${offer.seats} kişilik kalır.`);
    if (price && more !== 0)
      points.push(
        `Yenilemede ödeme: ${formatKurus(price * count)} / ${per} (varsa indiriminiz ayrıca düşülür).`,
      );
  }

  async function save() {
    if (!offer) return;
    if (!valid)
      return setError(
        offer.minSeats > offer.staff
          ? `Paketiniz en az ${offer.minSeats} kişilik`
          : `${offer.staff} personeliniz var, daha azı seçilemez`,
      );
    if (same) return onClose();
    setError(undefined);
    setAlert(null);
    setBusy(true);
    const { status, data } = await post(`/v1/tenants/${slug}/billing/seats`, {
      from: offer.seats,
      seats: count,
    });
    setBusy(false);
    if (status === 200) {
      toast.success(
        count > offer.seats
          ? `Aboneliğiniz ${count} kişilik oldu`
          : count < offer.seats
            ? `Kişi sayısı ${day} günü ${count} olacak`
            : "Planlanan azaltma iptal edildi",
      );
      refresh();
      return onClose();
    }
    if (status === 400 && data.minSeats) return setError(`En az ${data.minSeats} kişi seçilmeli`);
    setAlert(
      status === 409
        ? "Abonelik bu sırada değişti. Pencereyi kapatıp yeniden açın."
        : data.error === "polar"
          ? "Değişiklik yapılamadı, kartınızdan ödeme alınmadı. Kartınızı “Aboneliği yönet” ile kontrol edip tekrar deneyin."
          : data.error === "polar_unknown" || status === 0
            ? "Sonuç öğrenilemedi. Birkaç dakika sonra sayfayı yenileyip kişi sayısına bakın, sonra gerekirse tekrar deneyin."
            : (ERRORS[status] ?? "Değişiklik yapılamadı, tekrar deneyin."),
    );
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title="Aboneliğiniz kaç kişilik olsun?"
      description="Çalışan sayınızdan fazlasını alıp sonraki işe alımlar için yer ayırabilirsiniz."
      icon={<Users />}
      tone="primary"
      points={points}
      confirmLabel={
        busy
          ? "Kaydediliyor…"
          : offer?.interval === "year" && count > offer.seats
            ? "Onayla ve öde"
            : "Onayla"
      }
      busy={busy || !offer}
      onConfirm={() => void save()}
    >
      {alert && <Alert>{alert}</Alert>}
      {!offer && !alert && (
        <p role="status" className="text-sm text-foreground-muted">
          Abonelik bilgisi yükleniyor…
        </p>
      )}
      {offer && (
        <Field label="Kişi sayısı" error={error} hint={`Şu an ${offer.staff} personeliniz var.`}>
          {(p) => (
            <Input
              {...p}
              type="number"
              inputMode="numeric"
              min={offer.minSeats}
              value={seats}
              onChange={(e) => {
                setSeats(e.target.value);
                setError(undefined);
              }}
            />
          )}
        </Field>
      )}
    </ConfirmDialog>
  );
}
