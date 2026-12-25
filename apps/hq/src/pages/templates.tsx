import { SECTORS } from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  Field,
  Input,
  Page,
  Row,
  Rows,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { Blocks, FileText, Pencil, Zap } from "@motivera/ui/icons";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { TemplateFromFlow } from "./demo-tools";

interface Template {
  key: string;
  name: string;
  summary: string;
  sort: number;
  hidden: boolean;
  sectors: string[] | null;
}
type Kind = "flow" | "policy";
type Departments = Record<string, string[]>;

const sectorNames = (keys: string[] | null) =>
  keys ? keys.map((k) => SECTORS[k as keyof typeof SECTORS] ?? k).join(", ") : "Tüm sektörler";

/** /sablonlar — what each sector finds in the ready library. Firms keep the copies they made. */
export function TemplatesPage() {
  const hq = useHq();
  const allowed = hq.permissions.has("hq.templates.manage");
  const [data, setData] = useState<{
    flow: Template[];
    policy: Template[];
    departments: Departments;
  }>();
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<{ kind: Kind; template: Template }>();

  const load = useCallback(async () => {
    const columns = "key, name, summary, sort, hidden, sectors";
    const [flow, policy, departments] = await Promise.all([
      supabase.from("flow_templates").select(columns).order("sort"),
      supabase.from("policy_templates").select(columns).order("sort"),
      supabase.from("sector_departments").select("sector, names"),
    ]);
    if (flow.error || policy.error || departments.error) return setFailed(true);
    setFailed(false);
    setData({
      flow: flow.data,
      policy: policy.data,
      departments: Object.fromEntries(departments.data.map((d) => [d.sector, d.names])),
    });
  }, []);
  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load, hq.revision]);

  if (!allowed)
    return (
      <Page title="Hazır şablonlar">
        <p className="text-sm text-foreground-muted">Şablonları yönetme yetkiniz yok.</p>
      </Page>
    );

  const list = (kind: Kind, rows: Template[]) => (
    <Block
      title={kind === "flow" ? "Akış şablonları" : "Yönetmelik şablonları"}
      icon={kind === "flow" ? Zap : FileText}
      note="Firmanın kopyaladığı akış ve yönetmelik bu değişikliklerden etkilenmez."
    >
      <Rows>
        {rows.map((t) => (
          <Row
            key={t.key}
            title={t.name}
            detail={
              <>
                {t.summary}
                <span className="block">{sectorNames(t.sectors)}</span>
              </>
            }
          >
            {t.hidden && <Badge tone="neutral">Gizli</Badge>}
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`${t.name} şablonunu düzenle`}
              onClick={() => setEditing({ kind, template: t })}
            >
              <Pencil />
            </Button>
          </Row>
        ))}
      </Rows>
    </Block>
  );

  return (
    <Page
      title="Hazır şablonlar"
      description="Firmalara sektörlerine göre sunulan akış, yönetmelik ve departman önerileri."
    >
      {failed && <Alert>Şablonlar yüklenemedi. Sayfayı yenileyin.</Alert>}
      {data && (
        <Tabs defaultValue="flow">
          <TabsList aria-label="Şablon türü">
            <TabsTrigger value="flow">Akışlar</TabsTrigger>
            <TabsTrigger value="policy">Yönetmelikler</TabsTrigger>
            <TabsTrigger value="departments">Departmanlar</TabsTrigger>
          </TabsList>
          <TabsContent value="flow" className="flex flex-col gap-4">
            {list("flow", data.flow)}
            <TemplateFromFlow onSaved={() => void load()} />
          </TabsContent>
          <TabsContent value="policy">{list("policy", data.policy)}</TabsContent>
          <TabsContent value="departments">
            <DepartmentLists saved={data.departments} onSaved={load} />
          </TabsContent>
        </Tabs>
      )}
      {editing && (
        <TemplateDialog
          {...editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            void load();
          }}
        />
      )}
    </Page>
  );
}

function TemplateDialog({
  kind,
  template,
  onClose,
  onSaved,
}: {
  kind: Kind;
  template: Template;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(template.name);
  const [summary, setSummary] = useState(template.summary);
  const [sort, setSort] = useState(String(template.sort));
  const [hidden, setHidden] = useState(template.hidden);
  const [sectors, setSectors] = useState(template.sectors ?? []);
  const [error, setError] = useState<string>();

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !summary.trim()) return setError("Ad ve açıklama yazın");
    const { error: err } = await supabase.rpc("hq_save_template", {
      p_type: kind,
      p_key: template.key,
      p_values: { name, summary, sort: Number(sort) || 0, hidden, sectors },
    });
    if (err) return setError("Kaydedilemedi. Tekrar deneyin.");
    toast.success("Şablon kaydedildi", { description: name });
    onSaved();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Pencil}
        title="Şablonu düzenle"
        footer={
          <Button type="submit" form="template-form">
            Kaydet
          </Button>
        }
      >
        <form id="template-form" noValidate onSubmit={save} className="flex flex-col gap-4">
          {error && <Alert>{error}</Alert>}
          <Field label="Ad">
            {(p) => (
              <Input
                {...p}
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label="Açıklama">
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                maxLength={300}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            )}
          </Field>
          <Field label="Sıra">
            {(p) => (
              <Input {...p} type="number" value={sort} onChange={(e) => setSort(e.target.value)} />
            )}
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={hidden} onCheckedChange={(c) => setHidden(c === true)} />
            Gizli (hiçbir firmaya sunulmaz)
          </label>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">
              Sektörler (seçim yoksa tüm sektörlere sunulur)
            </legend>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {Object.entries(SECTORS).map(([k, v]) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={sectors.includes(k)}
                    onCheckedChange={(c) =>
                      setSectors(c === true ? [...sectors, k] : sectors.filter((s) => s !== k))
                    }
                  />
                  {v}
                </label>
              ))}
            </div>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DepartmentLists({ saved, onSaved }: { saved: Departments; onSaved: () => Promise<void> }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  async function save(sector: string) {
    const names = (drafts[sector] ?? "").split("\n");
    const { error } = await supabase.rpc("hq_save_sector_departments", {
      p_sector: sector,
      p_names: names,
    });
    if (error) return toast.error("Kaydedilemedi", { description: "En çok 30 departman yazın." });
    toast.success("Öneriler kaydedildi");
    await onSaved();
    setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== sector)));
  }

  return (
    <Block
      title="Departman önerileri"
      icon={Blocks}
      note="Firma organizasyonunu kurarken kendi sektörünün listesini görür. Her satıra bir departman."
      bodyClassName={blockBodyClass}
    >
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Object.entries(SECTORS).map(([k, label]) => {
          const value = drafts[k] ?? (saved[k] ?? []).join("\n");
          return (
            <div key={k} className="flex flex-col items-start gap-2">
              <Field label={label} className="w-full">
                {(p) => (
                  <Textarea
                    {...p}
                    rows={7}
                    value={value}
                    onChange={(e) => setDrafts({ ...drafts, [k]: e.target.value })}
                  />
                )}
              </Field>
              {drafts[k] !== undefined && (
                <Button size="sm" onClick={() => void save(k)}>
                  Kaydet
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </Block>
  );
}
