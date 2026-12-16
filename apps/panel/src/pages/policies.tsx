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
  toast,
} from "@motivera/ui";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type PanelState, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { own } from "./payroll-section";
import { type Named, PolicyParameterDialog } from "./policy-parameter-dialog";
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
  draft?: PolicyVersion;
  published?: PolicyVersion;
}

export interface PoliciesData {
  policies: Policy[];
  orgs: Named[];
  roles: Named[];
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });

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
  const [p, o, r] = await Promise.all([
    supabase
      .from("policies")
      .select(
        "id, name, policy_versions(id, status, version, body, published_at, policy_parameters(id, code, label, type, unit, options, value, sort, policy_parameter_overrides(organization_id, value)))",
      )
      .eq("tenant_id", tenantId)
      .in("policy_versions.status", ["draft", "published"])
      .order("name"),
    supabase.from("organizations").select("id, name").eq("tenant_id", tenantId).order("name"),
    supabase.from("roles").select("id, name").eq("tenant_id", tenantId).order("name"),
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
  return {
    policies: (p.data as unknown as (Named & { policy_versions: VersionRow[] })[]).map((x) => {
      const draft = x.policy_versions.find((v) => v.status === "draft");
      const published = x.policy_versions.find((v) => v.status === "published");
      return {
        id: x.id,
        name: x.name,
        draft: draft && toVersion(draft),
        published: published && toVersion(published),
      };
    }),
    orgs: o.data,
    // Roles are listed only with roles.view; without it a role value shows as "Silinmiş rol".
    roles: r.data ?? [],
  };
}

/** /:slug/yonetmelikler — policies and their parameters (doc §7, PR F2.2b). */
export function PoliciesPage() {
  const panel = usePanel();
  const [data, setData] = useState<PoliciesData | null>();
  const reload = useCallback(() => loadPolicies(panel.tenantId).then(setData), [panel.tenantId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return <PoliciesView panel={panel} data={data} onChanged={reload} />;
}

function statusLine(p: Policy) {
  if (p.published && p.draft) return `Sürüm ${p.published.version} yayında · taslak var`;
  if (p.published) return `Sürüm ${p.published.version} yayında`;
  return "Taslak, henüz yayınlanmadı";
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
  const [creating, setCreating] = useState(false);
  const policies = data?.policies ?? [];
  const selected = policies.find((p) => p.id === selectedId) ?? policies[0];

  return (
    <Page
      title="Yönetmelikler"
      description="Akışlar sayı taşımaz; kuralları buradaki parametrelerden okur. Başlamış bir talep, başladığı andaki değerlerle biter."
      actions={
        canManage &&
        policies.length > 0 && (
          <Button variant="secondary" onClick={() => setCreating(true)}>
            <Plus />
            Yönetmelik oluştur
          </Button>
        )
      }
    >
      {data === null && (
        <Alert title="Yönetmelikler yüklenemedi">
          Bağlantınızı kontrol edip sayfayı yenileyin.
        </Alert>
      )}
      {data === undefined && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
      {data && policies.length === 0 && (
        <EmptyState
          illustration="inbox"
          title="Henüz yönetmelik yok"
          description="Avans, izin gibi kuralları yönetmelik olarak tanımlayın; akışlar değerleri buradan okur."
          action={
            canManage && (
              <Button onClick={() => setCreating(true)}>
                <Plus />
                İlk yönetmeliği oluştur
              </Button>
            )
          }
        />
      )}
      {data && selected && (
        <div className="grid items-start gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <nav
            aria-label="Yönetmelik listesi"
            className="flex flex-col gap-1 rounded-card border border-border bg-background p-2 shadow-shell"
          >
            {policies.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-current={p.id === selected.id || undefined}
                onClick={() => setSelectedId(p.id)}
                className="flex flex-col gap-0.5 rounded-[10px] px-3 py-2.5 text-left transition-colors duration-120 hover:bg-surface-muted aria-[current]:bg-accent-soft"
              >
                <span className="truncate text-sm font-medium">{p.name}</span>
                <span className="truncate text-[13px] text-foreground-muted">{statusLine(p)}</span>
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
      <CreatePolicyDialog
        open={creating}
        tenantId={panel.tenantId}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false);
          setSelectedId(id);
          onChanged();
        }}
      />
    </Page>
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

  async function openDraft() {
    setBusy(true);
    const { error } = await supabase.rpc("create_policy_draft", { p_policy_id: policy.id });
    setBusy(false);
    if (error) return toast.error("Taslak açılamadı. Tekrar deneyin.");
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
      return toast.error(error.code === "22023" ? error.message : "Yayınlanamadı. Tekrar deneyin.");
    toast.success(`Sürüm ${n} yayınlandı`, { description: policy.name });
    setView("published");
    onChanged();
  }

  async function discard() {
    if (!policy.draft) return;
    setBusy(true);
    const { error } = await supabase.from("policy_versions").delete().eq("id", policy.draft.id);
    setBusy(false);
    setConfirm(undefined);
    if (error) return toast.error("Taslak silinemedi. Tekrar deneyin.");
    toast.success("Taslak silindi", { description: policy.name });
    setView("published");
    onChanged();
  }

  return (
    <section
      aria-label={policy.name}
      className="flex min-w-0 flex-col gap-4 rounded-card border border-border bg-background p-4 shadow-shell sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="truncate font-heading text-lg font-semibold">{policy.name}</h2>
          <p className="text-[13px] text-foreground-muted">
            {policy.published?.published_at
              ? `Sürüm ${policy.published.version}, ${dateFmt.format(new Date(policy.published.published_at))} tarihinde yayınlandı.`
              : "Henüz yayınlanmadı; bağlı akışlar yayınlanana kadar başlamaz."}
          </p>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            {policy.draft ? (
              <>
                {policy.published && (
                  <Button variant="ghost" disabled={busy} onClick={() => setConfirm("discard")}>
                    Taslağı sil
                  </Button>
                )}
                <Button disabled={busy} onClick={() => setConfirm("publish")}>
                  Taslağı yayınla
                </Button>
              </>
            ) : (
              <Button variant="secondary" disabled={busy} onClick={openDraft}>
                <Pencil />
                Yeni sürüm hazırla
              </Button>
            )}
          </div>
        )}
      </div>

      {shown && (
        <Tabs defaultValue="params" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <TabsList className="w-auto">
              <TabsTrigger value="params">Parametreler ({shown.params.length})</TabsTrigger>
              <TabsTrigger value="text">Yönetmelik metni</TabsTrigger>
            </TabsList>
            {policy.draft && policy.published && (
              <Tabs value={view} onValueChange={(v) => setView(v as typeof view)}>
                <TabsList aria-label="Gösterilen sürüm" className="w-auto">
                  <TabsTrigger value="draft">Taslak</TabsTrigger>
                  <TabsTrigger value="published">Sürüm {policy.published.version}</TabsTrigger>
                </TabsList>
              </Tabs>
            )}
          </div>
          <TabsContent value="params">
            <ParameterTable
              version={shown}
              data={data}
              tenantId={panel.tenantId}
              editable={editable}
              onChanged={onChanged}
            />
          </TabsContent>
          <TabsContent value="text">
            <PolicyText key={shown.id} version={shown} editable={editable} onChanged={onChanged} />
          </TabsContent>
        </Tabs>
      )}

      <ConfirmDialog
        open={confirm === "publish"}
        onOpenChange={(o) => !o && setConfirm(undefined)}
        tone="primary"
        title={`${policy.name} yayınlansın mı?`}
        points={[
          "Bundan sonra başlayan talepler bu değerlerle işler.",
          "Başlamış talepler, başladıkları sürümün değerleriyle devam eder.",
          "Yayınlanan sürüm değiştirilemez; değişiklik için yeni sürüm hazırlanır.",
        ]}
        confirmLabel="Yayınla"
        busy={busy}
        onConfirm={publish}
      />
      <ConfirmDialog
        open={confirm === "discard"}
        onOpenChange={(o) => !o && setConfirm(undefined)}
        title="Taslak silinsin mi?"
        points={["Taslaktaki değişiklikler kaybolur.", "Yayındaki sürüm olduğu gibi kalır."]}
        confirmLabel="Taslağı sil"
        busy={busy}
        onConfirm={discard}
      />
    </section>
  );
}

function ParameterTable({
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
  const [editing, setEditing] = useState<PolicyParameter | "new">();
  const [removing, setRemoving] = useState<PolicyParameter>();
  const [busy, setBusy] = useState(false);
  const roleNames = useMemo(() => new Map(data.roles.map((r) => [r.id, r.name])), [data.roles]);
  const orgNames = useMemo(() => new Map(data.orgs.map((o) => [o.id, o.name])), [data.orgs]);
  const codes = useMemo(() => version.params.map((p) => p.code), [version.params]);

  async function remove() {
    if (!removing) return;
    setBusy(true);
    const { error } = await supabase.from("policy_parameters").delete().eq("id", removing.id);
    setBusy(false);
    if (error) return toast.error("Silinemedi. Tekrar deneyin.");
    toast.success("Parametre silindi", { description: `${removing.code} · ${removing.label}` });
    setRemoving(undefined);
    onChanged();
  }

  return (
    <div className="flex flex-col gap-3">
      {version.params.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          {editable
            ? "Henüz parametre yok. Örneğin asgari çalışma süresi (gün) veya otomatik onay eşiği (%)."
            : "Bu sürümde parametre yok."}
        </p>
      ) : (
        <div className="max-h-[max(16rem,calc(100dvh-26rem))] overflow-auto rounded-[10px] border border-border">
          <table className="w-full text-sm">
            <caption className="sr-only">Parametreler</caption>
            <thead className="sticky top-0 z-10 bg-surface-muted text-left text-[13px] text-foreground-muted">
              <tr>
                <th scope="col" className="w-24 px-3 py-2 font-medium">
                  Kod
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Parametre
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Firma değeri
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Organizasyona özel
                </th>
                {editable && (
                  <th scope="col" className="w-20 px-3 py-2">
                    <span className="sr-only">İşlemler</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {version.params.map((p) => (
                <tr key={p.id} className="hover:bg-surface-muted">
                  <td className="px-3 py-2 font-mono text-[13px] whitespace-nowrap text-foreground-muted">
                    {p.code}
                  </td>
                  <td className="min-w-44 px-3 py-2 font-medium">{p.label}</td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                    {formatValue(p, p.value, roleNames)}
                  </td>
                  <td className="px-3 py-2">
                    {p.overrides.length === 0 ? (
                      <span className="text-[13px] text-foreground-muted">—</span>
                    ) : (
                      <ul className="flex flex-wrap gap-1.5">
                        {p.overrides.slice(0, 2).map((o) => (
                          <li key={o.organization_id}>
                            <Badge tone="accent">
                              {orgNames.get(o.organization_id) ?? "Organizasyon"}:{" "}
                              {formatValue(p, o.value, roleNames)}
                            </Badge>
                          </li>
                        ))}
                        {p.overrides.length > 2 && (
                          <li>
                            <Badge>+{p.overrides.length - 2}</Badge>
                          </li>
                        )}
                      </ul>
                    )}
                  </td>
                  {editable && (
                    <td className="px-2 py-1">
                      <div className="flex justify-end">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${p.code} parametresini düzenle`}
                          onClick={() => setEditing(p)}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`${p.code} parametresini sil`}
                          onClick={() => setRemoving(p)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editable && (
        <div>
          <Button variant="secondary" size="sm" onClick={() => setEditing("new")}>
            <Plus />
            Parametre ekle
          </Button>
        </div>
      )}
      {editable && (
        <PolicyParameterDialog
          open={editing !== undefined}
          param={editing === "new" ? undefined : editing}
          codes={codes}
          versionId={version.id}
          tenantId={tenantId}
          orgs={data.orgs}
          roles={data.roles}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            onChanged();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(undefined)}
        title={`${removing?.code ?? ""} parametresi silinsin mi?`}
        points={[
          "Kural ve organizasyona özel değerleri taslaktan kaldırılır.",
          "Bu kuralı kullanan akışlar, taslak yayınlandıktan sonra yeni talepte hata verir.",
        ]}
        confirmLabel="Parametreyi sil"
        busy={busy}
        onConfirm={remove}
      />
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
    if (error) return toast.error("Metin kaydedilemedi. Tekrar deneyin.");
    toast.success("Metin kaydedildi");
    onChanged();
  }

  if (!editable)
    return version.body ? (
      <div className="max-h-[max(16rem,calc(100dvh-26rem))] overflow-auto text-sm leading-relaxed whitespace-pre-wrap">
        {version.body}
      </div>
    ) : (
      <p className="text-sm text-foreground-muted">Bu sürümde metin yok.</p>
    );

  return (
    <div className="flex flex-col gap-3">
      <Textarea
        aria-label="Yönetmelik metni"
        value={body}
        maxLength={100000}
        placeholder="Amaç, kapsam, başvuru koşulları… Parametrelere kodlarıyla atıf yapabilirsiniz, örneğin [P-02]."
        onChange={(e) => setBody(e.target.value)}
        className="h-[max(14rem,calc(100dvh-30rem))] resize-none text-sm leading-relaxed"
      />
      <div className="flex justify-end">
        <Button variant="secondary" disabled={busy || body === version.body} onClick={save}>
          {busy ? "Kaydediliyor…" : "Metni kaydet"}
        </Button>
      </div>
    </div>
  );
}

function CreatePolicyDialog({
  open,
  tenantId,
  onClose,
  onCreated,
}: {
  open: boolean;
  tenantId: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setName("");
      setError(undefined);
    }
  }, [open]);

  async function create() {
    const n = name.trim();
    if (!n) return setError("Yönetmeliğin adını yazın");
    setBusy(true);
    const ins = await supabase
      .from("policies")
      .insert({ tenant_id: tenantId, name: n })
      .select("id")
      .single();
    const draft =
      ins.error || !ins.data
        ? null
        : await supabase.rpc("create_policy_draft", { p_policy_id: ins.data.id });
    setBusy(false);
    if (ins.error)
      return setError(
        ins.error.code === "23505"
          ? "Bu adla bir yönetmelik var"
          : "Oluşturulamadı. Tekrar deneyin.",
      );
    if (draft?.error) toast.error("Taslak açılamadı; Yeni sürüm hazırla ile tekrar deneyin.");
    toast.success("Yönetmelik oluşturuldu", { description: n });
    onCreated(ins.data.id as string);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Yönetmelik oluştur"
        description="Önce adını verin; parametreleri ve metni taslakta eklersiniz."
        className="sm:max-w-md"
      >
        <form noValidate onSubmit={own(create)} className="flex flex-col gap-4">
          <Field label="Yönetmelik adı" error={error}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={100}
                placeholder="Avans Yönetmeliği"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(undefined);
                }}
              />
            )}
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Oluşturuluyor…" : "Oluştur"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
