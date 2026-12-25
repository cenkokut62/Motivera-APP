import { SUPPORT_TEAM, SUPPORT_TEXT_FIELDS, supportText } from "@motivera/shared";
import { Button, Dialog, DialogContent, Field, Input, Textarea, toast } from "@motivera/ui";
import { Plus, MessageSquareText } from "@motivera/ui/icons";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";

type Table = "support_auto_messages" | "support_reply_templates" | "help_articles";

/** The rows of one of the texts HQ manages for support, with who may do what. */
export function useSupportTexts<T extends { id: string }>(
  table: Table,
  columns: string,
  order: string,
) {
  const hq = useHq();
  const canManage = hq.permissions.has("hq.support.manage");
  const canView = canManage || hq.permissions.has("hq.support.view");
  const [rows, setRows] = useState<T[]>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from(table).select(columns).order(order).order("id");
    setFailed(!!error);
    if (!error) setRows(data as unknown as T[]);
  }, [table, columns, order]);
  useEffect(() => {
    if (canView) void load();
  }, [load, canView, hq.revision]);

  /** Runs the writes and shows what is stored, also when one failed. A write that RLS drops returns no row. */
  async function save(writes: PromiseLike<{ data: unknown[] | null; error: unknown }>[]) {
    setBusy(true);
    const ok = (await Promise.all(writes)).every((r) => !r.error && r.data?.length);
    await load();
    setBusy(false);
    if (!ok) toast.error("Kaydedilemedi, yeniden deneyin");
    return ok;
  }
  return { rows, failed, busy, load, save, canManage, canView };
}

/** As the firm reads it, with sample values. */
export function Bubble({ body }: { body: string }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="text-xs font-medium text-foreground-muted">{SUPPORT_TEAM}</span>
      <p className="max-w-full rounded-card bg-surface-muted px-3.5 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap">
        {supportText(body)}
      </p>
    </div>
  );
}

/** Add or change a text; with a title when it has one (reply templates). */
export function TextEditor({
  heading,
  initial,
  max,
  hint,
  busy,
  onClose,
  onSave,
}: {
  heading: string;
  initial: { body: string; title?: string };
  max: number;
  hint: string;
  busy: boolean;
  onClose: () => void;
  onSave: (body: string, title: string) => void;
}) {
  const titled = initial.title !== undefined;
  const [title, setTitle] = useState(initial.title ?? "");
  const [body, setBody] = useState(initial.body);
  const [error, setError] = useState<string>();
  const [titleError, setTitleError] = useState<string>();
  const box = useRef<HTMLTextAreaElement>(null);

  function insert(field: string) {
    const el = box.current!;
    const at = el.selectionStart;
    if (body.length + field.length > max) return;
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
    if (titled && !title.trim()) setTitleError("Başlığı yazın");
    if (!text) return setError("Metni yazın");
    const unknown = text.match(/\{\{.*?\}\}/g)?.find((f) => !(f in SUPPORT_TEXT_FIELDS));
    if (unknown) return setError(`${unknown} bilinen bir alan değil`);
    if (titled && !title.trim()) return;
    onSave(text, title.trim());
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        icon={MessageSquareText}
        title={heading}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" form="support-text" disabled={busy}>
              {busy ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          </>
        }
      >
        <form id="support-text" noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
          {titled && (
            <Field label="Başlık" error={titleError} hint="Ekip şablonu bu adla arar.">
              {(p) => (
                <Input
                  {...p}
                  maxLength={60}
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setTitleError(undefined);
                  }}
                />
              )}
            </Field>
          )}
          <Field label="Metin" error={error} hint={`${body.length}/${max} karakter. ${hint}`}>
            {(p) => (
              <Textarea
                {...p}
                ref={box}
                rows={5}
                maxLength={max}
                value={body}
                onChange={(e) => {
                  setBody(e.target.value);
                  setError(undefined);
                }}
              />
            )}
          </Field>
          <div role="group" aria-label="Alan ekle" className="flex flex-wrap gap-2">
            {Object.entries(SUPPORT_TEXT_FIELDS).map(([field, f]) => (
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
