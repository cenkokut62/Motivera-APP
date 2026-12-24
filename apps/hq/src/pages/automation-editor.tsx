import {
  AUTOMATION_EVENTS,
  AUTOMATION_PRESETS,
  type AutomationEvent,
  type AutomationRule,
  EMPLOYEE_RANGES,
  SECTORS,
  automationAsk,
  automationSchema,
  describeAutomation,
  isMoment,
} from "@motivera/shared";
import {
  Alert,
  type AnimatedIcon,
  Badge,
  Block,
  Button,
  Checkbox,
  ConfirmDialog,
  Field,
  Input,
  OverviewSkeleton,
  Page,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  blockBodyClass,
  cn,
  toast,
} from "@motivera/ui";
import {
  ArrowLeft,
  CalendarCheck,
  ChevronDown,
  Eye,
  ListFilter,
  Mail,
  Send,
  Tag,
  Trash2,
  UserRound,
  Zap,
} from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import {
  type Automations,
  EVENT_ICON,
  type Preview,
  type SavedRule,
  firmNames,
  previewAutomation,
  useAutomations,
  useCanAutomate,
  useSaveAutomation,
} from "./automations";

const BLANK: AutomationRule = {
  name: "",
  event: "trial_ending",
  threshold: 7,
  conditions: {},
  actions: {},
};
const BackLink = () => (
  <Button asChild variant="ghost">
    <Link to="/otomasyon">
      <ArrowLeft />
      Otomasyon
    </Link>
  </Button>
);

/** /otomasyon/yeni (?hazir= starts from a ready-made rule) and /otomasyon/:ruleId */
export function AutomationEditorPage() {
  const { ruleId } = useParams();
  const [query] = useSearchParams();
  const allowed = useCanAutomate();
  const { data, failed, load } = useAutomations(allowed);
  const isNew = ruleId === "yeni";
  const existing = data?.rules.find((r) => r.id === ruleId);

  if (!allowed || failed || (data && !isNew && !existing))
    return (
      <Page title="Kural" actions={<BackLink />}>
        <Alert title="Kural açılamadı">
          {allowed
            ? "Silinmiş olabilir ya da bağlantı kurulamadı. Otomasyon sayfasından yeniden deneyin."
            : "Otomasyonları yönetme ve firmaları görme yetkisi gerekir."}
        </Alert>
      </Page>
    );
  if (!data)
    return (
      <Page title="Kural" actions={<BackLink />}>
        <OverviewSkeleton />
      </Page>
    );
  const key = query.get("hazir") ?? "";
  const preset = Object.hasOwn(AUTOMATION_PRESETS, key) ? AUTOMATION_PRESETS[key]!.rule : BLANK;
  return (
    <Editor
      key={`${ruleId}${key}`}
      existing={existing}
      start={existing ?? preset}
      data={data}
      reload={load}
    />
  );
}

function Editor({
  existing,
  start,
  data,
  reload,
}: {
  existing: SavedRule | undefined;
  start: AutomationRule;
  data: Automations;
  reload: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const [rule, setRule] = useState<AutomationRule>({
    name: start.name,
    event: start.event,
    threshold: start.threshold,
    conditions: start.conditions,
    actions: start.actions,
  });
  const [saved, setSaved] = useState(rule);
  const [tried, setTried] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { busy, save, dialog } = useSaveAutomation((_, enabled) => {
    toast.success(enabled ? "Kural kaydedildi ve açık" : "Kural kapalı olarak kaydedildi");
    if (!existing) return void navigate("/otomasyon");
    setSaved(rule);
    void reload();
  });

  const dirty = JSON.stringify(rule) !== JSON.stringify(saved);
  const parsed = automationSchema.safeParse(rule);
  const errors: Record<string, string> = {};
  if (tried && !parsed.success)
    for (const i of parsed.error.issues) errors[i.path.join(".")] ??= i.message;
  const ask = automationAsk(rule.event);
  const def = AUTOMATION_EVENTS[rule.event];

  const condition = (next: Partial<AutomationRule["conditions"]>) =>
    setRule((r) => ({ ...r, conditions: clean({ ...r.conditions, ...next }) }));
  const action = (next: Partial<AutomationRule["actions"]>) =>
    setRule((r) => ({ ...r, actions: clean({ ...r.actions, ...next }) }));

  // Leaving with unsaved work asks first (closing the tab, reloading).
  useEffect(() => {
    if (!dirty) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [dirty]);

  function submit(enabled: boolean) {
    setTried(true);
    if (parsed.success) void save(existing?.id ?? null, parsed.data as AutomationRule, enabled);
  }
  async function remove() {
    setDeleting(true);
    const { error } = await supabase.rpc("hq_delete_automation", { p_id: existing!.id });
    setDeleting(false);
    if (error) return void toast.error("Kural silinemedi, yeniden deneyin.");
    toast.success("Kural silindi");
    navigate("/otomasyon");
  }

  const { assign, tag, task, email, firm_email: letter } = rule.actions;
  const firmOwner = "Firmanın HQ sorumlusu";
  return (
    <Page
      title={existing ? saved.name : "Yeni kural"}
      badge={
        existing && (
          <Badge tone={existing.enabled ? "success" : "neutral"} dot>
            {existing.enabled ? "Açık" : "Kapalı"}
          </Badge>
        )
      }
      description="Üç adım: ne olunca, hangi firmalar için, ne yapılsın."
      actions={
        <>
          {existing && (
            <Button variant="ghost" onClick={() => setRemoving(true)}>
              <Trash2 />
              Sil
            </Button>
          )}
          <BackLink />
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit(existing ? existing.enabled : true);
        }}
        className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]"
      >
        <div className="flex min-w-0 flex-col gap-5">
          <Block title="Ne olunca" icon={Zap} bodyClassName={blockBodyClass}>
            <Field label="Olay" hint={"hint" in def ? def.hint : undefined}>
              {(p) => (
                <Select
                  value={rule.event}
                  onValueChange={(v) => {
                    const event = v as AutomationEvent;
                    setRule((r) => ({
                      ...r,
                      event,
                      threshold: automationAsk(event)?.start ?? null,
                    }));
                  }}
                >
                  <SelectTrigger {...p} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(AUTOMATION_EVENTS).map(([key, e]) => (
                      <SelectItem key={key} value={key}>
                        {e.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            {ask && (
              <Field label={ask.label} error={errors.threshold}>
                {(p) => (
                  <NumberInput
                    {...p}
                    min={ask.min}
                    max={ask.max}
                    value={rule.threshold}
                    onChange={(threshold) => setRule((r) => ({ ...r, threshold }))}
                  />
                )}
              </Field>
            )}
          </Block>

          <Block
            title="Hangi firmalar için"
            note="Seçim yapmazsanız bütün firmalar için çalışır. Birden çok seçim yaparsanız hepsine uyan firmalar alınır."
            icon={ListFilter}
            bodyClassName={cn(blockBodyClass, "grid sm:grid-cols-2")}
          >
            <Pick
              label="Paket"
              options={[["none", "Paketi yok"], ...data.plans.map((p) => [p.id, p.name] as const)]}
              value={rule.conditions.plans}
              onChange={(plans) => condition({ plans })}
            />
            <Pick
              label="Sektör"
              options={Object.entries(SECTORS)}
              value={rule.conditions.sectors}
              onChange={(sectors) => condition({ sectors })}
            />
            <Pick
              label="Çalışan sayısı"
              options={Object.entries(EMPLOYEE_RANGES)}
              value={rule.conditions.ranges}
              onChange={(ranges) => condition({ ranges })}
            />
            <Pick
              label="Etiket"
              options={[...new Set([...data.tags, ...(rule.conditions.tags ?? [])])].map((t) => [
                t,
                t,
              ])}
              empty="Firmalarda henüz etiket yok"
              value={rule.conditions.tags}
              onChange={(tags) => condition({ tags })}
            />
            <Field label="HQ sorumlusu">
              {(p) => (
                <Select
                  value={rule.conditions.owner ?? "any"}
                  onValueChange={(v) =>
                    condition({ owner: v === "any" ? undefined : (v as "none" | "some") })
                  }
                >
                  <SelectTrigger {...p} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="any">Fark etmez</SelectItem>
                    <SelectItem value="none">Sorumlusu yok</SelectItem>
                    <SelectItem value="some">Sorumlusu var</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </Field>
          </Block>

          <Block
            title="Ne yapılsın"
            note="Birini ya da birkaçını açın. Firma sahibine e-posta dışındaki işlemleri firma görmez."
            icon={CalendarCheck}
          >
            {errors.actions && (
              <p role="alert" className="p-2.5 text-sm font-medium text-danger">
                {errors.actions}
              </p>
            )}
            <Action
              icon={UserRound}
              title="Sorumlu ata"
              about="Sorumlusu olan firma değişmez."
              on={assign !== undefined}
              onToggle={(on) => action({ assign: on ? "turn" : undefined })}
            >
              <Field label="Kime" error={errors["actions.assign"]}>
                {(p) => (
                  <PersonSelect
                    {...p}
                    first={[["turn", "Sıradaki kişi"]]}
                    staff={data.staff}
                    value={assign ?? ""}
                    onChange={(v) => action({ assign: v })}
                  />
                )}
              </Field>
              {assign === "turn" && !data.turn && (
                <Alert title="Atama sırası boş">
                  Sıradan kişi verilebilmesi için{" "}
                  <Link className={linkClass} to="/otomasyon?bolum=atama">
                    Sorumlu atama
                  </Link>{" "}
                  bölümünden en az bir rol seçin.
                </Alert>
              )}
            </Action>
            <Action
              icon={CalendarCheck}
              title="Takip görevi aç"
              about="Görev, kişinin HQ özet ekranında ve firmanın Takip bölümünde görünür."
              on={task !== undefined}
              onToggle={(on) =>
                action({ task: on ? { title: "", days: 1, to: "owner" } : undefined })
              }
            >
              {task && (
                <>
                  <Field label="Yapılacak iş" error={errors["actions.task.title"]}>
                    {(p) => (
                      <Input
                        {...p}
                        placeholder="Paket seçimi için ara"
                        maxLength={200}
                        value={task.title}
                        onChange={(e) => action({ task: { ...task, title: e.target.value } })}
                      />
                    )}
                  </Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field
                      label="Kaç gün içinde"
                      hint="0 yazarsanız aynı gün."
                      error={errors["actions.task.days"]}
                    >
                      {(p) => (
                        <NumberInput
                          {...p}
                          min={0}
                          max={60}
                          value={task.days}
                          onChange={(days) =>
                            action({ task: { ...task, days: days ?? Number.NaN } })
                          }
                        />
                      )}
                    </Field>
                    <Field label="Kim yapsın" error={errors["actions.task.to"]}>
                      {(p) => (
                        <PersonSelect
                          {...p}
                          first={[
                            ["owner", firmOwner],
                            ["none", "Kimseye verme"],
                          ]}
                          staff={data.staff}
                          value={task.to}
                          onChange={(to) => action({ task: { ...task, to } })}
                        />
                      )}
                    </Field>
                  </div>
                </>
              )}
            </Action>
            <Action
              icon={Tag}
              title="Etiket ekle"
              about="Firma listesinde bu etiketle süzebilirsiniz."
              on={tag !== undefined}
              onToggle={(on) => action({ tag: on ? "" : undefined })}
            >
              <Field label="Etiket" error={errors["actions.tag"]}>
                {(p) => (
                  <Input
                    {...p}
                    placeholder="Deneme bitiyor"
                    maxLength={30}
                    value={tag ?? ""}
                    onChange={(e) => action({ tag: e.target.value })}
                  />
                )}
              </Field>
            </Action>
            <Action
              icon={Mail}
              title="Ekibe e-posta gönder"
              about="Yalnızca firmaları görme yetkisi olan kişilere gider."
              on={email !== undefined}
              onToggle={(on) => action({ email: on ? { owner: true, roles: [] } : undefined })}
            >
              {email && (
                <fieldset
                  className="flex flex-col"
                  aria-describedby={errors["actions.email"] ? "email-error" : undefined}
                >
                  <legend className="mb-1 text-sm font-medium">Kime</legend>
                  <Tick
                    label={firmOwner}
                    checked={email.owner}
                    onChange={(owner) => action({ email: { ...email, owner } })}
                  />
                  {data.roles.map((r) => (
                    <Tick
                      key={r.id}
                      label={`${r.name} rolündekiler`}
                      detail={
                        r.people === 0
                          ? "Bu rolde e-posta alabilecek kimse yok"
                          : `${r.people} kişi`
                      }
                      checked={email.roles.includes(r.id)}
                      onChange={(on) =>
                        action({
                          email: {
                            ...email,
                            roles: on
                              ? [...email.roles, r.id]
                              : email.roles.filter((x) => x !== r.id),
                          },
                        })
                      }
                    />
                  ))}
                  {errors["actions.email"] && (
                    <p id="email-error" className="text-[0.8125rem] font-medium text-danger">
                      {errors["actions.email"]}
                    </p>
                  )}
                </fieldset>
              )}
            </Action>
            <Action
              icon={Send}
              title="Firma sahibine e-posta gönder"
              about="Kural aynı firmaya 30 günde en çok bir kez gönderir."
              on={letter !== undefined}
              onToggle={(on) =>
                action({ firm_email: on ? (data.letters[0]?.id ?? "") : undefined })
              }
            >
              {data.letters.length === 0 ? (
                <p className="text-sm text-foreground-muted">
                  Henüz şablon yok. Önce E-posta şablonları sayfasından bir şablon ekleyin.
                </p>
              ) : (
                <Field label="Gönderilecek şablon" error={errors["actions.firm_email"]}>
                  {(p) => (
                    <Select
                      value={letter ?? ""}
                      onValueChange={(firm_email) => action({ firm_email })}
                    >
                      <SelectTrigger {...p} className="w-full">
                        <SelectValue placeholder="Şablon seçin" />
                      </SelectTrigger>
                      <SelectContent>
                        {data.letters.map((l) => (
                          <SelectItem key={l.id} value={l.id}>
                            {l.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </Field>
              )}
            </Action>
          </Block>

          <Block title="Kuralın adı" icon={Zap} bodyClassName={blockBodyClass}>
            <Field
              label="Ad"
              hint="Listede, çalışma geçmişinde ve ekibe giden e-postada görünür."
              error={errors.name}
            >
              {(p) => (
                <Input
                  {...p}
                  placeholder="Denemesi biten firmayı ara"
                  maxLength={80}
                  value={rule.name}
                  onChange={(e) => setRule((r) => ({ ...r, name: e.target.value }))}
                />
              )}
            </Field>
          </Block>
        </div>

        <aside className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-6">
          <Summary rule={rule} id={existing?.id ?? null} data={data} />
        </aside>

        <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-card bg-background px-5 py-3 shadow-(--shadow-pop) ring-1 ring-border lg:col-span-2">
          <p
            role={tried && !parsed.success ? "alert" : "status"}
            className={cn(
              "text-sm",
              tried && !parsed.success ? "font-medium text-danger" : "text-foreground-muted",
            )}
          >
            {tried && !parsed.success
              ? "Bazı alanları düzeltmeniz gerekiyor."
              : dirty
                ? "Kaydedilmemiş değişiklikler var"
                : existing
                  ? "Bütün değişiklikler kaydedildi"
                  : "Kural siz açana kadar çalışmaz"}
          </p>
          <div className="flex flex-wrap gap-2">
            {!existing && (
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => submit(false)}
              >
                Kapalı kaydet
              </Button>
            )}
            <Button type="submit" disabled={busy || (existing !== undefined && !dirty)}>
              {busy ? "Kaydediliyor…" : existing ? "Kaydet" : "Kaydet ve aç"}
            </Button>
          </div>
        </div>
      </form>
      {dialog}
      <ConfirmDialog
        open={removing}
        onOpenChange={(o) => !deleting && setRemoving(o)}
        icon={<Trash2 />}
        title="Kural silinsin mi?"
        description={saved.name}
        points={[
          "Kural bir daha çalışmaz ve geri getirilemez.",
          "Açtığı görevler, eklediği etiketler ve çalışma geçmişi kalır.",
        ]}
        confirmLabel="Kuralı sil"
        busy={deleting}
        onConfirm={() => void remove()}
      />
    </Page>
  );
}

/** Drops what is not chosen, so an open choice is never sent. */
function clean<T extends object>(o: T): T {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined && !(Array.isArray(v) && v.length === 0)),
  ) as T;
}

const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt className="text-[0.8125rem] text-foreground-muted">{label}</dt>
    <dd className="text-sm font-medium [overflow-wrap:anywhere]">{children}</dd>
  </div>
);

/** The rule in words, and the firms it would work for today. */
function Summary({
  rule,
  id,
  data,
}: {
  rule: AutomationRule;
  id: string | null;
  data: Automations;
}) {
  const say = describeAutomation(rule, data);
  // Only what decides the firms; the name and the actions may still be unfinished.
  const probe: AutomationRule = {
    event: rule.event,
    threshold: rule.threshold,
    conditions: rule.conditions,
    name: "-",
    actions: { tag: "-" },
  };
  const asked = JSON.stringify(probe);
  const valid = automationSchema.safeParse(probe).success;
  const [result, setResult] = useState<{ asked: string; preview: Preview | null }>();
  useEffect(() => {
    if (!valid) return;
    let live = true;
    const timer = setTimeout(async () => {
      const res = await previewAutomation(id, JSON.parse(asked) as AutomationRule);
      if (live) setResult({ asked, preview: res.error ? null : (res.data as Preview) });
    }, 400);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [asked, id, valid]);
  const preview = result?.asked === asked ? result.preview : undefined;
  return (
    <>
      <Block title="Kuralın özeti" icon={EVENT_ICON[rule.event]} bodyClassName={blockBodyClass}>
        <dl className="flex flex-col gap-3">
          <Line label="Ne olunca">{say.when}</Line>
          <Line label="Hangi firmalar">{say.who}</Line>
          <Line label="Ne yapılsın">
            {say.what.length === 0 ? "Henüz seçilmedi" : say.what.join(", ")}
          </Line>
        </dl>
      </Block>
      <Block
        title={isMoment(rule.event) ? "Son 30 günde olsaydı" : "Bugün uyan firmalar"}
        note="Deneme sonucu. Hiçbir işlem yapılmaz."
        icon={Eye}
        bodyClassName={blockBodyClass}
      >
        <div aria-live="polite" className="text-sm">
          {preview === undefined && (
            <p className="text-foreground-muted">
              {valid ? "Hesaplanıyor…" : "Gün ya da puan sayısını düzeltince hesaplanır."}
            </p>
          )}
          {preview === null && (
            <p className="text-foreground-muted">
              Şu an hesaplanamadı. Kuralı yine kaydedebilirsiniz.
            </p>
          )}
          {preview && preview.total === 0 && (
            <p className="text-foreground-muted">Kurala uyan firma yok.</p>
          )}
          {preview && preview.total > 0 && (
            <>
              <p className="font-heading text-2xl font-semibold tabular-nums">
                {preview.total} firma
              </p>
              <p className="mt-1 text-foreground-muted [overflow-wrap:anywhere]">
                {firmNames(preview)}
              </p>
            </>
          )}
          {isMoment(rule.event) && (
            <p className="mt-3 text-foreground-muted">
              Kural açıldıktan sonra olanlar için çalışır, eskiler için çalışmaz.
            </p>
          )}
        </div>
      </Block>
    </>
  );
}

/** One kind of work: a switch, and its fields while it is on. */
function Action({
  icon,
  title,
  about,
  on,
  onToggle,
  children,
}: {
  icon: AnimatedIcon;
  title: string;
  about: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  children: ReactNode;
}) {
  const Icon = icon;
  return (
    <div className="border-b border-border/70 px-2.5 py-3 last:border-0 sm:px-3">
      <div className="flex items-center gap-3">
        <Icon aria-hidden className="size-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{title}</p>
          <p className="text-[0.8125rem] text-foreground-muted">{about}</p>
        </div>
        <Switch aria-label={title} checked={on} onCheckedChange={onToggle} />
      </div>
      {on && <div className="flex flex-col gap-4 pt-4 pb-1 sm:pl-8">{children}</div>}
    </div>
  );
}

function Tick({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex min-h-10 cursor-pointer items-center gap-3 rounded-control px-2 py-1.5 text-sm hover:bg-surface-muted">
      <Checkbox checked={checked} onCheckedChange={(on) => onChange(on === true)} />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {label}
        {detail && <span className="text-foreground-muted">, {detail}</span>}
      </span>
    </label>
  );
}

type ControlProps = { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string };

function NumberInput({
  value,
  onChange,
  ...rest
}: ControlProps & {
  min: number;
  max: number;
  value: number | null;
  onChange: (n: number | null) => void;
}) {
  return (
    <Input
      {...rest}
      type="number"
      inputMode="numeric"
      className="max-w-40"
      value={value === null || Number.isNaN(value) ? "" : value}
      onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
    />
  );
}

/** Fixed choices first, then the people who may open firms. */
function PersonSelect({
  first,
  staff,
  value,
  onChange,
  ...rest
}: ControlProps & {
  first: [string, string][];
  staff: Automations["staff"];
  value: string;
  onChange: (id: string) => void;
}) {
  const known = first.some(([k]) => k === value) || staff.some((s) => s.id === value);
  return (
    <Select value={known ? value : ""} onValueChange={onChange}>
      <SelectTrigger {...rest} className="w-full">
        <SelectValue placeholder="Kişi ekipte değil, yeniden seçin" />
      </SelectTrigger>
      <SelectContent>
        {first.map(([key, label]) => (
          <SelectItem key={key} value={key}>
            {label}
          </SelectItem>
        ))}
        {staff.map((s) => (
          <SelectItem key={s.id} value={s.id}>
            {s.name ?? "Adsız kullanıcı"}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Several of a list; nothing chosen means it does not matter. */
function Pick({
  label,
  options,
  empty,
  value = [],
  onChange,
}: {
  label: string;
  options: (readonly [string, string])[];
  empty?: string;
  value?: string[];
  onChange: (next: string[]) => void;
}) {
  const names = options.filter(([k]) => value.includes(k)).map(([, l]) => l);
  return (
    <Field label={label}>
      {(p) => (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              {...p}
              type="button"
              variant="secondary"
              disabled={options.length === 0}
              className="w-full justify-between font-normal"
            >
              <span className={cn("truncate", names.length === 0 && "text-foreground-muted")}>
                {options.length === 0 ? empty : names.join(", ") || "Fark etmez"}
              </span>
              <ChevronDown aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            className="max-h-72 w-(--radix-popover-trigger-width) min-w-56 overflow-y-auto p-1.5"
          >
            <div role="group" aria-label={label}>
              {options.map(([key, text]) => (
                <Tick
                  key={key}
                  label={text}
                  checked={value.includes(key)}
                  onChange={(on) => onChange(on ? [...value, key] : value.filter((x) => x !== key))}
                />
              ))}
            </div>
          </PopoverContent>
        </Popover>
      )}
    </Field>
  );
}
