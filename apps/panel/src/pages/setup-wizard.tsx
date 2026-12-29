// First-run wizard of a firm (doc §14.2), for the Firma Sahibi. No cards or panels: the form sits
// on the page, beside a live drawing of what the answers build. Every step can be skipped and
// writes what its own page would write (setup-wizard-data.ts).
import { Magnetic } from "@animate-ui/react/primitives/effects/magnetic";
import { legalDefaults } from "@motivera/shared";
import { Shine } from "@animate-ui/react/primitives/effects/shine";
import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import { SplittingText } from "@animate-ui/react/primitives/texts/splitting";
import { rich, t } from "@motivera/ui/i18n";
import { Button, Input, ThemeToggle, Toaster, cn, toast } from "@motivera/ui";
import { ArrowLeft, ArrowRight, Camera, Check, Plus, Upload } from "@motivera/ui/icons";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { Logo } from "../lib/logo";
import { type PanelState, usePanel } from "../lib/panel";
import type { WeekForm } from "./calendar-week";
import { EmployeeImportDialog } from "./employee-import-dialog";
import {
  CalendarArt,
  DoneArt,
  FirmArt,
  FlowArt,
  LegalArt,
  OrgArt,
  TeamArt,
} from "./setup-wizard-art";
import {
  type WizardData,
  legalDraft,
  loadWizard,
  publishTemplate,
  saveCalendar,
  saveDepartments,
  saveFirm,
  saveLegal,
  sendNotices,
  startWeek,
} from "./setup-wizard-data";
import {
  type StepKey,
  dismissedKey,
  hours,
  optional,
  same,
  visibleSteps,
  weeklyHours,
} from "./setup-wizard-steps";

const EASE = [0.2, 0, 0, 1] as const;

const STEPS: Record<StepKey, { short: string; title: string; why: string }> = {
  firm: {
    short: t("Firma"),
    title: t("Firmanızı tanıyalım"),
    why: t("Adınız ve logonuz çalışanlarınızın gördüğü her ekranda çıkar."),
  },
  org: {
    short: t("Organizasyon"),
    title: t("Ekipleriniz nasıl ayrılıyor?"),
    why: t("Seçtiğiniz departmanlar açılır. Onaylar bu yapıya göre ilerler."),
  },
  calendar: {
    short: t("Takvim"),
    title: t("Haftanız nasıl geçiyor?"),
    why: t("İzin günleri ve onay süreleri buna göre hesaplanır. Resmî tatiller hazır."),
  },
  team: {
    short: t("Ekip"),
    title: t("Ekibinizi çağırın"),
    why: t("Herkes kendi telefonuyla girer. Kartları Excel'den bir kerede açabilirsiniz."),
  },
  legal: {
    short: t("Aydınlatma"),
    title: t("Aydınlatma metninizi yayınlayın"),
    why: t(
      "Çalışanlarınız ilk girişte bu metni onaylar. Veri sorumlusu firmanızdır; okumadan yayınlamayın.",
    ),
  },
  flow: {
    short: t("İlk akış"),
    title: t("İlk talep nasıl yürüsün?"),
    why: t("Yayınlandığı anda ekibiniz talep açabilir. Adımları sonra değiştirebilirsiniz."),
  },
};

interface Draft {
  name: string;
  hired: string;
  logo: File | null;
  picked: string[];
  own: string;
  week: WeekForm;
  weekTouched: boolean;
  send: boolean;
  values: Record<string, string>;
  read: boolean;
  flow: string;
}

type Patch = (patch: Partial<Draft>) => void;

const draftOf = (panel: PanelState, data: WizardData): Draft => ({
  name: panel.tenantName,
  // Signup wrote the signup day; an unverified date is not offered as an answer.
  hired: data.owner?.verified ? data.owner.hired : "",
  logo: null,
  picked: [],
  own: "",
  week: startWeek(data),
  weekTouched: false,
  send: false,
  values: {},
  read: false,
  flow: data.flows.some((f) => f.published)
    ? ""
    : (data.templates.find(
        (x) => !x.policy_template_key || data.policies.has(x.policy_template_key),
      )?.key ?? ""),
});

const staff = (data: WizardData) => data.rows.filter((r) => r.id !== data.owner?.id);

const isDone: Record<StepKey, (d: WizardData) => boolean> = {
  firm: (d) => d.owner?.verified ?? false,
  org: (d) => d.org.departments.length > 0,
  calendar: (d) => d.calendar !== null,
  team: (d) => staff(d).length > 0,
  legal: (d) => d.legal !== null,
  flow: (d) => d.flows.some((f) => f.published),
};

/** Who does what in a template, as far as its definition says. */
function flowPath(definition: unknown) {
  const nodes = Object.values(
    (definition as { nodes?: Record<string, { type: string; approvers?: { kind: string }[] }> })
      .nodes ?? {},
  );
  const approval = nodes.find((n) => n.type === "approval");
  return [
    t("Çalışan ister"),
    approval?.approvers?.[0]?.kind === "manager" ? t("Yöneticisi onaylar") : t("Yetkili onaylar"),
    t("Sonuçlanır"),
  ];
}

/* ---------- form side ---------- */

const bigInput =
  "h-14 rounded-none border-0 border-b-2 border-foreground/15 bg-transparent px-0 text-2xl font-medium shadow-none ring-0 hover:border-foreground/35 hover:ring-0 focus-visible:shadow-none focus-visible:ring-0";

function Labeled({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-foreground-muted">
        {label}
      </label>
      <div className="group relative">
        {children(id)}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left scale-x-0 bg-primary transition-transform duration-500 ease-(--ease-enter) group-focus-within:scale-x-100"
        />
      </div>
    </div>
  );
}

function Tick({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-full transition-colors",
        on ? "bg-primary text-on-primary" : "ring-1 ring-border-strong ring-inset",
      )}
    >
      {on && <Check className="size-3.5" strokeWidth={3} />}
    </span>
  );
}

function CheckRow({
  on,
  onChange,
  children,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex items-center gap-3 text-left"
    >
      <Tick on={on} />
      <span className="text-[0.9375rem]">{children}</span>
    </button>
  );
}

interface FieldsProps {
  panel: PanelState;
  data: WizardData;
  d: Draft;
  set: Patch;
}

function FirmFields({ data, d, set }: FieldsProps) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-6">
      <Labeled label={t("Firmanızın adı")}>
        {(id) => (
          <Input
            id={id}
            className={bigInput}
            maxLength={100}
            value={d.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        )}
      </Labeled>
      <Labeled label={t("Sizin işe giriş tarihiniz (izin hakkınız buna göre hesaplanır)")}>
        {(id) => (
          <Input
            id={id}
            type="date"
            className={cn(bigInput, "max-w-64")}
            value={d.hired}
            onChange={(e) => set({ hired: e.target.value })}
          />
        )}
      </Labeled>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        aria-label={t("Logo yükle")}
        tabIndex={-1}
        onChange={(e) => set({ logo: e.target.files?.[0] ?? null })}
      />
      <Button variant="secondary" className="self-start" onClick={() => file.current?.click()}>
        <Camera />
        {d.logo ? d.logo.name : data.logoPath ? t("Logoyu değiştir") : t("Logo yükle")}
      </Button>
    </div>
  );
}

function OrgFields({ data, d, set }: FieldsProps) {
  const existing = data.org.departments.map((x) => x.name);
  const names = [...existing];
  for (const n of [...data.suggested, ...d.picked])
    if (!names.some((x) => same(x, n))) names.push(n);
  const add = () => {
    const own = d.own.trim();
    if (!own) return;
    set({ own: "", picked: names.some((x) => same(x, own)) ? d.picked : [...d.picked, own] });
  };
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("Departmanlar")}>
        {names.map((name) => {
          const made = existing.includes(name);
          const on = made || d.picked.includes(name);
          return (
            <motion.button
              key={name}
              layout
              whileTap={{ scale: 0.95 }}
              type="button"
              aria-pressed={on}
              disabled={made}
              onClick={() =>
                set({ picked: on ? d.picked.filter((x) => x !== name) : [...d.picked, name] })
              }
              className={cn(
                "flex h-11 items-center gap-2 rounded-full px-4 text-[0.9375rem] transition-colors",
                on
                  ? "bg-ink font-medium text-surface"
                  : "bg-foreground/[0.05] text-foreground-muted hover:bg-foreground/[0.09]",
              )}
            >
              {on ? <Check className="size-4" /> : <Plus className="size-4" />}
              {name}
            </motion.button>
          );
        })}
      </div>
      <Labeled label={t("Listede olmayan departman")}>
        {(id) => (
          <Input
            id={id}
            className={cn(bigInput, "text-lg")}
            maxLength={100}
            value={d.own}
            onChange={(e) => set({ own: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              e.stopPropagation();
              add();
            }}
          />
        )}
      </Labeled>
      <p className="text-[0.8125rem] leading-relaxed text-foreground-muted">
        {t(
          "Personel kartı pozisyon ister: her yeni departmana bir “Çalışan” pozisyonu açılır. Adını ve sayısını Organizasyon ekranından değiştirebilirsiniz.",
        )}
      </p>
    </div>
  );
}

function CalendarFields({ panel, d, set }: FieldsProps) {
  const { week } = d;
  const change = (next: WeekForm) => set({ week: next, weekTouched: true });
  const first = week.days.find((x) => x.on) ?? week.days[0]!;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-between gap-1.5" role="group" aria-label={t("Çalışılan günler")}>
        {week.days.map((day) => (
          <motion.button
            key={day.d}
            type="button"
            whileTap={{ scale: 0.92 }}
            aria-pressed={day.on}
            aria-label={day.label}
            onClick={() =>
              change({
                ...week,
                days: week.days.map((x) => (x.d === day.d ? { ...x, on: !x.on } : x)),
              })
            }
            className={cn(
              "grid aspect-square max-w-16 flex-1 place-items-center rounded-full text-sm font-semibold transition-colors",
              day.on ? "bg-primary text-on-primary" : "bg-foreground/[0.05] text-foreground-muted",
            )}
          >
            {day.short}
          </motion.button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-5">
        {(
          [
            ["from", t("Mesai başlar")],
            ["to", t("Mesai biter")],
          ] as const
        ).map(([k, label]) => (
          <Labeled key={k} label={label}>
            {(id) => (
              <Input
                id={id}
                type="time"
                className={bigInput}
                value={first[k]}
                onChange={(e) =>
                  change({ ...week, days: week.days.map((x) => ({ ...x, [k]: e.target.value })) })
                }
              />
            )}
          </Labeled>
        ))}
        {(
          [
            ["breakFrom", t("Öğle arası başlar")],
            ["breakTo", t("Öğle arası biter")],
          ] as const
        ).map(([k, label]) => (
          <Labeled key={k} label={label}>
            {(id) => (
              <Input
                id={id}
                type="time"
                className={bigInput}
                value={week[k]}
                onChange={(e) => change({ ...week, [k]: e.target.value })}
              />
            )}
          </Labeled>
        ))}
      </div>
      <p className="text-[0.8125rem] text-foreground-muted">
        {rich("Günlere göre farklı saatler {link} ekranından girilir.", {
          link: (
            <Link to={`/${panel.slug}/takvim`} className="font-medium text-primary underline">
              {t("Çalışma takvimi")}
            </Link>
          ),
        })}
      </p>
    </div>
  );
}

function TeamFields({ panel, data, d, set, onImport }: FieldsProps & { onImport: () => void }) {
  const canImport = panel.permissions.has("members.invite");
  const ready = data.org.positions.length > 0;
  const count = staff(data).length;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        {canImport && (
          <Button size="lg" variant="secondary" disabled={!ready} onClick={onImport}>
            <Upload />
            {t("Excel'den aktar")}
          </Button>
        )}
        <Button size="lg" variant="ghost" asChild>
          {/* A new tab keeps the wizard where it is; it reads the list again on return. */}
          <Link to={`/${panel.slug}/personel/yeni`} target="_blank">
            <Plus />
            {t("Tek tek ekle")}
          </Link>
        </Button>
      </div>
      {!ready && (
        <p className="text-[0.8125rem] text-foreground-muted">
          {t("Excel aktarımı için önce organizasyon adımında departman ekleyin.")}
        </p>
      )}
      <p className="text-[0.9375rem]" aria-live="polite">
        {count ? t("{n} personel kartı", { n: count }) : t("Henüz personel kartı yok")}
      </p>
      {canImport && data.unnotified > 0 && (
        <CheckRow on={d.send} onChange={(send) => set({ send })}>
          {t("Geçici kodları şimdi gönder ({count} kişi, SMS)", { count: data.unnotified })}
        </CheckRow>
      )}
    </div>
  );
}

function LegalFields({ panel, data, d, set }: FieldsProps) {
  const { fields, body } = legalDraft(panel.tenantName, data.company, d.values);
  const more = (
    <Link
      to={`/${panel.slug}/yasal-metinler`}
      className="self-start text-sm font-medium text-primary underline"
    >
      {t("Yasal metinler ekranında aç")}
    </Link>
  );
  const text = (
    <div
      tabIndex={0}
      role="region"
      aria-label={t("Aydınlatma metni")}
      className="h-48 overflow-y-auto pr-4 text-[0.8125rem] leading-relaxed whitespace-pre-wrap text-foreground-muted [mask-image:linear-gradient(black_80%,transparent)]"
    >
      {data.legal?.body ?? body}
    </div>
  );
  if (data.legal)
    return (
      <div className="flex flex-col gap-4">
        <p className="flex items-center gap-3 font-medium">
          <Tick on />
          {t("Yayında · Sürüm {version}", { version: data.legal.version })}
        </p>
        {text}
        {more}
      </div>
    );
  return (
    <div className="flex flex-col gap-5">
      {fields.map((name) => (
        <Labeled key={name} label={optional(name) ? `${name} (${t("isteğe bağlı")})` : name}>
          {(id) => (
            <Input
              id={id}
              className={cn(bigInput, "h-11 text-base")}
              value={d.values[name] ?? legalDefaults(data.company)[name] ?? ""}
              onChange={(e) =>
                set({ values: { ...d.values, [name]: e.target.value }, read: false })
              }
            />
          )}
        </Labeled>
      ))}
      {text}
      {more}
      <CheckRow on={d.read} onChange={(read) => set({ read })}>
        {t("Okudum, firmam adına yayınlıyorum")}
      </CheckRow>
    </div>
  );
}

function FlowFields({ panel, data, d, set }: FieldsProps) {
  const published = data.flows.filter((f) => f.published);
  const open = data.templates.filter(
    (x) => !x.policy_template_key || data.policies.has(x.policy_template_key),
  );
  const closed = data.templates.filter((x) => !open.includes(x));
  return (
    <div className="flex flex-col gap-5">
      {published.length > 0 && (
        <p className="flex items-center gap-3 font-medium">
          <Tick on />
          {t("Yayında: {names}", { names: published.map((f) => f.name).join(", ") })}
        </p>
      )}
      <div role="radiogroup" aria-label={STEPS.flow.short} className="flex flex-col">
        {open
          .filter((x) => !published.some((f) => same(f.name, x.name)))
          .map((x) => (
            <button
              key={x.key}
              type="button"
              role="radio"
              aria-checked={d.flow === x.key}
              onClick={() => set({ flow: d.flow === x.key ? "" : x.key })}
              className="relative flex items-center gap-4 py-3.5 pl-5 text-left"
            >
              {d.flow === x.key && (
                <motion.span
                  layoutId="flow-row"
                  className="absolute top-3.5 bottom-3.5 left-0 w-1 rounded-full bg-primary"
                />
              )}
              <Tick on={d.flow === x.key} />
              <span className="text-lg font-semibold">{x.name}</span>
            </button>
          ))}
      </div>
      {closed.length > 0 && (
        <p className="text-[0.8125rem] leading-relaxed text-foreground-muted">
          {rich(
            "{names} için önce {link}.",
            {
              link: (
                <Link
                  to={`/${panel.slug}/yonetmelikler`}
                  className="font-medium text-primary underline"
                >
                  {t("yönetmeliğini yayınlayın")}
                </Link>
              ),
            },
            { names: closed.map((x) => x.name).join(", ") },
          )}
        </p>
      )}
    </div>
  );
}

/* ---------- drawing side ---------- */

function Art({ step, data, d }: { step: StepKey; data: WizardData; d: Draft }) {
  if (step === "firm") {
    const since = Date.now() - Date.parse(d.hired);
    const years = d.hired ? Math.max(0, Math.floor(since / 31_557_600_000) || 0) : null;
    return <FirmArt name={d.name} years={years} />;
  }
  if (step === "org") {
    const names = data.org.departments.map((x) => x.name);
    return (
      <OrgArt
        name={d.name}
        departments={[...names, ...d.picked.filter((p) => !names.some((n) => same(n, p)))]}
      />
    );
  }
  if (step === "calendar") {
    const first = d.week.days.find((x) => x.on);
    return (
      <CalendarArt
        days={d.week.days.map((x) => x.on)}
        from={hours(first?.from ?? "")}
        to={hours(first?.to ?? "")}
        weekly={Math.round(weeklyHours(d.week) * 10) / 10}
      />
    );
  }
  if (step === "team") {
    const people = staff(data);
    return (
      <TeamArt
        total={people.length}
        send={d.send}
        people={people.slice(0, 4).map((r) => ({ name: r.name, dept: r.department }))}
      />
    );
  }
  if (step === "legal") return <LegalArt read={data.legal !== null || d.read} />;
  const template = data.templates.find((x) => x.key === d.flow);
  const published = data.flows.find((f) => f.published);
  return (
    <FlowArt
      name={template?.name ?? published?.name ?? STEPS.flow.short}
      path={flowPath(template?.definition ?? {})}
    />
  );
}

const rise = {
  out: { opacity: 0, y: 18, filter: "blur(6px)" },
  in: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: 0.45, ease: EASE } },
};

/** The one main button: leans toward the pointer and catches a light now and then. */
function Primary({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  const calm = useReducedMotion();
  return (
    <Magnetic strength={0.25} range={80} disableOnTouch>
      <Shine enable={!calm} enableOnHover={false} loop delay={1400} loopDelay={4500} asChild>
        <Button
          size="lg"
          onClick={onClick}
          disabled={disabled}
          className="group rounded-full px-7 shadow-[0_10px_24px_-8px_var(--primary)]"
        >
          {children}
          <ArrowRight className="transition-transform duration-200 group-hover:translate-x-1" />
        </Button>
      </Shine>
    </Magnetic>
  );
}

function Title({ text }: { text: string }) {
  return (
    <h1
      aria-label={text}
      className="font-heading text-[2.25rem] leading-[1.08] font-semibold tracking-[-0.025em] md:text-[2.75rem]"
    >
      <SplittingText
        aria-hidden="true"
        type="words"
        text={text}
        stagger={0.05}
        initial={{ y: 24, opacity: 0, filter: "blur(8px)" }}
        animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
        transition={{ duration: 0.55, ease: EASE }}
      />
    </h1>
  );
}

export function SetupWizardPage() {
  const panel = usePanel();
  if (!panel.isOwner || panel.locked) return <Navigate to={`/${panel.slug}`} replace />;
  return <Wizard key={panel.tenantId} panel={panel} />;
}

function Wizard({ panel }: { panel: PanelState }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const keys = visibleSteps(panel.permissions, panel.features);
  const at = Math.min(Math.max(Number(params.get("adim") ?? 1) - 1 || 0, 0), keys.length);
  const [data, setData] = useState<WizardData>();
  const [failed, setFailed] = useState(false);
  const [d, setDraft] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const saving = useRef(false);
  const latest = useRef(panel);
  latest.current = panel;
  const set: Patch = (patch) => setDraft((old) => old && { ...old, ...patch });

  // Read on entry and on return to the tab, never over what is being typed.
  const load = useCallback(async () => {
    try {
      const next = await loadWizard(latest.current);
      setData(next);
      setDraft((old) => old ?? draftOf(latest.current, next));
      setFailed(false);
      return next;
    } catch {
      setFailed(true);
      return undefined;
    }
  }, []);
  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [load]);

  const go = (i: number) => setParams({ adim: String(i + 1) });
  const leave = () => {
    localStorage.setItem(dismissedKey(panel.tenantId), "1");
    navigate(`/${panel.slug}`);
  };
  const key = keys[at];

  async function next() {
    if (!data || !d || !key || saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      // What another tab or a half-finished try already wrote counts.
      const now = await load();
      if (!now) throw new Error(t("Kaydedilemedi. Tekrar deneyin."));
      if (key === "firm") await saveFirm(panel, now, d);
      if (key === "org") {
        // A name still in the box counts as picked.
        const own = d.own.trim();
        const typed = own && !d.picked.some((p) => same(p, own)) ? [own] : [];
        await saveDepartments(panel, now, [...d.picked, ...typed]);
      }
      if (key === "calendar") await saveCalendar(panel, now, d.week, d.weekTouched);
      if (key === "team" && d.send) await sendNotices(panel);
      if (key === "legal") await saveLegal(panel, now, d.values, d.read);
      if (key === "flow") await publishTemplate(panel, now, d.flow);
      await load();
      set({ logo: null, picked: [], own: "", weekTouched: false, send: false });
      go(at + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Kaydedilemedi. Tekrar deneyin."));
      await load();
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const fields = data && d ? { panel, data, d, set } : null;
  const missing = data ? keys.filter((k) => !isDone[k](data)) : [];

  return (
    <MotionConfig reducedMotion="user">
      {/* The drawings reach past their box; on a phone that must not scroll the page sideways. */}
      <div className="flex min-h-dvh flex-col overflow-x-clip bg-surface lg:h-dvh">
        <header className="flex items-center gap-4 px-4 py-3 md:px-6">
          <Logo className="h-6" />
          <ol
            aria-label={t("Kurulum adımları")}
            className="mx-auto flex w-full max-w-2xl gap-1.5 max-md:hidden"
          >
            {keys.map((k, i) => (
              <li key={k} className="flex-1">
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-current={i === at ? "step" : undefined}
                  className="flex w-full flex-col gap-2 py-1.5 text-left"
                >
                  <span className="h-1 overflow-hidden rounded-full bg-foreground/10">
                    <motion.span
                      className="block h-full rounded-full bg-primary"
                      initial={false}
                      animate={{ width: i === at || (data && isDone[k](data)) ? "100%" : "0%" }}
                      transition={{ duration: 0.5, ease: EASE }}
                    />
                  </span>
                  <span
                    className={cn(
                      "flex items-center gap-1 text-xs",
                      i === at ? "font-semibold" : "text-foreground-muted",
                    )}
                  >
                    {data && i !== at && isDone[k](data) && (
                      <Check className="size-3 text-primary" strokeWidth={3} />
                    )}
                    {STEPS[k].short}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          <span className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <Button variant="ghost" size="sm" onClick={leave}>
              {t("Sonra tamamla")}
            </Button>
          </span>
        </header>

        {!fields ? (
          <main className="grid flex-1 place-items-center p-6 text-sm text-foreground-muted">
            {failed ? (
              <Button variant="secondary" onClick={() => void load()}>
                {t("Yüklenemedi. Tekrar dene")}
              </Button>
            ) : (
              <p role="status">{t("Yükleniyor…")}</p>
            )}
          </main>
        ) : key ? (
          <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
            <main className="flex min-h-0 flex-col">
              <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 lg:px-[clamp(1rem,6vw,7rem)]">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={key}
                    initial="out"
                    animate="in"
                    exit={{ opacity: 0, y: -12 }}
                    variants={{ in: { transition: { staggerChildren: 0.09 } } }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && e.target instanceof HTMLInputElement) void next();
                    }}
                    className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center-safe gap-8"
                  >
                    <motion.div variants={rise} className="flex flex-col gap-3">
                      <p className="text-sm text-foreground-muted tabular-nums">
                        {at + 1} / {keys.length}
                      </p>
                      <Title text={STEPS[key].title} />
                      <p className="text-base leading-relaxed text-foreground-muted">
                        {STEPS[key].why}
                      </p>
                    </motion.div>
                    <motion.div variants={rise}>
                      {key === "firm" && <FirmFields {...fields} />}
                      {key === "org" && <OrgFields {...fields} />}
                      {key === "calendar" && <CalendarFields {...fields} />}
                      {key === "team" && (
                        <TeamFields {...fields} onImport={() => setImporting(true)} />
                      )}
                      {key === "legal" && <LegalFields {...fields} />}
                      {key === "flow" && <FlowFields {...fields} />}
                    </motion.div>
                    <motion.div variants={rise} className="flex items-center gap-2 pt-2">
                      <Primary onClick={() => void next()} disabled={busy}>
                        {at === keys.length - 1 ? t("Kurulumu bitir") : t("Devam et")}
                      </Primary>
                      <Button size="lg" variant="ghost" disabled={busy} onClick={() => go(at + 1)}>
                        {t("Atla")}
                      </Button>
                      {at > 0 && (
                        <Button
                          size="lg"
                          variant="ghost"
                          className="ml-auto"
                          disabled={busy}
                          onClick={() => go(at - 1)}
                        >
                          <ArrowLeft />
                          {t("Geri")}
                        </Button>
                      )}
                    </motion.div>
                  </motion.div>
                </AnimatePresence>
              </div>
            </main>
            <aside className="grid min-h-0 place-items-center px-4 py-6 lg:pr-10">
              <AnimatePresence mode="wait">
                <motion.div
                  key={key}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.3, ease: EASE }}
                  className="flex size-full items-center justify-center"
                >
                  <Art step={key} data={fields.data} d={fields.d} />
                </motion.div>
              </AnimatePresence>
            </aside>
          </div>
        ) : (
          <main className="grid min-h-0 flex-1 items-center gap-6 px-4 py-6 lg:grid-cols-2 lg:px-[clamp(1rem,6vw,7rem)]">
            <div className="flex max-w-md flex-col items-start gap-8 lg:justify-self-end">
              <Title
                text={
                  missing.length
                    ? t("Birkaç adım kaldı")
                    : t("{name} hazır", { name: panel.tenantName })
                }
              />
              <dl className="flex gap-10">
                {(
                  [
                    [fields.data.org.departments.length, t("departman")],
                    [staff(fields.data).length, t("personel kartı")],
                    [fields.data.flows.filter((f) => f.published).length, t("yayında akış")],
                  ] as const
                ).map(([n, label]) => (
                  <div key={label} className="flex flex-col-reverse gap-1">
                    <dt className="text-sm text-foreground-muted">{label}</dt>
                    <dd className="font-heading text-6xl font-semibold tabular-nums">
                      <SlidingNumber number={n} fromNumber={0} />
                    </dd>
                  </div>
                ))}
              </dl>
              {missing.length > 0 && (
                <p className="flex flex-wrap items-center gap-2 text-sm text-foreground-muted">
                  {t("Tamamlanmayanlar:")}
                  {missing.map((k) => (
                    <Button
                      key={k}
                      variant="secondary"
                      size="sm"
                      onClick={() => go(keys.indexOf(k))}
                    >
                      {STEPS[k].short}
                    </Button>
                  ))}
                </p>
              )}
              <Primary onClick={leave}>{t("Panele geç")}</Primary>
            </div>
            <div className="flex justify-center">
              <DoneArt name={panel.tenantName} />
            </div>
          </main>
        )}
      </div>
      {fields && (
        <EmployeeImportDialog
          open={importing}
          onClose={() => {
            setImporting(false);
            void load();
          }}
          panel={panel}
          org={fields.data.org}
          people={fields.data.rows}
        />
      )}
      <Toaster />
    </MotionConfig>
  );
}
