import type { SupportTemplate } from "@motivera/shared";
import { Alert, Button, ConfirmDialog, EmptyState, Page, toast } from "@motivera/ui";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { supabase } from "../lib/supabase";
import { Bubble, TextEditor, useSupportTexts } from "./support-texts";

const TABLE = "support_reply_templates";

/** /destek/sablon-yanitlar — texts the team puts into an answer by typing "/". */
export function SupportTemplatesPage() {
  const { rows, failed, busy, load, save, canManage, canView } = useSupportTexts<SupportTemplate>(
    TABLE,
    "id, title, body",
    "title",
  );
  const [editing, setEditing] = useState<SupportTemplate | "new" | null>(null);
  const [deleting, setDeleting] = useState<SupportTemplate | null>(null);

  return (
    <Page
      title="Şablon yanıtlar"
      description="Bir destek kaydına yanıt yazarken / yazın ve şablonu seçin. Metin göndermeden önce değiştirilebilir. Şablonlar bütün ekipte ortaktır."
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
              Şablon ekle
            </Button>
          )}
        </>
      }
    >
      {!canView && (
        <p className="text-sm text-foreground-muted">Şablon yanıtları görüntüleme yetkiniz yok.</p>
      )}
      {failed && (
        <Alert title="Şablonlar yüklenemedi">
          <button type="button" className="underline" onClick={() => void load()}>
            Yeniden dene
          </button>
        </Alert>
      )}
      {canView && !rows && !failed && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
      {rows?.length === 0 && (
        <EmptyState
          illustration="inbox"
          title="Şablon yanıt yok"
          description="Sık yazdığınız yanıtları ekleyin, destek kaydında / ile seçin."
        />
      )}
      {rows && rows.length > 0 && (
        <>
          <ul className="flex flex-col gap-3">
            {rows.map((r) => (
              <li
                key={r.id}
                className="flex flex-col gap-3 rounded-card border border-border bg-background p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="min-w-0 font-heading text-[0.9375rem] font-semibold [overflow-wrap:anywhere]">
                    {r.title}
                  </h2>
                  {canManage && (
                    <span className="flex gap-1">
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
                    </span>
                  )}
                </div>
                <Bubble body={r.body} />
              </li>
            ))}
          </ul>
          <p className="text-[0.8125rem] text-foreground-muted">
            Metinler örnek bilgilerle gösterilir.
          </p>
        </>
      )}

      {editing && (
        <TextEditor
          heading={editing === "new" ? "Şablon yanıt ekle" : "Şablonu düzenle"}
          initial={editing === "new" ? { title: "", body: "" } : editing}
          max={2000}
          hint="Alanlar şablon seçilince kayıttan doldurulur."
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={async (body, title) => {
            const ok = await save([
              editing === "new"
                ? supabase.from(TABLE).insert({ title, body }).select("id")
                : supabase.from(TABLE).update({ title, body }).eq("id", editing.id).select("id"),
            ]);
            if (ok) {
              setEditing(null);
              toast.success("Şablon kaydedildi");
            }
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setDeleting(null)}
          title="Şablon yanıt silinsin mi?"
          description={`“${deleting.title}”`}
          points={[
            "Şablon bütün ekip için silinir.",
            "Daha önce gönderilen yanıtlar kayıtlarda kalır.",
            "Bu işlem geri alınamaz.",
          ]}
          confirmLabel="Şablonu sil"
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
