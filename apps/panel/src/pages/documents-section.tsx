import { dateLocale, t } from "@motivera/ui/i18n";
import { contentProblem } from "@motivera/shared";
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  toast,
  Block,
  blockBodyClass,
  Rows,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@motivera/ui";
import { ExternalLink, FileText, Plus, Trash2 } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { DOC_KINDS, daysLeft, docPath, fileProblem, kindLabel, storedKind } from "./documents";
import { own } from "./payroll-section";

interface Doc {
  id: string;
  kind: string;
  title: string | null;
  file_path: string;
  mime_type: string;
  valid_until: string | null;
  created_at: string;
  certificate_id: string | null;
  custom_field_id: string | null;
}

/** What a file can belong to: "c:<certificate id>" or "f:<custom field id>". */
interface Target {
  key: string;
  label: string;
  /** What a document of this target is saved as: Turkish, like every stored type. */
  kind: string;
}

const dateFmt = new Intl.DateTimeFormat(dateLocale(), {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const fmt = (iso: string) => dateFmt.format(new Date(iso.length > 10 ? iso : `${iso}T00:00:00`));

/** Files on the personnel card (doc §6): PDF and images, private, opened with short-lived links. */
export function DocumentsSection({
  panel,
  employeeId,
  name,
  fields = [],
}: {
  panel: PanelState;
  employeeId: string;
  name: string;
  /** The firm's file fields that apply to this person. */
  fields?: { id: string; label: string }[];
}) {
  const canEdit = panel.permissions.has("employees.documents.edit");
  const [docs, setDocs] = useState<Doc[]>();
  const [adding, setAdding] = useState<string | null>(null);
  const [certificates, setCertificates] = useState<{ id: string; name: string }[]>([]);
  const [removing, setRemoving] = useState<Doc>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    supabase
      .from("employee_documents")
      .select(
        "id, kind, title, file_path, mime_type, valid_until, created_at, certificate_id, custom_field_id",
      )
      .eq("employee_id", employeeId)
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) return toast.error(t("Belgeler yüklenemedi"));
        setDocs(data as Doc[]);
      });
    supabase
      .from("employee_certificates")
      .select("id, name")
      .eq("employee_id", employeeId)
      .then(({ data }) => !cancelled && setCertificates(data ?? []));
    return () => {
      cancelled = true;
    };
  }, [employeeId, tick, panel.revision]);

  const targets: Target[] = [
    ...fields.map((x) => ({ key: `f:${x.id}`, label: x.label, kind: x.label })),
    ...certificates.map((x) => ({
      key: `c:${x.id}`,
      label: t("Sertifika: {name}", { name: x.name }),
      kind: `Sertifika: ${x.name}`, // i18n-stored
    })),
  ];
  const linkOf = (d: Doc) =>
    targets.find(
      (t) => t.key === (d.custom_field_id ? `f:${d.custom_field_id}` : `c:${d.certificate_id}`),
    )?.label;
  const empty = docs ? fields.filter((x) => !docs.some((d) => d.custom_field_id === x.id)) : [];

  async function open(d: Doc) {
    const { data, error } = await supabase.storage
      .from("documents")
      .createSignedUrl(d.file_path, 120);
    if (error || !data) return toast.error(t("Belge açılamadı"));
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function remove() {
    if (!removing) return;
    // The file first: a row without a file is harmless, a file without a row cannot be found again.
    const { error: fe } = await supabase.storage.from("documents").remove([removing.file_path]);
    if (fe) return toast.error(t("Silinemedi. Tekrar deneyin."));
    const { error } = await supabase.from("employee_documents").delete().eq("id", removing.id);
    if (error) return toast.error(t("Silinemedi. Tekrar deneyin."));
    toast.success(t("Belge silindi"), { description: name });
    setRemoving(undefined);
    setTick((t) => t + 1);
  }

  return (
    <Block
      title={t("Belgeler")}
      icon={FileText}
      note={t(
        "PDF ve görseller, dosya başına en fazla 10 MB. Dosyalar özeldir, bağlantı kısa süre geçerlidir.",
      )}
      action={
        canEdit && (
          <Button size="sm" variant="secondary" onClick={() => setAdding("")}>
            <Plus />
            {t("Belge yükle")}
          </Button>
        )
      }
      bodyClassName={blockBodyClass}
    >
      {!docs ? (
        <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
      ) : docs.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t("Henüz belge yok.")}</p>
      ) : (
        <div className="-mx-2.5 max-h-[min(26rem,50dvh)] overflow-y-auto">
          <Rows>
            {docs.map((d) => {
              const left = daysLeft(d.valid_until);
              return (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-2.5 py-3"
                >
                  <span className="flex min-w-0 flex-col text-sm">
                    <span className="truncate font-medium">{d.title || kindLabel(d.kind)}</span>
                    <span className="text-[0.8125rem] text-foreground-muted">
                      {linkOf(d) ? `${linkOf(d)} · ` : ""}
                      {d.title ? `${kindLabel(d.kind)} · ` : ""}
                      {t("Yüklendi {date}", { date: fmt(d.created_at) })}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    {left !== null && left < 0 && <Badge tone="danger">{t("Süresi doldu")}</Badge>}
                    {left !== null && left >= 0 && left <= 30 && (
                      <Badge tone="warning">{t("{count} gün kaldı", { count: left })}</Badge>
                    )}
                    {left !== null && left > 30 && d.valid_until && (
                      <span className="text-[0.8125rem] text-foreground-muted">
                        {t("Geçerlilik {date}", { date: fmt(d.valid_until) })}
                      </span>
                    )}
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t("Belgeyi aç")}
                      onClick={() => void open(d)}
                    >
                      <ExternalLink />
                    </Button>
                    {canEdit && (
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={t("Belgeyi sil")}
                        onClick={() => setRemoving(d)}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </Rows>
        </div>
      )}
      {empty.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1">
          {empty.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="text-foreground-muted">
                {t("{label}: yüklenmedi", { label: x.label })}
              </span>
              {canEdit && (
                <Button size="sm" variant="ghost" onClick={() => setAdding(`f:${x.id}`)}>
                  {t("Yükle")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding !== null && (
        <AddDialog
          targets={targets}
          initial={adding}
          panel={panel}
          employeeId={employeeId}
          kinds={[...new Set([...DOC_KINDS, ...(docs ?? []).map((d) => d.kind)])]}
          onClose={() => setAdding(null)}
          onDone={() => {
            setAdding(null);
            setTick((t) => t + 1);
          }}
        />
      )}
      <ConfirmDialog
        icon={<Trash2 />}
        open={Boolean(removing)}
        onOpenChange={(o) => !o && setRemoving(undefined)}
        title={t("Bu belge silinsin mi?")}
        description={
          removing
            ? t("{name} dosyası kalıcı olarak silinir.", {
                name: removing.title || kindLabel(removing.kind),
              })
            : ""
        }
        confirmLabel={t("Sil")}
        tone="danger"
        onConfirm={() => void remove()}
      />
    </Block>
  );
}

function AddDialog({
  panel,
  employeeId,
  kinds,
  targets,
  initial,
  onClose,
  onDone,
}: {
  targets: Target[];
  initial: string;
  panel: PanelState;
  employeeId: string;
  kinds: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [kind, setKind] = useState(targets.find((t) => t.key === initial)?.kind.slice(0, 60) ?? "");
  const [link, setLink] = useState(initial);
  const [title, setTitle] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [file, setFile] = useState<File>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!kind.trim()) return setError(t("Belge türünü yazın"));
    if (!file) return setError(t("Bir dosya seçin"));
    const problem = fileProblem(file) ?? (await contentProblem(file, file.name));
    if (problem) return setError(problem);
    setBusy(true);
    const path = docPath(panel.tenantId, employeeId, file.type);
    const up = await supabase.storage
      .from("documents")
      .upload(path, file, { contentType: file.type });
    if (up.error) {
      setBusy(false);
      return setError(t("Dosya yüklenemedi. Tekrar deneyin."));
    }
    const { error: e } = await supabase.from("employee_documents").insert({
      tenant_id: panel.tenantId,
      employee_id: employeeId,
      kind: storedKind(kind),
      title: title.trim() || null,
      file_path: path,
      mime_type: file.type,
      size_bytes: file.size,
      valid_until: validUntil || null,
      certificate_id: link.startsWith("c:") ? link.slice(2) : null,
      custom_field_id: link.startsWith("f:") ? link.slice(2) : null,
    });
    if (e) {
      await supabase.storage.from("documents").remove([path]);
      setBusy(false);
      return setError(t("Belge kaydedilemedi. Tekrar deneyin."));
    }
    toast.success(t("Belge yüklendi"));
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={FileText}
        title={t("Belge yükle")}
        description={t("PDF, JPEG, PNG veya WebP; en fazla 10 MB.")}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {busy ? t("Yükleniyor…") : t("Yükle")}
            </Button>
          </>
        }
      >
        <form onSubmit={own(save)} className="flex flex-col gap-4">
          {targets.length > 0 && (
            <Field label={t("Neye ait")} hint={t("İsteğe bağlı")}>
              {(p) => (
                <Select
                  value={link || "none"}
                  onValueChange={(v) => setLink(v === "none" ? "" : v)}
                >
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t("Genel belge")}</SelectItem>
                    {targets.map((t) => (
                      <SelectItem key={t.key} value={t.key}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          )}
          <Field label={t("Belge türü")} error={error}>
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
                    <option key={k} value={k} label={kindLabel(k)} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label={t("Başlık")} hint={t("İsteğe bağlı")}>
            {(p) => (
              <Input
                {...p}
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
          </Field>
          <Field
            label={t("Geçerlilik bitişi")}
            hint={t("İsteğe bağlı; yaklaşınca uyarı gösterilir")}
          >
            {(p) => (
              <Input
                {...p}
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("Dosya")}>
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
