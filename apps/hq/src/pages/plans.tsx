import { type PlanInput, planSchema } from "@motivera/shared";
import {
  Alert,
  Badge,
  Button,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  Input,
  Page,
  Sheet,
  Textarea,
  columnHelper,
  facetFilter,
  toast,
} from "@motivera/ui";
import { Archive, ArchiveRestore, MoreHorizontal, Pencil, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useHq } from "../lib/hq";
import { bffPost, fieldErrors, supabase } from "../lib/supabase";

interface Plan extends PlanInput {
  id: string;
  isActive: boolean;
}

const tl = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
/** kuruş → "₺89,00" */
const money = (kurus: number) => tl.format(kurus / 100);

async function loadPlans(): Promise<Plan[]> {
  const { data, error } = await supabase
    .from("plans")
    .select(
      "id, name, description, monthly_price, yearly_price, min_seats, storage_gb, sms_per_month, voice_minutes_per_month, flow_limit, is_active",
    )
    .order("monthly_price");
  if (error) throw error;
  return (data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    monthlyPrice: p.monthly_price,
    yearlyPrice: p.yearly_price,
    minSeats: p.min_seats,
    storageGb: p.storage_gb,
    smsPerMonth: p.sms_per_month,
    voiceMinutesPerMonth: p.voice_minutes_per_month,
    flowLimit: p.flow_limit,
    isActive: p.is_active,
  }));
}

const QUOTAS = [
  ["storageGb", "Depolama", "GB"],
  ["smsPerMonth", "SMS", "/ ay"],
  ["voiceMinutesPerMonth", "Sesli arama", "dk / ay"],
  ["flowLimit", "Akış", "adet"],
] as const;

const quotaText = (v: number | null, unit: string) =>
  v === null ? "Sınırsız" : `${v.toLocaleString("tr-TR")} ${unit}`;

type Answer = { error?: string; fields?: Record<string, string> };
const ERRORS: Record<number, string> = {
  0: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  401: "Oturumunuz sona erdi. Yeniden giriş yapın.",
  403: "Paketleri yönetme yetkiniz yok.",
  404: "Paket bulunamadı. Sayfayı yenileyin.",
  409: "Bu adla bir paket zaten var.",
  502: "Polar'a ulaşılamadı; değişiklik kaydedilmedi. Biraz sonra tekrar deneyin.",
  503: "Ödeme altyapısı henüz bağlı değil (Polar anahtarı eksik).",
};

async function send(path: string, body: unknown, method: "POST" | "PUT" = "POST") {
  const { data } = await supabase.auth.getSession();
  return bffPost<Answer>(path, body, data.session?.access_token, method);
}

/** /paketler — packages: per-employee price, quotas; each saves to Polar as monthly + yearly product. */
export function PlansPage() {
  const hq = useHq();
  const [plans, setPlans] = useState<Plan[] | undefined>();
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<Plan | "new" | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadPlans().then(
      (p) => {
        if (cancelled) return;
        setPlans(p);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows after every change
  }, [hq]);

  const columns = useMemo(() => {
    const h = columnHelper<Plan>();
    return [
      h.accessor("name", {
        header: "Paket",
        enableHiding: false,
        sortFn: "text",
        cell: ({ row }) => (
          <div className="flex min-w-48 flex-col">
            <span className="font-medium text-foreground">{row.original.name}</span>
            {row.original.description && (
              <span className="line-clamp-1 text-[13px] text-foreground-muted">
                {row.original.description}
              </span>
            )}
          </div>
        ),
      }),
      h.accessor("monthlyPrice", {
        header: "Aylık / kişi",
        cell: ({ getValue }) => <span className="tabular-nums">{money(getValue())}</span>,
      }),
      h.accessor("yearlyPrice", {
        header: "Yıllık / kişi",
        cell: ({ row }) => {
          const p = row.original;
          const full = p.monthlyPrice * 12;
          const off = full > 0 ? Math.round((1 - p.yearlyPrice / full) * 100) : 0;
          return (
            <span className="flex flex-col tabular-nums">
              {money(p.yearlyPrice)}
              {off > 0 && (
                <span className="text-[12px] text-foreground-muted">
                  aylığa göre %{off} indirim
                </span>
              )}
            </span>
          );
        },
      }),
      h.accessor("minSeats", {
        header: "En az",
        cell: ({ getValue }) => <span className="tabular-nums">{getValue()} kişi</span>,
      }),
      h.display({
        id: "quotas",
        header: "Kotalar",
        cell: ({ row }) => (
          <ul className="flex min-w-44 flex-col text-[13px] text-foreground-muted">
            {QUOTAS.map(([key, label, unit]) => (
              <li key={key}>
                {label}:{" "}
                <span className="text-foreground">{quotaText(row.original[key], unit)}</span>
              </li>
            ))}
          </ul>
        ),
      }),
      h.accessor((p) => (p.isActive ? "active" : "archived"), {
        id: "status",
        header: "Durum",
        filterFn: facetFilter,
        cell: ({ getValue }) =>
          getValue() === "active" ? (
            <Badge tone="success" dot>
              Satışta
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
          const p = row.original;
          return (
            <div className="flex justify-end">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`${p.name} için işlemler`}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setEditing(p)}>
                    <Pencil />
                    Düzenle
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void setActive(p, !p.isActive, hq.refresh)}>
                    {p.isActive ? <Archive /> : <ArchiveRestore />}
                    {p.isActive ? "Arşivle" : "Satışa geri al"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      }),
    ];
  }, [hq.refresh]);

  const addButton = (
    <Button onClick={() => setEditing("new")}>
      <Plus />
      Yeni paket
    </Button>
  );

  return (
    <Page
      title="Paketler"
      description="Çalışan başı aylık ve yıllık fiyat, kotalar. Her paket Polar'da aylık ve yıllık ürün olarak tutulur; fiyat değişikliği mevcut abonelikleri etkilemez."
      actions={addButton}
    >
      {failed && (
        <Alert title="Paketler yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      <DataTable
        caption="Paketler"
        data={plans ?? NO_PLANS}
        loading={!plans && !failed}
        columns={columns}
        getRowId={(p) => p.id}
        filters={[{ column: "status", title: "Durum", options: STATUS_OPTIONS }]}
        empty={{
          illustration: "people",
          title: "Henüz paket yok",
          description:
            "Başlangıç, Profesyonel ve Kurumsal gibi paketleri fiyat ve kotalarıyla tanımlayın.",
          action: addButton,
        }}
      />
      <PlanSheet plan={editing} onClose={() => setEditing(null)} />
    </Page>
  );
}

const NO_PLANS: Plan[] = [];
const STATUS_OPTIONS = [
  { value: "active", label: "Satışta" },
  { value: "archived", label: "Arşivde" },
];

async function setActive(p: Plan, active: boolean, refresh: () => void) {
  const { status } = await send(`/v1/hq/plans/${p.id}/active`, { active });
  if (status !== 200) return toast.error(ERRORS[status] ?? "İşlem yapılamadı, tekrar deneyin.");
  refresh();
  toast.success(active ? `${p.name} yeniden satışta` : `${p.name} arşivlendi`, {
    description: active ? undefined : "Mevcut abonelikler sürer; yeni ödemede sunulmaz.",
  });
}

/** "89,90" / "1.250" → kuruş; NaN when not a number. */
function parseTl(text: string) {
  const n = Number(text.trim().replace(/\./g, "").replace(",", "."));
  return text.trim() === "" ? NaN : Math.round(n * 100);
}
const tlText = (kurus: number) =>
  (kurus / 100).toLocaleString("tr-TR", { minimumFractionDigits: 2 });
/** Blank = unlimited (null). */
const parseQuota = (text: string) => (text.trim() === "" ? null : Number(text));

type Form = Record<
  "name" | "description" | "monthly" | "yearly" | "minSeats" | (typeof QUOTAS)[number][0],
  string
>;

function toForm(p: Plan | null): Form {
  return {
    name: p?.name ?? "",
    description: p?.description ?? "",
    monthly: p ? tlText(p.monthlyPrice) : "",
    yearly: p ? tlText(p.yearlyPrice) : "",
    minSeats: String(p?.minSeats ?? 1),
    storageGb: p?.storageGb?.toString() ?? "",
    smsPerMonth: p?.smsPerMonth?.toString() ?? "",
    voiceMinutesPerMonth: p?.voiceMinutesPerMonth?.toString() ?? "",
    flowLimit: p?.flowLimit?.toString() ?? "",
  };
}

function PlanSheet({ plan, onClose }: { plan: Plan | "new" | null; onClose: () => void }) {
  const { refresh } = useHq();
  const existing = plan && plan !== "new" ? plan : null;
  const [form, setForm] = useState<Form>(() => toForm(null));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!plan) return;
    setForm(toForm(plan === "new" ? null : plan));
    setErrors({});
    setAlert(null);
  }, [plan]);

  const set = (key: keyof Form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function save() {
    const input = {
      name: form.name,
      description: form.description.trim() || null,
      monthlyPrice: parseTl(form.monthly),
      yearlyPrice: parseTl(form.yearly),
      minSeats: Number(form.minSeats),
      storageGb: parseQuota(form.storageGb),
      smsPerMonth: parseQuota(form.smsPerMonth),
      voiceMinutesPerMonth: parseQuota(form.voiceMinutesPerMonth),
      flowLimit: parseQuota(form.flowLimit),
    };
    const parsed = planSchema.safeParse(input);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error.issues));
    setErrors({});
    setBusy(true);
    const { status, data } = existing
      ? await send(`/v1/hq/plans/${existing.id}`, parsed.data, "PUT")
      : await send("/v1/hq/plans", parsed.data);
    setBusy(false);
    if (status === 400 && data.fields) return setErrors(data.fields);
    if (status !== 200 && status !== 201)
      return setAlert(ERRORS[status] ?? "Paket kaydedilemedi, tekrar deneyin.");
    onClose();
    refresh();
    toast.success(existing ? "Paket güncellendi" : "Paket oluşturuldu", {
      description: parsed.data.name,
    });
  }

  const priceHint = "Çalışan başı, KDV hariç. Örn. 89,90";
  return (
    <Sheet
      open={plan !== null}
      onOpenChange={(o) => !o && onClose()}
      title={existing ? "Paketi düzenle" : "Yeni paket"}
      description={
        existing
          ? "Fiyat değişikliği yeni ödemelere uygulanır; mevcut abonelikler eski fiyatla sürer."
          : "Kaydedince Polar'da aylık ve yıllık ürün oluşturulur."
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button disabled={busy} onClick={save}>
            {busy ? "Kaydediliyor…" : "Kaydet"}
          </Button>
        </>
      }
    >
      {alert && <Alert>{alert}</Alert>}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="flex flex-col gap-4"
      >
        <Field label="Paket adı" error={errors.name}>
          {(p) => (
            <Input {...p} placeholder="Profesyonel" value={form.name} onChange={set("name")} />
          )}
        </Field>
        <Field label="Açıklama" error={errors.description} hint="Ödeme sayfasında görünür.">
          {(p) => (
            <Textarea
              {...p}
              rows={2}
              maxLength={500}
              placeholder="50 kişiye kadar büyüyen ekipler için"
              value={form.description}
              onChange={set("description")}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Aylık fiyat (₺)" error={errors.monthlyPrice} hint={priceHint}>
            {(p) => (
              <Input {...p} inputMode="decimal" value={form.monthly} onChange={set("monthly")} />
            )}
          </Field>
          <Field
            label="Yıllık fiyat (₺)"
            error={errors.yearlyPrice}
            hint="Çalışan başı, bir yıllık."
          >
            {(p) => (
              <Input {...p} inputMode="decimal" value={form.yearly} onChange={set("yearly")} />
            )}
          </Field>
          <Field
            label="En az kişi"
            error={errors.minSeats}
            hint="Bundan az çalışan için de bu kadar ücret alınır."
          >
            {(p) => (
              <Input
                {...p}
                type="number"
                min={1}
                inputMode="numeric"
                value={form.minSeats}
                onChange={set("minSeats")}
              />
            )}
          </Field>
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-medium">Kotalar</legend>
          <p className="-mt-1 text-[13px] text-foreground-muted">Boş bırakılan kota sınırsızdır.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            {QUOTAS.map(([key, label, unit]) => (
              <Field key={key} label={`${label} (${unit})`} error={errors[key]}>
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    min={0}
                    inputMode="numeric"
                    placeholder="Sınırsız"
                    value={form[key]}
                    onChange={set(key)}
                  />
                )}
              </Field>
            ))}
          </div>
        </fieldset>
      </form>
    </Sheet>
  );
}
