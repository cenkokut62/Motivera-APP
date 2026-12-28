import { t } from "@motivera/ui/i18n";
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
  Field,
  Input,
  OverviewSkeleton,
  Page,
  blockBodyClass,
  formatKurus,
  toast,
} from "@motivera/ui";
import { CalendarClock, CreditCard, ShieldCheck, Tag, Users } from "@motivera/ui/icons";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { usePanel } from "../lib/panel";
import { BFF_URL, supabase } from "../lib/supabase";
import {
  type Coupon,
  ERRORS,
  type Plan,
  type Transfer,
  dateFmt,
  post,
  waitingNotice,
} from "./billing-parts";
import { BankIcon, NoticeDialog, PendingNotice, TransferHistory } from "./billing-transfer";
import { Band } from "./billing-ui";
import { PlanPicker } from "./plan-picker";
import { SalesHero } from "./sales-hero";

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
  const [transfer, setTransfer] = useState<Transfer | null>(null);
  const [report, setReport] = useState<{ id: string; code: string; amount: number } | null>(null);
  const [failed, setFailed] = useState(false);

  const loadTransfer = useCallback(async () => {
    const { data, error } = await supabase.rpc("my_transfer", { p_tenant_id: panel.tenantId });
    if (error) return setFailed(true);
    setTransfer(data as Transfer);
  }, [panel.tenantId]);
  useEffect(() => {
    if (panel.isOwner) void loadTransfer();
  }, [panel.isOwner, loadTransfer, panel.revision]);

  useEffect(() => {
    if (!panel.isOwner) return;
    let cancelled = false;
    void (async () => {
      const [p, s, k] = await Promise.all([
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
      ]);
      if (cancelled) return;
      if (p.error || s.error || k.error) return setFailed(true);
      setCoupon(k.data as Coupon | null);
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
          planName: row.plans?.name ?? t("Paket"),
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
      <Page title={t("Abonelik")}>
        <Alert tone="info" title={t("Bu sayfa Firma Sahibi içindir")}>
          {t("Paket ve ödeme işlemlerini yalnızca Firma Sahibi yapabilir.")}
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
  // A transfer can also renew early: the new period starts where the paid one ends.
  const byBank = Boolean(transfer?.banks.length) && live && sub.provider === "transfer";
  const waiting = transfer && waitingNotice(transfer.notices);
  return (
    <Page
      title={t("Abonelik")}
      description={
        live
          ? t("Paketiniz, kişi sayınız ve sonraki ödemeniz.")
          : t("Paketinizi seçin, ekibiniz devam etsin.")
      }
    >
      {paid && (
        <Alert tone="success" title={t("Ödemeniz alındı")}>
          {t("Onay birkaç saniye içinde burada görünecek.")}
        </Alert>
      )}
      {failed && <Alert title={t("Abonelik bilgisi yüklenemedi")}>{t("Sayfayı yenileyin.")}</Alert>}
      {!failed && (sub === undefined || !plans || !transfer) && <OverviewSkeleton />}
      {sub === null && !paid && <SalesHero panel={panel} staff={transfer?.staff ?? 1} />}
      {sub &&
        (sub.provider === "transfer" ? (
          <TransferSubscription
            sub={sub}
            coupon={coupon}
            staff={transfer?.staff ?? 1}
            selfService={Boolean(transfer?.banks.length)}
          />
        ) : (
          <CurrentSubscription sub={sub} coupon={coupon} staff={transfer?.staff ?? 1} />
        ))}
      {waiting && <PendingNotice notice={waiting} />}
      {canSwitch && !paid && !waiting && (
        <Alert tone="info" title={t("Kartla da ödeyebilirsiniz")}>
          {t(
            "Kart aboneliği ödediğiniz gün başlar ve havale aboneliğinizin yerine geçer. Havaleyle ödediğiniz dönemden kalan günler karta aktarılmaz.",
          )}
        </Alert>
      )}
      {sub !== undefined &&
        (!live || canSwitch || byBank) &&
        !(canSwitch && paid) &&
        !waiting &&
        plans &&
        transfer && (
          <PlanPicker
            plans={plans}
            staff={transfer.staff}
            seats={live ? sub.seats : undefined}
            // Same rule as public.checkout_coupon: months partly used on transfers do not move to the card.
            coupon={
              coupon && (coupon.state === "waiting" || coupon.duration === "forever")
                ? coupon
                : null
            }
            discount={coupon}
            transfer={transfer}
            cardAllowed={!live || Boolean(canSwitch)}
            onReload={loadTransfer}
            onReport={setReport}
            onPaid={() => setParams({ odeme: "tamam" })}
          />
        )}
      {transfer && (
        <TransferHistory
          notices={transfer.notices}
          // The receipt cannot be deleted once uploaded: no retry that the server would refuse.
          onRetry={
            transfer.card_running || transfer.blocked || transfer.problems.length
              ? undefined
              : (n) => setReport({ id: n.order_id, code: n.code, amount: n.expected })
          }
        />
      )}
      {report && (
        <NoticeDialog
          order={report}
          sender={transfer?.invoice?.legal_name ?? panel.tenantName}
          onClose={() => setReport(null)}
          onSent={() => {
            setReport(null);
            void loadTransfer();
          }}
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
          ? t("Sonraki ödemenizde düşülür.")
          : starts
            ? t("{day} günkü ödemenizde başlar.", { day: starts })
            : c.until && t("{day} gününe kadar geçerli.", { day: day(c.until) })}
      </span>
    </p>
  );
}

function SubscriptionBand({ sub, staff }: { sub: Subscription; staff: number }) {
  const s = SUBSCRIPTION_STATUS[sub.status] ?? { label: sub.status, tone: "neutral" as const };
  const ended = ENDED.includes(sub.status);
  const card = sub.provider === "polar";
  const end = sub.periodEnd ? dateFmt.format(new Date(sub.periodEnd)) : t("Belli değil");
  return (
    <Band
      art={card ? "clear" : "day"}
      title={t("{name} paketi", { name: sub.planName })}
      note={
        sub.interval === "month"
          ? card
            ? t("Aylık ödeme, kartla")
            : t("Aylık ödeme, havaleyle")
          : card
            ? t("Yıllık ödeme, kartla")
            : t("Yıllık ödeme, havaleyle")
      }
      facts={[
        {
          icon: ShieldCheck,
          label: t("Durum"),
          value: t(s.label),
          note: ended
            ? t("Devam etmek için paket seçin")
            : sub.status === "active" && !sub.cancelAtPeriodEnd
              ? t("Ekibinizin erişimi açık")
              : t("Ayrıntı aşağıda"),
        },
        {
          icon: CalendarClock,
          label:
            ended || sub.cancelAtPeriodEnd
              ? t("Bitiş", undefined, "period end")
              : card
                ? t("Sonraki ödeme")
                : t("Ödenmiş dönem"),
          value: end,
          note: ended
            ? t("Dönem bitti")
            : sub.cancelAtPeriodEnd
              ? t("Yenilenmeyecek")
              : card
                ? t("Kendiliğinden yenilenir")
                : t("Dönemin son günü"),
        },
        {
          icon: Users,
          label: t("Kişi"),
          value: `${staff} / ${sub.seats}`,
          note: t("{staff} personel, {seats} kişilik abonelik", { staff, seats: sub.seats }),
        },
        {
          icon: card ? CreditCard : BankIcon,
          label: t("Ödeme yöntemi"),
          value: card ? t("Kart") : t("Havale"),
          note: card ? t("Kendiliğinden yenilenir") : t("Dönem bitmeden e-postayla hatırlatılır"),
        },
      ]}
    />
  );
}

/** Paid by bank transfer: the dates, and what to do; there is no Polar page to open. */
function TransferSubscription({
  sub,
  coupon,
  staff,
  selfService,
}: {
  sub: Subscription;
  coupon: Coupon | null;
  staff: number;
  /** The owner can order and report a transfer on this page. */
  selfService: boolean;
}) {
  const end = sub.periodEnd && dateFmt.format(new Date(sub.periodEnd));
  return (
    <>
      <SubscriptionBand sub={sub} staff={staff} />
      <Block
        title={t("Ödeme")}
        icon={CreditCard}
        note={t("Havale ile ödüyorsunuz.")}
        bodyClassName={blockBodyClass}
      >
        {sub.status === "past_due" && sub.locksAt ? (
          <Alert title={t("Ödemeniz bekleniyor")}>
            {t(
              "Ödenmiş döneminiz {end} günü bitti. Ödeme işlenmezse hesap {day} günü kilitlenir. Verileriniz silinmez.",
              {
                end: end ?? "",
                day: dateFmt.format(new Date(sub.locksAt)),
              },
            )}
          </Alert>
        ) : (
          end && (
            <p className="text-sm">
              {ENDED.includes(sub.status)
                ? t("Ödenmiş döneminiz {end} günü bitti.", { end })
                : sub.cancelAtPeriodEnd
                  ? t("Abonelik {end} günü sona erecek, sonrasında ekibiniz giriş yapamaz.", {
                      end,
                    })
                  : t(
                      "Ödenmiş döneminizin son günü {end}. Bitmeden önce size e-postayla hatırlatırız.",
                      { end },
                    )}
            </p>
          )
        )}
        {coupon && !ENDED.includes(sub.status) && <CouponNote coupon={coupon} />}
        <p className="text-[0.8125rem] text-foreground-muted">
          {selfService
            ? t("Yeni dönem için aşağıdan sipariş oluşturup ödemenizi bildirin.")
            : t(
                "Yeni dönemin ücretini havaleyle gönderdiğinizde Motivera ekibi işler, dönem kendiliğinden uzar. Sorularınız için Destek bölümünden yazabilirsiniz.",
              )}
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
        ? t("Firmanın kayıtlı aboneliği bulunamadı. Sayfayı yenileyin.")
        : status === 502
          ? t("Abonelik yönetimi açılamadı. Biraz sonra tekrar deneyin.")
          : (ERRORS[status] ?? t("Abonelik yönetimi açılamadı, tekrar deneyin.")),
    );
  }

  return (
    <>
      <SubscriptionBand sub={sub} staff={staff} />
      <Block
        title={t("Kişi sayısı ve ödeme")}
        icon={CreditCard}
        note={t("Kart bilgisi, faturalar ve iptal “Aboneliği yönet” bölümündedir.")}
        bodyClassName={blockBodyClass}
      >
        {sub.periodEnd && sub.cancelAtPeriodEnd && !ENDED.includes(sub.status) && (
          <Alert title={t("Abonelik sona erecek")}>
            {t(
              "{day} gününden sonra ekibiniz giriş yapamaz. Vazgeçerseniz aboneliği yönetim sayfasından sürdürebilirsiniz.",
              {
                day: dateFmt.format(new Date(sub.periodEnd)),
              },
            )}
          </Alert>
        )}
        {coupon && !ENDED.includes(sub.status) && <CouponNote coupon={coupon} />}
        {!ENDED.includes(sub.status) && (
          <p className="flex items-start gap-2.5 rounded-control bg-surface-muted px-3.5 py-3 text-sm">
            <Users aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>
              <span className="font-medium">
                {t("{seats} kişilik abonelik, {staff} personel.", { seats: sub.seats, staff })}
              </span>{" "}
              {sub.nextSeats && sub.periodEnd
                ? t("{date} günkü yenilemede {nextSeats} kişiye iner.", {
                    date: dateFmt.format(new Date(sub.periodEnd)),
                    nextSeats: sub.nextSeats,
                  })
                : staff > sub.seats && canEdit
                  ? t("Abonelik kendiliğinden {staff} kişiye çıkacak.", { staff })
                  : staff < sub.seats
                    ? t("{count} boş yeriniz var, yeni personel ek ücret çıkarmaz.", {
                        count: sub.seats - staff,
                      })
                    : canEdit && t("Yeni personel eklediğinizde abonelik kendiliğinden büyür.")}
            </span>
          </p>
        )}
        {alert && <Alert>{alert}</Alert>}
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              {t("Kişi sayısını değiştir")}
            </Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={manage}>
            {busy ? t("Açılıyor…") : t("Aboneliği yönet")}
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
        headers: {
          authorization: `Bearer ${data.session?.access_token}`, // i18n-stored
        },
      }).catch(() => null);
      const body = res?.ok ? ((await res.json().catch(() => null)) as SeatOffer | null) : null;
      if (cancelled) return;
      if (!body)
        return setAlert(t("Abonelik bilgisi alınamadı. Pencereyi kapatıp tekrar deneyin."));
      setOffer(body);
      setSeats(String(body.nextSeats ?? body.seats));
    })();
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const count = Number(seats);
  const valid = offer && Number.isInteger(count) && count >= offer.minSeats && count <= 100_000;
  const per = offer?.interval === "year" ? t("yıl") : t("ay");
  const day = offer && dateFmt.format(new Date(offer.periodEnd));
  const same = offer && count === (offer.nextSeats ?? offer.seats);
  const points: ReactNode[] = [];
  if (offer && valid && !same) {
    const more = count - offer.seats;
    const price = offer.unitPrice;
    if (more > 0) {
      points.push(t("{count} kişilik yer hemen açılır.", { count: more }));
      const now = price && restOfPeriod(price * more, offer.periodStart, offer.periodEnd);
      const about = now ? t("yaklaşık {x}", { x: formatKurus(now) }) : t("kalan günlerin farkı");
      points.push(
        offer.interval === "year"
          ? t("{day} gününe kadar olan fark ({about}) şimdi kayıtlı kartınızdan alınır.", {
              day: day ?? "",
              about,
            })
          : t("{day} gününe kadar olan fark ({about}) o günkü ödemenize eklenir.", {
              day: day ?? "",
              about,
            }),
      );
    } else if (more < 0) {
      points.push(
        t("{day} gününe kadar {seats} kişilik yeriniz sürer, para iadesi olmaz.", {
          day: day ?? "",
          seats: offer.seats,
        }),
      );
      points.push(t("O günkü yenilemede {count} kişi üzerinden ödersiniz.", { count }));
      points.push(t("O güne kadar personel sayınız artarsa abonelik ona göre büyür."));
    } else
      points.push(
        t("Planlanan azaltma iptal olur, abonelik {seats} kişilik kalır.", { seats: offer.seats }),
      );
    if (price && more !== 0)
      points.push(
        t("Yenilemede ödeme: {x} / {per} (varsa indiriminiz ayrıca düşülür).", {
          x: formatKurus(price * count),
          per,
        }),
      );
  }

  async function save() {
    if (!offer) return;
    if (!valid)
      return setError(
        offer.minSeats > offer.staff
          ? t("Paketiniz en az {minSeats} kişilik", { minSeats: offer.minSeats })
          : t("{count} personeliniz var, daha azı seçilemez", { count: offer.staff }),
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
          ? t("Aboneliğiniz {count} kişilik oldu", { count })
          : count < offer.seats
            ? t("Kişi sayısı {day} günü {count} olacak", { day: day ?? "", count })
            : t("Planlanan azaltma iptal edildi"),
      );
      refresh();
      return onClose();
    }
    if (status === 400 && data.minSeats)
      return setError(t("En az {minSeats} kişi seçilmeli", { minSeats: data.minSeats }));
    setAlert(
      status === 409
        ? t("Abonelik bu sırada değişti. Pencereyi kapatıp yeniden açın.")
        : data.error === "polar"
          ? t(
              "Değişiklik yapılamadı, kartınızdan ödeme alınmadı. Kartınızı “Aboneliği yönet” ile kontrol edip tekrar deneyin.",
            )
          : data.error === "polar_unknown" || status === 0
            ? t(
                "Sonuç öğrenilemedi. Birkaç dakika sonra sayfayı yenileyip kişi sayısına bakın, sonra gerekirse tekrar deneyin.",
              )
            : (ERRORS[status] ?? t("Değişiklik yapılamadı, tekrar deneyin.")),
    );
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title={t("Aboneliğiniz kaç kişilik olsun?")}
      description={t(
        "Çalışan sayınızdan fazlasını alıp sonraki işe alımlar için yer ayırabilirsiniz.",
      )}
      icon={<Users />}
      tone="primary"
      points={points}
      confirmLabel={
        busy
          ? t("Kaydediliyor…")
          : offer?.interval === "year" && count > offer.seats
            ? t("Onayla ve öde")
            : t("Onayla", undefined, "confirm")
      }
      busy={busy || !offer}
      onConfirm={() => void save()}
    >
      {alert && <Alert>{alert}</Alert>}
      {!offer && !alert && (
        <p role="status" className="text-sm text-foreground-muted">
          {t("Abonelik bilgisi yükleniyor…")}
        </p>
      )}
      {offer && (
        <Field
          label={t("Kişi sayısı")}
          error={error}
          hint={t("Şu an {staff} personeliniz var.", { staff: offer.staff })}
        >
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
