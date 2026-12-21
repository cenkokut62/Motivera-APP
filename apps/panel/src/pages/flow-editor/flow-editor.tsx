import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Page,
  toast,
} from "@motivera/ui";
import { ReactFlowProvider } from "@xyflow/react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { usePanel } from "../../lib/panel";
import { supabase } from "../../lib/supabase";
import { type CanvasHandle, FlowCanvasInner } from "./flow-canvas";
import {
  type FlowDef,
  NODE_LABEL,
  type NodeType,
  addNode,
  omit,
  removeNode,
  unreachable,
} from "./flow-model";
import { FormDialog } from "./form-editor";
import { TestDialog } from "./test-dialog";
import type { FormDef } from "./form-model";
import { type Lookups, NodeForm } from "./node-forms";

const EMPTY: FlowDef = { start: null, nodes: {} };

/** /:slug/akislar/:flowId — draw and publish a flow (doc §8.1, PR F2.8a). */
export function FlowEditorPage() {
  const panel = usePanel();
  const { flowId } = useParams();
  const canvas = useRef<CanvasHandle>(null);
  const [name, setName] = useState("");
  const [versionId, setVersionId] = useState<string>();
  const [def, setDef] = useState<FlowDef>(EMPTY);
  const [saved, setSaved] = useState<string>(JSON.stringify(EMPTY));
  const [published, setPublished] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [lookups, setLookups] = useState<Lookups>({ roles: [], positions: [], people: [] });
  const canEdit = panel.permissions.has("flows.manage");
  const dirty = JSON.stringify(def) !== saved;

  useEffect(() => {
    if (!flowId) return;
    (async () => {
      const [f, v] = await Promise.all([
        supabase.from("flows").select("name").eq("id", flowId).single(),
        supabase
          .from("flow_versions")
          .select("id, status, version, definition")
          .eq("flow_id", flowId),
      ]);
      if (f.error || v.error) return setError("Akış yüklenemedi");
      setName(f.data.name);
      const pub = v.data.find((x) => x.status === "published");
      setPublished(pub?.version ?? null);
      let draft = v.data.find((x) => x.status === "draft");
      if (!draft && canEdit) {
        // Editing a published flow starts from a draft copy of it (doc §8.4).
        const ins = await supabase
          .from("flow_versions")
          .insert({
            tenant_id: panel.tenantId,
            flow_id: flowId,
            definition: (pub?.definition ?? EMPTY) as never,
          })
          .select("id, status, version, definition")
          .single();
        if (ins.error) return setError("Taslak açılamadı");
        draft = ins.data;
      }
      const d = (draft?.definition ?? pub?.definition ?? EMPTY) as unknown as FlowDef;
      setVersionId(draft?.id);
      setDef(d);
      setSaved(JSON.stringify(d));
    })();
    Promise.all([
      supabase.from("roles").select("id, name").eq("tenant_id", panel.tenantId).limit(200),
      supabase.from("positions").select("id, name").limit(500),
      supabase
        .from("employees")
        .select("id, first_name, last_name")
        .eq("tenant_id", panel.tenantId)
        .neq("status", "left")
        .limit(500),
    ]).then(([r, p, e]) =>
      setLookups({
        roles: r.data ?? [],
        positions: p.data ?? [],
        people: (e.data ?? []).map((x) => ({ id: x.id, name: `${x.first_name} ${x.last_name}` })),
      }),
    );
  }, [flowId, panel.tenantId, canEdit]);

  // Live check: the database is the judge (flow_validate); the message names the node when it can.
  useEffect(() => {
    if (!versionId) return;
    const t = setTimeout(() => {
      supabase.rpc("check_flow_definition", { p_def: def as never }).then(({ data }) => {
        setProblem(data ?? null);
      });
    }, 400);
    return () => clearTimeout(t);
  }, [def, versionId]);
  const problemNode = problem
    ? (Object.keys(def.nodes).find((id) => problem.includes(`"${id}"`)) ?? null)
    : null;

  const ctx = useMemo(() => {
    const fields = ((def.form as { fields?: { key: string }[] } | undefined)?.fields ?? []).map(
      (f) => f.key,
    );
    const vars = Object.values(def.nodes).flatMap((n) =>
      Object.keys(
        ((n as Record<string, unknown>)[n.type === "compute" ? "assign" : "fields"] as object) ??
          {},
      ),
    );
    return { inputKeys: fields, vars: [...new Set(vars)] };
  }, [def]);

  async function save(): Promise<boolean> {
    if (!versionId) return false;
    const { error: e } = await supabase
      .from("flow_versions")
      .update({ definition: def as never })
      .eq("id", versionId);
    if (e) {
      toast.error("Kaydedilemedi");
      return false;
    }
    setSaved(JSON.stringify(def));
    return true;
  }

  async function publish() {
    setBusy(true);
    if (await save()) {
      const { data, error: e } = await supabase.rpc("publish_flow_version", {
        p_version_id: versionId!,
      });
      if (e) toast.error(e.message);
      else {
        toast.success(`Akış yayınlandı (sürüm ${data})`);
        setPublished(data);
        // The published version is frozen; the next edit opens a fresh draft.
        setVersionId(undefined);
      }
    }
    setBusy(false);
    setConfirm(false);
  }

  const node = selected ? def.nodes[selected] : undefined;
  const lost = unreachable(def).length;

  return (
    <Page
      title={name || "Akış"}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <Link
            to={`/${panel.slug}/akislar`}
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            <ArrowLeft className="size-4" />
            Akışlar
          </Link>
          {published !== null && <Badge tone="success">Yayında: sürüm {published}</Badge>}
          <Badge tone={dirty ? "warning" : "neutral"}>
            {dirty ? "Kaydedilmemiş değişiklik" : "Taslak kayıtlı"}
          </Badge>
        </span>
      }
      actions={
        canEdit && (
          <div className="flex gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary">
                  <Plus />
                  Adım ekle
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {(Object.keys(NODE_LABEL) as NodeType[]).map((t) => (
                  <DropdownMenuItem
                    key={t}
                    onSelect={() => {
                      const r = addNode(def, t, canvas.current?.center() ?? { x: 0, y: 0 });
                      setDef(r.def);
                      setSelected(r.id);
                    }}
                  >
                    {NODE_LABEL[t]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="secondary" onClick={() => setTestOpen(true)}>
              Dene
            </Button>
            <Button variant="secondary" onClick={() => setFormOpen(true)}>
              Talep formu
            </Button>
            <Button
              variant="secondary"
              disabled={!dirty || busy}
              onClick={() => void save().then((ok) => ok && toast.success("Taslak kaydedildi"))}
            >
              Kaydet
            </Button>
            <Button
              disabled={busy || !versionId || problem !== null}
              onClick={() => setConfirm(true)}
            >
              Yayınla
            </Button>
          </div>
        )
      }
    >
      {error && <Alert title={error}>Sayfayı yenileyip tekrar deneyin.</Alert>}
      {problem && (
        <Alert tone="info" title="Yayınlamadan önce düzeltin">
          {problem}
        </Alert>
      )}
      {!problem && lost > 0 && Object.keys(def.nodes).length > 0 && (
        <Alert tone="info" title="Bağlanmamış adım var">
          {lost} adıma başlangıçtan ulaşılamıyor; bu adımlar hiç çalışmaz.
        </Alert>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="h-[640px] overflow-hidden rounded-card border border-border bg-surface-muted">
          <ReactFlowProvider>
            <FlowCanvasInner
              def={def}
              onDef={(d) => canEdit && setDef(d)}
              selected={selected}
              onSelect={setSelected}
              problem={problemNode}
              handle={canvas}
            />
          </ReactFlowProvider>
        </div>
        <aside
          className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4"
          aria-label="Adım ayarları"
        >
          {node && selected ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-heading text-base font-semibold">
                  {NODE_LABEL[node.type]}{" "}
                  <span className="font-normal text-foreground-muted">· {selected}</span>
                </h2>
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Adımı sil"
                    onClick={() => {
                      setDef(removeNode(def, selected));
                      setSelected(null);
                    }}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
              {canEdit && def.start !== selected && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="self-start"
                  onClick={() => setDef({ ...def, start: selected })}
                >
                  Başlangıç adımı yap
                </Button>
              )}
              <fieldset disabled={!canEdit} className="flex flex-col gap-4">
                <NodeForm
                  node={node}
                  ctx={ctx}
                  lookups={lookups}
                  onChange={(n) => setDef({ ...def, nodes: { ...def.nodes, [selected]: n } })}
                />
              </fieldset>
            </>
          ) : (
            <p className="text-sm text-foreground-muted">
              Bir adıma tıklayarak ayarlarını açın. Adımları bağlamak için bir adımın sağındaki
              noktayı başka bir adıma sürükleyin; bağlantıyı silmek için seçip Delete tuşuna basın.
            </p>
          )}
        </aside>
      </div>
      {testOpen && flowId && (
        <TestDialog
          flowId={flowId}
          def={def}
          people={lookups.people}
          onClose={() => setTestOpen(false)}
        />
      )}
      {formOpen && (
        <FormDialog
          form={def.form as FormDef | undefined}
          ctx={ctx}
          canEdit={canEdit}
          onClose={() => setFormOpen(false)}
          onChange={(form) => {
            const rest = omit(def, "form") as FlowDef;
            setDef(form ? { ...rest, form } : rest);
          }}
        />
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Akış yayınlansın mı?"
        points={[
          "Yeni talepler bu sürümle başlar.",
          "Süren talepler başladıkları sürümle devam eder.",
          "Önceki yayın arşive alınır.",
        ]}
        confirmLabel="Yayınla"
        tone="primary"
        busy={busy}
        onConfirm={publish}
      />
    </Page>
  );
}
