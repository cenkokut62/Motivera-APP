import {
  FIRM_HTML_FIELDS,
  FIRM_MAIL_DESIGNS,
  FIRM_MAIL_MAX,
  type FirmMailTemplate,
  firmHtmlProblems,
} from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  Button,
  ConfirmDialog,
  Field,
  Input,
  OverviewSkeleton,
  Page,
  blockBodyClass,
  cn,
  toast,
} from "@motivera/ui";
import { ArrowLeft, Check, Eye, LayoutDashboard, PencilLine, Plus, Send } from "@motivera/ui/icons";
import { useEffect, useRef, useState } from "react";
import { Link, useBlocker, useNavigate, useParams } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { sendTestFirmMail } from "../lib/system-emails";
import { CodeEditor, type CodeEditorHandle } from "./code-editor";
import { EmailPreview } from "./email-preview";
import { TABLE, useFirmTemplates } from "./firm-email-templates";
import { type MailText, firmMailContent, useMailFields } from "./firm-mail-parts";

const LIST = "/eposta-sablonlari";
const BackLink = () => (
  <Button asChild variant="ghost">
    <Link to={LIST}>
      <ArrowLeft />
      E-posta şablonları
    </Link>
  </Button>
);

/** /eposta-sablonlari/firma/:templateId ("yeni" for a new one) — text and design of a mail to firm owners. */
export function FirmEmailEditorPage() {
  const { templateId = "" } = useParams();
  const canEdit = useHq().permissions.has("hq.email_templates.edit");
  const { templates, failed } = useFirmTemplates(canEdit);
  const isNew = templateId === "yeni";
  const template = templates?.find((t) => t.id === templateId);
  if (canEdit && (isNew || template))
    return <Editor key={templateId} template={template ?? null} />;
  return (
    <Page title="E-posta şablonu" actions={<BackLink />}>
      {canEdit && failed ? (
        <Alert title="Şablon yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      ) : canEdit && !templates ? (
        <OverviewSkeleton />
      ) : (
        <p className="text-sm text-foreground-muted">
          {canEdit ? "Böyle bir şablon yok." : "E-posta şablonlarını düzenleme yetkiniz yok."}
        </p>
      )}
    </Page>
  );
}

const PLAIN = "sade";
const OWN = "ozel";

/** Always the same text, so the small pictures do not reload while the person types. */
const thumbnail = (html: string | null) =>
  firmMailContent({
    subject: "Kurulumunuzu birlikte tamamlayalım",
    body: "Merhaba {{ad}},\n\n{{firma}} için Motivera hesabınız hazır.",
    html,
  }).html;

function Editor({ template }: { template: FirmMailTemplate | null }) {
  const [saved] = useState({
    title: template?.title ?? "",
    subject: template?.subject ?? "",
    body: template?.body ?? "",
    html: template ? template.html : FIRM_MAIL_DESIGNS[0]!.html,
  });
  const [title, setTitle] = useState(saved.title);
  const [titleError, setTitleError] = useState<string>();
  const [text, setText] = useState<MailText>({ subject: saved.subject, body: saved.body });
  const [html, setHtml] = useState(saved.html);
  const { fields, check } = useMailFields(text, setText);

  const chosen =
    html === null ? PLAIN : (FIRM_MAIL_DESIGNS.find((d) => d.html === html)?.key ?? OWN);
  // An edited page stays among the choices, so looking at another design does not lose it.
  const [own, setOwn] = useState(chosen === OWN ? html : null);
  const [coding, setCoding] = useState(false);
  // The code editor keeps its own text; a new number starts it again with another design.
  const [round, setRound] = useState(0);
  const editor = useRef<CodeEditorHandle>(null);
  const list = useRef<HTMLDivElement>(null);
  const problems = html === null ? [] : firmHtmlProblems(html);

  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const navigate = useNavigate();
  const done = useRef(false);
  const dirty =
    title !== saved.title ||
    text.subject !== saved.subject ||
    text.body !== saved.body ||
    html !== saved.html;
  const blocker = useBlocker(() => dirty && !done.current);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const content = firmMailContent({ ...text, html });
  const choices = [
    { key: PLAIN, name: "Sade", hint: "Düz yazı ve düğme", html: null },
    ...FIRM_MAIL_DESIGNS,
    ...(own
      ? [{ key: OWN, name: "Sizin tasarımınız", hint: "HTML ile düzenlendi", html: own }]
      : []),
  ];

  /** Text and design are usable; otherwise takes the person to what is wrong. */
  function usable() {
    const ok = check();
    if (ok && problems.length) {
      list.current?.focus();
      list.current?.scrollIntoView({ block: "center" });
    }
    return ok && !problems.length;
  }

  async function save() {
    const named = title.trim().length > 0;
    setTitleError(named ? undefined : "Şablona bir ad verin");
    if (!usable() || !named) return;
    setBusy("save");
    const row = {
      title: title.trim(),
      subject: text.subject.trim(),
      body: text.body.trim(),
      html,
    };
    const { data, error } = template
      ? await supabase.from(TABLE).update(row).eq("id", template.id).select("id")
      : await supabase.from(TABLE).insert(row).select("id");
    setBusy(null);
    if (error || !data.length) return void toast.error("Şablon kaydedilemedi, yeniden deneyin.");
    toast.success("Şablon kaydedildi");
    done.current = true;
    void navigate(LIST);
  }

  async function test() {
    if (!usable()) return;
    setBusy("test");
    const { status, data } = await sendTestFirmMail({ ...text, html });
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
      title={template?.title ?? "Yeni şablon"}
      badge={template?.system_key ? <Badge>Otomatik</Badge> : undefined}
      description={
        template?.system_key
          ? "Kurulumu yarım kalan firmaya denemenin 3. ve 7. gününde kendiliğinden gider."
          : "Firma sahibine elle ya da otomasyon kuralıyla gönderilir."
      }
      actions={
        <>
          <BackLink />
          <Button variant="secondary" disabled={busy !== null} onClick={() => void test()}>
            <Send />
            {busy === "test" ? "Gönderiliyor…" : "Bana deneme gönder"}
          </Button>
          <Button
            disabled={busy !== null || (!dirty && template !== null)}
            onClick={() => void save()}
          >
            {busy === "save" ? "Kaydediliyor…" : "Kaydet"}
          </Button>
        </>
      }
    >
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <Block title="Metin" icon={PencilLine} bodyClassName={blockBodyClass}>
            <Field label="Şablonun adı" hint="Yalnızca HQ ekibi görür." error={titleError}>
              {(p) => (
                <Input
                  {...p}
                  maxLength={FIRM_MAIL_MAX.title}
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setTitleError(undefined);
                  }}
                />
              )}
            </Field>
            {fields}
          </Block>
          <Block
            title="Tasarım"
            note="Yazdığınız metin seçtiğiniz tasarımın içine yerleşir."
            icon={LayoutDashboard}
            bodyClassName={blockBodyClass}
          >
            <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <legend className="sr-only">Tasarım seçin</legend>
              {choices.map((d) => (
                <label
                  key={d.key}
                  className={cn(
                    "relative flex cursor-pointer flex-col overflow-hidden rounded-card border bg-background transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring",
                    chosen === d.key
                      ? "border-primary ring-1 ring-primary"
                      : "border-border hover:border-border-input",
                  )}
                >
                  <input
                    type="radio"
                    name="design"
                    className="sr-only"
                    checked={chosen === d.key}
                    onChange={() => {
                      setHtml(d.html);
                      setRound((n) => n + 1);
                      if (d.html === null) setCoding(false);
                    }}
                  />
                  <span
                    aria-hidden
                    className="relative block h-32 overflow-hidden bg-surface-muted"
                  >
                    <iframe
                      title=""
                      tabIndex={-1}
                      scrolling="no"
                      sandbox=""
                      srcDoc={thumbnail(d.html)}
                      className="pointer-events-none absolute top-0 left-1/2 h-[582px] w-[640px] origin-top -translate-x-1/2 scale-[0.22]"
                    />
                  </span>
                  {chosen === d.key && (
                    <span className="absolute top-2 right-2 grid size-5 place-items-center rounded-full bg-primary text-on-primary [&_svg]:size-3.5">
                      <Check aria-hidden />
                    </span>
                  )}
                  <span className="flex flex-col border-t border-border px-3 py-2">
                    <span className="text-sm font-semibold">{d.name}</span>
                    <span className="text-[0.8125rem] text-foreground-muted">{d.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {html !== null && (
              <Button
                variant="secondary"
                size="sm"
                className="self-start"
                aria-expanded={coding}
                onClick={() => setCoding((c) => !c)}
              >
                <PencilLine />
                {coding ? "HTML'i kapat" : "HTML'i düzenle"}
              </Button>
            )}
            {coding && html !== null && (
              <>
                <CodeEditor
                  key={round}
                  ref={editor}
                  isHtml
                  label="Tasarımın HTML metni"
                  describedBy="design-problems"
                  fields={FIRM_HTML_FIELDS}
                  value={html}
                  onChange={(value) => {
                    setHtml(value);
                    if (!FIRM_MAIL_DESIGNS.some((d) => d.html === value)) setOwn(value);
                  }}
                  onFocus={() => undefined}
                />
                <div role="group" aria-label="Tasarıma alan ekle" className="flex flex-wrap gap-2">
                  {Object.entries(FIRM_HTML_FIELDS).map(([name, label]) => (
                    <Button
                      key={name}
                      size="sm"
                      variant="secondary"
                      onClick={() => editor.current?.insert(`{{${name}}}`)}
                    >
                      <Plus />
                      {label}
                    </Button>
                  ))}
                </div>
              </>
            )}
            <div
              id="design-problems"
              ref={list}
              tabIndex={-1}
              className="rounded-control empty:hidden focus-visible:outline-none"
            >
              {problems.length > 0 && (
                <Alert title="Kaydetmeden önce düzeltin">
                  <ul className="list-disc pl-4">
                    {problems.map((p) => (
                      <li key={p} className="[overflow-wrap:anywhere]">
                        {p}
                      </li>
                    ))}
                  </ul>
                </Alert>
              )}
            </div>
          </Block>
        </div>
        <Block
          title="Önizleme"
          note="Örnek bir firmanın bilgileriyle gösterilir."
          icon={Eye}
          className="xl:sticky xl:top-6"
          bodyClassName={blockBodyClass}
        >
          <EmailPreview content={content} />
        </Block>
      </div>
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
