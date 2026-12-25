import { contentProblem } from "@motivera/shared";
import {
  Alert,
  Block,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Illustration,
  Input,
  Page,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  blockBodyClass,
  cn,
  toast,
} from "@motivera/ui";
import {
  Eye,
  FileText,
  PencilLine,
  Send,
  SlidersHorizontal,
  TriangleAlert,
  Upload,
} from "@motivera/ui/icons";
import type { JSONContent } from "@tiptap/react";
import { useEffect, useId, useRef, useState } from "react";
import { useBlocker, useNavigate, useParams } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { logoUrl } from "../lib/tenant";
import { audienceText } from "./audience";
import { DocumentEditor } from "./document-editor";
import { type DocSource, pictureDataUrl, renderPdf } from "./document-pdf";
import {
  type DocSettings,
  SettingsFields,
  settingsParams,
  settingsProblem,
} from "./document-settings";
import { DOC_MAX_BYTES } from "./documents";
import type { Doc } from "./library-page";

type Mode = "write" | "upload";
const NEW: DocSettings = {
  title: "",
  category: "",
  description: "",
  ack: false,
  until: "",
  audience: "all",
  targets: [],
};
const today = () => new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" }).format(new Date());
const size = (bytes: number) =>
  `${(bytes / 1024 / 1024).toLocaleString("tr-TR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;

function pdfProblem(f: File | null): string | null {
  if (!f) return "Bir PDF dosyası seçin";
  if (f.type !== "application/pdf") return "Yalnızca PDF yüklenebilir";
  if (f.size === 0) return "Dosya boş";
  if (f.size > DOC_MAX_BYTES) return "Dosya en fazla 10 MB olabilir";
  return null;
}

/** Uploads the PDF (and the editor's content), then registers them; a failed step removes the files again. */
async function publishFiles(
  tenantId: string,
  file: File,
  source: Blob | null,
  register: (
    path: string,
    sourcePath: string | null,
  ) => PromiseLike<{ error: { message: string } | null }>,
): Promise<string | null> {
  const problem = await contentProblem(file, "evrak.pdf");
  if (problem) return problem;
  const library = supabase.storage.from("library");
  const base = `${tenantId}/${crypto.randomUUID()}`;
  const path = `${base}.pdf`;
  const sourcePath = source ? `${base}.json` : null;
  const up = await library.upload(path, file, { contentType: "application/pdf" });
  if (up.error) return "Dosya yüklenemedi, tekrar deneyin";
  let message: string | null = null;
  if (source && sourcePath) {
    const saved = await library.upload(sourcePath, source, { contentType: "application/json" });
    if (saved.error) message = "Metin kaydedilemedi, tekrar deneyin";
  }
  if (!message) message = (await register(path, sourcePath)).error?.message ?? null;
  if (message) await library.remove(sourcePath ? [path, sourcePath] : [path]);
  return message;
}

type Loaded = { doc: Doc | null; source: DocSource | null; sourceLost: boolean };

/** /:slug/evrak/yeni and /:slug/evrak/:documentId/surum: write a document or upload its PDF, then publish. */
export function DocumentPublishPage() {
  const panel = usePanel();
  const { documentId } = useParams();
  const [loaded, setLoaded] = useState<Loaded | "missing" | undefined>(
    documentId ? undefined : { doc: null, source: null, sourceLost: false },
  );
  const manage = panel.permissions.has("documents.manage");
  useEffect(() => {
    if (!documentId || !manage) return;
    let live = true;
    void (async () => {
      const { data } = await supabase.rpc("list_documents", { p_tenant_id: panel.tenantId });
      const doc = ((data as Doc[] | null) ?? []).find((d) => d.id === documentId);
      let source: DocSource | null = null;
      if (doc?.source_path) {
        const file = await supabase.storage.from("library").download(doc.source_path);
        try {
          const parsed = JSON.parse((await file.data?.text()) ?? "") as DocSource;
          if (parsed.v === 1) source = parsed;
        } catch {
          // Said on the page: the old text could not be opened.
        }
      }
      if (live)
        setLoaded(
          doc?.status === "active"
            ? { doc, source, sourceLost: Boolean(doc.source_path) && !source }
            : "missing",
        );
    })();
    return () => {
      live = false;
    };
  }, [documentId, manage, panel.tenantId]);

  if (!manage || loaded === "missing")
    return (
      <Page title="Evrak">
        <EmptyState
          title={manage ? "Evrak bulunamadı" : "Bu sayfayı açma yetkiniz yok"}
          description={manage ? "Arşive alınmış ya da silinmiş olabilir." : undefined}
        />
      </Page>
    );
  if (!loaded)
    return (
      <Page title="Yeni sürüm">
        <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      </Page>
    );
  return <Publish key={documentId ?? "new"} {...loaded} />;
}

/** The firm's logo as a picture the PDF can hold. */
function useLogo(tenantId: string) {
  const [logo, setLogo] = useState<string>();
  useEffect(() => {
    let live = true;
    void (async () => {
      const { data } = await supabase
        .from("tenant_profiles")
        .select("logo_path")
        .eq("tenant_id", tenantId)
        .maybeSingle();
      const url = await logoUrl(data?.logo_path);
      if (!url) return;
      const picture = await pictureDataUrl(await (await fetch(url)).blob(), 512);
      if (live) setLogo(picture);
    })().catch(() => {
      // Without the logo the letterhead shows the firm's name.
    });
    return () => {
      live = false;
    };
  }, [tenantId]);
  return logo;
}

function Publish({ doc, source, sourceLost }: Loaded) {
  const panel = usePanel();
  const navigate = useNavigate();
  const logo = useLogo(panel.tenantId);
  const [mode, setMode] = useState<Mode>(doc && !source ? "upload" : "write");
  const [settings, setSettings] = useState<DocSettings>(doc ? { ...NEW, title: doc.title } : NEW);
  const [letterhead, setLetterhead] = useState(source?.letterhead ?? true);
  const [text, setText] = useState<{ doc: JSONContent; empty: boolean }>({
    doc: source?.doc ?? { type: "doc", content: [] },
    empty: !source,
  });
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<"preview" | "publish" | null>(null);
  const published = useRef(false);

  const blocker = useBlocker(() => touched && !published.current);
  useEffect(() => {
    if (!touched) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (!published.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [touched]);

  const title = settings.title.trim();
  const problem = () =>
    settingsProblem(settings) ??
    (mode === "upload" ? pdfProblem(file) : text.empty ? "Evrak metnini yazın" : null);

  async function asFile(): Promise<File> {
    if (mode === "upload") return file!;
    const blob = await renderPdf(text.doc, {
      title,
      firm: panel.tenantName,
      logo,
      letterhead,
      date: today(),
    });
    const name = title.replace(/[\\/:*?"<>|]+/g, " ").slice(0, 190);
    return new File([blob], `${name}.pdf`, { type: "application/pdf" });
  }

  async function show() {
    const p = mode === "upload" ? pdfProblem(file) : title ? null : "Evraka bir başlık yazın";
    if (p) return toast.error(p);
    setBusy("preview");
    try {
      setPreview(URL.createObjectURL(await asFile()));
    } catch {
      toast.error("PDF hazırlanamadı, tekrar deneyin");
    }
    setBusy(null);
  }

  async function publish() {
    setAsking(false);
    setBusy("publish");
    let message: string | null;
    try {
      const pdf = await asFile();
      const source: DocSource = { v: 1, letterhead, doc: text.doc };
      const body =
        mode === "write" ? new Blob([JSON.stringify(source)], { type: "application/json" }) : null;
      // Pictures take a third more room in the kept text than in the PDF.
      const bytes = Math.max(pdf.size, body?.size ?? 0);
      message =
        bytes > DOC_MAX_BYTES
          ? `Evrak ${size(bytes)} oldu, en fazla 10 MB olabilir. Birkaç resmi küçültün ya da çıkarın.`
          : await publishFiles(panel.tenantId, pdf, body, (path, sourcePath) => {
              const files = {
                p_file_path: path,
                p_file_name: pdf.name.slice(-200),
                p_size: pdf.size,
                p_source_path: sourcePath,
              };
              return doc
                ? supabase.rpc("add_document_version", {
                    p_document_id: doc.id,
                    p_note: note,
                    ...files,
                  })
                : supabase.rpc("add_document", {
                    p_tenant_id: panel.tenantId,
                    ...settingsParams(settings),
                    ...files,
                  });
            });
    } catch {
      message = "Evrak yayınlanamadı, tekrar deneyin";
    }
    setBusy(null);
    if (message) return toast.error(message);
    published.current = true;
    toast.success(
      doc
        ? doc.requires_ack
          ? "Yeni sürüm yayında, yeniden onay istendi"
          : "Yeni sürüm yayında"
        : settings.ack
          ? "Evrak yayında, ilgili kişilere bildirim gitti"
          : "Evrak yayında",
    );
    void navigate(`/${panel.slug}/evrak`);
  }

  const ack = doc ? doc.requires_ack : settings.ack;
  const change = (next: DocSettings) => {
    setSettings(next);
    setTouched(true);
  };
  return (
    <Page
      title={doc ? "Yeni sürüm" : "Yeni evrak"}
      description={
        doc
          ? `${doc.title}, şu an sürüm ${doc.version}. Yayınlayınca herkes yeni sürümü görür.`
          : "Metni burada yazın ya da hazır PDF'inizi yükleyin. Ekibiniz evrakı PDF olarak okur."
      }
      actions={
        <>
          <Button variant="secondary" onClick={() => void show()} disabled={busy !== null}>
            <Eye />
            {busy === "preview" ? "Hazırlanıyor…" : "Önizle"}
          </Button>
          <Button
            disabled={busy !== null}
            onClick={() => {
              const p = problem();
              if (p) return toast.error(p);
              setAsking(true);
            }}
          >
            <Send />
            {busy === "publish" ? "Yayınlanıyor…" : "Yayınla"}
          </Button>
        </>
      }
    >
      {sourceLost && (
        <Alert title="Önceki metin açılamadı">
          Yayındaki PDF yerinde duruyor. Sayfayı yenileyin; olmazsa metni yeniden yazın ya da PDF
          yükleyin.
        </Alert>
      )}
      <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
        <TabsList aria-label="Evrak nasıl hazırlansın" className="w-full sm:w-fit">
          <TabsTrigger value="write" icon={<PencilLine />} className="flex-1 justify-center">
            Editörde yaz
          </TabsTrigger>
          <TabsTrigger value="upload" icon={<Upload />} className="flex-1 justify-center">
            PDF yükle
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        {/* Hidden, not removed: going to the other tab and back keeps the text. */}
        <div className={cn("min-w-0", mode !== "write" && "hidden")}>
          <DocumentEditor
            initial={source?.doc ?? null}
            onChange={(d, empty) => {
              setText({ doc: d, empty });
              setTouched(true);
            }}
            head={
              <>
                {letterhead && (
                  <div className="mb-6 flex items-end justify-between gap-4 border-b border-border pb-3.5">
                    {logo ? (
                      <img src={logo} alt="" className="max-h-11 max-w-[12rem] object-contain" />
                    ) : (
                      <span className="font-semibold">{panel.tenantName}</span>
                    )}
                    <span className="text-right text-xs text-foreground-muted">
                      {logo && <span className="block">{panel.tenantName}</span>}
                      {today()}
                    </span>
                  </div>
                )}
                {doc ? (
                  <p className="mb-3 text-[1.75rem] leading-tight font-semibold tracking-[-0.015em]">
                    {doc.title}
                  </p>
                ) : (
                  <textarea
                    value={settings.title}
                    maxLength={200}
                    rows={1}
                    aria-label="Evrak başlığı"
                    placeholder="Evrak başlığı"
                    onChange={(e) =>
                      change({ ...settings, title: e.target.value.replace(/\n/g, " ") })
                    }
                    className="mb-3 field-sizing-content w-full resize-none overflow-hidden bg-transparent text-[1.75rem] leading-tight font-semibold tracking-[-0.015em] outline-none placeholder:text-foreground-muted/60"
                  />
                )}
              </>
            }
          />
        </div>
        {mode === "upload" && (
          <PdfDrop
            file={file}
            onFile={(f) => {
              const p = pdfProblem(f);
              if (p) return toast.error(p);
              setFile(f);
              setTouched(true);
              if (!title) change({ ...settings, title: f.name.replace(/\.pdf$/i, "") });
            }}
          />
        )}
        <Block
          title={doc ? "Bu sürüm" : "Yayın ayarları"}
          note={doc ? "Kimlerin gördüğü değişmez." : "Yayınladıktan sonra değiştirebilirsiniz."}
          icon={SlidersHorizontal}
          className="xl:sticky xl:top-6"
          bodyClassName={blockBodyClass}
        >
          {doc ? (
            <Field
              label="Ne değişti? (isteğe bağlı)"
              hint="Sürüm geçmişinde yöneticiler görür, örneğin “Madde 4 güncellendi”."
            >
              {(p) => (
                <Input
                  {...p}
                  value={note}
                  maxLength={300}
                  onChange={(e) => {
                    setNote(e.target.value);
                    setTouched(true);
                  }}
                />
              )}
            </Field>
          ) : (
            <SettingsFields value={settings} onChange={change} withTitle={mode === "upload"} />
          )}
          {mode === "write" && (
            <label className="flex items-center gap-3 text-sm">
              <Switch checked={letterhead} onCheckedChange={setLetterhead} />
              Üstte firma adı, logo ve tarih olsun
            </label>
          )}
        </Block>
      </div>

      <Dialog
        open={preview !== null}
        onOpenChange={(o) => {
          if (o || !preview) return;
          URL.revokeObjectURL(preview);
          setPreview(null);
        }}
      >
        <DialogContent
          icon={Eye}
          title="Önizleme"
          description="Ekibinizin göreceği PDF."
          className="sm:max-w-4xl"
        >
          {preview && (
            <iframe
              title="Evrak önizlemesi"
              src={preview}
              className="h-[70dvh] w-full rounded-card border border-border"
            />
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        icon={<Send />}
        open={asking}
        onOpenChange={setAsking}
        title={doc ? "Yeni sürüm yayınlansın mı?" : "Evrak yayınlansın mı?"}
        description={title}
        points={[
          `Görecekler: ${audienceText(
            doc?.audience ?? settings.audience,
            (doc?.target_ids ?? settings.targets).length,
          )}.`,
          ack
            ? doc
              ? "Önceki onaylar bu sürüm için geçmez, herkesten yeniden onay istenir."
              : "Görenlere bildirim gider ve okuma onayı istenir."
            : "Okuma onayı istenmez, bildirim gitmez.",
          doc
            ? "Önceki sürüm geçmişte kalır."
            : "Metni sonra değiştirirseniz yeni sürüm olarak yayınlanır.",
        ]}
        confirmLabel="Yayınla"
        tone="primary"
        onConfirm={publish}
      />
      <ConfirmDialog
        icon={<TriangleAlert />}
        open={blocker.state === "blocked"}
        onOpenChange={(o) => !o && blocker.reset?.()}
        title="Yayınlamadan çıkılsın mı?"
        description="Yazdıklarınız kaydedilmedi."
        points={["Çıkarsanız metin ve ayarlar silinir."]}
        confirmLabel="Kaydetmeden çık"
        tone="danger"
        onConfirm={() => blocker.proceed?.()}
      />
    </Page>
  );
}

function PdfDrop({ file, onFile }: { file: File | null; onFile: (f: File) => void }) {
  const [over, setOver] = useState(false);
  const id = useId();
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
      className={cn(
        "flex min-h-96 flex-col items-center justify-center gap-1 rounded-shell border border-dashed px-5 py-10 text-center transition-colors",
        "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-ring",
        over ? "border-primary bg-accent-soft/60" : "border-border-strong/50 bg-card",
      )}
    >
      <Illustration name="import" className="mb-3 w-56" />
      <p className="max-w-full font-heading text-lg font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">
        {over ? "Bırakın, ekleyelim" : (file?.name ?? "PDF'inizi buraya sürükleyin")}
      </p>
      <p className="text-sm text-foreground-muted">
        {file ? `${size(file.size)}, yayınlanmaya hazır` : "En fazla 10 MB"}
      </p>
      <input
        id={id}
        type="file"
        accept="application/pdf"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
      <Button asChild variant={file ? "secondary" : "primary"} className="mt-4">
        <label htmlFor={id} className="cursor-pointer">
          {file ? <FileText /> : <Upload />}
          {file ? "Başka dosya seç" : "Dosya seç"}
        </label>
      </Button>
    </div>
  );
}
