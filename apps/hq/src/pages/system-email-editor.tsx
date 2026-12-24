import {
  EMAIL_MAX,
  EMAIL_TEMPLATES,
  type EmailContent,
  type EmailTemplateKey,
  emailExamples,
  emailProblems,
  fillEmail,
  isAuthEmail,
} from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  OverviewSkeleton,
  Page,
  Row,
  Rows,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  blockBodyClass,
  cn,
  toast,
} from "@motivera/ui";
import {
  ArrowLeft,
  Eye,
  FileClock,
  FileText,
  LayoutDashboard,
  Mail,
  PencilLine,
  Plus,
  Send,
  Smartphone,
  Undo2,
} from "@motivera/ui/icons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useBlocker, useParams } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import {
  type EmailVersion,
  sendTestEmail,
  useEmailHookReady,
  useEmailVersions,
  versionLine,
} from "../lib/system-emails";
import { CodeEditor, type CodeEditorHandle } from "./code-editor";
import { HookNotice } from "./system-emails";

const BackLink = () => (
  <Button asChild variant="ghost">
    <Link to="/eposta-sablonlari?bolum=sistem">
      <ArrowLeft />
      E-posta şablonları
    </Link>
  </Button>
);

const defaultText = (key: EmailTemplateKey): EmailContent => {
  const { subject, html, text } = EMAIL_TEMPLATES[key];
  return { subject, html, text };
};
const textOf = (v: EmailVersion | undefined, key: EmailTemplateKey): EmailContent =>
  v && !v.is_default ? { subject: v.subject!, html: v.html!, text: v.text! } : defaultText(key);
const same = (a: EmailContent, b: EmailContent) =>
  a.subject === b.subject && a.html === b.html && a.text === b.text;

/** /eposta-sablonlari/sistem/:key — the text of one system e-mail, with preview, test mail and history. */
export function SystemEmailEditorPage() {
  const { key = "" } = useParams();
  const canEdit = useHq().permissions.has("hq.email_templates.edit");
  if (!canEdit || !Object.hasOwn(EMAIL_TEMPLATES, key))
    return (
      <Page title="Sistem e-postası" actions={<BackLink />}>
        <p className="text-sm text-foreground-muted">
          {canEdit ? "Böyle bir e-posta yok." : "E-posta şablonlarını düzenleme yetkiniz yok."}
        </p>
      </Page>
    );
  return <Loader key={key} emailKey={key as EmailTemplateKey} />;
}

function Loader({ emailKey }: { emailKey: EmailTemplateKey }) {
  const { versions, failed, load } = useEmailVersions(emailKey);
  if (versions) return <Editor emailKey={emailKey} versions={versions} reload={load} />;
  return (
    <Page title={EMAIL_TEMPLATES[emailKey].name} actions={<BackLink />}>
      {failed ? (
        <Alert title="Metin yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      ) : (
        <OverviewSkeleton />
      )}
    </Page>
  );
}

function Editor({
  emailKey,
  versions,
  reload,
}: {
  emailKey: EmailTemplateKey;
  versions: EmailVersion[];
  reload: () => Promise<EmailVersion[] | null>;
}) {
  const template = EMAIL_TEMPLATES[emailKey];
  const fields = Object.fromEntries(
    Object.entries(template.placeholders).map(([name, p]) => [name, p.label as string]),
  );
  const last = versions[0];
  const live = textOf(last, emailKey);
  const changed = Boolean(last && !last.is_default);

  const [draft, setDraft] = useState(live);
  // The editors keep their own text; a new number starts them again with another version.
  const [round, setRound] = useState(0);
  const [part, setPart] = useState<"html" | "text">("html");
  const [target, setTarget] = useState<"subject" | "body">("body");
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [asking, setAsking] = useState<"save" | "reset" | "history" | null>(null);
  const subject = useRef<HTMLInputElement>(null);
  const editor = useRef<CodeEditorHandle>(null);
  const list = useRef<HTMLDivElement>(null);
  const hookReady = useEmailHookReady(isAuthEmail(emailKey));

  const patch = (next: Partial<EmailContent>) => setDraft((d) => ({ ...d, ...next }));
  const open = (text: EmailContent) => {
    setDraft(text);
    setRound((n) => n + 1);
  };
  const dirty = !same(draft, live);
  const problems = emailProblems(emailKey, draft);
  const textBehind = draft.html !== live.html && draft.text === live.text;

  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function insert(name: string) {
    const field = `{{${name}}}`;
    const el = subject.current;
    if (target === "body" || !el) return editor.current?.insert(field);
    const at = el.selectionStart ?? draft.subject.length;
    patch({
      subject: draft.subject.slice(0, at) + field + draft.subject.slice(el.selectionEnd ?? at),
    });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(at + field.length, at + field.length);
    });
  }

  /** Goes on when the text is usable; otherwise takes the person to what is wrong. */
  function checked(next: () => void) {
    if (!problems.length) return next();
    list.current?.focus();
    list.current?.scrollIntoView({ block: "center" });
  }

  async function save(content: EmailContent | null) {
    setBusy("save");
    const { error } = await supabase.rpc("hq_save_email_template", {
      p_key: emailKey,
      p_base: last?.id ?? null,
      p_subject: content?.subject ?? null,
      p_html: content?.html ?? null,
      p_text: content?.text ?? null,
    });
    if (error) {
      setBusy(null);
      setAsking(null);
      return void toast.error(
        error.code === "40001"
          ? "Bu e-postayı siz açıkken başka biri değiştirdi"
          : "Metin kaydedilemedi, yeniden deneyin.",
        error.code === "40001"
          ? { description: "Metninizi kopyalayıp sayfayı yenileyin, sonra yeniden uygulayın." }
          : undefined,
      );
    }
    const fresh = await reload();
    setBusy(null);
    setAsking(null);
    open(fresh ? textOf(fresh[0], emailKey) : (content ?? defaultText(emailKey)));
    toast.success(content ? "Metin kaydedildi" : "Varsayılan metne dönüldü");
  }

  async function test() {
    setBusy("test");
    const { status, data } = await sendTestEmail({ key: emailKey, ...draft });
    setBusy(null);
    if (status === 200)
      return void toast.success("Deneme e-postası gönderildi", {
        description: `${data.to} adresine, örnek bilgilerle.`,
      });
    toast.error(
      status === 429
        ? "Bir saatte en fazla 20 deneme gönderilir. Biraz sonra yeniden deneyin."
        : "Deneme e-postası gönderilemedi, yeniden deneyin.",
    );
  }

  return (
    <Page
      title={template.name}
      badge={
        <Badge tone={changed ? "accent" : "neutral"}>
          {changed ? "Değiştirildi" : "Varsayılan metin"}
        </Badge>
      }
      description={template.description}
      actions={
        <>
          <BackLink />
          <Button variant="secondary" onClick={() => setAsking("history")}>
            <FileClock />
            Geçmiş
          </Button>
          <Button
            variant="secondary"
            disabled={busy !== null}
            onClick={() => checked(() => void test())}
          >
            <Send />
            {busy === "test" ? "Gönderiliyor…" : "Bana deneme gönder"}
          </Button>
          <Button
            disabled={busy !== null || !dirty}
            onClick={() => checked(() => setAsking("save"))}
          >
            Kaydet
          </Button>
        </>
      }
    >
      {hookReady === false && <HookNotice />}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Block
          title="Metin"
          note={last && `Son değişiklik: ${versionLine(last)}`}
          icon={PencilLine}
          bodyClassName={blockBodyClass}
        >
          <Field label="Konu">
            {(p) => (
              <Input
                {...p}
                ref={subject}
                maxLength={EMAIL_MAX.subject}
                value={draft.subject}
                onFocus={() => setTarget("subject")}
                onChange={(e) => patch({ subject: e.target.value })}
              />
            )}
          </Field>
          <Tabs value={part} onValueChange={(v) => setPart(v as "html" | "text")}>
            <TabsList aria-label="E-postanın bölümleri">
              <TabsTrigger value="html" icon={<Mail />}>
                Tasarımlı (HTML)
              </TabsTrigger>
              <TabsTrigger value="text" icon={<FileText />}>
                Düz metin
              </TabsTrigger>
            </TabsList>
            <TabsContent value={part}>
              <CodeEditor
                key={`${part}-${round}`}
                ref={editor}
                isHtml={part === "html"}
                label={part === "html" ? "E-postanın HTML metni" : "E-postanın düz metni"}
                describedBy="email-problems"
                fields={fields}
                value={draft[part]}
                onChange={(value) => patch({ [part]: value })}
                onFocus={() => setTarget("body")}
              />
            </TabsContent>
          </Tabs>
          <div
            id="email-problems"
            ref={list}
            tabIndex={-1}
            className="flex flex-col gap-2 rounded-control empty:hidden focus-visible:outline-none"
          >
            {problems.length > 0 && (
              <Alert title="Göndermeden önce düzeltin">
                <ul className="list-disc pl-4">
                  {problems.map((p) => (
                    <li key={p} className="[overflow-wrap:anywhere]">
                      {p}
                    </li>
                  ))}
                </ul>
              </Alert>
            )}
            {textBehind && (
              <Alert tone="info">
                Tasarımlı metni değiştirdiniz, düz metin aynı kaldı. Bazı e-posta programları
                yalnızca düz metni gösterir; orada da güncelleyin.
              </Alert>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-[0.8125rem] text-foreground-muted">
              Gönderilirken kişiye göre dolan alanlar. Düğmeyle imlecin yerine eklenir, metinde{" "}
              <code className="font-mono">{"{{"}</code> yazınca da listelenir.
            </p>
            <div role="group" aria-label="Metne alan ekle" className="flex flex-wrap gap-2">
              {Object.entries(fields).map(([name, label]) => (
                <Button key={name} size="sm" variant="secondary" onClick={() => insert(name)}>
                  <Plus />
                  {label}
                </Button>
              ))}
            </div>
          </div>
          {changed && (
            <Button
              variant="ghost"
              className="self-start"
              disabled={busy !== null}
              onClick={() => setAsking("reset")}
            >
              <Undo2 />
              Varsayılan metne dön
            </Button>
          )}
        </Block>
        <Preview content={fillEmail(draft, emailExamples(emailKey))} />
      </div>

      {asking === "history" && (
        <History
          versions={versions}
          onClose={() => setAsking(null)}
          onOpen={(text) => {
            open(text);
            setAsking(null);
            toast.success("Metin düzenleyiciye alındı", {
              description: "Kaydedene kadar gönderilen e-postalar değişmez.",
            });
          }}
          emailKey={emailKey}
        />
      )}
      <ConfirmDialog
        open={asking === "save"}
        onOpenChange={(o) => !o && !busy && setAsking(null)}
        illustration="publish"
        tone="primary"
        title="Yeni metin kullanılsın mı?"
        description={template.name}
        points={[
          hookReady === false
            ? "Metin kaydedilir, giriş e-postalarının bağlantısı açılınca kullanılmaya başlar."
            : "Bundan sonra giden her e-posta bu metinle gider.",
          "Önceki metin geçmişte kalır, istediğinizde geri alırsınız.",
        ]}
        confirmLabel="Metni kaydet"
        busy={busy === "save"}
        onConfirm={() => void save(draft)}
      />
      <ConfirmDialog
        open={asking === "reset"}
        onOpenChange={(o) => !o && !busy && setAsking(null)}
        icon={<Undo2 />}
        title="Varsayılan metne dönülsün mü?"
        description={template.name}
        points={[
          "Bundan sonra giden e-postalar Motivera'nın hazır metniyle gider.",
          "Şu anki metniniz geçmişte kalır.",
          ...(dirty ? ["Kaydetmediğiniz değişiklikler silinir."] : []),
        ]}
        confirmLabel="Varsayılana dön"
        busy={busy === "save"}
        onConfirm={() => void save(null)}
      />
      <ConfirmDialog
        open={blocker.state === "blocked"}
        onOpenChange={(o) => !o && blocker.reset?.()}
        title="Kaydetmeden çıkılsın mı?"
        description="Yazdıklarınız kaydedilmedi."
        points={["Çıkarsanız bu değişiklikler silinir."]}
        confirmLabel="Kaydetmeden çık"
        onConfirm={() => blocker.proceed?.()}
      />
    </Page>
  );
}

type Device = "desktop" | "phone" | "text";

/** The mail with sample values. No script runs in the frame and its links lead nowhere. */
function Preview({ content }: { content: EmailContent }) {
  const [device, setDevice] = useState<Device>("desktop");
  const [html, setHtml] = useState(content.html);
  // A frame loads from the start at every change, so wait for a pause in typing.
  useEffect(() => {
    const t = setTimeout(() => setHtml(content.html), 300);
    return () => clearTimeout(t);
  }, [content.html]);
  const base = '<base target="_blank">';
  const doc = /<html[^>]*>/i.test(html)
    ? html.replace(/<html[^>]*>/i, (tag) => tag + base)
    : base + html;
  return (
    <Block
      title="Önizleme"
      note="Örnek bilgilerle gösterilir."
      icon={Eye}
      className="xl:sticky xl:top-6"
      bodyClassName={blockBodyClass}
    >
      <Tabs value={device} onValueChange={(v) => setDevice(v as Device)}>
        <TabsList aria-label="Önizleme türü">
          <TabsTrigger value="desktop" icon={<LayoutDashboard />}>
            Bilgisayar
          </TabsTrigger>
          <TabsTrigger value="phone" icon={<Smartphone />}>
            Telefon
          </TabsTrigger>
          <TabsTrigger value="text" icon={<FileText />}>
            Düz metin
          </TabsTrigger>
        </TabsList>
        <TabsContent value={device}>
          <div
            className={cn(
              "mx-auto flex h-[36rem] flex-col overflow-hidden rounded-card border border-border bg-background",
              device === "phone" && "max-w-[375px]",
            )}
          >
            <div className="border-b border-border bg-surface px-4 py-3">
              <p className="text-[0.8125rem] text-foreground-muted">
                Motivera, no-reply@motivera.app
              </p>
              <p className="text-sm font-semibold [overflow-wrap:anywhere]">
                {content.subject.trim() || "Konu"}
              </p>
            </div>
            {device === "text" ? (
              <pre
                tabIndex={0}
                className="flex-1 overflow-y-auto p-4 font-mono text-[0.8125rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]"
              >
                {content.text}
              </pre>
            ) : (
              <iframe
                title="E-postanın görünümü"
                sandbox=""
                srcDoc={doc}
                className="w-full flex-1 bg-white"
              />
            )}
          </div>
        </TabsContent>
      </Tabs>
    </Block>
  );
}

function History({
  versions,
  emailKey,
  onClose,
  onOpen,
}: {
  versions: EmailVersion[];
  emailKey: EmailTemplateKey;
  onClose: () => void;
  onOpen: (text: EmailContent) => void;
}) {
  const take = (text: EmailContent, label: string): ReactNode => (
    <Button
      size="sm"
      variant="secondary"
      aria-label={`${label}: düzenleyiciye al`}
      onClick={() => onOpen(text)}
    >
      Düzenleyiciye al
    </Button>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={FileClock}
        title="Metnin geçmişi"
        description="Eski bir metni düzenleyiciye alıp bakabilir, isterseniz kaydedebilirsiniz."
        className="sm:max-w-xl"
      >
        <Rows framed>
          {versions.map((v, i) => (
            <Row
              key={v.id}
              title={v.is_default ? "Varsayılan metne dönüldü" : v.subject}
              detail={versionLine(v)}
            >
              {i === 0 ? (
                <Badge tone="success" dot>
                  Kullanılıyor
                </Badge>
              ) : (
                !v.is_default && take(textOf(v, emailKey), v.subject!)
              )}
            </Row>
          ))}
          <Row title={defaultText(emailKey).subject} detail="Motivera'nın varsayılan metni">
            {versions.length === 0 ? (
              <Badge tone="success" dot>
                Kullanılıyor
              </Badge>
            ) : (
              take(defaultText(emailKey), "Varsayılan metin")
            )}
          </Row>
        </Rows>
      </DialogContent>
    </Dialog>
  );
}
