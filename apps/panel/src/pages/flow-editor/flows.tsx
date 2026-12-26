import { t } from "@motivera/ui/i18n";
import {
  Alert,
  Badge,
  Block,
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
  Rows,
  cn,
  type AnimatedIcon,
} from "@motivera/ui";
import { offeredTemplate, templateFeature } from "@motivera/shared";
import {
  CalendarDays,
  CreditCard,
  FileText,
  Plus,
  Route,
  Send,
  Trash2,
  Umbrella,
  Wallet,
} from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { usePanel } from "../../lib/panel";
import { supabase } from "../../lib/supabase";
import { own } from "../payroll-section";
import { TRIGGER_LABEL } from "./flow-model";
import { WebhooksDialog } from "./webhooks-dialog";

interface FlowRow {
  id: string;
  name: string;
  published: number | null;
  draft: boolean;
  /** What starts the published version, when it is not a request. */
  starts: string | null;
  enabled: boolean;
}

const startsOn = (trigger: unknown) => {
  const kind = (trigger as { kind?: keyof typeof TRIGGER_LABEL } | null)?.kind;
  return kind && kind !== "form" ? TRIGGER_LABEL[kind] : null;
};

/** /:slug/akislar — the firm's flows (doc §8, PR F2.8a). */
export function FlowsPage() {
  const panel = usePanel();
  const navigate = useNavigate();
  const canEdit = panel.permissions.has("flows.manage");
  const [hooks, setHooks] = useState(false);
  const [rows, setRows] = useState<FlowRow[] | null>();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<FlowRow>();
  const load = useCallback(async () => {
    const [f, v] = await Promise.all([
      supabase
        .from("flows")
        .select("id, name, enabled")
        .is("archived_at", null)
        .eq("tenant_id", panel.tenantId)
        .order("name"),
      supabase
        .from("flow_versions")
        .select("flow_id, status, version, trigger:definition->trigger")
        .eq("tenant_id", panel.tenantId),
    ]);
    if (f.error || v.error) return setRows(null);
    setRows(
      f.data.map((x) => ({
        id: x.id,
        name: x.name,
        published:
          v.data.find((y) => y.flow_id === x.id && y.status === "published")?.version ?? null,
        draft: v.data.some((y) => y.flow_id === x.id && y.status === "draft"),
        starts: startsOn(
          v.data.find((y) => y.flow_id === x.id && y.status === "published")?.trigger,
        ),
        enabled: x.enabled,
      })),
    );
  }, [panel.tenantId]);
  useEffect(() => void load(), [load]);

  return (
    <Page
      title={t("Akışlar")}
      description={t("Neyin ne zaman başlayacağı, şartları ve kimin onaylayacağı.")}
      actions={
        canEdit && (
          <>
            {panel.isOwner && (
              <Button variant="secondary" onClick={() => setHooks(true)}>
                <Send />
                {t("Webhook adresleri")}
              </Button>
            )}
            <Button onClick={() => setAdding(true)}>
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
        <EmptyState
          illustration="flow"
          title={t("Henüz akış yok")}
          description={t(
            "Hazır bir akışla başlayın; formunu ve şartlarını firmanıza göre değiştirin.",
          )}
        />
      )}
      {rows && rows.length > 0 && (
        <Block title={t("Akışlar")} icon={Route}>
          <Rows>
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2.5 py-2.5">
                <IconTile icon={Route} />
                <Link to={r.id} className="min-w-0 flex-1 font-medium hover:text-primary">
                  {r.name}
                </Link>
                {r.published !== null && (
                  <Badge tone="success">
                    {t("Yayında: sürüm {version}", { version: r.published })}
                  </Badge>
                )}
                {r.draft && <Badge tone="warning">{t("Taslak var")}</Badge>}
                {r.starts && <Badge tone="neutral">{r.starts}</Badge>}
                {r.starts && !r.enabled && <Badge tone="warning">{t("Kapalı")}</Badge>}
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("{name} akışını sil", { name: r.name })}
                    onClick={() => setRemoving(r)}
                  >
                    <Trash2 />
                  </Button>
                )}
              </li>
            ))}
          </Rows>
        </Block>
      )}
      {adding && <AddDialog onClose={() => setAdding(false)} onDone={(id) => navigate(id)} />}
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
    </Page>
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

function AddDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const panel = usePanel();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState<
    { key: string; name: string; summary: string; policy_template_key: string }[]
  >([]);
  const [tpl, setTpl] = useState("none");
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
