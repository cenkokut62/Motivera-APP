import { FIRM_MAIL_MAX, type FirmMailTemplate } from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  OverviewSkeleton,
  Page,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { House, Mail, Pencil, Plus, Settings, Trash2 } from "@motivera/ui/icons";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { MailPreview, type MailText, useMailFields } from "./firm-mail-parts";
import { SystemEmailList } from "./system-emails";

const TABLE = "firm_email_templates";

export function useFirmTemplates(enabled: boolean) {
  const { revision } = useHq();
  const [templates, setTemplates] = useState<FirmMailTemplate[]>();
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from(TABLE)
      .select("id, title, subject, body, system_key")
      .order("title")
      .order("id");
    setFailed(Boolean(error));
    if (!error) setTemplates(data as FirmMailTemplate[]);
  }, []);
  useEffect(() => {
    if (enabled) void load();
  }, [enabled, load, revision]);
  return { templates, failed, load };
}

/** /eposta-sablonlari — texts for firm owners (by hand, reminder, automation) and, in ?bolum=sistem, the system's own. */
export function FirmEmailTemplatesPage() {
  const canEdit = useHq().permissions.has("hq.email_templates.edit");
  const { templates, failed, load } = useFirmTemplates(canEdit);
  const [editing, setEditing] = useState<FirmMailTemplate | "new" | null>(null);
  const [deleting, setDeleting] = useState<FirmMailTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useSearchParams();
  const system = query.get("bolum") === "sistem";

  if (!canEdit)
    return (
      <Page title="E-posta şablonları">
        <p className="text-sm text-foreground-muted">
          E-posta şablonlarını düzenleme yetkiniz yok.
        </p>
      </Page>
    );

  async function save(title: string, text: MailText) {
    setBusy(true);
    const row = { title, subject: text.subject.trim(), body: text.body.trim() };
    const { data, error } =
      editing === "new"
        ? await supabase.from(TABLE).insert(row).select("id")
        : await supabase.from(TABLE).update(row).eq("id", editing!.id).select("id");
    setBusy(false);
    if (error || !data.length) return void toast.error("Şablon kaydedilemedi, yeniden deneyin.");
    toast.success("Şablon kaydedildi");
    setEditing(null);
    void load();
  }
  async function remove() {
    setBusy(true);
    const { data, error } = await supabase.from(TABLE).delete().eq("id", deleting!.id).select("id");
    setBusy(false);
    if (error || !data.length)
      return void toast.error(
        error?.code === "23503"
          ? "Bir otomasyon kuralı bu şablonu gönderiyor. Önce kuralda başka şablon seçin."
          : "Şablon silinemedi, yeniden deneyin.",
      );
    toast.success("Şablon silindi");
    setDeleting(null);
    void load();
  }

  return (
    <Page
      title="E-posta şablonları"
      description={
        system
          ? "Hesap, abonelik, talep ve destek işlemlerinde sistemin kendiliğinden gönderdiği e-postalar."
          : "Firma sahiplerine giden hazır metinler. Firma sayfasından elle, otomasyon kurallarıyla kendiliğinden gönderilir."
      }
      actions={
        !system &&
        templates && (
          <Button onClick={() => setEditing("new")}>
            <Plus />
            Şablon ekle
          </Button>
        )
      }
    >
      <Tabs
        value={system ? "sistem" : "firma"}
        onValueChange={(v) => setQuery(v === "sistem" ? { bolum: v } : {}, { replace: true })}
      >
        <TabsList aria-label="E-posta türü">
          <TabsTrigger value="firma" icon={<House />}>
            Firma sahiplerine
          </TabsTrigger>
          <TabsTrigger value="sistem" icon={<Settings />}>
            Sistem e-postaları
          </TabsTrigger>
        </TabsList>
        <TabsContent value="sistem">
          <SystemEmailList />
        </TabsContent>
        <TabsContent value="firma" className="flex flex-col gap-4">
          {failed && (
            <Alert title="Şablonlar yüklenemedi">
              Bağlantınızı kontrol edip sayfayı yenileyin.
            </Alert>
          )}
          {!templates && !failed && <OverviewSkeleton />}
          {templates?.length === 0 && (
            <EmptyState
              illustration="inbox"
              title="Şablon yok"
              description="Firmalara sık yazdığınız metinleri ekleyin."
            />
          )}
          {templates && templates.length > 0 && (
            <>
              <div className="grid items-start gap-4 xl:grid-cols-2">
                {templates.map((t) => (
                  <Block
                    key={t.id}
                    title={t.title}
                    note={
                      t.system_key
                        ? "Kurulumu yarım kalan firmaya denemenin 3. ve 7. gününde kendiliğinden gider."
                        : undefined
                    }
                    icon={Mail}
                    bodyClassName={blockBodyClass}
                    action={
                      <>
                        {t.system_key ? (
                          <Badge>Otomatik</Badge>
                        ) : (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`${t.title}: sil`}
                            onClick={() => setDeleting(t)}
                          >
                            <Trash2 />
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={`${t.title}: düzenle`}
                          onClick={() => setEditing(t)}
                        >
                          <Pencil />
                          Düzenle
                        </Button>
                      </>
                    }
                  >
                    <MailPreview subject={t.subject} body={t.body} />
                  </Block>
                ))}
              </div>
              <p className="text-[0.8125rem] text-foreground-muted">
                Metinler örnek bir firmanın bilgileriyle gösterilir.
              </p>
            </>
          )}
        </TabsContent>
      </Tabs>
      {editing && (
        <TemplateEditor
          template={editing === "new" ? null : editing}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={(title, text) => void save(title, text)}
        />
      )}
      {deleting && (
        <ConfirmDialog
          icon={<Trash2 />}
          open
          onOpenChange={(o) => !o && !busy && setDeleting(null)}
          title="Şablon silinsin mi?"
          description={deleting.title}
          points={["Bugüne kadar gönderilen e-postalar firmaların geçmişinde kalır."]}
          confirmLabel="Şablonu sil"
          busy={busy}
          onConfirm={() => void remove()}
        />
      )}
    </Page>
  );
}

function TemplateEditor({
  template,
  busy,
  onClose,
  onSave,
}: {
  template: FirmMailTemplate | null;
  busy: boolean;
  onClose: () => void;
  onSave: (title: string, text: MailText) => void;
}) {
  const [title, setTitle] = useState(template?.title ?? "");
  const [titleError, setTitleError] = useState<string>();
  const [text, setText] = useState<MailText>({
    subject: template?.subject ?? "",
    body: template?.body ?? "",
  });
  const { fields, check } = useMailFields(text, setText);

  function submit(e: FormEvent) {
    e.preventDefault();
    const named = title.trim().length > 0;
    setTitleError(named ? undefined : "Şablona bir ad verin");
    if (check() && named) onSave(title.trim(), text);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        icon={Mail}
        title={template ? "Şablonu düzenle" : "Şablon ekle"}
        description="Sağda, e-postanın örnek bir firmaya nasıl gideceğini görürsünüz."
        className="sm:max-w-4xl"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" form="firm-template" disabled={busy}>
              {busy ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          </>
        }
      >
        <div className="grid items-start gap-6 md:grid-cols-2">
          <form
            id="firm-template"
            noValidate
            onSubmit={submit}
            className="flex min-w-0 flex-col gap-4"
          >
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
          </form>
          <MailPreview {...text} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
