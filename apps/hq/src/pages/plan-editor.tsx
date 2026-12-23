import {
  CORE_FEATURES,
  FEATURE_PAGES,
  type PlanInput,
  discountOf,
  parseTl,
  periodTotal,
  planSchema,
  tlText,
  yearlyFrom,
} from "@motivera/shared";
import {
  Alert,
  type AnimatedIcon,
  Badge,
  Block,
  blockBodyClass,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Page,
  PlanCard,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  formatKurus,
  toast,
  Rows,
} from "@motivera/ui";
import {
  ArrowLeft,
  Blocks,
  ChartColumn,
  Check,
  Eye,
  Layers,
  Minus,
  Plus,
  Wallet,
  X,
  Lock,
} from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useHq } from "../lib/hq";
import { PLAN_ERRORS, type Plan, QUOTAS, loadPlans, sendPlan } from "../lib/plans";
import { fieldErrors, supabase } from "../lib/supabase";
import { ModuleSelect, featureLabels } from "./module-select";

/** Blank = unlimited (null). */
const parseQuota = (text: string) => (text.trim() === "" ? null : Number(text));
const percentText = (n: number) => n.toLocaleString("tr-TR");
const parsePercent = (text: string) => Number(text.trim().replace(",", ".") || "0");

type TextKey =
  | "name"
  | "tagline"
  | "description"
  | "badge"
  | "monthly"
  | "yearly"
  | "discount"
  | "minSeats"
  | "sortOrder"
  | (typeof QUOTAS)[number][0];
type Form = Record<TextKey, string> & Pick<PlanInput, "features" | "highlights" | "isFeatured">;

function toForm(p: Plan | null): Form {
  return {
    name: p?.name ?? "",
    tagline: p?.tagline ?? "",
    description: p?.description ?? "",
    badge: p?.badge ?? "",
    monthly: p ? tlText(p.monthlyPrice) : "",
    yearly: p ? tlText(p.yearlyPrice) : "",
    discount: percentText(p ? discountOf(p.monthlyPrice, p.yearlyPrice) : 0),
    minSeats: String(p?.minSeats ?? 1),
    sortOrder: String(p?.sortOrder ?? 0),
    storageGb: p?.storageGb?.toString() ?? "",
    smsPerMonth: p?.smsPerMonth?.toString() ?? "",
    flowLimit: p?.flowLimit?.toString() ?? "",
    features: p?.features ?? [],
    highlights: p?.highlights ?? [],
    isFeatured: p?.isFeatured ?? false,
  };
}

const toInput = (f: Form): PlanInput => ({
  name: f.name,
  tagline: f.tagline.trim() || null,
  description: f.description.trim() || null,
  badge: f.badge.trim() || null,
  monthlyPrice: parseTl(f.monthly),
  yearlyPrice: parseTl(f.yearly),
  minSeats: Number(f.minSeats),
  sortOrder: Number(f.sortOrder),
  storageGb: parseQuota(f.storageGb),
  smsPerMonth: parseQuota(f.smsPerMonth),
  flowLimit: parseQuota(f.flowLimit),
  features: f.features,
  highlights: f.highlights,
  isFeatured: f.isFeatured,
});

/** /paketler/yeni (?kaynak=<id> copies one) and /paketler/:planId. */
export function PlanEditorPage() {
  const { planId = "" } = useParams();
  const [params] = useSearchParams();
  const source = planId === "yeni" ? params.get("kaynak") : planId;
  const [loaded, setLoaded] = useState<{ key: string; plan: Plan | null }>();
  const [failed, setFailed] = useState(false);
  const key = `${planId}:${source ?? ""}`;

  useEffect(() => {
    if (!source) return setLoaded({ key, plan: null });
    let live = true;
    setFailed(false);
    loadPlans().then(
      (plans) => {
        if (!live) return;
        const plan = plans.find((p) => p.id === source);
        if (plan) setLoaded({ key, plan });
        else setFailed(true);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [source, key]);

  if (failed)
    return (
      <Page title="Paket" actions={<BackLink />}>
        <Alert title="Paket açılamadı">
          Silinmiş olabilir ya da bağlantı kurulamadı. Paketler listesinden yeniden deneyin.
        </Alert>
      </Page>
    );
  if (loaded?.key !== key)
    return (
      <p role="status" className="sr-only">
        Yükleniyor
      </p>
    );
  const existing = planId === "yeni" ? null : loaded.plan;
  const start =
    loaded.plan && !existing
      ? { ...loaded.plan, name: `${loaded.plan.name} kopyası`.slice(0, 50) }
      : loaded.plan;
  return <Editor key={key} existing={existing} start={toForm(start)} />;
}

const BackLink = () => (
  <Button asChild variant="ghost">
    <Link to="/paketler">
      <ArrowLeft />
      Paketler
    </Link>
  </Button>
);

/** Firms on this package now; null when it cannot be known (no hq.tenants.view, or the request failed). */
function useFirmCount(planId: string | undefined) {
  const canSee = useHq().permissions.has("hq.tenants.view");
  const [count, setCount] = useState<number | null>(planId ? null : 0);
  useEffect(() => {
    if (!planId || !canSee) return;
    let live = true;
    void supabase
      .from("tenant_subscriptions")
      .select("tenant_id", { count: "exact", head: true })
      .eq("plan_id", planId)
      .in("status", ["active", "trialing", "past_due"])
      .then(({ count: n, error }) => {
        if (live && !error) setCount(n);
      });
    return () => {
      live = false;
    };
  }, [planId, canSee]);
  return count;
}

function Editor({ existing, start }: { existing: Plan | null; start: Form }) {
  const { refresh } = useHq();
  const navigate = useNavigate();
  const [saved, setSaved] = useState(start);
  const [form, setForm] = useState(start);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const firms = useFirmCount(existing?.id);

  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const input = toInput(form);
  const closed = existing ? saved.features.filter((f) => !form.features.includes(f)) : [];

  const patch = (next: Partial<Form>) => setForm((f) => ({ ...f, ...next }));
  const text = (key: TextKey) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => patch({ [key]: e.target.value }),
  });

  // Leaving with unsaved work asks first (closing the tab, reloading).
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);

  async function save(confirmed = false) {
    const parsed = planSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return setAlert("Bazı alanları düzeltmeniz gerekiyor.");
    }
    setErrors({});
    setAlert(null);
    if (closed.length > 0 && firms !== 0 && !confirmed) return setConfirming(true);
    setBusy(true);
    const { status, data } = existing
      ? await sendPlan(`/v1/hq/plans/${existing.id}`, parsed.data, "PUT")
      : await sendPlan("/v1/hq/plans", parsed.data);
    setBusy(false);
    setConfirming(false);
    if (status === 400 && data.fields) {
      setErrors(data.fields);
      return setAlert("Bazı alanları düzeltmeniz gerekiyor.");
    }
    if (status !== 200 && status !== 201)
      return setAlert(PLAN_ERRORS[status] ?? "Paket kaydedilemedi, tekrar deneyin.");
    refresh();
    toast.success(existing ? "Paket kaydedildi" : "Paket oluşturuldu", {
      description: parsed.data.name,
    });
    if (existing) setSaved(form);
    else navigate("/paketler");
  }

  return (
    <Page
      title={existing ? saved.name : "Yeni paket"}
      description={
        existing
          ? "Modül değişikliği bu paketi kullanan firmalara hemen yansır. Fiyat değişikliği yalnızca yeni aboneliklere uygulanır."
          : "Paket kaydedilince satışa açılır ve ödeme sayfasında görünür."
      }
      actions={
        <>
          {existing && firms !== null && (
            <Badge>{firms === 0 ? "Henüz kullanan firma yok" : `${firms} firma kullanıyor`}</Badge>
          )}
          <BackLink />
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]"
      >
        <div className="flex min-w-0 flex-col gap-10">
          <Section
            icon={Layers}
            title="Paket"
            about="Alıcının ilk gördüğü ad ve kime uygun olduğu."
          >
            <Field label="Paket adı" error={errors.name}>
              {(p) => <Input {...p} placeholder="Profesyonel" maxLength={50} {...text("name")} />}
            </Field>
            <Field
              label="Kimler için"
              error={errors.tagline}
              hint="Fiyat kartında adın altında durur."
            >
              {(p) => (
                <Input
                  {...p}
                  placeholder="50 kişiye kadar büyüyen ekipler"
                  maxLength={80}
                  {...text("tagline")}
                />
              )}
            </Field>
            <Field
              label="Açıklama"
              error={errors.description}
              hint="Ödeme formunda, ürün adının altında görünür."
            >
              {(p) => <Textarea {...p} rows={2} maxLength={500} {...text("description")} />}
            </Field>
          </Section>

          <Section
            icon={Blocks}
            title="Modüller"
            about="Seçmediğiniz modül firmanın panelinde ve mobil uygulamada kapalı olur. Kapanan modülün verisi silinmez; modül yeniden açılınca kaldığı yerden devam eder."
          >
            <ModuleSelect
              value={form.features}
              onChange={(features) => patch({ features })}
              error={errors.features}
            />
            <p className="text-[0.8125rem] text-foreground-muted">
              <span className="font-medium text-foreground">Her pakette: </span>
              {CORE_FEATURES.join(", ")}
            </p>
          </Section>

          <Section icon={Wallet} title="Fiyat" about="Çalışan başına, vergiler dahil.">
            <Pricing form={form} patch={patch} errors={errors} text={text} />
          </Section>

          <Section
            icon={ChartColumn}
            title="Kotalar"
            about="Boş bırakılan kota sınırsızdır. Kotalar fiyat kartında görünür; aşımı sistem henüz kendiliğinden durdurmuyor."
          >
            <div className="grid gap-4 sm:grid-cols-3">
              {QUOTAS.map(([key, label, unit]) => (
                <Field key={key} label={`${label} (${unit})`} error={errors[key]}>
                  {(p) => (
                    <Input
                      {...p}
                      type="number"
                      min={0}
                      inputMode="numeric"
                      placeholder="Sınırsız"
                      {...text(key)}
                    />
                  )}
                </Field>
              ))}
            </div>
          </Section>

          <Section icon={Eye} title="Sunum" about="Paketin fiyat kartında nasıl öne çıktığı.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Rozet" error={errors.badge} hint="Boşsa görünmez.">
                {(p) => (
                  <Input
                    {...p}
                    placeholder="En çok tercih edilen"
                    maxLength={24}
                    {...text("badge")}
                  />
                )}
              </Field>
              <Field label="Sıra" error={errors.sortOrder} hint="Küçük sayı önce gelir.">
                {(p) => (
                  <Input {...p} type="number" min={0} inputMode="numeric" {...text("sortOrder")} />
                )}
              </Field>
            </div>
            <label className="flex cursor-pointer items-center justify-between gap-4 text-sm">
              <span className="flex flex-col">
                <span className="font-medium">Öne çıkan paket</span>
                <span className="text-[0.8125rem] text-foreground-muted">
                  Kartın çevresi marka rengiyle çizilir.
                </span>
              </span>
              <Switch
                checked={form.isFeatured}
                onCheckedChange={(isFeatured) => patch({ isFeatured })}
              />
            </label>
            <Highlights
              items={form.highlights}
              error={errors.highlights}
              onChange={(highlights) => patch({ highlights })}
            />
          </Section>
        </div>

        <aside className="lg:sticky lg:top-6 lg:-m-1 lg:max-h-[calc(100dvh-12rem)] lg:overflow-y-auto lg:p-1 lg:[scrollbar-width:thin]">
          <Preview plan={input} />
        </aside>

        <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-card bg-background px-5 py-3 shadow-(--shadow-pop) ring-1 ring-border lg:col-span-2">
          <p
            role={alert ? "alert" : "status"}
            className={cn("text-sm", alert ? "font-medium text-danger" : "text-foreground-muted")}
          >
            {alert ??
              (dirty
                ? "Kaydedilmemiş değişiklikler var"
                : existing
                  ? "Bütün değişiklikler kaydedildi"
                  : "Adı, modülleri ve fiyatı girin")}
          </p>
          <div className="flex gap-2">
            {dirty && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setForm(saved);
                  setErrors({});
                  setAlert(null);
                }}
              >
                Geri al
              </Button>
            )}
            <Button type="submit" disabled={busy || (existing !== null && !dirty)}>
              {busy ? "Kaydediliyor…" : existing ? "Kaydet" : "Paketi oluştur"}
            </Button>
          </div>
        </div>
      </form>

      <ConfirmDialog
        icon={<Lock />}
        open={confirming}
        onOpenChange={setConfirming}
        title="Bu özellikler firmalara kapatılsın mı?"
        description={featureLabels(closed)}
        points={[
          firms === null
            ? "Bu paketi kullanan bütün firmalarda hemen kapanır."
            : `Bu paketi kullanan ${firms} firmada hemen kapanır.`,
          "Veriler silinmez; özellik yeniden açılınca geri gelir.",
          "Süren talepler ve onaylar tamamlanır.",
        ]}
        confirmLabel="Kapat ve kaydet"
        busy={busy}
        onConfirm={() => void save(true)}
      />
    </Page>
  );
}

function Section({
  title,
  about,
  icon,
  children,
}: {
  icon: AnimatedIcon;
  title: string;
  about: string;
  children: ReactNode;
}) {
  return (
    <Block title={title} note={about} icon={icon} bodyClassName={blockBodyClass}>
      {children}
    </Block>
  );
}

function Pricing({
  form,
  patch,
  errors,
  text,
}: {
  form: Form;
  patch: (next: Partial<Form>) => void;
  errors: Record<string, string>;
  text: (key: TextKey) => { value: string; onChange: (e: { target: { value: string } }) => void };
}) {
  const [employees, setEmployees] = useState("25");
  const monthly = parseTl(form.monthly);
  const yearly = parseTl(form.yearly);
  const discount = parsePercent(form.discount);
  const known = Number.isFinite(monthly) && Number.isFinite(yearly);
  const off = known ? discountOf(monthly, yearly) : 0;
  const seats = Math.max(0, Math.floor(Number(employees) || 0));
  const minSeats = Number(form.minSeats) || 1;

  const yearlyText = (m: number, d: number) =>
    Number.isFinite(m) && Number.isFinite(d) && d <= 100
      ? { yearly: tlText(yearlyFrom(m, d)) }
      : {};

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Aylık fiyat (₺)" error={errors.monthlyPrice} hint="Örn. 89,90">
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              value={form.monthly}
              onChange={(e) =>
                patch({ monthly: e.target.value, ...yearlyText(parseTl(e.target.value), discount) })
              }
            />
          )}
        </Field>
        <Field
          label="En az çalışan"
          error={errors.minSeats}
          hint="Daha az çalışanı olan firma da bu sayı kadar öder."
        >
          {(p) => <Input {...p} type="number" min={1} inputMode="numeric" {...text("minSeats")} />}
        </Field>
        <Field label="Yıllık ödemede indirim (%)" hint="Yıllık fiyat buna göre hesaplanır.">
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              value={form.discount}
              onChange={(e) =>
                patch({
                  discount: e.target.value,
                  ...yearlyText(monthly, parsePercent(e.target.value)),
                })
              }
            />
          )}
        </Field>
        <Field
          label="Yıllık fiyat (₺)"
          error={errors.yearlyPrice}
          hint="Bir çalışanın on iki aylık ücreti. Elle yazarsanız indirim yeniden hesaplanır."
        >
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              value={form.yearly}
              onChange={(e) => {
                const y = parseTl(e.target.value);
                patch({
                  yearly: e.target.value,
                  ...(Number.isFinite(y) &&
                    Number.isFinite(monthly) && { discount: percentText(discountOf(monthly, y)) }),
                });
              }}
            />
          )}
        </Field>
      </div>

      {known && monthly > 0 && yearly < monthly * 2 && (
        <Alert title="Yıllık fiyat çok düşük görünüyor">
          Yıllık fiyat, iki aylık ücretten az. Aylık karşılığını yazdıysanız on iki ile çarpın.
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="mt-2 flex"
            onClick={() =>
              patch({
                yearly: tlText(yearly * 12),
                discount: percentText(discountOf(monthly, yearly * 12)),
              })
            }
          >
            {formatKurus(yearly * 12)} yap
          </Button>
        </Alert>
      )}
      {known && off < 0 && (
        <Alert title="Yıllık ödeme aylıktan pahalı">
          On iki aylık ücret {formatKurus(monthly * 12)}, yıllık fiyat {formatKurus(yearly)}.
        </Alert>
      )}

      {known && (
        <div className="flex flex-col gap-3 rounded-card bg-surface-muted px-5 py-4">
          <label className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm font-medium">
            <Input
              type="number"
              min={1}
              inputMode="numeric"
              className="w-24"
              value={employees}
              onChange={(e) => setEmployees(e.target.value)}
            />
            çalışanı olan firma ne öder?
          </label>
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <Sum label="Aylık ödemede" value={periodTotal(monthly, seats, minSeats)} unit="ay" />
            <Sum label="Yıllık ödemede" value={periodTotal(yearly, seats, minSeats)} unit="yıl" />
            <Sum
              label="Yıllığın kazancı"
              value={periodTotal(monthly * 12 - yearly, seats, minSeats)}
              unit="yıl"
            />
          </dl>
          {seats < minSeats && (
            <p className="text-[0.8125rem] text-foreground-muted">
              Paketin alt sınırı {minSeats} çalışan; ücret buna göre hesaplandı.
            </p>
          )}
        </div>
      )}
    </>
  );
}

function Sum({ label, value, unit }: { label: string; value: number; unit: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[0.8125rem] text-foreground-muted">{label}</dt>
      <dd className="font-heading text-lg font-semibold tabular-nums">
        {formatKurus(value)}
        <span className="font-sans text-[0.8125rem] font-normal text-foreground-muted">
          {" "}
          / {unit}
        </span>
      </dd>
    </div>
  );
}

const SUGGESTIONS = [
  "Öncelikli destek",
  "Kurulum ve veri aktarımı desteği",
  "Canlı kullanıcı eğitimi",
  "Size özel müşteri temsilcisi",
];

/** Extra lines of the price card that are not modules: services the team really gives. */
function Highlights({
  items,
  error,
  onChange,
}: {
  items: string[];
  error?: string;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const full = items.length >= 8;
  function add(line: string) {
    const t = line.trim();
    if (!t || full || items.includes(t)) return;
    onChange([...items, t]);
    setDraft("");
  }
  return (
    <div className="flex flex-col gap-3">
      <Field
        label="Ek ayrıcalıklar"
        error={error}
        hint="Kartta modüllerden önce sıralanır. Yalnızca gerçekten vereceğiniz hizmetleri yazın; alıcı için söz sayılır."
      >
        {(p) => (
          <div className="flex gap-2">
            <Input
              {...p}
              maxLength={80}
              disabled={full}
              placeholder={full ? "En fazla 8 madde" : "Öncelikli destek"}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                add(draft);
              }}
            />
            <Button
              type="button"
              variant="secondary"
              disabled={full || !draft.trim()}
              onClick={() => add(draft)}
            >
              Ekle
            </Button>
          </div>
        )}
      </Field>
      {items.length > 0 && (
        <div className="rounded-control border border-border p-1">
          <Rows>
            {items.map((t) => (
              <li
                key={t}
                className="flex items-center justify-between gap-3 py-1.5 pr-2 pl-4 text-sm"
              >
                <span className="min-w-0 break-words">{t}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`${t} maddesini sil`}
                  onClick={() => onChange(items.filter((i) => i !== t))}
                >
                  <X />
                </Button>
              </li>
            ))}
          </Rows>
        </div>
      )}
      {!full && SUGGESTIONS.some((s) => !items.includes(s)) && (
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.filter((s) => !items.includes(s)).map((s) => (
            <Button key={s} type="button" variant="secondary" size="sm" onClick={() => add(s)}>
              <Plus />
              {s}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The package as the buyer sees it, and what it opens in the firm's menu. */
function Preview({ plan }: { plan: PlanInput }) {
  const [tab, setTab] = useState("card");
  const [yearly, setYearly] = useState(false);
  const shown = {
    ...plan,
    monthlyPrice: plan.monthlyPrice || 0,
    yearlyPrice: plan.yearlyPrice || 0,
  };
  return (
    <Tabs value={tab} onValueChange={setTab}>
      <TabsList aria-label="Önizleme">
        <TabsTrigger value="card">Fiyat kartı</TabsTrigger>
        <TabsTrigger value="panel">Firma paneli</TabsTrigger>
      </TabsList>
      <TabsContent value="card" className="flex flex-col gap-3">
        <label className="flex cursor-pointer items-center justify-end gap-2 text-sm">
          Yıllık fiyatı göster
          <Switch checked={yearly} onCheckedChange={setYearly} />
        </label>
        <PlanCard plan={shown} interval={yearly ? "year" : "month"} />
      </TabsContent>
      <TabsContent value="panel">
        <div className="flex flex-col gap-3 rounded-card p-5 ring-1 ring-border">
          <p className="text-sm text-foreground-muted">
            Bu paketteki firmanın menüsünde açılan sayfalar. Personel, Organizasyon, Roller ve firma
            ayarları her zaman açıktır.
          </p>
          <ul className="flex flex-col">
            {Object.entries(FEATURE_PAGES).map(([to, p]) => {
              const open = plan.features.includes(p.feature);
              return (
                <li
                  key={to}
                  className={cn(
                    "flex h-9 items-center justify-between gap-3 text-sm",
                    open ? "font-medium" : "text-foreground-muted",
                  )}
                >
                  <span className="flex items-center gap-2.5">
                    {open ? (
                      <Check aria-hidden className="size-4 text-primary" />
                    ) : (
                      <Minus aria-hidden className="size-4" />
                    )}
                    {p.label}
                  </span>
                  {!open && <span className="text-[0.8125rem]">Kapalı</span>}
                </li>
              );
            })}
          </ul>
        </div>
      </TabsContent>
    </Tabs>
  );
}
