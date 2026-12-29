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
  cn,
  toast,
  Switch,
} from "@motivera/ui";
import { FilePlus2 } from "lucide-react";
import { ArrowRight, Check, Pencil, Plus, Trash2, Gavel } from "@motivera/ui/icons";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type PanelState, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { codesIn } from "./flow-editor/expr";
import { own } from "./payroll-section";
import {
  type AckRow,
  AckReport,
  ReviewDate,
  PolicyBody,
  TextAside,
  PolicyDocument,
  type VersionEntry,
  VersionHistory,
} from "./policy-extras";
import { diffRules, diffText, type RuleDiff } from "./policy-diff";
import { RichEditor } from "./rich-editor";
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
  ack_auto_remind: boolean;
  review_date: string | null;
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
  /** Flows bound to a policy, with the rule codes they read. null without the right to see flows. */
  flows: LinkedFlow[] | null;
  /** Sample data for the dev preview: nothing is read or written. */
  sample?: { acks: Record<string, AckRow[]>; history: Record<string, VersionEntry[]> };
}

export interface LinkedFlow {
  id: string;
  name: string;
  policy_id: string;
  codes: string[];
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

async function loadFlows(tenantId: string): Promise<LinkedFlow[] | null> {
  const [f, v] = await Promise.all([
    supabase
      .from("flows")
      .select("id, name, policy_id")
      .eq("tenant_id", tenantId)
      .is("archived_at", null)
      .not("policy_id", "is", null),
    supabase
      .from("flow_versions")
      .select("flow_id, definition")
      .eq("tenant_id", tenantId)
      .eq("status", "published"),
  ]);
  // A failed read hides the counts instead of saying "0 flows".
  if (f.error || v.error) return null;
  return f.data.map((x) => ({
    id: x.id,
    name: x.name,
    policy_id: x.policy_id!,
    codes: [...codesIn(v.data?.find((y) => y.flow_id === x.id)?.definition)],
  }));
}

async function loadPolicies(tenantId: string, seesFlows: boolean): Promise<PoliciesData | null> {
  const [p, t, o, r, profile, flows] = await Promise.all([
    supabase
      .from("policies")
      .select(
        "id, name, template_key, employee_visible, require_ack, ack_auto_remind, review_date, policy_versions(id, status, version, body, published_at, policy_parameters(id, code, label, topic, sentence, help, type, unit, options, option_labels, value, sort, policy_parameter_overrides(organization_id, value)))",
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
    seesFlows ? loadFlows(tenantId) : null,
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
    Pick<
      Policy,
      "template_key" | "employee_visible" | "require_ack" | "ack_auto_remind" | "review_date"
    > & {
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
        ack_auto_remind: x.ack_auto_remind,
        review_date: x.review_date,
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
    flows,
  };
}

/** /:slug/yonetmelikler — the firm's policies, read as rules in sentences (doc §7, PR U2b). */
export function PoliciesPage() {
  const panel = usePanel();
  const [data, setData] = useState<PoliciesData | null>();
  const seesFlows = panel.permissions.has("flows.view") || panel.permissions.has("flows.manage");
  const reload = useCallback(
    () => loadPolicies(panel.tenantId, seesFlows).then(setData),
    [panel.tenantId, seesFlows],
  );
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

const norm = (x: string) => x.toLocaleLowerCase("tr");

function PolicyList({
  policies,
  flows,
  selected,
  onSelect,
}: {
  policies: Policy[];
  flows: LinkedFlow[] | null;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [state, setState] = useState<"all" | "published" | "draft">("all");
  const shown = policies.filter(
    (p) =>
      norm(p.name).includes(norm(query)) &&
      (state === "all" || (state === "draft" ? p.draft : p.published)),
  );
  return (
    <nav
      aria-label={t("Yönetmelik listesi")}
      className="flex min-w-0 flex-col gap-3 pt-5 lg:border-r lg:border-border lg:pr-5"
    >
      <Input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("Yönetmelik ara")}
        aria-label={t("Yönetmelik ara")}
      />
      <Tabs value={state} onValueChange={(v) => setState(v as typeof state)}>
        <TabsList aria-label={t("Duruma göre süz")} className="w-full">
          <TabsTrigger value="all">{t("Tümü")}</TabsTrigger>
          <TabsTrigger value="published">{t("Yayında")}</TabsTrigger>
          <TabsTrigger value="draft">{t("Taslağı olan")}</TabsTrigger>
        </TabsList>
      </Tabs>
      <ul className="flex flex-col divide-y divide-border max-lg:max-h-60 max-lg:overflow-y-auto">
        {shown.map((p) => {
          const bound = flows?.filter((f) => f.policy_id === p.id).length;
          return (
            <li key={p.id}>
              <button
                type="button"
                aria-current={p.id === selected || undefined}
                onClick={() => onSelect(p.id)}
                className="group flex w-full items-start gap-3 py-3 text-left"
              >
                <span
                  aria-hidden
                  className="mt-1 h-9 w-0.5 shrink-0 rounded-full bg-transparent group-aria-[current]:bg-primary"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium group-hover:text-primary">
                    {p.name}
                  </span>
                  <span className="text-[0.8125rem] text-foreground-muted">
                    {p.published
                      ? t("Sürüm {version} · {date}", {
                          version: p.published.version ?? 0,
                          date: dateFmt.format(new Date(p.published.published_at!)),
                        })
                      : t("Henüz yayınlanmadı")}
                  </span>
                  <span className="flex flex-wrap gap-x-3 text-[0.8125rem] text-foreground-muted">
                    {bound !== undefined && <span>{t("{count} akış", { count: bound })}</span>}
                    {p.draft && <span className="text-warning">{t("Taslak var")}</span>}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && (
        <p className="text-sm text-foreground-muted">{t("Aramanıza uyan yönetmelik yok.")}</p>
      )}
    </nav>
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
        <div className="grid gap-x-6 border-t border-border lg:grid-cols-[17rem_minmax(0,1fr)]">
          <PolicyList
            policies={policies}
            flows={data.flows}
            selected={selected.id}
            onSelect={setSelectedId}
          />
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
  const [tab, setTab] = useState("rules");

  async function openDraft() {
    setBusy(true);
    const { error } = await supabase.rpc("create_policy_draft", { p_policy_id: policy.id });
    setBusy(false);
    if (error) return toast.error(t("Taslak açılamadı. Tekrar deneyin."));
    setView("draft");
    onChanged();
  }

  const text = useDraftText(policy.draft, !!data.sample, onChanged);
  async function saveReview(review_date: string | null) {
    if (data.sample) return;
    const { error } = await supabase.from("policies").update({ review_date }).eq("id", policy.id);
    if (error) return void toast.error(t("Kaydedilemedi. Tekrar deneyin."));
    toast.success(t("Kaydedildi"), { description: policy.name });
    onChanged();
  }
  const diff =
    policy.draft && policy.published
      ? diffRules(policy.published.params, policy.draft.params)
      : undefined;
  const changedText =
    policy.draft && policy.published ? diffText(policy.published.body, text.body) : undefined;
  const textChanged = !!changedText && changedText.added.length + changedText.removed.length > 0;
  const summary = diff
    ? [
        diff.changed.size && t("{count} kural değişti", { count: diff.changed.size }),
        diff.added.size && t("{count} kural eklendi", { count: diff.added.size }),
        diff.removed.length && t("{count} kural silindi", { count: diff.removed.length }),
        textChanged && t("metin değişti"),
      ]
        .filter(Boolean)
        .join(", ")
    : "";
  const bound = data.flows?.filter((f) => f.policy_id === policy.id);
  const broken = bound?.filter((f) => diff?.removed.some((p) => f.codes.includes(p.code)));

  async function publish() {
    if (!policy.draft) return;
    setBusy(true);
    if (!(await text.flush())) {
      setBusy(false);
      setConfirm(undefined);
      return;
    }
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
    text.hold();
    const { error } = await supabase.from("policy_versions").delete().eq("id", policy.draft.id);
    setBusy(false);
    setConfirm(undefined);
    if (error) return toast.error(t("Taslak silinemedi. Tekrar deneyin."));
    text.drop();
    toast.success(t("Taslak silindi"), { description: policy.name });
    setView("published");
    onChanged();
  }

  const meta = [
    policy.published?.published_at
      ? t("Sürüm {version}, {date} tarihinde yayınlandı.", {
          version: policy.published.version ?? 0,
          date: dateFmt.format(new Date(policy.published.published_at)),
        })
      : t("Henüz yayınlanmadı. Yayınlayana kadar onay akışları bu kuralları kullanamaz."),
    bound?.length
      ? t("Kullanan akışlar: {names}", { names: bound.map((f) => f.name).join(", ") })
      : "",
  ];

  return (
    <section aria-label={policy.name} className="flex min-w-0 flex-col gap-4 pt-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="font-heading text-[1.375rem] leading-tight font-semibold tracking-[-0.015em]">
            {policy.name}
          </h2>
          <p className="text-sm text-foreground-muted">{meta.filter(Boolean).join(" ")}</p>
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
                    policy.draft.params.length === 0 ? t("Önce en az bir kural ekleyin") : undefined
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
      </header>
      {shown?.status === "draft" && canManage && (
        <p className="flex items-baseline gap-2.5 text-[0.8125rem]">
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warning" />
          <span>
            <strong className="font-semibold">{t("Taslak üzerinde çalışıyorsunuz.")}</strong>{" "}
            <span className="text-foreground-muted">
              {summary ||
                t(
                  "Değişiklikler siz yayınlayana kadar talepleri etkilemez; başlamış talepler kendi değerleriyle biter.",
                )}
            </span>
          </span>
        </p>
      )}

      {shown && (
        <Tabs value={tab} onValueChange={setTab} className="flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <TabsList className="w-auto">
              <TabsTrigger value="rules">
                {t("Kurallar ({n})", { n: shown.params.length })}
              </TabsTrigger>
              <TabsTrigger value="text">{t("Yönetmelik metni")}</TabsTrigger>
              {canManage && <TabsTrigger value="people">{t("Çalışanlar")}</TabsTrigger>}
              <TabsTrigger value="history">{t("Geçmiş")}</TabsTrigger>
            </TabsList>
            {policy.draft && policy.published && (tab === "rules" || tab === "text") && (
              <Tabs value={view} onValueChange={(v) => setView(v as typeof view)}>
                <TabsList aria-label={t("Gösterilen sürüm")} className="w-auto">
                  <TabsTrigger value="draft">{t("Taslak")}</TabsTrigger>
                  <TabsTrigger value="published">{t("Yayındaki sürüm")}</TabsTrigger>
                </TabsList>
              </Tabs>
            )}
          </div>
          <TabsContent value="rules" className="py-5">
            <RuleList
              key={shown.id}
              version={shown}
              data={data}
              flows={bound}
              diff={shown.status === "draft" ? diff : undefined}
              tenantId={panel.tenantId}
              editable={editable}
              onChanged={onChanged}
            />
          </TabsContent>
          <TabsContent value="history" className="py-5">
            <div className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
              <div className="min-w-0">
                <VersionHistory
                  key={policy.published?.id}
                  policyId={policy.id}
                  name={policy.name}
                  tenantId={panel.tenantId}
                  roles={new Map(data.roles.map((r) => [r.id, r.name]))}
                  sample={data.sample ? (data.sample.history[policy.id] ?? []) : undefined}
                />
              </div>
              <ReviewDate
                value={policy.review_date}
                onSave={canManage ? (date) => void saveReview(date) : undefined}
              />
            </div>
          </TabsContent>
          <TabsContent value="text" className="py-5">
            <PolicyText
              key={shown.id}
              policyId={data.sample ? undefined : policy.id}
              name={policy.name}
              version={shown}
              body={shown.status === "draft" ? text.body : shown.body}
              onBody={text.setBody}
              state={text.state}
              published={shown.status === "draft" ? policy.published?.body : undefined}
              diff={shown.status === "draft" ? diff : undefined}
              roles={data.roles}
              editable={editable}
            />
          </TabsContent>
          {canManage && (
            <TabsContent value="people" className="py-5">
              <EmployeeAccess policy={policy} sample={data.sample} onChanged={onChanged} />
            </TabsContent>
          )}
        </Tabs>
      )}

      <ConfirmDialog
        illustration="publish"
        open={confirm === "publish"}
        onOpenChange={(o) => !o && setConfirm(undefined)}
        tone="primary"
        title={t("{name} yayınlansın mı?", { name: policy.name })}
        points={[
          ...(summary ? [t("Bu sürümde: {summary}.", { summary })] : []),
          ...(bound?.length
            ? [
                t("Bu yönetmeliği {count} akış kullanıyor: {names}.", {
                  count: bound.length,
                  names: bound.map((f) => f.name).join(", "),
                }),
              ]
            : []),
          ...(broken?.length
            ? [
                t("Silinen kural yüzünden hata verecek akış: {names}.", {
                  names: broken.map((f) => f.name).join(", "),
                }),
              ]
            : []),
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

/** Whether employees read this policy in the mobile app, and who has confirmed it. */
function EmployeeAccess({
  policy,
  sample,
  onChanged,
}: {
  policy: Policy;
  sample: PoliciesData["sample"];
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState(policy);
  const shown = sample ? local : policy;

  async function set(
    change: Partial<Pick<Policy, "employee_visible" | "require_ack" | "ack_auto_remind">>,
  ) {
    if (sample) return setLocal({ ...local, ...change });
    setBusy(true);
    const { error } = await supabase.from("policies").update(change).eq("id", policy.id);
    setBusy(false);
    if (error) return toast.error(t("Kaydedilemedi. Tekrar deneyin."));
    toast.success(t("Kaydedildi"), { description: policy.name });
    onChanged();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-x-8 border-b border-border lg:grid-cols-2">
        <label className="flex items-center justify-between gap-4 py-3 text-sm">
          <span>
            <span className="font-medium">{t("Çalışanlar okuyabilsin")}</span>
            <span className="block text-[0.8125rem] text-foreground-muted">
              {t("Yayındaki metni ve kuralları mobil uygulamada görürler. Taslaklar görünmez.")}
            </span>
          </span>
          <Switch
            checked={shown.employee_visible}
            disabled={busy}
            onCheckedChange={(on) => void set({ employee_visible: on })}
          />
        </label>
        {shown.employee_visible && (
          <label className="flex items-center justify-between gap-4 py-3 text-sm">
            <span>
              <span className="font-medium">{t("Okundu onayı istensin")}</span>
              <span className="block text-[0.8125rem] text-foreground-muted">
                {t("Her yeni sürüm için çalışan “Okudum, onayladım” der.")}
              </span>
            </span>
            <Switch
              checked={shown.require_ack}
              disabled={busy}
              onCheckedChange={(on) => void set({ require_ack: on })}
            />
          </label>
        )}
      </div>
      {shown.employee_visible && shown.require_ack && policy.published && (
        <AckReport
          key={policy.published.id}
          policyId={policy.id}
          name={policy.name}
          version={policy.published.version ?? 0}
          sample={sample ? (sample.acks[policy.id] ?? []) : undefined}
          auto={shown.ack_auto_remind}
          busy={busy}
          onAuto={(on) => void set({ ack_auto_remind: on })}
        />
      )}
    </div>
  );
}

function RuleList({
  version,
  data,
  flows,
  diff,
  tenantId,
  editable,
  onChanged,
}: {
  version: PolicyVersion;
  data: PoliciesData;
  /** The flows that read this policy. */
  flows: LinkedFlow[] | undefined;
  /** What this draft does to the published rules. */
  diff: RuleDiff | undefined;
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
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState(false);
  const differs = (p: PolicyParameter) => diff?.changed.has(p.code) || diff?.added.has(p.code);
  const touched = diff ? diff.changed.size + diff.added.size : 0;
  const groups = useMemo(() => {
    const m = new Map<string, PolicyParameter[]>();
    const q = norm(query.trim());
    for (const p of version.params) {
      if (only && !differs(p)) continue;
      if (q && !norm(`${p.label} ${p.sentence} ${p.help ?? ""}`).includes(q)) continue;
      const t = p.topic ?? OTHER_TOPIC;
      m.set(t, [...(m.get(t) ?? []), p]);
    }
    return [...m];
  }, [version.params, query, only, diff]);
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
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Kurallarda ara")}
              aria-label={t("Kurallarda ara")}
              className="w-full sm:w-64"
            />
            {diff && (touched > 0 || diff.removed.length > 0) && (
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={only} onCheckedChange={setOnly} />
                {t("Yalnızca değişenler")}
              </label>
            )}
          </div>
          {groups.length > 2 && (
            <nav aria-label={t("Konular")} className="flex flex-wrap gap-x-4 gap-y-1">
              {groups.map(([t, rules], i) => (
                <a
                  key={t}
                  href={`#konu-${i}`}
                  className="text-[0.8125rem] text-foreground-muted hover:text-primary"
                >
                  {t} <span className="tabular-nums">· {rules.length}</span>
                </a>
              ))}
            </nav>
          )}
          {groups.length === 0 && (
            <p className="text-sm text-foreground-muted">{t("Aramanıza uyan kural yok.")}</p>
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
                className="flex items-baseline gap-2 border-b border-border pb-2 font-heading text-base font-semibold"
              >
                {topic}
                <span className="text-[0.8125rem] font-normal text-foreground-muted tabular-nums">
                  {t("{count} kural", { count: rules.length })}
                </span>
              </h3>
              <ul className="divide-y divide-border">
                {rules.map((p) => {
                  const old = diff?.changed.get(p.code);
                  return (
                    <li
                      key={p.id}
                      className="group flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:gap-6"
                    >
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <RuleSentence rule={p} value={p.value} roles={roleNames} />
                        {old && (
                          <p className="flex flex-wrap items-center gap-2 text-[0.8125rem]">
                            <Badge tone="warning">{t("Değişti")}</Badge>
                            <span className="text-foreground-muted">
                              {JSON.stringify(old.value) !== JSON.stringify(p.value)
                                ? t("Yayında: {value}", {
                                    value: formatValue(old, old.value, roleNames),
                                  })
                                : t("Cümle ya da organizasyon değerleri farklı")}
                            </span>
                          </p>
                        )}
                        {diff?.added.has(p.code) && (
                          <Badge tone="success" className="self-start">
                            {t("Yeni")}
                          </Badge>
                        )}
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
                  );
                })}
              </ul>
            </section>
          ))}
          {!!diff?.removed.length && (
            <section aria-label={t("Silinen kurallar")} className="flex flex-col">
              <h3 className="border-b border-border pb-2 font-heading text-base font-semibold">
                {t("Silinen kurallar")}
              </h3>
              <ul className="divide-y divide-border">
                {diff.removed.map((p) => {
                  const uses = flows?.filter((f) => f.codes.includes(p.code)) ?? [];
                  return (
                    <li key={p.code} className="flex flex-col gap-1 py-3">
                      <span className="text-foreground-muted line-through">
                        <RuleSentence rule={p} value={p.value} roles={roleNames} />
                      </span>
                      {uses.length > 0 && (
                        <span className="text-[0.8125rem] text-danger">
                          {t("Bu kuralı okuyan akış hata verecek: {names}", {
                            names: uses.map((f) => f.name).join(", "),
                          })}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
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

/**
 * The draft text, saved a moment after typing stops. It lives above the tabs, so switching a tab does not lose it,
 * and it is written before a publish.
 */
function useDraftText(draft: PolicyVersion | undefined, sample: boolean, onSaved: () => void) {
  const [edit, setEdit] = useState<{ id: string; body: string }>();
  const [state, setState] = useState<"saved" | "dirty" | "failed">("saved");
  const dirty = useRef<{ id: string; body: string }>(undefined);
  const running = useRef(Promise.resolve(true));
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** false when the text could not be written. */
  function flush() {
    clearTimeout(timer.current);
    const next = dirty.current;
    if (!next) return running.current;
    dirty.current = undefined;
    running.current = running.current.then(async () => {
      if (!sample) {
        // No row back: the draft was published or deleted elsewhere, so nothing was written.
        const { data, error } = await supabase
          .from("policy_versions")
          .update({ body: next.body })
          .eq("id", next.id)
          .select("id");
        if (error || !data?.length) {
          dirty.current ??= next;
          setState("failed");
          toast.error(t("Metin kaydedilemedi. Tekrar deneyin."));
          return false;
        }
        onSaved();
      }
      if (!dirty.current) setState("saved");
      return true;
    });
    return running.current;
  }
  const latest = useRef(flush);
  latest.current = flush;
  useEffect(() => () => void latest.current(), []);

  return {
    body: edit && edit.id === draft?.id ? edit.body : (draft?.body ?? ""),
    state,
    flush,
    /** Stops the timer, so a save cannot land on a draft that is being deleted. */
    hold: () => clearTimeout(timer.current),
    /** Forgets unsaved text, for a draft that was deleted. */
    drop() {
      clearTimeout(timer.current);
      dirty.current = undefined;
      running.current = Promise.resolve(true);
      setEdit(undefined);
      setState("saved");
    },
    setBody(body: string) {
      if (!draft) return;
      setEdit({ id: draft.id, body });
      dirty.current = { id: draft.id, body };
      setState("dirty");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void latest.current(), 1200);
    },
  };
}

/** Whether the text still says a value as a whole: "90 gün" is not found in "190 gün". */
const says = (text: string, value: string) =>
  new RegExp(`(?<![\\d.,])${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(text);

function PolicyText({
  policyId,
  name,
  version,
  body,
  onBody,
  state,
  published,
  diff,
  roles,
  editable,
}: {
  policyId: string | undefined;
  name: string;
  version: PolicyVersion;
  body: string;
  onBody: (body: string) => void;
  state: "saved" | "dirty" | "failed";
  /** The published text, when a draft is shown beside one. */
  published: string | undefined;
  diff: RuleDiff | undefined;
  roles: Named[];
  editable: boolean;
}) {
  const [compare, setCompare] = useState(false);
  const [asDocument, setAsDocument] = useState(false);
  const roleNames = new Map(roles.map((r) => [r.id, r.name]));
  // An old value of a changed rule still written in the text.
  const stale = [...(diff?.changed.values() ?? [])]
    .filter((p) => ["number", "range"].includes(p.type))
    .filter((p) => {
      const now = version.params.find((x) => x.code === p.code);
      return JSON.stringify(now?.value) !== JSON.stringify(p.value);
    })
    .map((p) => formatValue(p, p.value, roleNames))
    .filter((v) => says(body, v));
  const changes = published === undefined ? undefined : diffText(published, body);

  const rules = version.params.map((p) => ({
    code: p.code,
    label: p.label,
    value: formatValue(p, p.value, roleNames),
    sentence: <RuleSentence rule={p} value={p.value} roles={roleNames} />,
  }));
  const draft = version.status === "draft";
  const printed = (
    <PolicyDocument policyId={policyId} name={name} body={body} rules={rules} draft={draft} />
  );
  const inDocument = body !== "" && (!editable || asDocument);
  const aside = (
    <TextAside
      policyId={policyId}
      name={name}
      body={body}
      rules={rules}
      draft={draft}
      printed={inDocument}
    />
  );
  const columns = cn("grid items-start gap-6", !inDocument && "lg:grid-cols-[minmax(0,1fr)_17rem]");

  if (!editable)
    return (
      <div className={columns}>
        {body ? (
          printed
        ) : (
          <p className="text-sm text-foreground-muted">{t("Bu sürümde metin yok.")}</p>
        )}
        {aside}
      </div>
    );

  return (
    <div className={columns}>
      <div className="flex min-w-0 flex-col gap-3">
        {stale.length > 0 && (
          <Alert tone="info" title={t("Metinde eski değer yazıyor")}>
            {t("Kuralı değiştirdiniz, metinde hâlâ eskisi duruyor: {values}", {
              values: stale.join(", "),
            })}
          </Alert>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-foreground-muted">
            {t(
              "Çalışanların okuyacağı metin. Değerleri buraya yazmayın; kurallar güncel değerleriyle ayrıca gösterilir.",
            )}
          </p>
          <span role="status" className="text-[0.8125rem] text-foreground-muted">
            {state === "saved"
              ? t("Kaydedildi")
              : state === "dirty"
                ? t("Kaydediliyor…")
                : t("Kaydedilemedi")}
          </span>
        </div>
        {changes && changes.added.length + changes.removed.length > 0 && (
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={compare} onCheckedChange={setCompare} />
            {t("Yayındaki metinle farkı göster")}
          </label>
        )}
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={asDocument} onCheckedChange={setAsDocument} />
          {t("Belge olarak göster")}
        </label>
        {asDocument ? (
          printed
        ) : compare && changes ? (
          <div className="flex flex-col gap-3">
            {changes.removed.map((p) => (
              <div
                key={p}
                className="border-l-2 border-danger pl-4 text-foreground-muted line-through"
              >
                <PolicyBody body={p} />
              </div>
            ))}
            {changes.added.map((p) => (
              <div key={p} className="border-l-2 border-success pl-4">
                <PolicyBody body={p} />
              </div>
            ))}
          </div>
        ) : (
          <RichEditor
            basic
            max={100000}
            label={t("Yönetmelik metni")}
            value={body}
            onChange={onBody}
            placeholder={t("Metni yazmaya başlayın")}
          />
        )}
      </div>
      {aside}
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
