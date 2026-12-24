import { type CouponTerms, couponSchema, withCoupon } from "@motivera/shared";
import {
  Alert,
  Badge,
  Button,
  DataTable,
  Dialog,
  DialogClose,
  DialogContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  columnHelper,
  facetFilter,
  formatKurus,
  toast,
} from "@motivera/ui";
import { Archive, Plus, Tag } from "@motivera/ui/icons";
import { ArchiveRestore } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useHq } from "../lib/hq";
import { bffPost, fieldErrors, supabase } from "../lib/supabase";

/** One of private.hq_coupons. */
export interface Coupon extends CouponTerms {
  id: string;
  name: string;
  active: boolean;
  by: string | null;
  at: string;
  /** Firms that ever got it. */
  firms: number;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });
const NONE: Coupon[] = [];
const STATUS_OPTIONS = [
  { value: "active", label: "Kullanımda" },
  { value: "archived", label: "Arşivde" },
];
const DURATIONS = {
  once: "Tek ödeme",
  "3": "3 ay",
  "6": "6 ay",
  "12": "12 ay",
  forever: "Süresiz",
};
const durationText = (c: CouponTerms) =>
  c.duration === "months" ? `${c.months} ay` : DURATIONS[c.duration];

/** Tab "İndirim kuponları" of /paketler. */
export function CouponList() {
  const { revision, refresh } = useHq();
  const [coupons, setCoupons] = useState<Coupon[]>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("hq_coupons").then(({ data, error }) => {
      if (cancelled) return;
      setFailed(Boolean(error));
      if (!error) setCoupons(data as Coupon[]);
    });
    return () => {
      cancelled = true;
    };
  }, [revision]);

  const columns = useMemo(() => {
    const h = columnHelper<Coupon>();
    async function setActive(c: Coupon) {
      const { error } = await supabase.rpc("hq_archive_coupon", {
        p_coupon_id: c.id,
        p_active: !c.active,
      });
      if (error) return toast.error("İşlem yapılamadı, tekrar deneyin.");
      refresh();
      toast.success(c.active ? `${c.name} arşivlendi` : `${c.name} yeniden kullanımda`, {
        description: c.active
          ? "Yeni firmaya verilemez. Verilen firmalarda geçerliliği sürer."
          : undefined,
      });
    }
    return [
      h.accessor("name", {
        header: "Kupon",
        enableHiding: false,
        sortFn: "text",
        cell: ({ row }) => (
          <span className="flex min-w-48 flex-col">
            <span className="font-medium [overflow-wrap:anywhere]">{row.original.name}</span>
            <span className="text-[0.8125rem] text-foreground-muted">
              {dateFmt.format(new Date(row.original.at))}
              {row.original.by && `, ${row.original.by}`}
            </span>
          </span>
        ),
      }),
      h.accessor("percent", {
        header: "İndirim",
        cell: ({ getValue }) => <span className="font-medium tabular-nums">%{getValue()}</span>,
      }),
      h.accessor(durationText, { id: "duration", header: "Süre" }),
      h.accessor("firms", {
        header: "Verilen firma",
        cell: ({ getValue }) => <span className="tabular-nums">{getValue()}</span>,
      }),
      h.accessor((c) => (c.active ? "active" : "archived"), {
        id: "status",
        header: "Durum",
        filterFn: facetFilter,
        cell: ({ getValue }) =>
          getValue() === "active" ? (
            <Badge tone="success" dot>
              Kullanımda
            </Badge>
          ) : (
            <Badge dot>Arşivde</Badge>
          ),
      }),
      h.display({
        id: "actions",
        header: () => <span className="sr-only">İşlemler</span>,
        enableHiding: false,
        cell: ({ row }) => {
          const c = row.original;
          return (
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="ghost"
                aria-label={`${c.name}: ${c.active ? "arşivle" : "geri al"}`}
                onClick={() => void setActive(c)}
              >
                {c.active ? <Archive /> : <ArchiveRestore />}
                {c.active ? "Arşivle" : "Geri al"}
              </Button>
            </div>
          );
        },
      }),
    ];
  }, [refresh]);

  if (failed)
    return <Alert title="Kuponlar yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>;
  return (
    <DataTable
      caption="İndirim kuponları"
      data={coupons ?? NONE}
      loading={!coupons}
      columns={columns}
      getRowId={(c) => c.id}
      filters={[{ column: "status", title: "Durum", options: STATUS_OPTIONS }]}
      empty={{
        illustration: "inbox",
        title: "Henüz kupon yok",
        description: "Örneğin ilk 3 ay %20 indirim tanımlayın, sonra seçtiğiniz firmaya verin.",
        action: <NewCoupon />,
      }}
    />
  );
}

const ERRORS: Record<string, string> = {
  network: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  forbidden: "Kupon tanımlama yetkiniz yok.",
  unavailable: "Ödeme altyapısı henüz bağlı değil (Polar anahtarı eksik).",
  polar: "Polar kuponu kabul etmedi, kupon oluşmadı. Biraz sonra tekrar deneyin.",
  polar_unknown:
    "Polar'dan yanıt alınamadı, kupon burada oluşmadı. Biraz sonra tekrar deneyebilirsiniz.",
  polar_scope:
    "Polar anahtarının kupon izni yok. Polar'da anahtara discounts:write iznini ekleyin.",
};

export function NewCoupon() {
  const { refresh } = useHq();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus />
        Yeni kupon
      </Button>
      {open && (
        <CouponDialog
          onClose={() => setOpen(false)}
          onCreated={() => {
            setOpen(false);
            refresh();
          }}
        />
      )}
    </>
  );
}

/** What a month of 10.000 TL becomes: the terms in one sentence. */
function example(c: CouponTerms) {
  const price = formatKurus(withCoupon(1_000_000, c.percent));
  const full = formatKurus(1_000_000);
  return c.duration === "once"
    ? `${full} tutarındaki ilk ödeme ${price} olur, sonrakiler tam fiyattır.`
    : c.duration === "forever"
      ? `${full} tutarındaki her ödeme ${price} olur. Siz geri alana kadar sürer.`
      : `Ayda ${full} ödeyen firma ${c.months} ay boyunca ${price} öder, sonra tam fiyata döner.`;
}

function CouponDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  const [percent, setPercent] = useState("");
  const [duration, setDuration] = useState<keyof typeof DURATIONS>("once");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const months = duration === "once" || duration === "forever" ? null : Number(duration);
  const parsed = couponSchema.safeParse({
    name,
    percent: percent.trim() === "" ? NaN : Number(percent),
    duration: months ? "months" : duration,
    months,
  });

  async function create() {
    setErrors(parsed.success ? {} : fieldErrors(parsed.error.issues));
    if (!parsed.success) return;
    setAlert(null);
    setBusy(true);
    const session = (await supabase.auth.getSession()).data.session;
    const { status, data } = await bffPost<{ error?: string }>(
      "/v1/hq/coupons",
      parsed.data,
      session?.access_token,
    );
    setBusy(false);
    if (status === 201) {
      toast.success(`${parsed.data.name} kuponu hazır`, {
        description: "Firmaya, kendi sayfasındaki Abonelik bölümünden verin.",
      });
      return onCreated();
    }
    if (data.error === "duplicate") return setErrors({ name: "Bu adla bir kupon zaten var" });
    setAlert(ERRORS[data.error ?? ""] ?? "Kupon oluşturulamadı, tekrar deneyin.");
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        icon={Tag}
        title="Yeni kupon"
        description="Kupon yalnızca verdiğiniz firmada geçerlidir, başkası kullanamaz."
        className="max-w-lg"
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={busy}>
                Vazgeç
              </Button>
            </DialogClose>
            <Button disabled={busy} onClick={() => void create()}>
              {busy ? "Oluşturuluyor…" : "Kuponu oluştur"}
            </Button>
          </>
        }
      >
        {alert && <Alert>{alert}</Alert>}
        <Field label="Kupon adı" error={errors.name} hint="Firma bu adı ödeme sayfasında görür.">
          {(p) => (
            <Input
              {...p}
              maxLength={60}
              autoComplete="off"
              placeholder="Örn. Hoş geldiniz indirimi"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="İndirim (%)" error={errors.percent}>
            {(p) => (
              <Input
                {...p}
                type="number"
                inputMode="numeric"
                min={1}
                max={99}
                placeholder="20"
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
              />
            )}
          </Field>
          <Field label="Ne kadar sürsün">
            {(p) => (
              <Select
                value={duration}
                onValueChange={(v) => setDuration(v as keyof typeof DURATIONS)}
              >
                <SelectTrigger {...p}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["once", "3", "6", "12", "forever"] as const).map((k) => (
                    <SelectItem key={k} value={k}>
                      {DURATIONS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
        </div>
        {!errors.percent && Number(percent) >= 1 && Number(percent) <= 99 && (
          <p className="rounded-card border border-border bg-surface px-4 py-3 text-sm">
            {example({
              percent: Math.round(Number(percent)),
              duration: months ? "months" : (duration as "once" | "forever"),
              months,
            })}
          </p>
        )}
        <p className="text-[0.8125rem] text-foreground-muted">
          {(duration === "3" || duration === "6") &&
            "Kartla yıllık ödeyen firmada geçmez, çünkü yıl tek seferde ödenir. "}
          Oran ve süre sonradan değişmez. Farklı bir indirim için yeni kupon oluşturun.
        </p>
      </DialogContent>
    </Dialog>
  );
}
