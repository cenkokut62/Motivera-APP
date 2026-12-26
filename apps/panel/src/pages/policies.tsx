import { dateLocale, t } from "@motivera/ui/i18n";
import { offeredTemplate, templateFeature } from "@motivera/shared";
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Page,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  toast,
  Rows,
  Switch,
} from "@motivera/ui";
import { FilePlus2 } from "lucide-react";
import { ArrowRight, Check, Pencil, Plus, Trash2, Gavel } from "@motivera/ui/icons";
import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { type PanelState, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { own } from "./payroll-section";
import { AddRuleDialog, type Named, RuleEditDialog, RuleSentence } from "./policy-rule-dialogs";
import { formatValue, type PolicyParameter } from "./policy-values";

export interface PolicyVersion {
  id: string;
  status: "draft" | "published";
  version: number | null;
  body: string;
  published_at: string | null;
  params: PolicyParameter[];
}

export interface Policy {
  id: string;
  name: string;
  template_key: string | null;
  employee_visible: boolean;
  require_ack: boolean;
  draft?: PolicyVersion;
  published?: PolicyVersion;
}

export interface PolicyTemplate {
  key: string;
  name: string;
  summary: string;
  rules: number;
  topics: string[];
}

export interface PoliciesData {
  policies: Policy[];
  templates: PolicyTemplate[];
  orgs: Named[];
  roles: Named[];
}

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" });
const OTHER_TOPIC = t("Diğer kurallar");

interface VersionRow {
  id: string;
  status: "draft" | "published" | "archived";
  version: number | null;
  body: string;
  published_at: string | null;
  policy_parameters: (Omit<PolicyParameter, "overrides"> & {
    policy_parameter_overrides: PolicyParameter["overrides"];
  })[];
}

async function loadPolicies(tenantId: string): Promise<PoliciesData | null> {
  const [p, t, o, r, profile] = await Promise.all([
    supabase
      .from("policies")
      .select(
        "id, name, template_key, employee_visible, require_ack, policy_versions(id, status, version, body, published_at, policy_parameters(id, code, label, topic, sentence, help, type, unit, options, option_labels, value, sort, policy_parameter_overrides(organization_id, value)))",
      )
      .eq("tenant_id", tenantId)
      .in("policy_versions.status", ["draft", "published"])
      .order("name"),
    supabase
      .from("policy_templates")
      .select("key, name, summary, hidden, sectors, policy_template_parameters(topic)")
      .order("sort"),
    supabase.from("organizations").select("id, name").eq("tenant_id", tenantId).order("name"),
    supabase.from("roles").select("id, name").eq("tenant_id", tenantId).order("name"),
    supabase.from("tenant_profiles").select("sector").eq("tenant_id", tenantId),
  ]);
  if (p.error || o.error) return null;
  const toVersion = (v: VersionRow): PolicyVersion => ({
    id: v.id,
    status: v.status === "draft" ? "draft" : "published",
    version: v.version,
    body: v.body,
    published_at: v.published_at,
    params: v.policy_parameters
      .map(({ policy_parameter_overrides, ...x }) => ({
        ...x,
        overrides: policy_parameter_overrides,
      }))
      .sort((a, b) => a.sort - b.sort || a.code.localeCompare(b.code, "tr")),
  });
  type Row = Named &
    Pick<Policy, "template_key" | "employee_visible" | "require_ack"> & {
      policy_versions: VersionRow[];
    };
  type TemplateRow = Omit<PolicyTemplate, "rules" | "topics"> & {
    policy_template_parameters: { topic: string }[];
  };
  return {
    policies: (p.data as unknown as Row[]).map((x) => {
      const draft = x.policy_versions.find((v) => v.status === "draft");
      const published = x.policy_versions.find((v) => v.status === "published");
      return {
        id: x.id,
        name: x.name,
        template_key: x.template_key,
        employee_visible: x.employee_visible,
        require_ack: x.require_ack,
        draft: draft && toVersion(draft),
        published: published && toVersion(published),
      };
    }),
    templates: (
      (t.data ?? []) as unknown as (TemplateRow & { hidden: boolean; sectors: string[] | null })[]
    )
      .filter((x) => offeredTemplate(x, profile.data?.[0]?.sector))
      .map(({ policy_template_parameters: rules, ...x }) => ({
        ...x,
        rules: rules.length,
        topics: [...new Set(rules.map((r) => r.topic))],
      })),
    orgs: o.data,
    // Roles are listed only with roles.view; without it a role value shows as "Silinmiş rol".
    roles: r.data ?? [],
  };
}

/** /:slug/yonetmelikler — the firm's policies, read as rules in sentences (doc §7, PR U2b). */
export function PoliciesPage() {
  const panel = usePanel();
  const [data, setData] = useState<PoliciesData | null>();
  const reload = useCallback(() => loadPolicies(panel.tenantId).then(setData), [panel.tenantId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  // Templates of modules the package lacks are not offered; policies made earlier stay.
  const offered = data && {
    ...data,
    templates: data.templates.filter((t) => panel.features.has(templateFeature(t.key))),
  };
  return <PoliciesView panel={panel} data={offered} onChanged={reload} />;
}

function PolicyStatus({ policy }: { policy: Policy }) {
  if (!policy.published) return <Badge tone="warning">{t("Taslak")}</Badge>;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge tone="success">
        {t("Yayında · Sürüm {version}", { version: policy.published.version ?? 0 })}
      </Badge>
      {policy.draft && <Badge tone="warning">{t("Taslak var")}</Badge>}
    </span>
  );
}

export function PoliciesView({
  panel,
  data,
  onChanged,
}: {
  panel: PanelState;
  /** undefined while loading, null when loading failed. */
  data: PoliciesData | null | undefined;
  onChanged: () => void;
}) {
  const canManage = panel.permissions.has("policies.manage");
  const [selectedId, setSelectedId] = useState<string>();
  const [creating, setCreating] = useState<string | null>();
  const policies = data?.policies ?? [];
  const selected = policies.find((p) => p.id === selectedId) ?? policies[0];

  return (
    <Page
      title={t("Yönetmelikler")}
      description={t(
        "Firmanızın kurallarını burada yazarsınız. Onay akışları değerleri buradan okur; yayınladığınız değer yeni taleplerde geçerli olur.",
      )}
      actions={
        canManage &&
        policies.length > 0 && (
          <Button variant="secondary" onClick={() => setCreating(null)}>
            <Plus />
            {t("Yönetmelik oluştur")}
          </Button>
        )
      }
    >
      {data === null && (
        <Alert title={t("Yönetmelikler yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      )}
      {data === undefined && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
      {data && policies.length === 0 && canManage && (
        <section aria-labelledby="start" className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <h2 id="start" className="font-heading text-xl font-semibold tracking-[-0.01em]">
              {t("Hazır bir şablonla başlayın")}
            </h2>
            <p className="max-w-2xl text-sm leading-relaxed text-foreground-muted">
              {t(
                "Şablondaki kurallar yaygın uygulamaya göre doldurulmuştur. Değerleri firmanıza göre değiştirir, isterseniz kendi kurallarınızı ekler, sonra yayınlarsınız.",
              )}
            </p>
          </div>
          <TemplateCards templates={data.templates} onPick={(key) => setCreating(key)} />
        </section>
      )}
      {data && policies.length === 0 && !canManage && (
        <EmptyState
          illustration="inbox"
          title={t("Henüz yönetmelik yok")}
          description={t("Firmanızın yetkilileri yönetmelik yayınladığında burada görünür.")}
        />
      )}
      {data && selected && (
        <div className="grid items-start gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <nav
            aria-label={t("Yönetmelik listesi")}
            className="flex flex-col gap-1 rounded-card border border-border bg-background p-2 shadow-shell lg:sticky lg:top-6"
          >
            {policies.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-current={p.id === selected.id || undefined}
                onClick={() => setSelectedId(p.id)}
                className="flex flex-col items-start gap-1.5 rounded-[10px] px-3 py-2.5 text-left transition-colors duration-120 hover:bg-surface-muted aria-[current]:bg-accent-soft"
              >
                <span className="truncate text-sm font-medium">{p.name}</span>
                <PolicyStatus policy={p} />
              </button>
            ))}
          </nav>
          <PolicyPanel
            key={selected.id}
            policy={selected}
            data={data}
            panel={panel}
            canManage={canManage}
            onChanged={onChanged}
          />
        </div>
      )}
      {data && (
        <CreatePolicyDialog
          open={creating !== undefined}
          initial={creating ?? null}
          templates={data.templates}
          names={policies.map((p) => p.name)}
          tenantId={panel.tenantId}
          onClose={() => setCreating(undefined)}
          onCreated={(id) => {
            setCreating(undefined);
            setSelectedId(id);
            onChanged();
          }}
        />
      )}
    </Page>
  );
}

function TemplateCards({
  templates,
  picked,
  onPick,
}: {
  templates: PolicyTemplate[];
  picked?: string | null;
  onPick: (key: string | null) => void;
}) {
  const card = (key: string | null, title: string, body: ReactNode, meta: ReactNode) => {
    const on = picked === key;
    return (
      <button
        key={key ?? "blank"}
        type="button"
        aria-pressed={picked === undefined ? undefined : on}
        onClick={() => onPick(key)}
        className={cn(
          "group flex flex-col gap-3 rounded-card border bg-background p-5 text-left shadow-shell transition-[border-color,box-shadow] duration-150",
          "hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          on ? "border-primary ring-1 ring-primary" : "border-border",
        )}
      >
        <span className="flex items-start justify-between gap-3">
          <span className="font-heading text-base font-semibold">{title}</span>
          {picked === undefined ? (
            <ArrowRight className="size-4 shrink-0 text-foreground-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
          ) : (
            on && <Check className="size-4 shrink-0 text-primary" strokeWidth={2.5} />
          )}
        </span>
        <span className="text-sm leading-relaxed text-foreground-muted">{body}</span>
        <span className="mt-auto text-[0.8125rem] font-medium text-foreground-muted">{meta}</span>
      </button>
    );
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {templates.map((tpl) =>
        card(
          tpl.key,
          tpl.name,
          tpl.summary,
          <>
            <span className="text-foreground">{t("{count} kural", { count: tpl.rules })}</span> ·{" "}
            {tpl.topics.join(", ")}
          </>,
        ),
      )}
      {card(
        null,
        t("Boş yönetmelik"),
        t("Kuralları kendiniz yazarsınız. Her kuralı adım adım, örneklerle eklersiniz."),
        t("Kural yok, siz eklersiniz"),
      )}
    </div>
  );
}

function PolicyPanel({
  policy,
  data,
  panel,
  canManage,
  onChanged,
}: {
  policy: Policy;
  data: PoliciesData;
  panel: PanelState;
  canManage: boolean;
  onChanged: () => void;
}) {
  const [view, setView] = useState<"draft" | "published">(policy.draft ? "draft" : "published");
  const shown =
    (view === "draft" ? policy.draft : policy.published) ?? policy.draft ?? policy.published;
  const editable = canManage && shown?.status === "draft";
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"publish" | "discard">();
  const template = data.templates.find((t) => t.key === policy.template_key);

  async function openDraft() {
    setBusy(true);
    const { error } = await supabase.rpc("create_policy_draft", { p_policy_id: policy.id });
    setBusy(false);
    if (error) return toast.error(t("Taslak açılamadı. Tekrar deneyin."));
    setView("draft");
    onChanged();
  }

  async function publish() {
    if (!policy.draft) return;
    setBusy(true);
    const { data: n, error } = await supabase.rpc("publish_policy_version", {
      p_version_id: policy.draft.id,
    });
    setBusy(false);
    setConfirm(undefined);
    if (error)
      return toast.error(
        error.code === "22023" ? error.message : t("Yayınlanamadı. Tekrar deneyin."),
      );
    toast.success(t("Sürüm {n} yayınlandı", { n }), { description: policy.name });
    setView("published");
    onChanged();
  }

  async function discard() {
    if (!policy.draft) return;
    setBusy(true);
    const { error } = await supabase.from("policy_versions").delete().eq("id", policy.draft.id);
    setBusy(false);
    setConfirm(undefined);
    if (error) return toast.error(t("Taslak silinemedi. Tekrar deneyin."));
    toast.success(t("Taslak silindi"), { description: policy.name });
    setView("published");
    onChanged();
  }

  return (
    <section aria-label={policy.name} className="framed flex min-w-0 flex-col overflow-hidden">
      <header className="flex flex-col gap-4 px-5 pt-5 pb-4 sm:px-7 sm:pt-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1.5">
            {template && (
              <span className="text-xs font-semibold tracking-[0.06em] text-primary uppercase">
                {t("Motivera şablonu")}
              </span>
            )}
            <h2 className="font-heading text-[1.375rem] leading-tight font-semibold tracking-[-0.015em]">
              {policy.name}
            </h2>
            <p className="text-sm text-foreground-muted">
              {policy.published?.published_at
                ? t("Sürüm {version}, {date} tarihinde yayınlandı.", {
                    version: policy.published.version ?? 0,
                    date: dateFmt.format(new Date(policy.published.published_at)),
                  })
                : t("Henüz yayınlanmadı. Yayınlayana kadar onay akışları bu kuralları kullanamaz.")}
            </p>
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              {policy.draft ? (
                <>
                  {policy.published && (
                    <Button variant="ghost" disabled={busy} onClick={() => setConfirm("discard")}>
                      {t("Taslağı sil")}
                    </Button>
                  )}
                  <Button
                    disabled={busy || policy.draft.params.length === 0}
                    title={
                      policy.draft.params.length === 0
                        ? t("Önce en az bir kural ekleyin")
                        : undefined
                    }
                    onClick={() => setConfirm("publish")}
                  >
                    {t("Taslağı yayınla")}
                  </Button>
                </>
              ) : (
                <Button variant="secondary" disabled={busy} onClick={openDraft}>
                  <Pencil />
                  {t("Değişiklik yap")}
                </Button>
              )}
            </div>
          )}
        </div>
        {shown?.status === "draft" && canManage && (
          <p className="flex items-start gap-2.5 rounded-[10px] bg-warning/[0.08] px-3.5 py-2.5 text-[0.8125rem] leading-relaxed ring-1 ring-warning/20">
            <span aria-hidden className="mt-[0.45em] size-1.5 shrink-0 rounded-full bg-warning" />
            <span>
              <strong className="font-semibold">{t("Taslak üzerinde çalışıyorsunuz.")}</strong>{" "}
              {t(
                "Değişiklikler siz yayınlayana kadar talepleri etkilemez; başlamış talepler kendi değerleriyle biter.",
              )}
            </span>
          </p>
        )}
        {canManage && <EmployeeAccess policy={policy} onChanged={onChanged} />}
      </header>

      {shown && (
        <Tabs defaultValue="rules" className="flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border bg-surface px-5 py-2.5 sm:px-7">
            <TabsList className="w-auto">
              <TabsTrigger value="rules">
                {t("Kurallar ({n})", { n: shown.params.length })}
              </TabsTrigger>
              <TabsTrigger value="text">{t("Yönetmelik metni")}</TabsTrigger>
            </TabsList>
            {policy.draft && policy.published && (
              <Tabs value={view} onValueChange={(v) => setView(v as typeof view)}>
                <TabsList aria-label={t("Gösterilen sürüm")} className="w-auto">
                  <TabsTrigger value="draft">{t("Taslak")}</TabsTrigger>
                  <TabsTrigger value="published">{t("Yayındaki sürüm")}</TabsTrigger>
                </TabsList>
              </Tabs>
            )}
          </div>
          <TabsContent value="rules" className="px-5 py-6 sm:px-7">
            <RuleList
              key={shown.id}
              version={shown}
              data={data}
              tenantId={panel.tenantId}
              editable={editable}
              onChanged={onChanged}
            />
          </TabsContent>
          <TabsContent value="text" className="px-5 py-6 sm:px-7">
            <PolicyText key={shown.id} version={shown} editable={editable} onChanged={onChanged} />
          </TabsContent>
        </Tabs>
      )}

      <ConfirmDialog
        illustration="publish"
        open={confirm === "publish"}
        onOpenChange={(o) => !o && setConfirm(undefined)}
        tone="primary"
        title={t("{name} yayınlansın mı?", { name: policy.name })}
        points={[
          t("Bundan sonra başlayan talepler bu değerlerle işler."),
          t("Başlamış talepler, başladıkları sürümün değerleriyle devam eder."),
          t("Yayınlanan sürüm değiştirilemez; değişiklik için yeni taslak açılır."),
          policy.employee_visible
            ? t("Çalışanlar yeni sürümü mobil uygulamada okur; hepsine bildirim gider.")
            : t("Çalışanlara kapalı: kimseye bildirim gitmez."),
        ]}
        confirmLabel={t("Yayınla")}
        busy={busy}
        onConfirm={publish}
      />
      <ConfirmDialog
        icon={<Trash2 />}
        open={confirm === "discard"}
        onOpenChange={(o) => !o && setConfirm(undefined)}
        title={t("Taslak silinsin mi?")}
        points={[t("Taslaktaki değişiklikler kaybolur."), t("Yayındaki sürüm olduğu gibi kalır.")]}
        confirmLabel={t("Taslağı sil")}
        busy={busy}
        onConfirm={discard}
      />
    </section>
  );
}

/** Whether employees read this policy in the mobile app, and whether they must confirm it. */
function EmployeeAccess({ policy, onChanged }: { policy: Policy; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(false);

  async function set(change: Partial<Pick<Policy, "employee_visible" | "require_ack">>) {
    setBusy(true);
    const { error } = await supabase.from("policies").update(change).eq("id", policy.id);
    setBusy(false);
    if (error) return toast.error(t("Kaydedilemedi. Tekrar deneyin."));
    toast.success(t("Kaydedildi"), { description: policy.name });
    onChanged();
  }

  return (
    <div className="flex flex-col divide-y divide-border rounded-[10px] border border-border">
      <label className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
        <span>
          <span className="font-medium">{t("Çalışanlar okuyabilsin")}</span>
          <span className="block text-[0.8125rem] text-foreground-muted">
            {t("Yayındaki metni ve kuralları mobil uygulamada görürler. Taslaklar görünmez.")}
          </span>
        </span>
        <Switch
          checked={policy.employee_visible}
          disabled={busy}
          onCheckedChange={(on) => void set({ employee_visible: on })}
        />
      </label>
      {policy.employee_visible && (
        <div className="flex flex-col gap-2 px-4 py-3">
          <label className="flex items-center justify-between gap-4 text-sm">
            <span>
              <span className="font-medium">{t("Okundu onayı istensin")}</span>
              <span className="block text-[0.8125rem] text-foreground-muted">
                {t("Her yeni sürüm için çalışan “Okudum, onayladım” der.")}
              </span>
            </span>
            <Switch
              checked={policy.require_ack}
              disabled={busy}
              onCheckedChange={(on) => void set({ require_ack: on })}
            />
          </label>
          {policy.require_ack && policy.published && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => setReport(true)}
            >
              {t("Kim onayladı?")}
            </Button>
          )}
        </div>
      )}
      {report && <AckReport policy={policy} onClose={() => setReport(false)} />}
    </div>
  );
}

function AckReport({ policy, onClose }: { policy: Policy; onClose: () => void }) {
  const [rows, setRows] = useState<
    { employee_id: string; full_name: string; acked_at: string | null }[] | null
  >();
  useEffect(() => {
    supabase
      .rpc("policy_ack_report", { p_policy_id: policy.id })
      .then(({ data, error }) => setRows(error ? null : data));
  }, [policy.id]);
  const done = rows?.filter((r) => r.acked_at).length;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Gavel}
        title={t("Onay durumu: {name}", { name: policy.name })}
        description={
          rows
            ? t("Sürüm {version}: {count} çalışandan {done} kişi onayladı.", {
                version: policy.published?.version ?? 0,
                count: rows.length,
                done: done ?? 0,
              })
            : t("Sürüm {version}", { version: policy.published?.version ?? 0 })
        }
      >
        {rows === undefined && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
        {rows === null && (
          <Alert title={t("Liste yüklenemedi")}>{t("Daha sonra tekrar deneyin.")}</Alert>
        )}
        {rows && (
          <ul className="flex max-h-96 flex-col divide-y divide-border overflow-y-auto text-sm">
            {rows.map((r) => (
              <li key={r.employee_id} className="flex justify-between gap-3 py-2">
                <span>{r.full_name}</span>
                <span className="text-foreground-muted">
                  {r.acked_at ? dateFmt.format(new Date(r.acked_at)) : t("Bekliyor")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RuleList({
  version,
  data,
  tenantId,
  editable,
  onChanged,
}: {
  version: PolicyVersion;
  data: PoliciesData;
  tenantId: string;
  editable: boolean;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState<PolicyParameter>();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<PolicyParameter>();
  const [busy, setBusy] = useState(false);
  const roleNames = useMemo(() => new Map(data.roles.map((r) => [r.id, r.name])), [data.roles]);
  const orgNames = useMemo(() => new Map(data.orgs.map((o) => [o.id, o.name])), [data.orgs]);
  const groups = useMemo(() => {
    const m = new Map<string, PolicyParameter[]>();
    for (const p of version.params) {
      const t = p.topic ?? OTHER_TOPIC;
      m.set(t, [...(m.get(t) ?? []), p]);
    }
    return [...m];
  }, [version.params]);
  const topics = groups.map(([t]) => t).filter((t) => t !== OTHER_TOPIC);

  async function remove() {
    if (!removing) return;
    setBusy(true);
    const { error } = await supabase.from("policy_parameters").delete().eq("id", removing.id);
    setBusy(false);
    if (error) return toast.error(t("Silinemedi. Tekrar deneyin."));
    toast.success(t("Kural silindi"), { description: removing.label });
    setRemoving(undefined);
    onChanged();
  }

  const addButton = editable && (
    <Button variant="secondary" onClick={() => setAdding(true)}>
      <FilePlus2 />
      {t("Kendi kuralınızı ekleyin")}
    </Button>
  );

  return (
    <div className="flex flex-col gap-8">
      {version.params.length === 0 ? (
        <div className="flex flex-col items-start gap-4 rounded-card border border-dashed border-border-strong px-6 py-8">
          <div className="flex flex-col gap-1.5">
            <h3 className="font-heading text-base font-semibold">{t("Henüz kural yok")}</h3>
            <p className="max-w-xl text-sm leading-relaxed text-foreground-muted">
              {editable
                ? t(
                    "Her kural tek bir cümledir ve bir değer taşır. Örneğin “Bir avans en az 1.000 TL olabilir.” Adım adım ekleyebilirsiniz.",
                  )
                : t("Bu sürümde kural yok.")}
            </p>
          </div>
          {addButton}
        </div>
      ) : (
        <>
          {groups.length > 2 && (
            <nav aria-label={t("Konular")} className="flex flex-wrap gap-1.5">
              {groups.map(([t, rules], i) => (
                <a
                  key={t}
                  href={`#konu-${i}`}
                  className="rounded-full border border-border px-3 py-1 text-[0.8125rem] text-foreground-muted transition-colors hover:border-border-strong hover:text-foreground"
                >
                  {t} <span className="tabular-nums">· {rules.length}</span>
                </a>
              ))}
            </nav>
          )}
          {groups.map(([topic, rules], i) => (
            <section
              key={topic}
              id={`konu-${i}`}
              aria-labelledby={`konu-${i}-h`}
              className="scroll-mt-6"
            >
              <h3
                id={`konu-${i}-h`}
                className="mb-3 flex items-baseline gap-2 font-heading text-base font-semibold"
              >
                {topic}
                <span className="text-[0.8125rem] font-normal text-foreground-muted tabular-nums">
                  {t("{count} kural", { count: rules.length })}
                </span>
              </h3>
              <div className="rounded-card border border-border p-1.5">
                <Rows>
                  {rules.map((p) => (
                    <li
                      key={p.id}
                      className="group relative flex flex-col gap-3 px-4 py-4 transition-colors sm:flex-row sm:items-start sm:gap-6 sm:px-5"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <RuleSentence rule={p} value={p.value} roles={roleNames} />
                        {p.help && (
                          <p className="text-[0.8125rem] leading-relaxed text-foreground-muted">
                            {p.help}
                          </p>
                        )}
                        {p.overrides.length > 0 && (
                          <ul
                            className="mt-1 flex flex-wrap gap-1.5"
                            aria-label={t("Organizasyona göre farklı değerler")}
                          >
                            {p.overrides.map((o) => (
                              <li key={o.organization_id}>
                                <Badge tone="accent">
                                  {orgNames.get(o.organization_id) ?? t("Organizasyon")}:{" "}
                                  {formatValue(p, o.value, roleNames)}
                                </Badge>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      {editable && (
                        <div className="flex shrink-0 gap-1 sm:opacity-70 sm:transition-opacity sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                          <Button variant="ghost" size="sm" onClick={() => setEditing(p)}>
                            <Pencil />
                            {t("Düzenle")}
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t("{label} kuralını sil", { label: p.label })}
                            onClick={() => setRemoving(p)}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </Rows>
              </div>
            </section>
          ))}
          {addButton && <div>{addButton}</div>}
        </>
      )}
      {editable && (
        <>
          <RuleEditDialog
            open={editing !== undefined}
            rule={editing}
            tenantId={tenantId}
            orgs={data.orgs}
            roles={data.roles}
            onClose={() => setEditing(undefined)}
            onSaved={() => {
              setEditing(undefined);
              onChanged();
            }}
          />
          <AddRuleDialog
            open={adding}
            versionId={version.id}
            tenantId={tenantId}
            codes={version.params.map((p) => p.code)}
            topics={topics}
            sort={Math.max(0, ...version.params.map((p) => p.sort)) + 1}
            roles={data.roles}
            onClose={() => setAdding(false)}
            onSaved={() => {
              setAdding(false);
              onChanged();
            }}
          />
        </>
      )}
      <ConfirmDialog
        icon={<Trash2 />}
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(undefined)}
        title={t("“{label}” kuralı silinsin mi?", { label: removing?.label ?? "" })}
        points={[
          t("Kural ve organizasyona göre farklı değerleri taslaktan kaldırılır."),
          t(
            "Bu kuralı kullanan onay akışları, taslak yayınlandıktan sonra yeni talepte hata verir.",
          ),
        ]}
        confirmLabel={t("Kuralı sil")}
        busy={busy}
        onConfirm={remove}
      />
    </div>
  );
}

/** "**bold**" inside a line of policy text. */
function inline(text: string) {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) =>
    i % 2 ? (
      <strong key={i} className="font-semibold">
        {part}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

/** Policy text as written: "## " headings, "- " lists and paragraphs. */
function PolicyBody({ body }: { body: string }) {
  return (
    <div className="flex max-w-3xl flex-col gap-4 text-[0.9375rem] leading-relaxed">
      {body
        .trim()
        .split(/\n\s*\n/)
        .map((block, i) => {
          const lines = block.split("\n");
          if (block.startsWith("## "))
            return (
              <div key={i} className="flex flex-col gap-2 pt-2 first:pt-0">
                <h3 className="font-heading text-base font-semibold">
                  {block.slice(3).split("\n")[0]}
                </h3>
                {lines.slice(1).length > 0 && <p>{inline(lines.slice(1).join(" "))}</p>}
              </div>
            );
          if (lines.every((l) => l.startsWith("- ")))
            return (
              <ul
                key={i}
                className="flex list-disc flex-col gap-1.5 pl-5 marker:text-foreground-muted"
              >
                {lines.map((l, j) => (
                  <li key={j}>{inline(l.slice(2))}</li>
                ))}
              </ul>
            );
          return <p key={i}>{inline(lines.join(" "))}</p>;
        })}
    </div>
  );
}

function PolicyText({
  version,
  editable,
  onChanged,
}: {
  version: PolicyVersion;
  editable: boolean;
  onChanged: () => void;
}) {
  const [body, setBody] = useState(version.body);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const { error } = await supabase.from("policy_versions").update({ body }).eq("id", version.id);
    setBusy(false);
    if (error) return toast.error(t("Metin kaydedilemedi. Tekrar deneyin."));
    toast.success(t("Metin kaydedildi"));
    onChanged();
  }

  if (!editable)
    return version.body ? (
      <PolicyBody body={version.body} />
    ) : (
      <p className="text-sm text-foreground-muted">{t("Bu sürümde metin yok.")}</p>
    );

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-foreground-muted">
        {t(
          "Çalışanların okuyacağı metin. Başlık için satırı ## ile, madde için - ile başlatın. Değerleri buraya yazmayın; kurallar güncel değerleriyle ayrıca gösterilir.",
        )}
      </p>
      <Textarea
        aria-label={t("Yönetmelik metni")}
        value={body}
        maxLength={100000}
        placeholder={t("## 1. Amaç\nBu yönetmelik…")}
        onChange={(e) => setBody(e.target.value)}
        className="min-h-80 font-mono text-[0.8125rem] leading-relaxed"
      />
      <div className="flex justify-end">
        <Button variant="secondary" disabled={busy || body === version.body} onClick={save}>
          {busy ? t("Kaydediliyor…") : t("Metni kaydet")}
        </Button>
      </div>
    </div>
  );
}

function CreatePolicyDialog({
  open,
  initial,
  templates,
  names,
  tenantId,
  onClose,
  onCreated,
}: {
  open: boolean;
  /** The template picked before opening; null for a blank policy. */
  initial: string | null;
  templates: PolicyTemplate[];
  names: string[];
  tenantId: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [template, setTemplate] = useState<string | null>(initial);
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const nameFor = (key: string | null) => {
    const base = templates.find((t) => t.key === key)?.name ?? "";
    return base && names.includes(base) ? `${base} 2` : base;
  };
  useEffect(() => {
    if (open) {
      setTemplate(initial);
      setName(nameFor(initial));
      setError(undefined);
    }
  }, [open, initial]);

  async function create() {
    const n = name.trim();
    if (!n) return setError(t("Yönetmeliğin adını yazın"));
    if (names.includes(n)) return setError(t("Bu adla bir yönetmelik var"));
    setBusy(true);
    let id: string | undefined;
    let code: string | undefined;
    if (template) {
      const r = await supabase.rpc("create_policy_from_template", {
        p_tenant_id: tenantId,
        p_template: template,
        p_name: n,
      });
      id = r.data as string | undefined;
      code = r.error?.code;
    } else {
      const ins = await supabase
        .from("policies")
        .insert({ tenant_id: tenantId, name: n })
        .select("id")
        .single();
      id = ins.data?.id as string | undefined;
      code = ins.error?.code;
      if (id) await supabase.rpc("create_policy_draft", { p_policy_id: id });
    }
    setBusy(false);
    if (!id)
      return setError(
        code === "23505" ? t("Bu adla bir yönetmelik var") : t("Oluşturulamadı. Tekrar deneyin."),
      );
    toast.success(t("Yönetmelik taslağı hazır"), {
      description: template
        ? t("Değerleri gözden geçirip yayınlayın.")
        : t("Kurallarınızı ekleyin."),
    });
    onCreated(id);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Gavel}
        title={t("Yönetmelik oluştur")}
        description={t(
          "Bir şablon seçin ya da boş başlayın. Yönetmelik önce taslak olarak açılır.",
        )}
        className="sm:max-w-3xl"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button type="submit" form="policy-create" disabled={busy}>
              {busy ? t("Oluşturuluyor…") : t("Taslağı oluştur")}
            </Button>
          </>
        }
      >
        <form id="policy-create" noValidate onSubmit={own(create)} className="flex flex-col gap-5">
          <TemplateCards
            templates={templates}
            picked={template}
            onPick={(key) => {
              setTemplate(key);
              setName(nameFor(key));
              setError(undefined);
            }}
          />
          <Field label={t("Yönetmelik adı")} error={error}>
            {(p) => (
              <Input
                {...p}
                maxLength={100}
                placeholder={t("Örnek: Yemek Kartı Yönetmeliği")}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(undefined);
                }}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
