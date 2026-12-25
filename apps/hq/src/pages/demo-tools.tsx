import {
  Alert,
  Block,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Row,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { Blocks } from "@motivera/ui/icons";
import { type FormEvent, useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";

/** Fills an empty firm with sample people, departments and assets; the database refuses a firm with records. */
export function DemoDataRow({ tenant }: { tenant: { id: string; name: string } }) {
  const { refresh } = useHq();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    const { error } = await supabase.rpc("hq_load_demo_data", { p_tenant_id: tenant.id });
    setBusy(false);
    setOpen(false);
    if (error)
      return toast.error(
        error.code === "22023" ? error.message : "Örnek veri yüklenemedi. Tekrar deneyin.",
      );
    toast.success("Örnek veri yüklendi", { description: tenant.name });
    refresh();
  }

  return (
    <Row
      title="Örnek veri"
      detail="Yalnızca boş firmaya: 4 bölüm, 10 kurgu çalışan ve 3 zimmet kalemi."
    >
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Örnek veri yükle
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={(o) => !busy && setOpen(o)}
        title={`${tenant.name} firmasına örnek veri yüklensin mi?`}
        points={[
          "Firma demo olarak işaretlenir; akışları hazır şablona çevrilebilir.",
          "Kurgu çalışanların hesabı ve gerçek telefonu yoktur, onlara mesaj gitmez.",
        ]}
        confirmLabel="Yükle"
        busy={busy}
        onConfirm={() => void load()}
      />
    </Row>
  );
}

interface DemoFlow {
  flow_id: string;
  firm: string;
  name: string;
}

/** Turns a flow published in a demo firm into a ready template. */
export function TemplateFromFlow({ onSaved }: { onSaved: () => void }) {
  const [flows, setFlows] = useState<DemoFlow[]>([]);
  const [flow, setFlow] = useState("");
  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState<string>();

  useEffect(() => {
    void supabase.rpc("hq_demo_flows").then(({ data }) => setFlows((data ?? []) as DemoFlow[]));
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!flow || !name.trim() || !summary.trim()) return setError("Akış, ad ve açıklama gerekli");
    const { error: err } = await supabase.rpc("hq_template_from_flow", {
      p_flow_id: flow,
      p_key: `t_${Date.now().toString(36)}`,
      p_name: name,
      p_summary: summary,
    });
    if (err) return setError(err.code === "22023" ? err.message : "Kaydedilemedi. Tekrar deneyin.");
    setError(undefined);
    setFlow("");
    setName("");
    setSummary("");
    toast.success("Şablon eklendi", { description: name });
    onSaved();
  }

  return (
    <Block
      title="Demo firmadaki akıştan şablon ekle"
      icon={Blocks}
      note="Akışı bir demo firmada kurup yayınlayın. Role, kişiye, özel alana ya da web adresine bağlı akış alınmaz."
      bodyClassName={blockBodyClass}
    >
      {flows.length === 0 ? (
        <p className="text-sm text-foreground-muted">Demo firmalarda yayınlanmış akış yok.</p>
      ) : (
        <form noValidate onSubmit={save} className="flex flex-col gap-4">
          {error && <Alert>{error}</Alert>}
          <Field label="Akış">
            {(p) => (
              <Select value={flow} onValueChange={setFlow}>
                <SelectTrigger {...p}>
                  <SelectValue placeholder="Bir akış seçin" />
                </SelectTrigger>
                <SelectContent>
                  {flows.map((f) => (
                    <SelectItem key={f.flow_id} value={f.flow_id}>
                      {f.name} ({f.firm})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label="Şablon adı">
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
              <Input
                {...p}
                maxLength={300}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" className="self-start">
            Şablonu ekle
          </Button>
        </form>
      )}
    </Block>
  );
}
