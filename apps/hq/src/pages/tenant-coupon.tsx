import { type CouponTerms, couponFits, couponText } from "@motivera/shared";
import {
  Alert,
  Badge,
  type BadgeTone,
  Block,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  IconTile,
  cn,
} from "@motivera/ui";
import { Tag, Undo2 } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import type { Coupon } from "./coupons";
import { ReasonDialog, ReasonField, reasonError } from "./reason-dialog";
import { tenantCall } from "./tenant-card";
import { type Tenant, localDay } from "./tenants";
import { type Billing, dayText, useBillingAction } from "./transfer-dialog";

/** Answer of private.hq_tenant_coupon: the coupon while it still counts. Days are yyyy-mm-dd. */
export interface TenantCoupon extends CouponTerms {
  name: string;
  reason: string;
  by: string | null;
  at: string;
  /** waiting: nothing paid with it yet; card, transfer: in use; missed: the firm pays by card without it. */
  state: "waiting" | "card" | "transfer" | "missed";
  since: string | null;
  /** First day without it; null while unknown or without an end. */
  until: string | null;
}

const setCoupon = (args: Record<string, unknown>) =>
  tenantCall(args.p_tenant_id, "coupon", { couponId: args.p_coupon_id, reason: args.p_reason });

const day = (at: string) => dayText(localDay(at));

/** Where the coupon stands, for a badge and one sentence. */
function standing(c: TenantCoupon): { label: string; tone: BadgeTone; text: string } {
  const today = localDay(new Date().toISOString());
  if (c.state === "waiting")
    return {
      label: "Ödeme bekliyor",
      tone: "accent",
      text: "Firmanın sonraki ödemesinde düşülür, kartla da havaleyle de.",
    };
  if (c.state === "missed")
    return {
      label: "Kullanılmadı",
      tone: "warning",
      text: "Firma kartla kuponsuz ödüyor. Kuponu yeniden verirseniz sonraki ödemesinden başlar.",
    };
  const starts = c.since && c.since > today ? `${dayText(c.since)} günkü ödemede ` : "";
  return {
    label: starts ? "Sırada" : "Kullanılıyor",
    tone: starts ? "accent" : "success",
    text:
      c.duration === "once"
        ? `${starts}bir kez düşülür.`.replace(/^b/, "B")
        : `${starts && `${starts}başlar. `}${c.until ? `${dayText(c.until)} gününe kadar sürer, sonra tam fiyata döner.` : "Siz geri alana kadar her ödemede düşülür."}`,
  };
}

/** The firm's discount coupon: what it has, and giving, changing or taking it back. */
export function CouponBlock({
  tenant,
  billing,
  coupon,
  canManage,
}: {
  tenant: Tenant;
  billing: Billing;
  coupon: TenantCoupon | null;
  canManage: boolean;
}) {
  const [dialog, setDialog] = useState<"give" | "remove" | null>(null);
  const s = billing.subscription;
  const card =
    s?.provider === "polar" && ["active", "trialing", "past_due"].includes(s.status) ? s : null;
  // The BFF refuses both: an open payment keeps its amount, an ending subscription has no next one.
  const blocked =
    card?.status === "past_due"
      ? "Bekleyen kart ödemesi alınınca kuponu değiştirebilirsiniz."
      : card?.canceling
        ? "Abonelik dönem sonunda bitiyor. Kupon için önce iptali geri alın."
        : null;
  if (!coupon && (!canManage || blocked)) return null;
  const at = coupon && standing(coupon);
  return (
    <Block
      title="İndirim kuponu"
      icon={Tag}
      note={coupon ? undefined : "Bu firmaya özel indirim yok."}
      action={
        at ? (
          <Badge tone={at.tone} dot>
            {at.label}
          </Badge>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => setDialog("give")}>
            <Tag />
            Kupon ver
          </Button>
        )
      }
      bodyClassName={coupon ? "flex flex-col gap-4 p-4 sm:p-5" : "hidden"}
    >
      {coupon && at && (
        <>
          <div className="flex items-start gap-3">
            <IconTile icon={Tag} tone={coupon.state === "missed" ? "warning" : "neutral"} />
            <div className="min-w-0 text-[0.8125rem] text-foreground-muted">
              <p className="font-heading text-base font-semibold text-foreground [overflow-wrap:anywhere]">
                {coupon.name}
              </p>
              <p className="text-sm text-foreground">{couponText(coupon)}</p>
              <p className="mt-1">{at.text}</p>
              <p className="mt-1 [overflow-wrap:anywhere]">
                {day(coupon.at)} günü verildi{coupon.by && `, ${coupon.by}`}. {coupon.reason}
              </p>
            </div>
          </div>
          {canManage && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-4">
              {blocked ? (
                <p className="text-[0.8125rem] text-foreground-muted">{blocked}</p>
              ) : (
                <>
                  <Button variant="secondary" onClick={() => setDialog("give")}>
                    {coupon.state === "missed" ? "Yeniden ver" : "Kuponu değiştir"}
                  </Button>
                  <Button variant="ghost" onClick={() => setDialog("remove")}>
                    <Undo2 />
                    Geri al
                  </Button>
                </>
              )}
            </div>
          )}
        </>
      )}
      {dialog === "give" && (
        <GiveDialog tenant={tenant} card={card} current={coupon} onClose={() => setDialog(null)} />
      )}
      {dialog === "remove" && coupon && (
        <ReasonDialog
          title={`${coupon.name} kuponu geri alınsın mı?`}
          icon={<Undo2 />}
          points={[
            card
              ? card.ends_at
                ? `Firma ${day(card.ends_at)} günkü kart ödemesinden başlayarak tam fiyat öder.`
                : "Firma sonraki kart ödemesinden başlayarak tam fiyat öder."
              : "Firma sonraki ödemesinde tam fiyat öder.",
            "İndirimle yapılmış ödemeler değişmez, fark istenmez.",
            "Firmaya bildirim gitmez. Söz verdiyseniz önce haber verin.",
          ]}
          placeholder="Örn. kampanya koşulu sağlanmadı"
          confirmLabel="Kuponu geri al"
          fn={setCoupon}
          args={(reason) => ({ p_tenant_id: tenant.id, p_coupon_id: null, p_reason: reason })}
          done={`${tenant.name}: kupon geri alındı`}
          onClose={() => setDialog(null)}
        />
      )}
    </Block>
  );
}

function GiveDialog({
  tenant,
  card,
  current,
  onClose,
}: {
  tenant: Tenant;
  card: Billing["subscription"];
  current: TenantCoupon | null;
  onClose: () => void;
}) {
  const { permissions } = useHq();
  const { busy, run } = useBillingAction();
  const [coupons, setCoupons] = useState<Coupon[]>();
  const [chosen, setChosen] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [alert, setAlert] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("hq_coupons").then(({ data, error }) => {
      if (cancelled) return;
      if (error) setAlert("Kuponlar yüklenemedi. Pencereyi kapatıp tekrar açın.");
      else setCoupons((data as Coupon[]).filter((c) => c.active));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function give() {
    const next = {
      coupon: chosen ? undefined : "Bir kupon seçin",
      reason: reasonError(reason),
    };
    setErrors(next);
    if (Object.values(next).some(Boolean)) return;
    const failure = await run(
      setCoupon,
      { p_tenant_id: tenant.id, p_coupon_id: chosen, p_reason: reason.trim() },
      `${tenant.name}: kupon verildi`,
    );
    if (failure) setAlert(failure);
    else onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        icon={Tag}
        title={current ? "Kuponu değiştir" : "Kupon ver"}
        description={`Yalnızca ${tenant.name} için geçerli olur.`}
        className="max-w-lg"
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={busy}>
                Vazgeç
              </Button>
            </DialogClose>
            <Button disabled={busy || !coupons?.length} onClick={() => void give()}>
              {busy ? "Kaydediliyor…" : "Kuponu ver"}
            </Button>
          </>
        }
      >
        {alert && <Alert>{alert}</Alert>}
        {!coupons && !alert && (
          <p role="status" className="text-sm text-foreground-muted">
            Kuponlar yükleniyor…
          </p>
        )}
        {coupons?.length === 0 && (
          <Alert tone="info" title="Kullanımda kupon yok">
            {permissions.has("hq.plans.manage") ? (
              <Link
                to="/paketler?bolum=kuponlar"
                className="font-medium text-primary underline underline-offset-4"
              >
                Paketler sayfasında kupon oluşturun
              </Link>
            ) : (
              "Paketleri yönetme yetkisi olan bir ekip arkadaşınızdan kupon oluşturmasını isteyin."
            )}
          </Alert>
        )}
        {coupons && coupons.length > 0 && (
          <>
            <div>
              <div role="radiogroup" aria-label="Kupon" className="flex flex-col gap-2">
                {coupons.map((c) => {
                  const fits = !card || couponFits(c, card.interval);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={c.id === chosen}
                      disabled={!fits}
                      onClick={() => setChosen(c.id)}
                      className={cn(
                        "flex flex-col gap-0.5 rounded-card border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60",
                        c.id === chosen
                          ? "border-primary bg-surface"
                          : "border-border enabled:hover:border-border-strong/60",
                      )}
                    >
                      <span className="font-heading font-semibold [overflow-wrap:anywhere]">
                        {c.name}
                      </span>
                      <span className="text-[0.8125rem] text-foreground-muted">
                        {couponText(c)}
                        {!fits && ". Firma yıllık ödediği için verilemez"}
                      </span>
                    </button>
                  );
                })}
              </div>
              {errors.coupon && (
                <p role="alert" className="mt-1.5 text-[0.8125rem] font-medium text-danger">
                  {errors.coupon}
                </p>
              )}
            </div>
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
              <li>
                {card
                  ? card.ends_at
                    ? `İndirim ${day(card.ends_at)} günkü kart ödemesinde başlar. Alınmış ödemeler değişmez.`
                    : "İndirim sonraki kart ödemesinde başlar. Alınmış ödemeler değişmez."
                  : "Firma kartla öderse ödeme sayfasında, havale gönderirse gireceğiniz sonraki ödemede düşülür."}
              </li>
              {current && <li>{current.name} kuponunun yerine geçer.</li>}
              <li>Firma sahibi kuponu Abonelik sayfasında görür, gerekçenizi görmez.</li>
            </ul>
            <ReasonField
              value={reason}
              onChange={setReason}
              error={errors.reason}
              placeholder="Örn. fuarda söz verilen ilk 3 ay indirimi"
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
