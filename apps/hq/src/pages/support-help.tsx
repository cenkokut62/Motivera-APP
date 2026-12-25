import {
  Alert,
  Block,
  blockBodyClass,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Page,
  Textarea,
  toast,
} from "@motivera/ui";
import { ArrowLeft, MessageSquareText, Pencil, Plus, Trash2 } from "@motivera/ui/icons";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { supabase } from "../lib/supabase";
import { useSupportTexts } from "./support-texts";

interface Article {
  id: string;
  title: string;
  body: string;
}
const TABLE = "help_articles";

/** /destek/yardim-yazilari — how-to texts every firm's panel users read on their support page. */
export function SupportHelpPage() {
  const { rows, failed, busy, load, save, canManage, canView } = useSupportTexts<Article>(
    TABLE,
    "id, title, body",
    "title",
  );
  const [editing, setEditing] = useState<Article | "new" | null>(null);
  const [deleting, setDeleting] = useState<Article | null>(null);

  return (
    <Page
      title="Yardım yazıları"
      description="Bütün firmaların yetkilileri Destek sayfasında okur. Firmaya ya da kişiye ait bilgi yazmayın."
      width="narrow"
      actions={
        <>
          <Button asChild variant="ghost">
            <Link to="/destek">
              <ArrowLeft />
              Destek kayıtları
            </Link>
          </Button>
          {canManage && rows && (
            <Button onClick={() => setEditing("new")}>
              <Plus />
              Yazı ekle
            </Button>
          )}
        </>
      }
    >
      {!canView && (
        <p className="text-sm text-foreground-muted">Yardım yazılarını yönetme yetkiniz yok.</p>
      )}
      {failed && (
        <Alert title="Yazılar yüklenemedi">
          <button type="button" className="underline" onClick={() => void load()}>
            Yeniden dene
          </button>
        </Alert>
      )}
      {canView && !rows && !failed && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
      {rows?.length === 0 && (
        <EmptyState
          illustration="inbox"
          title="Yardım yazısı yok"
          description="Sık sorulan bir işi anlatan bir yazı ekleyin."
        />
      )}
      {rows && rows.length > 0 && (
        <div className="flex flex-col gap-4">
          {rows.map((r) => (
            <Block
              key={r.id}
              title={r.title}
              icon={MessageSquareText}
              bodyClassName={blockBodyClass}
              action={
                canManage && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${r.title}: sil`}
                      onClick={() => setDeleting(r)}
                    >
                      <Trash2 />
                      Sil
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`${r.title}: düzenle`}
                      onClick={() => setEditing(r)}
                    >
                      <Pencil />
                      Düzenle
                    </Button>
                  </>
                )
              }
            >
              <p className="text-sm leading-relaxed whitespace-pre-wrap">{r.body}</p>
            </Block>
          ))}
        </div>
      )}

      {editing && (
        <Editor
          article={editing === "new" ? undefined : editing}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={async (title, body) => {
            const ok = await save([
              editing === "new"
                ? supabase.from(TABLE).insert({ title, body }).select("id")
                : supabase.from(TABLE).update({ title, body }).eq("id", editing.id).select("id"),
            ]);
            if (ok) {
              setEditing(null);
              toast.success("Yazı kaydedildi");
            }
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          icon={<Trash2 />}
          open
          onOpenChange={(o) => !o && setDeleting(null)}
          title="Yardım yazısı silinsin mi?"
          description={`“${deleting.title}”`}
          points={["Yazı bütün firmaların panelinden kalkar.", "Bu işlem geri alınamaz."]}
          confirmLabel="Yazıyı sil"
          busy={busy}
          onConfirm={async () => {
            const ok = await save([
              supabase.from(TABLE).delete().eq("id", deleting.id).select("id"),
            ]);
            if (ok) setDeleting(null);
          }}
        />
      )}
    </Page>
  );
}

function Editor({
  article,
  busy,
  onClose,
  onSave,
}: {
  article?: Article;
  busy: boolean;
  onClose: () => void;
  onSave: (title: string, body: string) => void;
}) {
  const [title, setTitle] = useState(article?.title ?? "");
  const [body, setBody] = useState(article?.body ?? "");
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (title.trim() && body.trim()) onSave(title.trim(), body.trim());
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        icon={MessageSquareText}
        title={article ? "Yazıyı düzenle" : "Yardım yazısı ekle"}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              Vazgeç
            </Button>
            <Button
              type="submit"
              form="help-article"
              disabled={busy || !title.trim() || !body.trim()}
            >
              {busy ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          </>
        }
      >
        <form id="help-article" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field label="Başlık">
            {(p) => (
              <Input
                {...p}
                maxLength={150}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
          </Field>
          <Field label="Metin" hint={`${body.length}/8000 karakter.`}>
            {(p) => (
              <Textarea
                {...p}
                rows={10}
                maxLength={8000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
