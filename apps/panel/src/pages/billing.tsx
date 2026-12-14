import { PolarEmbedCheckout } from "@polar-sh/checkout/embed";
import { Alert, Badge, type BadgeTone, Button, Field, Input, Page, cn } from "@motivera/ui";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { usePanel } from "../lib/panel";
import { bffPost, supabase } from "../lib/supabase";

interface Plan {
  id: string;
  name: string;
  description: string | null;
  monthlyPrice: number;
  yearlyPrice: number;
  minSeats: number;
}

interface Subscription {
  planName: string;
  interval: "month" | "year";
  seats: number;
  status: string;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

const tl = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const money = (kurus: number) => tl.format(kurus / 100);
const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: "Aktif", tone: "success" },
  trialing: { label: "Deneme", tone: "accent" },
  past_due: { label: "Ödeme bekleniyor", tone: "warning" },
  incomplete: { label: "Ödeme tamamlanmadı", tone: "warning" },
  canceled: { label: "Sona erdi", tone: "neutral" },
  unpaid: { label: "Ödenmedi", tone: "danger" },
  incomplete_expired: { label: "Süresi doldu", tone: "neutral" },
};
const ENDED = ["canceled", "unpaid", "incomplete_expired"];

const ERRORS: Record<number, string> = {
  0: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  403: "Aboneliği yalnızca Firma Sahibi yönetebilir.",
  404: "Bu paket artık sunulmuyor. Sayfayı yenileyin.",
  409: "Firmanızın zaten bir aboneliği var. Değişiklik için aboneliği yönetin.",
  502: "Ödeme sayfası açılamadı. Biraz sonra tekrar deneyin.",
  503: "Ödeme altyapısı şu an kullanılamıyor.",
};

async function post<T>(path: string, body: unknown) {
  const { data } = await supabase.auth.getSession();
  return bffPost<T & { error?: string; minSeats?: number }>(path, body, data.session?.access_token);
}

/** /:slug/abonelik — the owner's subscription: pick a package and pay (Polar), or manage it. */
export function BillingPage() {
  const panel = usePanel();
  const [params, setParams] = useSearchParams();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [sub, setSub] = useState<Subscription | null | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!panel.isOwner) return;
    let cancelled = false;
    void (async () => {
      const [p, s] = await Promise.all([
        supabase
          .from("plans")
          .select("id, name, description, monthly_price, yearly_price, min_seats")
          .order("monthly_price"),
        supabase
          .from("tenant_subscriptions")
          .select(
            "billing_interval, seats, status, current_period_end, cancel_at_period_end, plans(name)",
          )
          .eq("tenant_id", panel.tenantId)
          .maybeSingle(),
      ]);
      if (cancelled) return;
      if (p.error || s.error) return setFailed(true);
      setPlans(
        (p.data ?? []).map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description,
          monthlyPrice: r.monthly_price,
          yearlyPrice: r.yearly_price,
          minSeats: r.min_seats,
        })),
      );
      const row = s.data as unknown as {
        billing_interval: "month" | "year";
        seats: number;
        status: string;
        current_period_end: string | null;
        cancel_at_period_end: boolean;
        plans: { name: string } | null;
      } | null;
      setSub(
        row && {
          planName: row.plans?.name ?? "Paket",
          interval: row.billing_interval,
          seats: row.seats,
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
  return (
    <Page
      title="Abonelik"
      description="Ücret, çıkışı yapılmamış her çalışan için aylık veya yıllık alınır. Ödemeler Polar üzerinden güvenle işlenir; kart bilgileriniz Motivera'ya ulaşmaz."
    >
      {params.get("odeme") === "tamam" && !live && (
        <Alert tone="success" title="Ödemeniz alındı">
          Onay birkaç saniye içinde burada görünecek.
        </Alert>
      )}
      {failed && <Alert title="Abonelik bilgisi yüklenemedi">Sayfayı yenileyin.</Alert>}
      {sub && <CurrentSubscription sub={sub} />}
      {sub !== undefined && !live && plans && (
        <PlanPicker plans={plans} onPaid={() => setParams({ odeme: "tamam" })} />
      )}
    </Page>
  );
}

function CurrentSubscription({ sub }: { sub: Subscription }) {
  const { slug } = usePanel();
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const s = STATUS[sub.status] ?? { label: sub.status, tone: "neutral" as const };

  async function manage() {
    setBusy(true);
    const { status, data } = await post<{ url?: string }>(`/v1/tenants/${slug}/billing/portal`, {});
    if (status === 200 && data.url) return window.location.assign(data.url);
    setBusy(false);
    setAlert(ERRORS[status] ?? "Abonelik yönetimi açılamadı, tekrar deneyin.");
  }

  return (
    <section className="flex flex-col gap-4 rounded-card border border-border/70 bg-surface px-5 py-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="font-heading text-lg font-semibold">{sub.planName}</h2>
          <p className="text-sm text-foreground-muted">
            {sub.interval === "month" ? "Aylık" : "Yıllık"} ödeme · {sub.seats} çalışan
          </p>
        </div>
        <Badge tone={s.tone} dot>
          {s.label}
        </Badge>
      </div>
      {sub.periodEnd && !ENDED.includes(sub.status) && (
        <p className="text-sm">
          {sub.cancelAtPeriodEnd
            ? `Abonelik ${dateFmt.format(new Date(sub.periodEnd))} tarihinde sona erecek; sonrasında ekibiniz giriş yapamaz.`
            : `Sonraki ödeme: ${dateFmt.format(new Date(sub.periodEnd))}`}
        </p>
      )}
      {alert && <Alert>{alert}</Alert>}
      <div>
        <Button variant="secondary" disabled={busy} onClick={manage}>
          {busy ? "Açılıyor…" : "Aboneliği yönet"}
        </Button>
        <p className="mt-2 text-[13px] text-foreground-muted">
          Kart bilgisi, çalışan sayısı, faturalar ve iptal Polar sayfasında yönetilir.
        </p>
      </div>
    </section>
  );
}

/** Polar checkout as an overlay on the panel; falls back to a redirect if it cannot open. */
async function openCheckout(url: string, onPaid: () => void) {
  try {
    const checkout = await PolarEmbedCheckout.create(url, {
      theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
    });
    checkout.addEventListener("success", (e) => {
      if (!e.detail.redirect) onPaid();
    });
  } catch {
    window.location.assign(url);
  }
}

function PlanPicker({ plans, onPaid }: { plans: Plan[]; onPaid: () => void }) {
  const { slug } = usePanel();
  const [interval, setInterval] = useState<"month" | "year">("month");
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const plan = plans.find((p) => p.id === planId);
  const [seats, setSeats] = useState(String(plans[0]?.minSeats ?? 1));
  const [error, setError] = useState<string | undefined>();
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!plans.length)
    return (
      <Alert tone="info" title="Henüz paket yok">
        Paketler tanımlanınca burada görünecek.
      </Alert>
    );

  const count = Number(seats);
  const unit = plan ? (interval === "month" ? plan.monthlyPrice : plan.yearlyPrice) : 0;

  async function pay() {
    if (!plan) return;
    if (!Number.isInteger(count) || count < plan.minSeats)
      return setError(`Bu pakette en az ${plan.minSeats} çalışan seçilmeli`);
    setError(undefined);
    setBusy(true);
    const { status, data } = await post<{ url?: string }>(`/v1/tenants/${slug}/billing/checkout`, {
      planId: plan.id,
      interval,
      seats: count,
    });
    setBusy(false);
    if (status === 201 && data.url) return openCheckout(data.url, onPaid);
    if (status === 400 && data.minSeats)
      return setError(`Bu pakette en az ${data.minSeats} çalışan seçilmeli`);
    setAlert(ERRORS[status] ?? "Ödeme sayfası açılamadı, tekrar deneyin.");
  }

  return (
    <section className="flex flex-col gap-5">
      <div
        role="radiogroup"
        aria-label="Ödeme dönemi"
        className="inline-flex w-fit rounded-full bg-surface-muted p-1"
      >
        {(["month", "year"] as const).map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={interval === i}
            onClick={() => setInterval(i)}
            className={cn(
              "h-9 rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
              interval === i
                ? "bg-background text-foreground shadow-(--shadow-control)"
                : "text-foreground-muted",
            )}
          >
            {i === "month" ? "Aylık" : "Yıllık"}
          </button>
        ))}
      </div>

      <div role="radiogroup" aria-label="Paket" className="grid gap-3 md:grid-cols-3">
        {plans.map((p) => {
          const selected = p.id === planId;
          const price = interval === "month" ? p.monthlyPrice : p.yearlyPrice;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => {
                setPlanId(p.id);
                if (Number(seats) < p.minSeats) setSeats(String(p.minSeats));
              }}
              className={cn(
                "flex flex-col gap-2 rounded-card border px-4 py-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                selected
                  ? "border-primary bg-accent-soft/40"
                  : "border-border/70 hover:border-border-strong/60",
              )}
            >
              <span className="font-heading font-semibold">{p.name}</span>
              <span className="text-sm tabular-nums">
                <span className="text-lg font-semibold">{money(price)}</span>
                <span className="text-foreground-muted">
                  {" "}
                  / çalışan / {interval === "month" ? "ay" : "yıl"}
                </span>
              </span>
              {p.description && (
                <span className="text-[13px] text-foreground-muted">{p.description}</span>
              )}
              {p.minSeats > 1 && (
                <span className="text-[12px] text-foreground-muted">
                  En az {p.minSeats} çalışan
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <Field
          label="Çalışan sayısı"
          error={error}
          hint="Personel modülü gelince bu sayı aktif çalışan sayınıza göre güncellenir."
          className="w-64"
        >
          {(p) => (
            <Input
              {...p}
              type="number"
              min={plan?.minSeats ?? 1}
              inputMode="numeric"
              value={seats}
              onChange={(e) => setSeats(e.target.value)}
            />
          )}
        </Field>
        {plan && Number.isInteger(count) && count > 0 && (
          <p className="pb-2 text-sm">
            Toplam <span className="font-semibold tabular-nums">{money(unit * count)}</span>
            <span className="text-foreground-muted">
              {" "}
              / {interval === "month" ? "ay" : "yıl"}, vergiler ödeme sayfasında eklenir
            </span>
          </p>
        )}
      </div>
      {alert && <Alert>{alert}</Alert>}
      <div>
        <Button disabled={busy || !plan} onClick={pay}>
          {busy ? "Ödeme sayfası açılıyor…" : "Ödemeye geç"}
        </Button>
      </div>
    </section>
  );
}
