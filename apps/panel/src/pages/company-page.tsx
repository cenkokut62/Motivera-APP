import { dateLocale, t } from "@motivera/ui/i18n";
import {
  COMPANY_TYPES,
  HAZARD_CLASSES,
  PROVINCES,
  SECTORS,
  TENANT_PROFILE_DIGITS,
  TENANT_PROFILE_FIELDS,
  TENANT_PROFILE_LABELS,
  TENANT_PROFILE_LENGTHS,
  TENANT_PROFILE_SECTIONS,
  type TenantProfile,
  type TenantProfileField,
  fold,
  isValidNationalId,
  profileDigits,
  suggestTenantSlug,
  tenantProfileSchema,
  tenantProfileText,
  tenantSlugSchema,
} from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  blockBodyClass,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Page,
  PhoneInput,
  SearchSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import {
  CopyButton,
  SECTION_ICONS,
  TenantLogo,
  TenantProfileDetails,
  profileProgress,
} from "@motivera/ui/tenant-profile";
import { ImageUp } from "lucide-react";
import { BookText, House, Link2, ShieldCheck, Trash2 } from "@motivera/ui/icons";
import { type FormEvent, Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useList } from "../lib/lists";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { RequireTwoFactorCard } from "./two-factor";
import { supportMode } from "../lib/support-mode";
import { logoUrl } from "../lib/tenant";
import { ApiKeysCard } from "./api-keys-card";
import { OwnerCard } from "./owner-card";
import { QuietHoursCard } from "./quiet-hours-card";
import { RetentionCard } from "./retention-card";

const HOST = "panel.motivera.app";
const NONE = "none";
const PANEL = "mt-8 flex flex-col gap-10 data-[state=inactive]:hidden";
const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" });

interface OldSlug {
  slug: string;
  redirects_until: string;
}
interface Loaded {
  profile: TenantProfile;
  oldSlugs: OldSlug[];
  logo?: string;
}
type Draft = Record<TenantProfileField | "name", string>;

const toDraft = (name: string, p: TenantProfile) =>
  ({
    name,
    ...Object.fromEntries(TENANT_PROFILE_FIELDS.map((f) => [f, String(p[f] ?? "")])),
  }) as Draft;

async function loadCompany(tenantId: string): Promise<Loaded> {
  const [profile, old] = await Promise.all([
    supabase.from("tenant_profiles").select("*").eq("tenant_id", tenantId).single<TenantProfile>(),
    supabase
      .from("tenant_old_slugs")
      .select("slug, redirects_until")
      .eq("tenant_id", tenantId)
      .gt("redirects_until", new Date().toISOString())
      .order("retired_at", { ascending: false })
      .returns<OldSlug[]>(),
  ]);
  if (profile.error) throw profile.error;
  if (old.error) throw old.error;
  return {
    profile: profile.data,
    oldSlugs: old.data,
    logo: await logoUrl(profile.data.logo_path),
  };
}

/** /:slug/firma — the firm's profile, logo and panel address. */
export function CompanyPage() {
  const panel = usePanel();
  const canEdit = panel.permissions.has("settings.edit");
  const [data, setData] = useState<Loaded>();
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await loadCompany(panel.tenantId));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [panel.tenantId]);
  useEffect(() => {
    void load();
  }, [load, panel.revision]);

  return (
    <Page
      title={t("Firma profili")}
      description={t(
        "Firmanızın kimliği: logo, resmi bilgiler, iletişim ve panel adresi. Bu bilgileri panel kullanıcılarınız ve Motivera ekibi görür.",
      )}
    >
      {failed && !data && (
        <Alert title={t("Firma profili yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      )}
      {data && (
        <Tabs defaultValue="info" className="flat settings">
          <TabsList>
            <TabsTrigger value="info" icon={<House />}>
              {t("Firma bilgileri")}
            </TabsTrigger>
            <TabsTrigger value="access" icon={<ShieldCheck />}>
              {t("Erişim ve güvenlik")}
            </TabsTrigger>
            <TabsTrigger value="rules" icon={<BookText />}>
              {t("Kurallar")}
            </TabsTrigger>
          </TabsList>
          {/* All stay mounted: a half-typed form must survive a look at another tab. */}
          <TabsContent forceMount value="info" className={PANEL}>
            <Identity data={data} canEdit={canEdit} onChange={load} />
            {canEdit ? (
              <ProfileForm profile={data.profile} onSaved={load} />
            ) : (
              <TenantProfileDetails profile={data.profile} />
            )}
            <AddressCard data={data} />
          </TabsContent>
          <TabsContent forceMount value="access" className={PANEL}>
            {canEdit && !supportMode && <RequireTwoFactorCard />}
            <OwnerCard />
            <ApiKeysCard />
          </TabsContent>
          <TabsContent forceMount value="rules" className={PANEL}>
            <RetentionCard />
            {canEdit && <QuietHoursCard />}
          </TabsContent>
        </Tabs>
      )}
    </Page>
  );
}

/** Whole image inside 512 px, transparency kept; encoded in the browser. */
export async function fitLogo(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 512 / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  // PNG: the logo also travels inside e-mails, and some mail programs do not show WebP.
  return new Promise((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(new Error("encode"))), "image/png"),
  );
}

export async function saveLogo(tenantId: string, blob: Blob | null, old: string | null) {
  const logos = supabase.storage.from("logos");
  let path: string | null = null;
  if (blob) {
    path = `${tenantId}/${crypto.randomUUID()}.${blob.type === "image/webp" ? "webp" : "png"}`;
    const up = await logos.upload(path, blob, { contentType: blob.type });
    if (up.error) throw up.error;
  }
  const { data, error } = await supabase
    .from("tenant_profiles")
    .update({ logo_path: path })
    .eq("tenant_id", tenantId)
    .select("tenant_id");
  if (error || !data.length) {
    if (path) await logos.remove([path]);
    throw error ?? new Error("not saved");
  }
  if (old) await logos.remove([old]);
}

function Identity({
  data,
  canEdit,
  onChange,
}: {
  data: Loaded;
  canEdit: boolean;
  onChange: () => Promise<void>;
}) {
  const panel = usePanel();
  const { profile, logo } = data;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const { missing, total, done } = profileProgress(profile);
  const tags = (["sector", "province", "company_type"] as const).flatMap(
    (f) => tenantProfileText(f, profile) ?? [],
  );

  async function change(file: File | null) {
    setBusy(true);
    try {
      await saveLogo(panel.tenantId, file && (await fitLogo(file)), profile.logo_path);
      await onChange();
      panel.refresh();
      toast.success(file ? t("Logo kaydedildi") : t("Logo kaldırıldı"));
    } catch {
      toast.error(t("Logo kaydedilemedi. PNG, JPG veya WebP bir görsel deneyin."));
    }
    setBusy(false);
  }

  return (
    <section aria-label={t("Firma kimliği")} className="flex flex-col gap-6">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <TenantLogo name={panel.tenantName} src={logo} className="size-24" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div>
            <h2 className="font-heading text-[1.375rem] leading-tight font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">
              {panel.tenantName}
            </h2>
            {profile.legal_name && (
              <p className="text-sm text-foreground-muted">{profile.legal_name}</p>
            )}
          </div>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {tags.map((t) => (
                <Badge key={t} tone="neutral">
                  {t}
                </Badge>
              ))}
            </div>
          )}
        </div>
        {canEdit && (
          <div className="flex flex-col gap-1.5 sm:items-end">
            <div className="flex flex-wrap gap-2">
              <input
                ref={input}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                aria-label={t("Logo dosyası")}
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void change(file);
                }}
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => input.current?.click()}
              >
                <ImageUp />
                {busy
                  ? t("Kaydediliyor…")
                  : profile.logo_path
                    ? t("Logoyu değiştir")
                    : t("Logo yükle")}
              </Button>
              {profile.logo_path && (
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void change(null)}>
                  <Trash2 />
                  {t("Kaldır")}
                </Button>
              )}
            </div>
            <p className="text-[0.8125rem] text-foreground-muted">
              {t("PNG, JPG veya WebP. Saydam zeminli kare logo en iyi durur.")}
            </p>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-2.5 border-t border-border pt-5">
        <div className="flex items-center justify-between gap-4 text-sm">
          <span className="font-medium">
            {done === total ? t("Profil tamamlandı") : t("Profil doluluğu")}
          </span>
          <span className="text-foreground-muted tabular-nums">
            {t("{done}/{total} bilgi", { done, total })}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={t("Profil doluluğu")}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          className="h-1.5 overflow-hidden rounded-full bg-border"
        >
          <div
            className="h-full origin-left rounded-full bg-primary transition-transform duration-(--duration-panel)"
            style={{ transform: `scaleX(${done / total})` }}
          />
        </div>
        {canEdit && missing.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[0.8125rem] text-foreground-muted">{t("Eksik:")}</span>
            {missing.slice(0, 5).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => focusField(f)}
                className="min-h-8 rounded-full px-3 text-[0.8125rem] ring-1 ring-border-input transition-colors ring-inset hover:bg-surface-muted"
              >
                {t(TENANT_PROFILE_LABELS[f])}
              </button>
            ))}
            {missing.length > 5 && (
              <span className="text-[0.8125rem] text-foreground-muted">
                {t("ve {count} bilgi daha", { count: missing.length - 5 })}
              </span>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function focusField(field: string) {
  const el = document.querySelector<HTMLElement>(`[data-field="${field}"]`);
  el?.scrollIntoView({ block: "center" });
  el?.focus({ preventScroll: true });
}

function AddressCard({ data }: { data: Loaded }) {
  const panel = usePanel();
  const [open, setOpen] = useState(false);
  return (
    <Block
      title={t("Panel adresi")}
      icon={Link2}
      bodyClassName={blockBodyClass}
      action={
        panel.isOwner && !panel.locked ? (
          <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
            <Link2 />
            {t("Adresi değiştir")}
          </Button>
        ) : (
          <p className="text-[0.8125rem] text-foreground-muted">
            {t("Adresi firma sahibi değiştirir.")}
          </p>
        )
      }
    >
      <p className="flex min-w-0 items-center gap-1 font-mono text-sm">
        <span className="min-w-0 [overflow-wrap:anywhere]">
          <span className="text-foreground-muted">{HOST}/</span>
          <span className="font-semibold">{panel.slug}</span>
        </span>
        <CopyButton value={`https://${HOST}/${panel.slug}`} label={t("Panel adresini")} />
      </p>
      {data.oldSlugs.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <h3 className="text-[0.8125rem] font-medium text-foreground-muted">
            {t("Buraya yönlenen eski adresler")}
          </h3>
          <ul className="flex flex-col gap-1.5 text-sm">
            {data.oldSlugs.map((o) => (
              <li key={o.slug} className="flex flex-wrap justify-between gap-x-4">
                <span className="font-mono text-[0.8125rem] [overflow-wrap:anywhere]">
                  {HOST}/{o.slug}
                </span>
                <span className="text-[0.8125rem] text-foreground-muted">
                  {t("{day} tarihine kadar", { day: dateFmt.format(new Date(o.redirects_until)) })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <AddressDialog open={open} onOpenChange={setOpen} />
    </Block>
  );
}

type Check = { state: "idle" | "checking" | "free" } | { state: "error"; message: string };
const TAKEN = t("Bu adres alınmış, başka bir adres seçin");

function AddressDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const panel = usePanel();
  const navigate = useNavigate();
  const [slug, setSlug] = useState("");
  const [check, setCheck] = useState<Check>({ state: "idle" });
  const [busy, setBusy] = useState(false);
  const suggestion = suggestTenantSlug(panel.tenantName);
  const until = new Date();
  until.setFullYear(until.getFullYear() + 1);

  useEffect(() => {
    if (open) setSlug("");
  }, [open]);

  useEffect(() => {
    if (!slug) return setCheck({ state: "idle" });
    if (slug === panel.slug)
      return setCheck({
        state: "error",
        message: t("Şu anki adresiniz bu. Farklı bir adres yazın"),
      });
    const parsed = tenantSlugSchema.safeParse(slug);
    if (!parsed.success)
      return setCheck({
        state: "error",
        message:
          parsed.error.issues[0]?.code === "custom"
            ? t("Bu adres kullanılamaz, başka bir adres seçin")
            : t("En az 3 karakter; küçük harf, rakam ve arada tire"),
      });
    setCheck({ state: "checking" });
    let cancelled = false;
    const timer = setTimeout(async () => {
      const { data, error } = await supabase.rpc("tenant_slug_available", {
        p_tenant_id: panel.tenantId,
        p_slug: slug,
      });
      if (cancelled) return;
      setCheck(
        error
          ? { state: "error", message: t("Adres denetlenemedi. Tekrar deneyin") }
          : data
            ? { state: "free" }
            : { state: "error", message: TAKEN },
      );
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug, panel.slug, panel.tenantId]);

  async function submit() {
    if (check.state !== "free")
      return check.state === "idle"
        ? setCheck({ state: "error", message: t("Yeni adresi yazın") })
        : undefined;
    setBusy(true);
    const { error } = await supabase.rpc("change_tenant_slug", {
      p_tenant_id: panel.tenantId,
      p_slug: slug,
    });
    setBusy(false);
    if (error)
      return setCheck({
        state: "error",
        message:
          error.code === "23505"
            ? TAKEN
            : error.code === "22023"
              ? error.message
              : error.code === "42501"
                ? t("Adresi yalnızca firma sahibi değiştirebilir")
                : t("Adres değiştirilemedi. Tekrar deneyin"),
      });
    onOpenChange(false);
    toast.success(t("Panel adresi değişti"));
    navigate(`/${slug}/firma`, { replace: true });
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      tone="primary"
      icon={<Link2 />}
      title={t("Panel adresi değiştirilsin mi?")}
      points={[
        t("Açık paneller yeni adrese kendiliğinden geçer; kimse yeniden giriş yapmaz."),
        t("Eski adres {date} tarihine kadar yenisine yönlenir, başka firma alamaz.", {
          date: dateFmt.format(until),
        }),
        t("Aynı anda en çok 3 eski adres yönlenir."),
      ]}
      confirmLabel={t("Adresi değiştir")}
      busy={busy}
      onConfirm={submit}
    >
      <div className="flex flex-col gap-3">
        <Field
          label={t("Yeni adres")}
          error={check.state === "error" ? check.message : undefined}
          hint={
            check.state === "checking"
              ? t("Denetleniyor…")
              : check.state === "free"
                ? t("Kullanılabilir: {HOST}/{slug}", { HOST, slug })
                : t("Küçük harf, rakam ve tire kullanın.")
          }
        >
          {(p) => (
            <Input
              {...p}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={63}
              placeholder={panel.slug}
              className="font-mono"
              value={slug}
              onChange={(e) => setSlug(e.target.value.trim().toLowerCase())}
            />
          )}
        </Field>
        {suggestion !== panel.slug && slug !== suggestion && (
          <p className="text-[0.8125rem] text-foreground-muted">
            {t("Öneri:")}{" "}
            <button
              type="button"
              className="font-mono text-primary underline-offset-4 hover:underline"
              onClick={() => setSlug(suggestion)}
            >
              {suggestion}
            </button>
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
}

const OPTIONS: Partial<Record<TenantProfileField, Record<string, string>>> = {
  sector: SECTORS,
  company_type: COMPANY_TYPES,
  hazard_class: HAZARD_CLASSES,
  province: Object.fromEntries(PROVINCES.map((p) => [p, p])),
};
const HINTS: Partial<Record<TenantProfileField, string>> = {
  about: t("En çok 500 karakter."),
  mersis_no: t("16 rakam."),
  sgk_workplace_no: t("26 rakam. SGK işyeri bildirgenizde yazar."),
};
const PLACEHOLDERS: Partial<Record<TenantProfileField, string>> = {
  legal_name: t("Örn. Kaya Tekstil Sanayi ve Ticaret A.Ş."),
  website: "firmaniz.com.tr",
  tax_office: t("Örn. Fethiye"),
  trade_registry_office: t("Örn. Muğla"),
  kep_address: "firmaniz@hs01.kep.tr",
  email: "bilgi@firmaniz.com.tr",
  address: t("Mahalle, cadde, bina ve kapı no"),
};
const NUMERIC: TenantProfileField[] = [
  "founded_year",
  "tax_no",
  "mersis_no",
  "postal_code",
  "sgk_workplace_no",
];
const WIDE: TenantProfileField[] = [
  "about",
  "legal_name",
  "address",
  "sgk_workplace_no",
  "nace_code",
];

function ProfileForm({
  profile,
  onSaved,
}: {
  profile: TenantProfile;
  onSaved: () => Promise<void>;
}) {
  const panel = usePanel();
  const [base, setBase] = useState(() => toDraft(panel.tenantName, profile));
  const [draft, setDraft] = useState(base);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // A new key clears a half-typed phone number, which the draft does not hold.
  const [version, setVersion] = useState(0);
  const [phoneText, setPhoneText] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // A sole trader's T.C. number: sealed apart from the profile, the owner's to give, never read back.
  const [nationalId, setNationalId] = useState("");
  const [mask, setMask] = useState<string | null>(null);
  useEffect(() => {
    if (!panel.isOwner) return;
    void supabase
      .rpc("my_transfer", { p_tenant_id: panel.tenantId })
      .then(({ data }) =>
        setMask(
          (data as { invoice?: { national_id_mask?: string } } | null)?.invoice?.national_id_mask ??
            null,
        ),
      );
  }, [panel.isOwner, panel.tenantId]);
  const changed = (Object.keys(draft) as (keyof Draft)[]).filter((k) => draft[k] !== base[k]);
  const dirty =
    changed.length > 0 || phoneText || (draft.company_type === "sole" && Boolean(nationalId));

  // A reload (logo change, a colleague's save) must not wipe what is being typed.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => {
    if (dirtyRef.current) return;
    const next = toDraft(panel.tenantName, profile);
    setBase(next);
    setDraft(next);
  }, [profile, panel.tenantName]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const { province, district } = draft;
  const districts = useList(
    province ? { list: "district", parent: province } : undefined,
    panel.tenantId,
  );
  const hoods = useList(
    province && district ? { list: "neighborhood", parent: `${province}/${district}` } : undefined,
    panel.tenantId,
  );
  const offices = useList(
    province ? { list: "tax_office", parent: province } : undefined,
    panel.tenantId,
  );
  const codes = useList({ list: "nace", parent: "" }, panel.tenantId);
  const hazards = useList({ list: "hazard", parent: "" }, panel.tenantId);
  const listed = hazards.options.find((o) => o.value === draft.nace_code)?.detail;
  // The district's own offices first; the city's central ones serve districts that have none.
  const rank = (detail?: string) =>
    detail && fold(detail) === fold(district) ? 0 : detail ? 2 : 1;
  const officeOptions = [...offices.options]
    .sort((a, b) => rank(a.detail) - rank(b.detail))
    .map((o) => ({ ...o, detail: o.detail ?? t("Merkez") }));

  /** A new place above empties what was chosen under it. Only a person's pick does this, never a load. */
  function pick(f: TenantProfileField, value: string) {
    if (value === draft[f]) return;
    set(f, value);
    if (f === "province")
      for (const k of ["district", "neighborhood", "tax_office"] as const) set(k, "");
    if (f === "district") set("neighborhood", "");
    // The official class of the activity; a code the list lacks is left for the firm to choose.
    if (f === "nace_code" && value && !hazards.failed)
      set("hazard_class", hazards.options.find((o) => o.value === value)?.detail ?? "");
    const code = f === "neighborhood" && hoods.options.find((o) => o.value === value)?.detail;
    if (code) set("postal_code", code);
  }

  function set(field: keyof Draft, value: string) {
    setDraft((d) => ({ ...d, [field]: value }));
    setErrors((e) => ({ ...e, [field]: "" }));
  }

  /** PhoneInput reports an incomplete number as ""; the box still holds the digits. */
  const phoneIncomplete = () =>
    !draft.phone && Boolean(new FormData(form.current!).get("phone")?.toString().trim());

  function reset() {
    setDraft(base);
    setErrors({});
    setPhoneText(false);
    setNationalId("");
    setVersion((v) => v + 1);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = tenantProfileSchema.safeParse(draft);
    const next: Record<string, string> = {};
    const name = draft.name.trim();
    if (!name) next.name = t("Firma adını yazın");
    if (phoneIncomplete()) next.phone = t("Telefon numarası eksik");
    const sole = draft.company_type === "sole";
    if (sole && nationalId && !isValidNationalId(nationalId))
      next.national_id = t("T.C. kimlik numarası hatalı");
    // An old number that fails the check digit must not block saving the other fields.
    const issues = (parsed.error?.issues ?? []).filter(
      (i) => i.path[0] !== "tax_no" || changed.includes("tax_no"),
    );
    for (const i of issues) next[String(i.path[0])] ??= t(i.message);
    setErrors(next);
    if (Object.keys(next).length) {
      const first = ["name", ...TENANT_PROFILE_FIELDS, "national_id"].find((f) => next[f]);
      if (first) focusField(first);
      return;
    }
    // Every field passed, or only the untouched tax number did not.
    const clean = parsed.success
      ? parsed.data
      : tenantProfileSchema.parse({ ...draft, tax_no: "" });
    setBusy(true);
    const values = Object.fromEntries(
      TENANT_PROFILE_FIELDS.filter((f) => changed.includes(f)).map((f) => [f, clean[f]]),
    );
    // Without the permission RLS changes no row and reports no error.
    const saves = [
      Object.keys(values).length
        ? await supabase
            .from("tenant_profiles")
            .update(values)
            .eq("tenant_id", panel.tenantId)
            .select("tenant_id")
        : null,
      changed.includes("name")
        ? await supabase.from("tenants").update({ name }).eq("id", panel.tenantId).select("id")
        : null,
    ];
    if (sole && nationalId) {
      const id = await supabase.rpc("save_national_id", {
        p_tenant_id: panel.tenantId,
        p_value: nationalId,
      });
      saves.push({ error: id.error, data: id.error ? null : [{}] } as (typeof saves)[number]);
      if (!id.error) {
        setMask(id.data as string);
        setNationalId("");
      }
    }
    setBusy(false);
    if (saves.some((s) => s && (s.error || !s.data?.length)))
      return toast.error(t("Kaydedilemedi. Bilgileri ve yetkinizi kontrol edip tekrar deneyin."));
    // Show the cleaned values ("https://", digits only).
    const saved = toDraft(name, {
      ...profile,
      ...clean,
      ...(parsed.success ? {} : { tax_no: base.tax_no }),
    });
    setNationalId("");
    if (draft.company_type !== "sole") setMask(null);
    setBase(saved);
    setDraft(saved);
    setPhoneText(false);
    toast.success(t("Firma profili kaydedildi"));
    if (changed.includes("name")) panel.refresh();
    await onSaved();
  }

  function nationalIdField() {
    return (
      <Field
        label={t("T.C. kimlik numarası")}
        error={errors.national_id}
        hint={
          !panel.isOwner
            ? t("Faturada kullanılır. Firma sahibi girer.")
            : mask
              ? t("Kayıtlı: {mask}. Değiştirmek için yenisini yazın.", { mask })
              : t("Faturada kullanılır. Şifreli saklanır.")
        }
      >
        {(p) => (
          <Input
            {...p}
            data-field="national_id"
            inputMode="numeric"
            autoComplete="off"
            disabled={!panel.isOwner}
            value={nationalId}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, "");
              if (next.length > 11)
                return setErrors((x) => ({
                  ...x,
                  national_id: t("En çok {count} rakam", { count: 11 }),
                }));
              setNationalId(next);
              setErrors((x) => ({ ...x, national_id: "" }));
            }}
          />
        )}
      </Field>
    );
  }

  function search(f: TenantProfileField) {
    const lists = {
      district: { ...districts, waits: province ? "" : t("Önce il seçin"), custom: true },
      neighborhood: { ...hoods, waits: district ? "" : t("Önce ilçe seçin"), custom: true },
      tax_office: {
        ...offices,
        options: officeOptions,
        waits: province && district ? "" : t("Önce il ve ilçe seçin"),
        custom: false,
      },
      nace_code: {
        ...codes,
        // A pick fills the hazard class, so both lists must be in.
        loading: codes.loading || hazards.loading,
        options: codes.options.map((o) => ({ value: o.value, label: `${o.value} · ${o.detail}` })),
        waits: "",
        custom: false,
      },
    };
    return f in lists ? lists[f as keyof typeof lists] : undefined;
  }

  function hint(f: TenantProfileField) {
    if (f === "hazard_class" && listed && listed === draft.hazard_class)
      return t("Resmî tehlike sınıfı listesinden, NACE koduna göre.");
    if (f !== "tax_no") return HINTS[f];
    return draft.company_type === "sole"
      ? t("10 rakam. Vergi numaranız yoksa boş bırakın; T.C. kimlik numarası yeterli.")
      : t(
          "10 rakam. Şahıs firmasıysanız şirket türünden seçin; T.C. kimlik numarası alanı açılır.",
        );
  }

  function control(f: TenantProfileField) {
    const options = OPTIONS[f];
    const list = search(f);
    const digits = TENANT_PROFILE_DIGITS[f as keyof typeof TENANT_PROFILE_DIGITS];
    const length = TENANT_PROFILE_LENGTHS[f as keyof typeof TENANT_PROFILE_LENGTHS];
    return (
      <Field
        key={f}
        label={t(TENANT_PROFILE_LABELS[f])}
        hint={
          digits && draft[f]
            ? [hint(f), `${draft[f].length}/${digits}`].filter(Boolean).join(" · ")
            : hint(f)
        }
        error={errors[f]}
        className={cn(WIDE.includes(f) && "sm:col-span-2")}
      >
        {(p) =>
          list ? (
            <SearchSelect
              {...p}
              data-field={f}
              label={t(TENANT_PROFILE_LABELS[f])}
              searchPlaceholder={t("{label} ara", { label: t(TENANT_PROFILE_LABELS[f]) })}
              options={list.options}
              loading={list.loading}
              failed={list.failed}
              custom={list.custom}
              value={draft[f]}
              onChange={(v) => pick(f, v)}
              disabled={Boolean(list.waits) && !draft[f]}
              placeholder={list.waits || t("Seçin")}
              clearLabel={draft[f] ? t("Seçilmedi") : undefined}
            />
          ) : options ? (
            <Select value={draft[f] || NONE} onValueChange={(v) => pick(f, v === NONE ? "" : v)}>
              <SelectTrigger {...p} data-field={f}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t("Seçilmedi")}</SelectItem>
                {Object.entries(options).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {t(v)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : f === "phone" ? (
            <PhoneInput
              {...p}
              key={version}
              name="phone"
              data-field={f}
              value={draft.phone}
              onChange={(v) => {
                set("phone", v);
                setPhoneText(!v);
              }}
            />
          ) : f === "about" || f === "address" ? (
            <Textarea
              {...p}
              data-field={f}
              rows={3}
              maxLength={length}
              placeholder={PLACEHOLDERS[f]}
              value={draft[f]}
              onChange={(e) => set(f, e.target.value)}
            />
          ) : (
            <Input
              {...p}
              data-field={f}
              inputMode={
                NUMERIC.includes(f)
                  ? "numeric"
                  : f === "email" || f === "kep_address"
                    ? "email"
                    : f === "website"
                      ? "url"
                      : undefined
              }
              maxLength={length}
              placeholder={PLACEHOLDERS[f]}
              value={draft[f]}
              onChange={(e) => {
                if (!digits) return set(f, e.target.value);
                const next = profileDigits(f as keyof typeof TENANT_PROFILE_DIGITS, e.target.value);
                if (next !== null) return set(f, next);
                setErrors((x) => ({
                  ...x,
                  [f]:
                    f === "tax_no"
                      ? t(
                          "Vergi kimlik numarası 10 rakamdır. T.C. numarası için şirket türünden Şahıs firmasını seçin",
                        )
                      : t("En çok {count} rakam", { count: digits }),
                }));
              }}
            />
          )
        }
      </Field>
    );
  }

  return (
    <form ref={form} noValidate onSubmit={onSubmit} className="flex flex-col gap-10">
      {TENANT_PROFILE_SECTIONS.map((s) => (
        <Block
          key={s.id}
          title={t(s.title)}
          note={t(s.note)}
          icon={SECTION_ICONS[s.id]}
          bodyClassName="grid gap-4 p-4 sm:grid-cols-2 sm:p-5"
        >
          {s.id === "genel" && (
            <Field
              label={t("Firma adı")}
              hint={t("Panelde, mobil uygulamada ve e-postalarda görünen ad.")}
              error={errors.name}
              className="sm:col-span-2"
            >
              {(p) => (
                <Input
                  {...p}
                  data-field="name"
                  maxLength={200}
                  value={draft.name}
                  onChange={(e) => set("name", e.target.value)}
                />
              )}
            </Field>
          )}
          {s.fields.map((f) =>
            f === "tax_no" && draft.company_type === "sole" ? (
              <Fragment key={f}>
                {control(f)}
                {nationalIdField()}
              </Fragment>
            ) : (
              control(f)
            ),
          )}
        </Block>
      ))}
      {dirty && (
        <div className="sticky bottom-[calc(0.75rem+var(--support-bar,0px))] z-10 flex flex-wrap items-center justify-between gap-3 rounded-card bg-background px-5 py-3 shadow-(--shadow-pop) ring-1 ring-border">
          <p role="status" className="text-sm font-medium">
            {t("Kaydedilmemiş değişiklikler var")}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" disabled={busy} onClick={reset}>
              {t("Vazgeç")}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? t("Kaydediliyor…") : t("Kaydet")}
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}
