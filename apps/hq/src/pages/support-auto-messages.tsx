import { SUPPORT_AUTO_FIELDS, SUPPORT_TEAM, supportAutoText } from "@motivera/shared";
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Page,
  Switch,
  Textarea,
  toast,
} from "@motivera/ui";
import { ArrowDown, ArrowLeft, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";

interface Row {
  id: string;
  body: string;
  enabled: boolean;
  position: number;
}
const TABLE = "support_auto_messages";
const MAX = 1000;
const SAVE_FAILED = "Kaydedilemedi, yeniden deneyin";

/** /destek/otomatik-mesajlar — what a firm reads right after it opens a ticket. */
export function SupportAutoMessagesPage() {
  const hq = useHq();
  const canManage = hq.permissions.has("hq.support.manage");
  const canView = canManage || hq.permissions.has("hq.support.view");
  const [rows, setRows] = useState<Row[]>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from(TABLE)
      .select("id, body, enabled, position")
      .order("position")
      .order("id");
    setFailed(!!error);
    if (!error) setRows(data as Row[]);
  }, []);
  useEffect(() => {
    if (canView) void load();
  }, [load, canView, hq.revision]);

  /** Runs the writes and shows what is stored, also when one failed. A write that RLS drops returns no row. */
  async function save(writes: PromiseLike<{ data: unknown[] | null; error: unknown }>[]) {
    setBusy(true);
    const ok = (await Promise.all(writes)).every((r) => !r.error && r.data?.length);
    await load();
    setBusy(false);
    if (!ok) toast.error(SAVE_FAILED);
    return ok;
  }
  const change = (id: string, values: Partial<Row>) =>
    supabase.from(TABLE).update(values).eq("id", id).select("id");
  function move(from: number, to: number) {
    const next = [...rows!];
    next.splice(to, 0, ...next.splice(from, 1));
    void save(
      next.flatMap((r, i) => (r.position === i + 1 ? [] : [change(r.id, { position: i + 1 })])),
    );
  }

  return (
    <Page
      title="Otomatik mesajlar"
      description="Firma yeni bir destek kaydı açtığında, açık olan mesajlar bu sırayla kayda yazılır."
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
              Mesaj ekle
            </Button>
          )}
        </>
      }
    >
      {!canView && (
        <p className="text-sm text-foreground-muted">
          Otomatik mesajları görüntüleme yetkiniz yok.
        </p>
      )}
      {failed && (
        <Alert title="Mesajlar yüklenemedi">
          <button type="button" className="underline" onClick={() => void load()}>
            Yeniden dene
          </button>
        </Alert>
      )}
      {canView && !rows && !failed && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
      {rows?.length === 0 && (
        <EmptyState
          illustration="inbox"
          title="Otomatik mesaj yok"
          description="Yeni destek kayıtlarında firmaya otomatik mesaj gitmez."
        />
      )}
      {rows && rows.length > 0 && (
        <>
          <ol className="flex flex-col gap-3">
            {rows.map((r, i) => (
              <li
                key={r.id}
                className="flex flex-col gap-4 rounded-card border border-border bg-background p-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {i + 1}. mesaj
                    {!r.enabled && <Badge tone="neutral">Kapalı</Badge>}
                  </span>
                  <Switch
                    aria-label={`${i + 1}. mesaj gönderilsin`}
                    checked={r.enabled}
                    disabled={!canManage || busy}
                    onCheckedChange={(enabled) => void save([change(r.id, { enabled })])}
                  />
                </div>
                <Bubble body={r.body} />
                {canManage && (
                  <div className="flex items-center gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${i + 1}. mesajı yukarı taşı`}
                      disabled={busy || i === 0}
                      onClick={() => move(i, i - 1)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${i + 1}. mesajı aşağı taşı`}
                      disabled={busy || i === rows.length - 1}
                      onClick={() => move(i, i + 1)}
                    >
                      <ArrowDown />
                    </Button>
                    <span className="flex-1" />
                    <Button size="sm" variant="ghost" onClick={() => setDeleting(r)}>
                      <Trash2 />
                      Sil
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setEditing(r)}>
                      <Pencil />
                      Düzenle
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
          <p className="text-[13px] leading-relaxed text-foreground-muted">
            Metinler örnek bilgilerle gösterilir. Otomatik mesaj yanıt sayılmaz: kayıt ekibin
            yanıtını beklemeye devam eder ve firmaya e-posta gitmez.
          </p>
        </>
      )}

      {editing && (
        <Editor
          row={editing === "new" ? null : editing}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={async (body) => {
            const ok = await save([
              editing === "new"
                ? supabase
                    .from(TABLE)
                    .insert({ body, position: (rows?.at(-1)?.position ?? 0) + 1 })
                    .select("id")
                : change(editing.id, { body }),
            ]);
            if (ok) {
              setEditing(null);
              toast.success("Mesaj kaydedildi");
            }
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setDeleting(null)}
          title="Otomatik mesaj silinsin mi?"
          points={[
            "Yeni destek kayıtlarına bu mesaj yazılmaz.",
            "Daha önce gönderilen mesajlar kayıtlarda kalır.",
            "Bu işlem geri alınamaz.",
          ]}
          confirmLabel="Mesajı sil"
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

/** As the firm reads it, with sample values. */
function Bubble({ body }: { body: string }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="text-xs font-medium text-foreground-muted">{SUPPORT_TEAM}</span>
      <p className="max-w-full rounded-card bg-surface-muted px-3.5 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap">
        {supportAutoText(body)}
      </p>
    </div>
  );
}

function Editor({
  row,
  busy,
  onClose,
  onSave,
}: {
  row: Row | null;
  busy: boolean;
  onClose: () => void;
  onSave: (body: string) => void;
}) {
  const [body, setBody] = useState(row?.body ?? "");
  const [error, setError] = useState<string>();
  const box = useRef<HTMLTextAreaElement>(null);

  function insert(field: string) {
    const el = box.current!;
    const at = el.selectionStart;
    if (body.length + field.length > MAX) return;
    setBody(body.slice(0, at) + field + body.slice(el.selectionEnd));
    setError(undefined);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(at + field.length, at + field.length);
    });
  }
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const text = body.trim();
    if (!text) return setError("Mesajı yazın");
    const unknown = text.match(/\{\{.*?\}\}/g)?.find((f) => !(f in SUPPORT_AUTO_FIELDS));
    if (unknown) return setError(`${unknown} bilinen bir alan değil`);
    onSave(text);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        title={row ? "Mesajı düzenle" : "Otomatik mesaj ekle"}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" form="auto-message" disabled={busy}>
              {busy ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          </>
        }
      >
        <form id="auto-message" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
          <Field
            label="Mesaj"
            error={error}
            hint={`${body.length}/${MAX} karakter. Alanlar kayıt açılırken doldurulur.`}
          >
            {(p) => (
              <Textarea
                {...p}
                ref={box}
                rows={5}
                maxLength={MAX}
                value={body}
                onChange={(e) => {
                  setBody(e.target.value);
                  setError(undefined);
                }}
              />
            )}
          </Field>
          <div role="group" aria-label="Alan ekle" className="flex flex-wrap gap-2">
            {Object.entries(SUPPORT_AUTO_FIELDS).map(([field, f]) => (
              <Button
                key={field}
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => insert(field)}
              >
                <Plus />
                {f.label}
              </Button>
            ))}
          </div>
          {body.trim() && <Bubble body={body} />}
        </form>
      </DialogContent>
    </Dialog>
  );
}
