import { changePasswordSchema } from "@motivera/shared";
import {
  type AnimatedIcon,
  Avatar,
  Button,
  Input,
  Page,
  PhoneInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Turnstile,
  type TurnstileHandle,
  toast,
  Block,
  blockBodyClass,
  cn,
} from "@motivera/ui";
import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Bell,
  GraduationCap,
  KeyRound,
  MessageSquareText,
  Phone,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
} from "@motivera/ui/icons";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { PanelLanguage } from "../lib/language";
import { usePanel } from "../lib/panel";
import { shrink } from "../lib/photo";
import { TURNSTILE_SITE_KEY, bffPost, supabase } from "../lib/supabase";
import { Field, FormAlert } from "../lib/ui";
import { RELATION, fullName } from "./employee-form";
import { MyIban } from "./iban-section";
import { DeleteAccountCard } from "./delete-account-card";
import { PushTestCard } from "./push-test-card";
import { PushTopicsCard } from "./push-topics-card";
import { type Certificate, type Language, SkillsSection } from "./skills-section";
import { SessionsCard } from "./sessions-card";
import { TwoFactorCard } from "./two-factor";
import { supportMode } from "../lib/support-mode";

export interface OwnCard {
  id: string;
  first_name: string;
  last_name: string;
  employee_no: string;
  hire_date: string;
  avatar_path: string | null;
  position: { name: string } | null;
  employee_personal: {
    emergency_name: string | null;
    emergency_relation: string | null;
    emergency_phone: string | null;
  } | null;
}

type OwnCardRow = Omit<OwnCard, "employee_personal"> & {
  employee_personal: OwnCard["employee_personal"] | NonNullable<OwnCard["employee_personal"]>[];
};

/** PostgREST returns this embed as an array (its foreign key also holds tenant_id) and would as an object once it is unique. */
const firstOf = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" });

function Panel({
  title,
  note,
  icon,
  children,
}: {
  title: string;
  note?: string;
  icon: AnimatedIcon;
  children: ReactNode;
}) {
  return (
    <Block title={title} note={note} icon={icon} bodyClassName={blockBodyClass}>
      {children}
    </Block>
  );
}

type SectionId = "kisisel" | "yetkinlik" | "guvenlik" | "bildirim" | "tercih";

/** The profile's sections. Without a personnel card only the account ones exist. */
function profileSections(hasCard: boolean) {
  const all: {
    id: SectionId;
    label: string;
    note: string;
    icon: AnimatedIcon;
    show: boolean;
  }[] = [
    {
      id: "kisisel",
      label: t("Kişisel"),
      note: t("Acil durum kişisi ve banka"),
      icon: UserRound,
      show: hasCard,
    },
    {
      id: "yetkinlik",
      label: t("Yetkinlikler"),
      note: t("Diller ve sertifikalar"),
      icon: GraduationCap,
      show: hasCard,
    },
    {
      id: "guvenlik",
      label: t("Güvenlik"),
      note: t("Şifre, iki adım, oturumlar"),
      icon: ShieldCheck,
      show: true,
    },
    {
      id: "bildirim",
      label: t("Bildirimler"),
      note: t("Telefona gelen bildirimler"),
      icon: Bell,
      show: hasCard,
    },
    {
      id: "tercih",
      label: t("Tercihler"),
      note: t("Panel dili"),
      icon: SlidersHorizontal,
      show: !supportMode,
    },
  ];
  return all.filter((x) => x.show);
}

/** /:slug/profil — the signed-in person's own card, password and emergency contact (PR 2.4d). */
export function ProfilePage({
  initial,
}: {
  /** Dev preview only: a sample card instead of a load. */
  initial?: { card: OwnCard; languages: Language[]; certificates: Certificate[] };
}) {
  const panel = usePanel();
  const [card, setCard] = useState<OwnCard | null | undefined>(initial?.card);
  const [avatar, setAvatar] = useState<string>();
  const [savingPhoto, setSavingPhoto] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initial) return;
    let cancelled = false;
    supabase
      .from("employees")
      .select(
        "id, first_name, last_name, employee_no, hire_date, avatar_path, position:positions(name), employee_personal(emergency_name, emergency_relation, emergency_phone)",
      )
      .eq("tenant_id", panel.tenantId)
      .eq("user_id", panel.userId)
      .neq("status", "left")
      .maybeSingle<OwnCardRow>()
      .then(async ({ data, error }) => {
        if (cancelled) return;
        if (error) toast.error(t("Kart bilgileri yüklenemedi"));
        setCard(data ? { ...data, employee_personal: firstOf(data.employee_personal) } : null);
        if (data?.avatar_path) {
          const signed = await supabase.storage
            .from("avatars")
            .createSignedUrl(data.avatar_path, 3600);
          if (!cancelled) setAvatar(signed.data?.signedUrl);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initial, panel.tenantId, panel.userId, panel.revision]);

  async function savePhoto(own: OwnCard, blob: Blob | null) {
    setSavingPhoto(true);
    const path = blob
      ? `${panel.tenantId}/${own.id}.${blob.type === "image/webp" ? "webp" : "png"}`
      : null;
    const avatars = supabase.storage.from("avatars");
    let failed = false;
    if (blob && path)
      failed = Boolean(
        (await avatars.upload(path, blob, { upsert: true, contentType: blob.type })).error,
      );
    if (!failed)
      failed = Boolean(
        (await supabase.rpc("set_my_avatar", { p_employee_id: own.id, p_path: path })).error,
      );
    setSavingPhoto(false);
    if (failed)
      return toast.error(blob ? t("Fotoğraf yüklenemedi") : t("Fotoğraf kaldırılamadı"), {
        description: t("Tekrar deneyin."),
      });
    // The old file has another name only when the image type changed or the photo was removed.
    if (own.avatar_path && own.avatar_path !== path) await avatars.remove([own.avatar_path]);
    setCard({ ...own, avatar_path: path });
    setAvatar(blob ? URL.createObjectURL(blob) : undefined);
    toast.success(blob ? t("Fotoğrafınız güncellendi") : t("Fotoğrafınız kaldırıldı"));
  }

  async function pickPhoto(own: OwnCard, file: File | undefined) {
    if (!file) return;
    let blob: Blob;
    try {
      blob = await shrink(file);
    } catch {
      return toast.error(t("Bu dosya açılamadı"), { description: t("JPEG, PNG veya WebP seçin.") });
    }
    await savePhoto(own, blob);
  }

  const name = card ? fullName(card) : panel.fullName || panel.email;
  const [params, setParams] = useSearchParams();
  const sections = profileSections(Boolean(card));
  const active = sections.find((x) => x.id === params.get("bolum")) ?? sections[0]!;
  // A section is built when first opened and then stays, so typed values survive switching.
  const [seen, setSeen] = useState<SectionId[]>([]);
  if (card !== undefined && !seen.includes(active.id)) setSeen([...seen, active.id]);
  const facts: [string, string][] = [
    ...(card
      ? ([
          [t("Sicil no"), card.employee_no],
          [t("İşe giriş"), dateFmt.format(new Date(`${card.hire_date}T00:00:00`))],
        ] as [string, string][])
      : []),
    [t("E-posta"), panel.email],
  ];

  const body: Record<SectionId, ReactNode> = {
    kisisel: card && (
      <>
        <EmergencyForm card={card} />
        <MyIban panel={panel} />
      </>
    ),
    yetkinlik: card && (
      <SkillsSection
        panel={panel}
        employeeId={card.id}
        name={name}
        own
        initial={initial}
        className="col-span-full grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-start gap-4"
      />
    ),
    guvenlik: (
      <>
        <div className="flex min-w-0 flex-col gap-4">
          <PasswordForm />
          <TwoFactorCard />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {/* A support visit signs in as the HQ person: their sessions are not the firm's business. */}
          {!supportMode && <SessionsCard />}
          <DeleteAccountCard />
        </div>
      </>
    ),
    bildirim: card && (
      <>
        <PushTopicsCard />
        <PushTestCard />
      </>
    ),
    tercih: (
      <Panel
        title={t("Dil")}
        note={t("Panel ve mobil uygulama bu dilde açılır.")}
        icon={MessageSquareText}
      >
        <PanelLanguage userId={panel.userId} />
      </Panel>
    ),
  };

  return (
    <Page title={t("Profilim")} description={t("Kendi bilgileriniz ve hesabınız.")}>
      <section className="flex flex-col gap-5 framed p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-4 sm:gap-5">
          <Avatar name={name} id={card?.id ?? panel.userId} size={88} src={avatar} />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="truncate font-heading text-2xl font-semibold tracking-tight">{name}</p>
            {card?.position?.name && (
              <p className="truncate text-sm text-foreground-muted">{card.position.name}</p>
            )}
            {card && (
              <div className="mt-2 flex flex-wrap gap-2">
                <input
                  ref={photoInput}
                  type="file"
                  accept="image/webp,image/jpeg,image/png"
                  className="sr-only"
                  tabIndex={-1}
                  aria-hidden
                  onChange={(e) => {
                    void pickPhoto(card, e.target.files?.[0]);
                    // The same file can be chosen again after an error.
                    e.target.value = "";
                  }}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={savingPhoto}
                  onClick={() => photoInput.current?.click()}
                >
                  {savingPhoto
                    ? t("Kaydediliyor…")
                    : card.avatar_path
                      ? t("Fotoğrafı değiştir")
                      : t("Fotoğraf ekle")}
                </Button>
                {card.avatar_path && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={savingPhoto}
                    onClick={() => void savePhoto(card, null)}
                  >
                    {t("Kaldır")}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
        <dl className="flex min-w-0 flex-wrap gap-x-10 gap-y-3 border-t border-border pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-10">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-[0.8125rem] text-foreground-muted">{label}</dt>
              <dd className="truncate font-medium tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
      {card === null && (
        <FormAlert>
          {t("Bu firmada personel kartınız yok. Kart bilgileriniz için İK ile görüşün.")}
        </FormAlert>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav
          aria-label={t("Profil bölümleri")}
          className="flex gap-1 overflow-x-auto rounded-shell border border-border bg-card p-1.5 [scrollbar-width:none] lg:sticky lg:top-2 lg:flex-col"
        >
          {sections.map(({ id, label, note, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={id === active.id ? "page" : undefined}
              onClick={() => setParams({ bolum: id }, { replace: true })}
              className={cn(
                "flex shrink-0 items-center gap-3 rounded-control px-3 py-2.5 text-left transition-colors duration-(--duration-micro)",
                "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                id === active.id
                  ? "bg-accent-soft text-on-accent-soft"
                  : "text-foreground-muted hover:bg-surface-muted hover:text-foreground",
              )}
            >
              <Icon className="size-[1.125rem] shrink-0" />
              <span className="min-w-0">
                <span className="block text-sm font-medium whitespace-nowrap">{label}</span>
                <span className="hidden text-xs opacity-80 lg:block">{note}</span>
              </span>
            </button>
          ))}
        </nav>
        {sections
          .filter((x) => seen.includes(x.id))
          .map((x) => (
            <div
              key={x.id}
              hidden={x.id !== active.id}
              className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-start gap-4 [&[hidden]]:hidden"
            >
              {body[x.id]}
            </div>
          ))}
      </div>
    </Page>
  );
}

function PasswordForm() {
  const turnstile = useRef<TurnstileHandle>(null);
  const [form, setForm] = useState({ currentPassword: "", password: "", confirm: "" });
  const [token, setToken] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setAlert(null);
    const parsed = changePasswordSchema.safeParse({ ...form, turnstileToken: token });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message;
      return setErrors(next);
    }
    setErrors({});
    setBusy(true);
    const { data: auth } = await supabase.auth.getSession();
    const { status, data } = await bffPost<{
      error?: string;
      fields?: Record<string, string>;
      until?: string;
    }>("/v1/auth/change-password", parsed.data, auth.session?.access_token);
    setBusy(false);
    turnstile.current?.reset();
    setToken("");
    if (status === 200) {
      setForm({ currentPassword: "", password: "", confirm: "" });
      return toast.success(t("Şifreniz değiştirildi"));
    }
    if (data.fields) return setErrors(data.fields);
    setAlert(
      data.error === "locked"
        ? t("Çok fazla hatalı deneme. Bir süre sonra tekrar deneyin.")
        : t("Şifre değiştirilemedi. Tekrar deneyin."),
    );
  }

  return (
    <Panel
      icon={KeyRound}
      title={t("Şifremi değiştir")}
      note={t("Panel ve mobil uygulamada aynı şifreyi kullanırsınız.")}
    >
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        {alert && <FormAlert>{alert}</FormAlert>}
        <Field label={t("Mevcut şifre")} error={errors.currentPassword}>
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="current-password"
              value={form.currentPassword}
              onChange={set("currentPassword")}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t("Yeni şifre")}
            hint={t("En az 10 karakter; büyük, küçük harf ve rakam.")}
            error={errors.password}
          >
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="new-password"
                value={form.password}
                onChange={set("password")}
              />
            )}
          </Field>
          <Field label={t("Yeni şifre (tekrar)")} error={errors.confirm}>
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="new-password"
                value={form.confirm}
                onChange={set("confirm")}
              />
            )}
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <Turnstile ref={turnstile} siteKey={TURNSTILE_SITE_KEY} onToken={setToken} />
            {errors.turnstileToken && (
              <p className="text-sm text-danger">{t(errors.turnstileToken)}</p>
            )}
          </div>
          <Button type="submit" disabled={busy}>
            {busy ? t("Kaydediliyor…") : t("Şifremi değiştir")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

const NONE = "none";

function EmergencyForm({ card }: { card: OwnCard }) {
  const p = card.employee_personal;
  const [name, setName] = useState(p?.emergency_name ?? "");
  const [relation, setRelation] = useState(p?.emergency_relation ?? NONE);
  const [phone, setPhone] = useState(p?.emergency_phone ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { error: err } = await supabase.rpc("set_my_emergency_contact", {
      p_employee_id: card.id,
      p_name: name.trim() || null,
      p_relation: relation === NONE ? null : relation,
      p_phone: phone || null,
    });
    setBusy(false);
    if (err)
      return setError(
        err.code === "P0001" ? err.message : t("Acil durum kişisi kaydedilemedi. Tekrar deneyin."),
      );
    toast.success(t("Acil durum kişisi kaydedildi"));
  }

  return (
    <Panel
      icon={Phone}
      title={t("Acil durum kişisi")}
      note={t("Adı, yakınlığı ve telefonu birlikte girilir.")}
    >
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        {error && <FormAlert>{error}</FormAlert>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Adı soyadı")}>
            {(f) => (
              <Input
                {...f}
                value={name}
                maxLength={200}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("Yakınlığı")}>
            {(f) => (
              <Select value={relation} onValueChange={setRelation}>
                <SelectTrigger {...f}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t("Belirtilmedi")}</SelectItem>
                  {Object.entries(RELATION).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Field label={t("Telefonu")} className="min-w-60 flex-1">
            {(f) => <PhoneInput {...f} value={phone} onChange={setPhone} />}
          </Field>
          <Button type="submit" variant="secondary" disabled={busy}>
            {busy ? t("Kaydediliyor…") : t("Kaydet")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
