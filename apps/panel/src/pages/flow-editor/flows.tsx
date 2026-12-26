import { t } from "@motivera/ui/i18n";
import {
  Alert,
  Badge,
  IconTile,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Page,
  toast,
  cn,
  norm,
  type AnimatedIcon,
} from "@motivera/ui";
import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import { offeredTemplate, templateFeature } from "@motivera/shared";
import {
  Activity,
  CalendarClock,
  CalendarDays,
  CircleUserRound,
  CreditCard,
  FileText,
  Plus,
  Route,
  Search,
  Send,
  Trash2,
  Umbrella,
  Users,
  Wallet,
} from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { usePanel } from "../../lib/panel";
import { supabase } from "../../lib/supabase";
import { own } from "../payroll-section";
import { TRIGGER_LABEL } from "./flow-model";
import { WebhooksDialog } from "./webhooks-dialog";

export interface FlowRow {
  id: string;
  name: string;
  published: number | null;
  draft: boolean;
  /** What starts it: the published version, or the draft of a flow never published. */
  kind: Kind;
  enabled: boolean;
  /** Runs not finished yet, and runs started in the last 30 days. Absent without flows.view. */
  open?: number;
  recent?: number;
}

type Kind = keyof typeof TRIGGER_LABEL;

export interface FlowTemplate {
  key: string;
  name: string;
  summary: string;
  policy_template_key: string;
}

const KIND_ICON: Record<Kind, AnimatedIcon> = {
  form: Send,
  manual: CircleUserRound,
  hired: Users,
  status: Activity,
  date: CalendarClock,
};

const off = (r: FlowRow) => r.kind !== "form" && r.published !== null && !r.enabled;

/** What a figure above the list shows: ?durum= in the address. */
const SHOWS: Record<string, (r: FlowRow) => boolean> = {
  yayinda: (r) => r.published !== null && !off(r),
  taslak: (r) => r.draft,
  kapali: off,
  suren: (r) => (r.open ?? 0) > 0,
};

const PAGE_ROWS = 1000;

/** Runs still open or started in the last 30 days, counted by flow version. */
// shortcut: counted in the browser; an RPC when a firm has many thousands of runs.
async function loadRuns(tenantId: string) {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const open = new Map<string, number>();
  const recent = new Map<string, number>();
  const add = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await supabase
      .from("flow_runs")
      .select("flow_version_id, status, started_at")
      .eq("tenant_id", tenantId)
      .or(`status.in.(running,waiting),started_at.gte.${since}`)
      .order("id")
      .range(from, from + PAGE_ROWS - 1);
    if (error) return null;
    for (const r of data) {
      if (r.status === "running" || r.status === "waiting") add(open, r.flow_version_id);
      if (r.started_at >= since) add(recent, r.flow_version_id);
    }
    if (data.length < PAGE_ROWS) return { open, recent };
  }
}

/** Ready flows this firm can start from: its package's features, its sector. */
function useTemplates() {
  const panel = usePanel();
  const [templates, setTemplates] = useState<FlowTemplate[]>([]);
  useEffect(() => {
    void Promise.all([
      supabase
        .from("flow_templates")
        .select("key,name,summary,policy_template_key,hidden,sectors")
        .order("sort"),
      supabase.from("tenant_profiles").select("sector").eq("tenant_id", panel.tenantId),
    ]).then(([{ data }, profile]) =>
      setTemplates(
        (data ?? []).filter(
          (t) =>
            panel.features.has(templateFeature(t.policy_template_key)) &&
            offeredTemplate(t, profile.data?.[0]?.sector),
        ),
      ),
    );
  }, [panel.features, panel.tenantId]);
  return templates;
}

/** /:slug/akislar — the firm's flows (doc §8, PR F2.8a). */
export function FlowsPage() {
  const panel = usePanel();
  const navigate = useNavigate();
  const canEdit = panel.permissions.has("flows.manage");
  const canRuns = panel.permissions.has("flows.view");
  const templates = useTemplates();
  const [hooks, setHooks] = useState(false);
  const [rows, setRows] = useState<FlowRow[] | null>();
  /** The template the dialog opens with; undefined while it is closed. */
  const [adding, setAdding] = useState<string>();
  const [removing, setRemoving] = useState<FlowRow>();
  const load = useCallback(async () => {
    const [f, v, runs] = await Promise.all([
      supabase
        .from("flows")
        .select("id, name, enabled")
        .is("archived_at", null)
        .eq("tenant_id", panel.tenantId)
        .order("name"),
      supabase
        .from("flow_versions")
        .select("id, flow_id, status, version, trigger:definition->trigger")
        .eq("tenant_id", panel.tenantId),
      canRuns ? loadRuns(panel.tenantId) : null,
    ]);
    if (f.error || v.error) return setRows(null);
    setRows(
      f.data.map((x) => {
        const versions = v.data.filter((y) => y.flow_id === x.id);
        const live = versions.find((y) => y.status === "published");
        const draft = versions.find((y) => y.status === "draft");
        const sum = (m: Map<string, number>) =>
          versions.reduce((n, y) => n + (m.get(y.id) ?? 0), 0);
        return {
          id: x.id,
          name: x.name,
          published: live?.version ?? null,
          draft: !!draft,
          kind: ((live ?? draft)?.trigger as { kind?: Kind } | null)?.kind ?? "form",
          enabled: x.enabled,
          open: runs ? sum(runs.open) : undefined,
          recent: runs ? sum(runs.recent) : undefined,
        };
      }),
    );
  }, [panel.tenantId, canRuns]);
  useEffect(() => void load(), [load]);

  return (
    <>
      <FlowsView
        rows={rows}
        templates={templates}
        canEdit={canEdit}
        onAdd={(tpl) => setAdding(tpl)}
        onHooks={panel.isOwner ? () => setHooks(true) : undefined}
        onRemove={setRemoving}
      />
      {adding !== undefined && (
        <AddDialog
          templates={templates}
          initial={adding}
          onClose={() => setAdding(undefined)}
          onDone={(id) => navigate(id)}
        />
      )}
      <ConfirmDialog
        icon={<Trash2 />}
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(undefined)}
        title={t('"{name}" akışı silinsin mi?', { name: removing?.name ?? "" })}
        points={[
          t("Akışın tüm sürümleri silinir; bu geri alınamaz."),
          t(
            "Daha önce çalışmış akış silinmez, arşivlenir: yeni talep açılmaz, süren talepler biter, geçmiş durur.",
          ),
        ]}
        confirmLabel={t("Sil")}
        onConfirm={async () => {
          let { error } = await supabase.from("flows").delete().eq("id", removing!.id);
          // 23503: it has run, so its history holds it; it is archived instead.
          if (error?.code === "23503")
            ({ error } = await supabase.rpc("archive_flow", { p_flow_id: removing!.id }));
          if (error)
            toast.error(t("Silinemedi"), {
              description: error.code === "P0001" ? error.message : undefined,
            });
          setRemoving(undefined);
          void load();
        }}
      />
      {hooks && <WebhooksDialog onClose={() => setHooks(false)} />}
    </>
  );
}

/** The list itself; the dev preview renders it with sample data. */
export function FlowsView({
  rows,
  templates,
  canEdit,
  onAdd,
  onHooks,
  onRemove,
}: {
  rows: FlowRow[] | null | undefined;
  templates: FlowTemplate[];
  canEdit: boolean;
  /** "none" for an empty flow. */
  onAdd: (template: string) => void;
  onHooks?: () => void;
  onRemove: (row: FlowRow) => void;
}) {
  const [query, setQuery] = useSearchParams();
  const [search, setSearch] = useState("");
  const state = query.get("durum") ?? "";
  const kind = query.get("tur") as Kind | null;
  const set = (name: string, value: string | null) => {
    const next = new URLSearchParams(query);
    if (value) next.set(name, value);
    else next.delete(name);
    setQuery(next, { replace: true });
  };
  const all = rows ?? [];
  const shown = all.filter(
    (r) =>
      (!SHOWS[state] || SHOWS[state](r)) &&
      (!kind || r.kind === kind) &&
      norm(r.name).includes(norm(search.trim())),
  );
  const kinds = (Object.keys(TRIGGER_LABEL) as Kind[]).filter((k) => all.some((r) => r.kind === k));
  const figures = [
    { key: "yayinda", label: t("Yayında"), value: all.filter(SHOWS.yayinda!).length },
    { key: "taslak", label: t("Taslağı olan"), value: all.filter(SHOWS.taslak!).length },
    { key: "kapali", label: t("Kapalı"), value: all.filter(off).length },
    ...(all.some((r) => r.open !== undefined)
      ? [{ key: "suren", label: t("Süren talep"), value: all.reduce((n, r) => n + r.open!, 0) }]
      : []),
  ];

  return (
    <Page
      title={t("Akışlar")}
      description={t("Neyin ne zaman başlayacağı, şartları ve kimin onaylayacağı.")}
      actions={
        canEdit && (
          <>
            {onHooks && (
              <Button variant="secondary" onClick={onHooks}>
                <Send />
                {t("Webhook adresleri")}
              </Button>
            )}
            <Button onClick={() => onAdd("none")}>
              <Plus />
              {t("Yeni akış")}
            </Button>
          </>
        )
      }
    >
      {rows === null && (
        <Alert title={t("Akışlar yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      )}
      {rows === undefined && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
      {rows?.length === 0 && (
        <>
          <EmptyState
            illustration="flow"
            title={t("Henüz akış yok")}
            description={t(
              "Hazır bir akışla başlayın; formunu ve şartlarını firmanıza göre değiştirin.",
            )}
          />
          {canEdit && templates.length > 0 && (
            <ul className="grid gap-x-12 border-t border-border md:grid-cols-2">
              {templates.map((tpl) => {
                const Icon = FEATURE_ICON[templateFeature(tpl.policy_template_key)] ?? CalendarDays;
                return (
                  <li key={tpl.key} className="flex items-center gap-4 border-b border-border py-4">
                    <Icon aria-hidden className="size-5 shrink-0 text-foreground-muted" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="font-medium">{tpl.name}</span>
                      <span className="text-[0.8125rem] text-foreground-muted">
                        {plain(tpl.summary)}
                      </span>
                    </span>
                    <Button variant="secondary" size="sm" onClick={() => onAdd(tpl.key)}>
                      {t("Kullan")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {all.length > 0 && (
        <>
          <ul className="grid grid-cols-2 gap-y-6 border-y border-border py-5 lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none lg:divide-x lg:divide-border">
            {figures.map((f) => {
              const on = state === f.key;
              return (
                <li key={f.key} className="min-w-0 pr-4 lg:px-8 lg:first:pl-0">
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => set("durum", on ? null : f.key)}
                    className="group flex h-full w-full flex-col justify-between gap-1 rounded-control text-left"
                  >
                    <span
                      className={cn(
                        "text-sm group-hover:text-foreground",
                        on ? "font-medium text-primary" : "text-foreground-muted",
                      )}
                    >
                      {f.label}
                    </span>
                    <span className="font-heading text-4xl font-semibold tracking-tight tabular-nums">
                      <SlidingNumber number={f.value} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-72">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
              />
              <Input
                type="search"
                aria-label={t("Akış adı ara")}
                placeholder={t("Akış adı ara")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10"
              />
            </div>
            {kinds.length > 1 &&
              kinds.map((k) => {
                const Icon = KIND_ICON[k];
                return (
                  <Button
                    key={k}
                    variant="secondary"
                    size="sm"
                    aria-pressed={kind === k}
                    className={cn(kind === k && "bg-accent-soft text-on-accent-soft ring-primary")}
                    onClick={() => set("tur", kind === k ? null : k)}
                  >
                    <Icon />
                    {TRIGGER_LABEL[k]}
                  </Button>
                );
              })}
          </div>
          {shown.length === 0 ? (
            <EmptyState
              illustration="search"
              title={t("Aramanıza uyan kayıt yok")}
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setQuery({}, { replace: true });
                  }}
                >
                  {t("Filtreleri temizle")}
                </Button>
              }
            />
          ) : (
            <ul className="border-t border-border">
              {shown.map((r) => {
                const Icon = KIND_ICON[r.kind];
                return (
                  <li
                    key={r.id}
                    className="group relative flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border py-4 transition-colors hover:bg-surface-muted/60 lg:px-3"
                  >
                    <Icon aria-hidden className="size-5 shrink-0 text-foreground-muted" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      {/* The link covers the row; the delete button stands above it. */}
                      <Link
                        to={r.id}
                        className="font-medium after:absolute after:inset-0 group-hover:text-primary"
                      >
                        {r.name}
                      </Link>
                      <span className="text-[0.8125rem] text-foreground-muted">
                        {TRIGGER_LABEL[r.kind]}
                      </span>
                    </span>
                    <span className="order-last flex w-full flex-wrap items-center gap-2 lg:order-none lg:w-64">
                      {r.published !== null && !off(r) && (
                        <Badge tone="success" dot>
                          {t("Yayında: sürüm {version}", { version: r.published })}
                        </Badge>
                      )}
                      {off(r) && <Badge tone="warning">{t("Kapalı")}</Badge>}
                      {r.draft && <Badge tone="warning">{t("Taslak var")}</Badge>}
                    </span>
                    {r.open !== undefined && (
                      <>
                        <Count label={t("Süren")} value={r.open} />
                        <Count label={t("Son 30 gün")} value={r.recent ?? 0} />
                      </>
                    )}
                    {canEdit && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="relative"
                        aria-label={t("{name} akışını sil", { name: r.name })}
                        onClick={() => onRemove(r)}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Page>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <span className="order-last flex w-24 flex-col lg:order-none">
      <span className="text-xs text-foreground-muted">{label}</span>
      <span className={cn("font-medium tabular-nums", !value && "text-foreground-muted")}>
        {value}
      </span>
    </span>
  );
}

/** One icon per kind of request, by the package module it belongs to (MASTER §7). */
const FEATURE_ICON: Record<string, AnimatedIcon> = {
  advance: Wallet,
  leave: Umbrella,
  expense: CreditCard,
};
/** Template texts name their rules by code; people do not need the codes. */
const plain = (text: string) => text.replace(/\s*\([A-Z]-\d\d[^)]*\)/g, "");

function AddDialog({
  templates,
  initial,
  onClose,
  onDone,
}: {
  templates: FlowTemplate[];
  initial: string;
  onClose: () => void;
  onDone: (id: string) => void;
}) {
  const panel = usePanel();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [tpl, setTpl] = useState(initial);
  async function create() {
    if (tpl !== "none") {
      setBusy(true);
      const { data, error: e } = await supabase.rpc("create_flow_from_template", {
        p_tenant_id: panel.tenantId,
        p_template: tpl,
        p_name: name.trim(),
      });
      setBusy(false);
      if (e) return setError(e.message);
      return onDone(data as string);
    }
    if (!name.trim()) return setError(t("Akışa bir ad verin"));
    setBusy(true);
    const { data, error: e } = await supabase
      .from("flows")
      .insert({ tenant_id: panel.tenantId, name: name.trim() })
      .select("id")
      .single();
    setBusy(false);
    if (e)
      return setError(
        e.code === "23505" ? t("Bu adla bir akış zaten var") : t("Akış oluşturulamadı"),
      );
    onDone(data.id);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Route}
        className="sm:max-w-2xl"
        title={t("Yeni akış")}
        description={t(
          "Hazır akışların formu, şartları ve onayları kurulu gelir; hepsini değiştirebilirsiniz.",
        )}
        footer={
          <>
            {/* The name field can be scrolled out of view under the templates. */}
            {error && (
              <p role="alert" className="mr-auto self-center text-sm text-danger">
                {error}
              </p>
            )}
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={create} disabled={busy}>
              {busy ? t("Oluşturuluyor…") : t("Oluştur")}
            </Button>
          </>
        }
      >
        <form onSubmit={own(create)} className="flex flex-col gap-5">
          <div
            role="radiogroup"
            aria-label={t("Nasıl başlansın")}
            className="grid gap-2 sm:grid-cols-2"
          >
            {[
              {
                key: "none",
                name: t("Boş akış"),
                summary: t("Yönetici onayıyla başlar; form ve şartları siz eklersiniz."),
                icon: FileText,
              },
              ...templates.map((t) => ({
                ...t,
                icon: FEATURE_ICON[templateFeature(t.policy_template_key)] ?? CalendarDays,
              })),
            ].map((t) => (
              <label
                key={t.key}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-card border bg-background p-3 has-focus-visible:ring-2 has-focus-visible:ring-ring",
                  tpl === t.key
                    ? "border-ink ring-1 ring-ink"
                    : "border-border hover:border-border-strong/60",
                )}
              >
                <input
                  type="radio"
                  name="flow-template"
                  className="sr-only"
                  checked={tpl === t.key}
                  onChange={() => setTpl(t.key)}
                />
                <IconTile icon={t.icon} />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-medium">{t.name}</span>
                  <span className="text-[0.8125rem] text-foreground-muted">{plain(t.summary)}</span>
                </span>
              </label>
            ))}
          </div>
          {tpl !== "none" && (
            <p className="text-sm text-foreground-muted">
              {t("Bu akış, firmanızın yayındaki yönetmeliğine bağlanır.")}
            </p>
          )}
          <Field
            label={t("Akışın adı")}
            hint={tpl !== "none" ? t("Boşsa şablonun adı kullanılır") : undefined}
          >
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
