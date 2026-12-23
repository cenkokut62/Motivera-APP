import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  toast,
} from "@motivera/ui";
import { ExternalLink, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { DOC_KINDS, daysLeft, docPath, fileProblem } from "./documents";
import { own } from "./payroll-section";

interface Doc {
  id: string;
  kind: string;
  title: string | null;
  file_path: string;
  mime_type: string;
  valid_until: string | null;
  created_at: string;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const fmt = (iso: string) => dateFmt.format(new Date(`${iso.slice(0, 10)}T00:00:00`));

/** Files on the personnel card (doc §6): PDF and images, private, opened with short-lived links. */
export function DocumentsSection({
  panel,
  employeeId,
  name,
}: {
  panel: PanelState;
  employeeId: string;
  name: string;
}) {
  const canEdit = panel.permissions.has("employees.documents.edit");
  const [docs, setDocs] = useState<Doc[]>();
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Doc>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from("employee_documents")
      .select("id, kind, title, file_path, mime_type, valid_until, created_at")
      .eq("employee_id", employeeId)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) return toast.error("Belgeler yüklenemedi");
        setDocs(data as Doc[]);
      });
    return () => {
      cancelled = true;
    };
  }, [employeeId, tick, panel.revision]);

  async function open(d: Doc) {
    const { data, error } = await supabase.storage
      .from("documents")
      .createSignedUrl(d.file_path, 120);
    if (error || !data) return toast.error("Belge açılamadı");
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function remove() {
    if (!removing) return;
    // The file first: a row without a file is harmless, a file without a row cannot be found again.
    const { error: fe } = await supabase.storage.from("documents").remove([removing.file_path]);
    if (fe) return toast.error("Silinemedi. Tekrar deneyin.");
    const { error } = await supabase.from("employee_documents").delete().eq("id", removing.id);
    if (error) return toast.error("Silinemedi. Tekrar deneyin.");
    toast.success("Belge silindi", { description: name });
    setRemoving(undefined);
    setTick((t) => t + 1);
  }

  return (
    <section className="flex flex-col gap-3 rounded-card border border-border bg-background p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h3 className="font-heading text-sm font-semibold">Belgeler</h3>
          <p className="text-[0.8125rem] text-foreground-muted">
            PDF ve görseller, dosya başına en fazla 10 MB. Dosyalar özeldir, bağlantı kısa süre
            geçerlidir.
          </p>
        </div>
        {canEdit && (
          <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
            <Plus />
            Belge yükle
          </Button>
        )}
      </div>
      {!docs ? (
        <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      ) : docs.length === 0 ? (
        <p className="text-sm text-foreground-muted">Henüz belge yok.</p>
      ) : (
        <ul className="flex max-h-[min(26rem,50dvh)] flex-col divide-y divide-border overflow-y-auto">
          {docs.map((d) => {
            const left = daysLeft(d.valid_until);
            return (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="flex min-w-0 flex-col text-sm">
                  <span className="truncate font-medium">{d.title || d.kind}</span>
                  <span className="text-[0.8125rem] text-foreground-muted">
                    {d.title ? `${d.kind} · ` : ""}Yüklendi {fmt(d.created_at)}
                  </span>
                </span>
                <span className="flex items-center gap-1.5">
                  {left !== null && left < 0 && <Badge tone="danger">Süresi doldu</Badge>}
                  {left !== null && left >= 0 && left <= 30 && (
                    <Badge tone="warning">{left} gün kaldı</Badge>
                  )}
                  {left !== null && left > 30 && d.valid_until && (
                    <span className="text-[0.8125rem] text-foreground-muted">
                      Geçerlilik {fmt(d.valid_until)}
                    </span>
                  )}
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Belgeyi aç"
                    onClick={() => void open(d)}
                  >
                    <ExternalLink />
                  </Button>
                  {canEdit && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Belgeyi sil"
                      onClick={() => setRemoving(d)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {adding && (
        <AddDialog
          panel={panel}
          employeeId={employeeId}
          kinds={[...new Set([...DOC_KINDS, ...(docs ?? []).map((d) => d.kind)])]}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            setTick((t) => t + 1);
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(undefined)}
        title="Bu belge silinsin mi?"
        description={
          removing ? `${removing.title || removing.kind} dosyası kalıcı olarak silinir.` : ""
        }
        confirmLabel="Sil"
        tone="danger"
        onConfirm={() => void remove()}
      />
    </section>
  );
}

function AddDialog({
  panel,
  employeeId,
  kinds,
  onClose,
  onDone,
}: {
  panel: PanelState;
  employeeId: string;
  kinds: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [kind, setKind] = useState("");
  const [title, setTitle] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [file, setFile] = useState<File>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!kind.trim()) return setError("Belge türünü yazın");
    if (!file) return setError("Bir dosya seçin");
    const problem = fileProblem(file);
    if (problem) return setError(problem);
    setBusy(true);
    const path = docPath(panel.tenantId, employeeId, file.type);
    const up = await supabase.storage
      .from("documents")
      .upload(path, file, { contentType: file.type });
    if (up.error) {
      setBusy(false);
      return setError("Dosya yüklenemedi. Tekrar deneyin.");
    }
    const { error: e } = await supabase.from("employee_documents").insert({
      tenant_id: panel.tenantId,
      employee_id: employeeId,
      kind: kind.trim(),
      title: title.trim() || null,
      file_path: path,
      mime_type: file.type,
      size_bytes: file.size,
      valid_until: validUntil || null,
    });
    if (e) {
      await supabase.storage.from("documents").remove([path]);
      setBusy(false);
      return setError("Belge kaydedilemedi. Tekrar deneyin.");
    }
    toast.success("Belge yüklendi");
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Belge yükle"
        description="PDF, JPEG, PNG veya WebP; en fazla 10 MB."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Vazgeç
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {busy ? "Yükleniyor…" : "Yükle"}
            </Button>
          </>
        }
      >
        <form onSubmit={own(save)} className="flex flex-col gap-4">
          <Field label="Belge türü" error={error}>
            {(p) => (
              <>
                <Input
                  {...p}
                  list="doc-kinds"
                  maxLength={60}
                  value={kind}
                  onChange={(e) => setKind(e.target.value)}
                />
                <datalist id="doc-kinds">
                  {kinds.map((k) => (
                    <option key={k} value={k} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="Başlık" hint="İsteğe bağlı">
            {(p) => (
              <Input
                {...p}
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
          </Field>
          <Field label="Geçerlilik bitişi" hint="İsteğe bağlı; yaklaşınca uyarı gösterilir">
            {(p) => (
              <Input
                {...p}
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
              />
            )}
          </Field>
          <Field label="Dosya">
            {(p) => (
              <Input
                {...p}
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setFile(e.target.files?.[0])}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
