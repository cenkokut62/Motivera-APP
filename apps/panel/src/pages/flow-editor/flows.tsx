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
} from "@motivera/ui";
import { templateFeature } from "@motivera/shared";
import { Plus, Route, Trash2 } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { usePanel } from "../../lib/panel";
import { supabase } from "../../lib/supabase";
import { own } from "../payroll-section";
import { Pick } from "./node-forms";

interface FlowRow {
  id: string;
  name: string;
  published: number | null;
  draft: boolean;
}

/** /:slug/akislar — the firm's flows (doc §8, PR F2.8a). */
export function FlowsPage() {
  const panel = usePanel();
  const navigate = useNavigate();
  const canEdit = panel.permissions.has("flows.manage");
  const [rows, setRows] = useState<FlowRow[] | null>();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<FlowRow>();
  const load = useCallback(async () => {
    const [f, v] = await Promise.all([
      supabase.from("flows").select("id, name").eq("tenant_id", panel.tenantId).order("name"),
      supabase
        .from("flow_versions")
        .select("flow_id, status, version")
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
      })),
    );
  }, [panel.tenantId]);
  useEffect(() => void load(), [load]);

  return (
    <Page
      title="Akışlar"
      description="Taleplerin izleyeceği adımlar: form, kural kontrolü, onay ve bildirimler."
      actions={
        canEdit && (
          <Button onClick={() => setAdding(true)}>
            <Plus />
            Yeni akış
          </Button>
        )
      }
    >
      {rows === null && (
        <Alert title="Akışlar yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      {rows === undefined && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
      {rows?.length === 0 && (
        <EmptyState
          illustration="inbox"
          title="Henüz akış yok"
          description="İlk akışı oluşturup adımlarını çizin."
        />
      )}
      {rows && rows.length > 0 && (
        <Block title="Akışlar" icon={Route}>
          <Rows>
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-2.5 py-2.5">
                <IconTile icon={Route} />
                <Link to={r.id} className="min-w-0 flex-1 font-medium hover:text-primary">
                  {r.name}
                </Link>
                {r.published !== null && <Badge tone="success">Yayında: sürüm {r.published}</Badge>}
                {r.draft && <Badge tone="warning">Taslak var</Badge>}
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`${r.name} akışını sil`}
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
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(undefined)}
        title={`"${removing?.name}" akışı silinsin mi?`}
        points={["Akışın tüm sürümleri silinir.", "Çalışma geçmişi de silinir; bu geri alınamaz."]}
        confirmLabel="Sil"
        onConfirm={async () => {
          const { error } = await supabase.from("flows").delete().eq("id", removing!.id);
          if (error) toast.error("Silinemedi");
          setRemoving(undefined);
          void load();
        }}
      />
    </Page>
  );
}

function AddDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const panel = usePanel();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState<{ key: string; name: string; summary: string }[]>([]);
  const [tpl, setTpl] = useState("none");
  useEffect(() => {
    void supabase
      .from("flow_templates")
      .select("key,name,summary,policy_template_key")
      .order("sort")
      .then(({ data }) =>
        setTemplates(
          (data ?? []).filter((t) => panel.features.has(templateFeature(t.policy_template_key))),
        ),
      );
  }, [panel.features]);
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
    if (!name.trim()) return setError("Akışa bir ad verin");
    setBusy(true);
    const { data, error: e } = await supabase
      .from("flows")
      .insert({ tenant_id: panel.tenantId, name: name.trim() })
      .select("id")
      .single();
    setBusy(false);
    if (e)
      return setError(e.code === "23505" ? "Bu adla bir akış zaten var" : "Akış oluşturulamadı");
    onDone(data.id);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Yeni akış"
        description="Adı sonradan değiştirebilirsiniz."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Vazgeç
            </Button>
            <Button onClick={create} disabled={busy}>
              Oluştur
            </Button>
          </>
        }
      >
        <form onSubmit={own(create)} className="flex flex-col gap-4">
          {templates.length > 0 && (
            <>
              <Pick
                label="Başlangıç"
                value={tpl}
                options={[
                  ["none", "Boş akış"],
                  ...templates.map((t): [string, string] => [t.key, t.name]),
                ]}
                onChange={setTpl}
              />
              {tpl !== "none" && (
                <p className="text-sm text-foreground-muted">
                  {templates.find((t) => t.key === tpl)?.summary} Şablon, firmanızın yayındaki
                  yönetmeliğine bağlanır.
                </p>
              )}
            </>
          )}
          <Field
            label="Akışın adı"
            error={error}
            hint={tpl !== "none" ? "Boşsa şablonun adı kullanılır" : undefined}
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
