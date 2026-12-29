import { t } from "@motivera/ui/i18n";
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
import { useBlocker, useNavigate, useParams, Link } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { audienceText } from "./audience";
import { DocumentEditor } from "./document-editor";
import { type DocSource, pictureDataUrl, renderPdf } from "./document-pdf";
import { ImportantSwitch, importantLabel, moduleLabel, setImportant } from "./important";
import { loadFrame } from "./pdf-firm";
import { logoUrl } from "../lib/tenant";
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
// The date is printed into the published document, which is kept: always Turkish.
const RECORD_LOCALE = "tr-TR";
const today = () =>
  new Intl.DateTimeFormat(RECORD_LOCALE, { dateStyle: "long" }).format(new Date());
const size = (bytes: number) =>
  `${(bytes / 1024 / 1024).toLocaleString("tr-TR", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;

function pdfProblem(f: File | null): string | null {
  if (!f) return t("Bir PDF dosyası seçin");
  if (f.type !== "application/pdf") return t("Yalnızca PDF yüklenebilir");
  if (f.size === 0) return t("Dosya boş");
  if (f.size > DOC_MAX_BYTES) return t("Dosya en fazla 10 MB olabilir");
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
  if (up.error) return t("Dosya yüklenemedi, tekrar deneyin");
  let message: string | null = null;
  if (source && sourcePath) {
    const saved = await library.upload(sourcePath, source, { contentType: "application/json" });
    if (saved.error) message = t("Metin kaydedilemedi, tekrar deneyin");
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
      <Page title={t("Evrak")}>
        <EmptyState
          title={manage ? t("Evrak bulunamadı") : t("Bu sayfayı açma yetkiniz yok")}
          description={manage ? t("Arşive alınmış ya da silinmiş olabilir.") : undefined}
        />
      </Page>
    );
  if (!loaded)
    return (
      <Page title={t("Yeni sürüm")}>
        <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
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
  // Undefined until chosen or read: an unknown mark is never written back.
  const [important, setMarked] = useState<boolean>();
  const [text, setText] = useState<{ doc: JSONContent; empty: boolean }>({
    doc: source?.doc ?? { type: "doc", content: [] },
    empty: !source,
  });
  const [file, setFile] = useState<File | null>(null);
  // A new document first asks how it is made; a new version already knows.
  const [started, setStarted] = useState(!!doc);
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
    (mode === "upload" ? pdfProblem(file) : text.empty ? t("Evrak metnini yazın") : null);

  async function asFile(draft = false): Promise<File> {
    if (mode === "upload") return file!;
    const blob = await renderPdf(text.doc, {
      title,
      firm: panel.tenantName,
      frame: {
        ...(await loadFrame(panel.tenantId, panel.tenantName)),
        label: important
          ? await moduleLabel(panel.tenantId, "documents")
          : important === undefined && doc
            ? await importantLabel(panel.tenantId, "documents", [doc.id])
            : undefined,
      },
      signers: ["Çalışan", "Firma yetkilisi"] /* i18n-stored */,
      letterhead,
      draft,
      date: today(),
    });
    const name = title.replace(/[\\/:*?"<>|]+/g, " ").slice(0, 190);
    return new File([blob], `${name}.pdf`, { type: "application/pdf" });
  }

  async function show() {
    const p = mode === "upload" ? pdfProblem(file) : title ? null : t("Evraka bir başlık yazın");
    if (p) return toast.error(p);
    setBusy("preview");
    try {
      setPreview(URL.createObjectURL(await asFile(true)));
    } catch {
      toast.error(t("PDF hazırlanamadı, tekrar deneyin"));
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
          ? t("Evrak {x} oldu, en fazla 10 MB olabilir. Birkaç resmi küçültün ya da çıkarın.", {
              x: size(bytes),
            })
          : await publishFiles(panel.tenantId, pdf, body, (path, sourcePath) => {
              const files = {
                p_file_path: path,
                p_file_name: pdf.name.slice(-200),
                p_size: pdf.size,
                p_source_path: sourcePath,
              };
              const saved = doc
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
              // The mark follows the record; a new record's id comes back from the call.
              return saved.then(async (result) => {
                const id = doc?.id ?? (result.data as string | null);
                if (!result.error && id && important !== undefined && (important || doc))
                  await setImportant("documents", id, important);
                return result;
              });
            });
    } catch {
      message = t("Evrak yayınlanamadı, tekrar deneyin");
    }
    setBusy(null);
    if (message) return toast.error(message);
    published.current = true;
    toast.success(
      doc
        ? doc.requires_ack
          ? t("Yeni sürüm yayında, yeniden onay istendi")
          : t("Yeni sürüm yayında")
        : settings.ack
          ? t("Evrak yayında, ilgili kişilere bildirim gitti")
          : t("Evrak yayında"),
    );
    void navigate(`/${panel.slug}/evrak`);
  }

  const ack = doc ? doc.requires_ack : settings.ack;
  const change = (next: DocSettings) => {
    setSettings(next);
    setTouched(true);
  };
  function pick(f: File) {
    const p = pdfProblem(f);
    if (p) return toast.error(p);
    setFile(f);
    setTouched(true);
    setMode("upload");
    setStarted(true);
    if (!title) change({ ...settings, title: f.name.replace(/\.pdf$/i, "") });
  }
  if (!started)
    return (
      <Page
        title={t("Yeni evrak")}
        description={t("Hazır PDF yükleyin ya da panelde yazın.")}
        actions={
          <Button asChild variant="ghost">
            <Link to={`/${panel.slug}/evrak`}>{t("Evraklara dön")}</Link>
          </Button>
        }
      >
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <PdfDrop file={file} onFile={pick} />
          <button
            type="button"
            onClick={() => setStarted(true)}
            className="flex flex-col justify-center gap-3 border-t border-border py-8 text-left lg:border-t-0 lg:border-l lg:pl-8"
          >
            <PencilLine aria-hidden className="size-7 text-primary" />
            <span className="font-heading text-lg font-semibold">{t("Panelde yazın")}</span>
            <span className="text-sm text-foreground-muted">
              {t("Başlık, liste, tablo ve resim; firma antetiyle PDF olur.")}
            </span>
          </button>
        </div>
      </Page>
    );
  return (
    <Page
      title={doc ? t("Yeni sürüm") : t("Yeni evrak")}
      description={
        doc
          ? t("{title}, şu an sürüm {version}. Yayınlayınca herkes yeni sürümü görür.", {
              title: doc.title,
              version: doc.version,
            })
          : t("Metni burada yazın ya da hazır PDF'inizi yükleyin. Ekibiniz evrakı PDF olarak okur.")
      }
      actions={
        <>
          <Button variant="secondary" onClick={() => void show()} disabled={busy !== null}>
            <Eye />
            {busy === "preview" ? t("Hazırlanıyor…") : t("Önizle")}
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
            {busy === "publish" ? t("Yayınlanıyor…") : t("Yayınla")}
          </Button>
        </>
      }
    >
      {sourceLost && (
        <Alert title={t("Önceki metin açılamadı")}>
          {t(
            "Yayındaki PDF yerinde duruyor. Sayfayı yenileyin; olmazsa metni yeniden yazın ya da PDF yükleyin.",
          )}
        </Alert>
      )}
      <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
        <TabsList aria-label={t("Evrak nasıl hazırlansın")} className="w-full sm:w-fit">
          <TabsTrigger value="write" icon={<PencilLine />} className="flex-1 justify-center">
            {t("Editörde yaz")}
          </TabsTrigger>
          <TabsTrigger value="upload" icon={<Upload />} className="flex-1 justify-center">
            {t("PDF yükle")}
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
                    aria-label={t("Evrak başlığı")}
                    placeholder={t("Evrak başlığı")}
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
        {mode === "upload" && <PdfDrop file={file} onFile={pick} />}
        <Block
          title={doc ? t("Bu sürüm") : t("Yayın ayarları")}
          note={
            doc ? t("Kimlerin gördüğü değişmez.") : t("Yayınladıktan sonra değiştirebilirsiniz.")
          }
          icon={SlidersHorizontal}
          className="xl:sticky xl:top-6"
          bodyClassName={blockBodyClass}
        >
          {doc ? (
            <Field
              label={t("Ne değişti? (isteğe bağlı)")}
              hint={t("Çalışanlar ve yöneticiler görür, örneğin “Madde 4 güncellendi”.")}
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
          <ImportantSwitch
            module="documents"
            recordId={doc?.id}
            value={important ?? false}
            stored={mode === "upload"}
            onChange={setMarked}
          />
          {mode === "write" && (
            <label className="flex items-center gap-3 text-sm">
              <Switch checked={letterhead} onCheckedChange={setLetterhead} />
              {t("Üstte firma adı, logo ve tarih olsun")}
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
          title={t("Önizleme")}
          description={t("Ekibinizin göreceği PDF.")}
          className="sm:max-w-4xl"
        >
          {preview && (
            <iframe
              title={t("Evrak önizlemesi")}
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
        title={doc ? t("Yeni sürüm yayınlansın mı?") : t("Evrak yayınlansın mı?")}
        description={title}
        points={[
          t("Görecekler: {x}.", {
            x: audienceText(
              doc?.audience ?? settings.audience,
              (doc?.target_ids ?? settings.targets).length,
            ),
          }),
          ack
            ? doc
              ? t("Önceki onaylar bu sürüm için geçmez, herkesten yeniden onay istenir.")
              : t("Görenlere bildirim gider ve okuma onayı istenir.")
            : t("Okuma onayı istenmez, bildirim gitmez."),
          doc
            ? t("Önceki sürüm geçmişte kalır.")
            : t("Metni sonra değiştirirseniz yeni sürüm olarak yayınlanır."),
        ]}
        confirmLabel={t("Yayınla")}
        tone="primary"
        onConfirm={publish}
      />
      <ConfirmDialog
        icon={<TriangleAlert />}
        open={blocker.state === "blocked"}
        onOpenChange={(o) => !o && blocker.reset?.()}
        title={t("Yayınlamadan çıkılsın mı?")}
        description={t("Yazdıklarınız kaydedilmedi.")}
        points={[t("Çıkarsanız metin ve ayarlar silinir.")]}
        confirmLabel={t("Kaydetmeden çık")}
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
        {over ? t("Bırakın, ekleyelim") : (file?.name ?? t("PDF'inizi buraya sürükleyin"))}
      </p>
      <p className="text-sm text-foreground-muted">
        {file ? t("{x}, yayınlanmaya hazır", { x: size(file.size) }) : t("En fazla 10 MB")}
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
          {file ? t("Başka dosya seç") : t("Dosya seç")}
        </label>
      </Button>
    </div>
  );
}
