import { t } from "@motivera/ui/i18n";
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Field,
  IconTile,
  Input,
  Page,
  toast,
} from "@motivera/ui";
import { ReactFlowProvider } from "@xyflow/react";
import {
  ArrowLeft,
  CircleCheck,
  ClipboardList,
  Eye,
  Plus,
  Trash2,
  TriangleAlert,
} from "@motivera/ui/icons";
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { usePanel } from "../../lib/panel";
import { supabase } from "../../lib/supabase";
import { fetchAll } from "./lookups";
import { Pick } from "./controls";
import { type Rule, codesIn } from "./expr";
import { BackToFlow, EditorLayout } from "./editor-layout";
import { FlowCanvasInner } from "./flow-canvas";
import { useHistory } from "./history";
import {
  type FlowDef,
  NODE_LABEL,
  type NodeType,
  type RunStep,
  STARTER,
  addNode,
  removeNode,
  unreachable,
} from "./flow-model";
import { type Problem, humanize, problemsOf, titlesOf } from "./flow-text";
import { type Lookups, NO_LOOKUPS, namesOf } from "./flow-values";
import { FormDialog } from "./form-editor";
import type { FormDef } from "./form-model";
import { NodeForm, StepName } from "./node-forms";
import { stepIcon } from "./step-icons";
import { TestDialog } from "./test-dialog";
import { TriggerPanel } from "./trigger-panel";

/** What can be added, in the order people think of it. */
const ADDABLE: [NodeType, string][] = [
  ["approval", t("Bir kişinin ya da rolün onayı beklenir")],
  ["rules", t("Şartlar sağlanmıyorsa talep reddedilir")],
  ["condition", t("Tutara ya da türe göre yol değişir")],
  ["task", t("Bir kişiye yapılacak iş verir, bitmesini bekler")],
  ["ask", t("Sorularınızın yanıtını bekler")],
  ["update", t("Unvan, pozisyon, durum gibi alanlar değişir")],
  ["subflow", t("Yayındaki bir akışı başlatır, bitmesini bekler")],
  ["document", t("Metninizden PDF yapar, çalışanın kartına ekler")],
  ["webhook", t("Seçtiğiniz bilgileri kendi sisteminize yollar")],
  ["notify", t("Seçtiğiniz kişiye mesajınız gider")],
  ["wait", t("Bir süre ya da tarihe kadar durur")],
  ["read", t("Personel kartı, maaş, izin gibi bilgiler")],
  ["compute", t("İki bilgiden yeni bir değer çıkarır")],
  ["end", t("Talep burada sonuçlanır")],
];
const NO_POLICY = "none";

/** /:slug/akislar/:flowId — draw and publish a flow (doc §8.1, PR F2.8a). */
export function FlowEditorPage() {
  const panel = usePanel();
  const { flowId } = useParams();
  const [name, setName] = useState("");
  const [versionId, setVersionId] = useState<string>();
  const history = useHistory<FlowDef>(STARTER);
  const { value: def, set: setDef, reset } = history;
  /** The dry run shown on the canvas; it goes once the definition changes. */
  const [run, setRun] = useState<{ def: FlowDef; path: RunStep[] }>();
  const [saved, setSaved] = useState<string>(JSON.stringify(STARTER));
  const [published, setPublished] = useState<number | null>(null);
  const [liveKind, setLiveKind] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [lookups, setLookups] = useState<Lookups>(NO_LOOKUPS);
  const [policies, setPolicies] = useState<{ id: string; name: string; rules: Rule[] }[]>([]);
  const [policyId, setPolicyId] = useState<string | null>(null);
  const canEdit = panel.permissions.has("flows.manage");
  const dirty = JSON.stringify(def) !== saved;

  useEffect(() => {
    if (!flowId) return;
    (async () => {
      const [f, v] = await Promise.all([
        supabase.from("flows").select("name, policy_id").eq("id", flowId).single(),
        supabase
          .from("flow_versions")
          .select("id, status, version, definition")
          .eq("flow_id", flowId),
      ]);
      if (f.error || v.error) return setError(t("Akış yüklenemedi"));
      setName(f.data.name);
      setPolicyId(f.data.policy_id);
      const pub = v.data.find((x) => x.status === "published");
      setPublished(pub?.version ?? null);
      setLiveKind(pub ? ((pub.definition as unknown as FlowDef).trigger?.kind ?? "form") : null);
      let draft = v.data.find((x) => x.status === "draft");
      if (!draft && canEdit) {
        // Editing a published flow starts from a draft copy of it (doc §8.4).
        const ins = await supabase
          .from("flow_versions")
          .insert({
            tenant_id: panel.tenantId,
            flow_id: flowId,
            definition: (pub?.definition ?? STARTER) as never,
          })
          .select("id, status, version, definition")
          .single();
        if (ins.error) return setError(t("Taslak açılamadı"));
        draft = ins.data;
      }
      const d = (draft?.definition ?? pub?.definition ?? STARTER) as unknown as FlowDef;
      setVersionId(draft?.id);
      reset(d);
      setSaved(JSON.stringify(d));
    })();
    void fetchAll(panel).then((r) => {
      setLookups({ ...r.lookups, flows: r.lookups.flows?.filter((f) => f.id !== flowId) });
      setPolicies(r.policies);
    });
  }, [flowId, panel.tenantId, canEdit]);

  // Live check: the database is the judge (flow_validate); the message names the node when it can.
  useEffect(() => {
    if (!versionId) return;
    const timer = setTimeout(() => {
      supabase.rpc("check_flow_definition", { p_def: def as never }).then(({ data }) => {
        setProblem(data ?? null);
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [def, versionId]);

  const policy = policies.find((p) => p.id === policyId);
  const names = useMemo(() => namesOf(def, policy?.rules ?? [], lookups), [def, policy, lookups]);
  const titles = useMemo(() => titlesOf(def, lookups), [def, lookups]);
  const form = def.form as FormDef | undefined;
  /** A request flow needs its form; the others have none. */
  const requested = !def.trigger;
  const needsForm = requested && !form;
  const problems = useMemo((): Problem[] => {
    const list = problemsOf(def, names, titles);
    if (!policyId && codesIn(def).size > 0)
      list.push({
        at: "policy",
        text: t("Akış bir yönetmelik kuralı kullanıyor; yönetmeliği seçin."),
      });
    // The database's own finding matters only when nothing above explains it already.
    if (!list.length && problem) {
      const at = Object.keys(def.nodes).find((id) => problem.includes(`"${id}"`));
      list.push({ at: at ?? "form", text: humanize(problem, titles, form) });
    }
    return list;
  }, [def, names, titles, policyId, problem, form]);
  const broken = useMemo(() => new Set(problems.map((p) => p.at)), [problems]);

  function show(p: Problem) {
    if (p.at === "form" && requested) setFormOpen(true);
    else setSelected(p.at === "policy" ? null : p.at);
  }

  async function renameFlow(next: string) {
    if (!next || next === name) return;
    const { error: e } = await supabase.from("flows").update({ name: next }).eq("id", flowId!);
    if (e)
      return toast.error(
        e.code === "23505"
          ? t("Bu adla bir akış zaten var")
          : t("Ad değiştirilemedi. Tekrar deneyin."),
      );
    setName(next);
    toast.success(t("Akışın adı değişti"));
  }

  async function linkPolicy(id: string | null) {
    const before = policyId;
    setPolicyId(id);
    const { error: e } = await supabase.from("flows").update({ policy_id: id }).eq("id", flowId!);
    if (!e) return toast.success(id ? t("Yönetmelik bağlandı") : t("Yönetmelik bağı kaldırıldı"));
    setPolicyId(before);
    toast.error(t("Yönetmelik bağlanamadı. Tekrar deneyin."));
  }

  /** The saved draft's id, or nothing when it could not be saved. */
  async function save(): Promise<string | undefined> {
    let e;
    let id = versionId;
    if (versionId) {
      ({ error: e } = await supabase
        .from("flow_versions")
        .update({ definition: def as never })
        .eq("id", versionId));
    } else {
      // Publishing froze the last draft; the next change needs a new one.
      const ins = await supabase
        .from("flow_versions")
        .insert({ tenant_id: panel.tenantId, flow_id: flowId!, definition: def as never })
        .select("id")
        .single();
      e = ins.error;
      id = ins.data?.id;
      setVersionId(id);
    }
    if (e) {
      toast.error(t("Kaydedilemedi"));
      return;
    }
    setSaved(JSON.stringify(def));
    return id;
  }

  async function publish() {
    setBusy(true);
    const id = await save();
    if (id) {
      const { data, error: e } = await supabase.rpc("publish_flow_version", {
        p_version_id: id,
      });
      if (e) toast.error(humanize(e.message, titles, form));
      else {
        toast.success(t("Akış yayınlandı (sürüm {version})", { version: String(data) }));
        setPublished(data);
        setLiveKind(def.trigger?.kind ?? "form");
        // The published version is frozen; the next edit opens a fresh draft.
        setVersionId(undefined);
      }
    }
    setBusy(false);
    setConfirm(false);
  }

  const node = selected ? def.nodes[selected] : undefined;
  const lost = unreachable(def).length;
  const trail = run?.def === def ? run.path : null;

  return (
    <Page
      title={name || t("Akış")}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <Link
            to={`/${panel.slug}/akislar`}
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            <ArrowLeft className="size-4" />
            {t("Akışlar")}
          </Link>
          {published !== null && (
            <Badge tone="success">{t("Yayında: sürüm {version}", { version: published })}</Badge>
          )}
          <Badge tone={dirty ? "warning" : "neutral"}>
            {dirty ? t("Kaydedilmemiş değişiklik") : t("Taslak kayıtlı")}
          </Badge>
        </span>
      }
      actions={
        canEdit && (
          <div className="flex flex-wrap gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary">
                  <Plus />
                  {t("Adım ekle")}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80">
                {ADDABLE.map(([type, hint]) => (
                  <DropdownMenuItem
                    key={type}
                    className="h-auto items-center gap-3 py-2"
                    onSelect={() => {
                      const r = addNode(def, type, node ? selected : null);
                      setDef(r.def);
                      setSelected(r.id);
                    }}
                  >
                    <IconTile icon={stepIcon({ type })} />
                    <span className="flex min-w-0 flex-col">
                      <span className="font-medium">{NODE_LABEL[type]}</span>
                      <span className="text-[0.8125rem] text-foreground-muted">{hint}</span>
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {requested && (
              <Button variant="secondary" onClick={() => setFormOpen(true)}>
                <ClipboardList />
                {t("Talep formu")}
              </Button>
            )}
            <Button variant="secondary" onClick={() => setTestOpen(true)}>
              <Eye />
              {t("Dene")}
            </Button>
            <Button
              variant="secondary"
              disabled={!dirty || busy}
              onClick={() => void save().then((ok) => ok && toast.success(t("Taslak kaydedildi")))}
            >
              {t("Kaydet")}
            </Button>
            <Button
              disabled={busy || (!versionId && !dirty) || problems.length > 0}
              onClick={() => setConfirm(true)}
            >
              {t("Yayınla")}
            </Button>
          </div>
        )
      }
    >
      {error && <Alert title={error}>{t("Sayfayı yenileyip tekrar deneyin.")}</Alert>}
      <EditorLayout
        label={node ? t("Adım ayarları") : t("Akışın durumu")}
        trail={!!trail}
        onClearTrail={() => setRun(undefined)}
        canvas={
          <ReactFlowProvider>
            <FlowCanvasInner
              def={def}
              onDef={(d) => canEdit && setDef(d)}
              selected={selected}
              onSelect={setSelected}
              names={names}
              lookups={lookups}
              problems={broken}
              canEdit={canEdit}
              trail={trail}
              history={history}
            />
          </ReactFlowProvider>
        }
        panel={
          node && selected ? (
            <>
              <BackToFlow onClick={() => setSelected(null)} />
              <div className="flex items-center gap-3">
                <IconTile icon={stepIcon(node)} size="md" />
                <div className="min-w-0 flex-1">
                  <h2 className="font-heading text-base leading-snug font-semibold">
                    {titles[selected]}
                  </h2>
                  {titles[selected] !== NODE_LABEL[node.type] && (
                    <p className="text-[0.8125rem] text-foreground-muted">
                      {NODE_LABEL[node.type]}
                    </p>
                  )}
                </div>
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("Adımı sil")}
                    onClick={() => {
                      setDef(removeNode(def, selected));
                      setSelected(null);
                    }}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
              {problems
                .filter((p) => p.at === selected)
                .map((p) => (
                  <Alert key={p.text} tone="info" title={p.text} />
                ))}
              <fieldset
                key={`${selected}:${history.rev}`}
                disabled={!canEdit}
                className="flex min-w-0 flex-col gap-4"
              >
                <NodeForm def={def} id={selected} names={names} lookups={lookups} onDef={setDef} />
                <div className="flex flex-col gap-4 border-t border-border pt-4">
                  <StepName def={def} id={selected} title={titles[selected]!} onDef={setDef} />
                  {def.start !== selected && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="self-start"
                      onClick={() => setDef({ ...def, start: selected })}
                    >
                      {t("Akış bu adımdan başlasın")}
                    </Button>
                  )}
                </div>
              </fieldset>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <IconTile
                  icon={problems.length || needsForm ? TriangleAlert : CircleCheck}
                  tone={problems.length || needsForm ? "warning" : "success"}
                  size="md"
                />
                <h2 className="font-heading text-base leading-snug font-semibold">
                  {problems.length
                    ? t("{count} eksik var", { count: problems.length })
                    : !needsForm
                      ? t("Akış yayına hazır")
                      : t("Talep formu boş")}
                </h2>
              </div>
              {problems.length > 0 && (
                <ul className="flex flex-col gap-1.5">
                  {problems.map((p) => (
                    <li key={p.at + p.text}>
                      <button
                        type="button"
                        onClick={() => show(p)}
                        className="w-full rounded-control border border-border bg-background px-3 py-2 text-left text-sm hover:border-border-strong/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        {p.text}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {lost > 0 && (
                <p className="text-sm text-foreground-muted">
                  {t("{count} adıma giden yol yok; bu adımlar hiç çalışmaz.", { count: lost })}
                </p>
              )}
              <TriggerPanel
                key={history.rev}
                flowId={flowId!}
                def={def}
                onDef={setDef}
                people={lookups.people}
                published={liveKind}
                canEdit={canEdit}
              />
              {needsForm && (
                <div className="flex flex-col items-start gap-3">
                  <p className="text-sm text-foreground-muted">
                    {t("Form eklenmeden çalışanlar bu akıştan talep açamaz.")}
                  </p>
                  {canEdit && (
                    <Button variant="secondary" size="sm" onClick={() => setFormOpen(true)}>
                      <ClipboardList />
                      {t("Talep formunu kur")}
                    </Button>
                  )}
                </div>
              )}
              <p className="text-sm text-foreground-muted">
                {t(
                  "Bir adıma tıklayınca ayarları burada açılır. Yeni adım, seçili adımın arkasına eklenir.",
                )}
              </p>
              {canEdit && (
                <Field label={t("Akışın adı")}>
                  {(p) => (
                    <Input
                      {...p}
                      key={name}
                      maxLength={100}
                      defaultValue={name}
                      onBlur={(e) => void renameFlow(e.target.value.trim())}
                    />
                  )}
                </Field>
              )}
              {(policies.length > 0 || policyId) && (
                <fieldset disabled={!canEdit}>
                  <Pick
                    label={t("Bağlı yönetmelik")}
                    hint={t(
                      "Şartlarda bu yönetmeliğin değerlerini kullanabilirsiniz. Yönetmelik değişince akış da güncel değeri kullanır.",
                    )}
                    value={policyId ?? NO_POLICY}
                    options={[
                      [NO_POLICY, t("Yönetmelik yok")],
                      ...policies.map((p): [string, string] => [p.id, p.name]),
                    ]}
                    onChange={(v) => void linkPolicy(v === NO_POLICY ? null : v)}
                  />
                </fieldset>
              )}
            </>
          )
        }
      />
      {testOpen && flowId && (
        <TestDialog
          flowId={flowId}
          def={def}
          people={lookups.people}
          titles={titles}
          onShow={(path) => {
            setRun({ def, path });
            setSelected(null);
            setTestOpen(false);
          }}
          onClose={() => setTestOpen(false)}
        />
      )}
      {formOpen && (
        <FormDialog
          def={def}
          onDef={setDef}
          names={names}
          lookups={lookups}
          canEdit={canEdit}
          onClose={() => setFormOpen(false)}
        />
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        illustration="flow"
        title={t("Akış yayınlansın mı?")}
        points={[
          requested
            ? t("Yeni talepler bu sürümle başlar.")
            : t("Akış bundan sonra kendi koşulunda bu sürümle başlar."),
          t("Süren çalışmalar başladıkları sürümle devam eder."),
          t("Önceki yayın arşive alınır."),
        ]}
        confirmLabel={t("Yayınla")}
        tone="primary"
        busy={busy}
        onConfirm={publish}
      />
    </Page>
  );
}
