import {
  Alert,
  Block,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Switch,
  Textarea,
  toast,
} from "@motivera/ui";
import { Check } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { useWaitingChanged, waitingChanged } from "../lib/waiting";
import type { AskField } from "./flow-editor/flow-values";
import { parseAnswerNumber } from "./flow-answer";
import { own } from "./payroll-section";

interface Task {
  id: string;
  kind: "task" | "ask";
  title: string;
  note: string | null;
  fields: AskField[];
  flow_name: string | null;
  subject_name: string | null;
  due_at: string;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

/** Tasks and questions a flow gave the signed-in person (doc §8.1). Nothing is drawn when there are none. */
export function TaskList({ onCount }: { onCount: (n: number) => void }) {
  const panel = usePanel();
  const [items, setItems] = useState<Task[] | null>([]);
  const [open, setOpen] = useState<Task>();
  const reload = useCallback(() => {
    supabase.rpc("my_tasks", { p_tenant_id: panel.tenantId }).then(({ data, error }) => {
      setItems(error ? null : (data as unknown as Task[]));
      onCount((data as unknown as Task[] | null)?.length ?? 0);
    });
  }, [panel.tenantId, onCount]);
  useEffect(reload, [reload]);
  useWaitingChanged(reload);
  if (items === null)
    return <Alert title="Görevler yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>;
  return (
    <>
      {items.map((t) => (
        <Block
          key={t.id}
          icon={MODULE_ICONS.talepler}
          title={t.title}
          note={[t.flow_name, t.subject_name, `Son gün ${dateFmt.format(new Date(t.due_at))}`]
            .filter(Boolean)
            .join(" · ")}
          bodyClassName="px-4 py-3"
          action={
            <Button onClick={() => setOpen(t)}>
              <Check />
              {t.kind === "ask" ? "Yanıtla" : "Tamamladım"}
            </Button>
          }
        >
          <p className="whitespace-pre-line text-sm text-foreground-muted">
            {t.note ??
              (t.kind === "ask" ? "Sizden bilgi isteniyor." : "Sizden bir işlem bekleniyor.")}
          </p>
        </Block>
      ))}
      {open && (
        <TaskDialog
          task={open}
          onClose={() => setOpen(undefined)}
          onDone={() => {
            setOpen(undefined);
            reload();
          }}
        />
      )}
    </>
  );
}

function TaskDialog({
  task,
  onClose,
  onDone,
}: {
  task: Task;
  onClose: () => void;
  onDone: () => void;
}) {
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    const answer: Record<string, string | number | boolean> = {};
    for (const f of task.fields) {
      const v = values[f.key];
      if (f.type === "bool") answer[f.key] = v === true;
      else if (typeof v === "string" && v.trim() !== "") {
        const n = f.type === "number" ? parseAnswerNumber(v) : undefined;
        if (n === null)
          return setError(`"${f.label}" alanına binlik ayraç kullanmadan bir sayı yazın`);
        answer[f.key] = n ?? v.trim();
      } else if (f.required) return setError(`"${f.label}" alanını doldurun`);
    }
    setBusy(true);
    const { error: e } = await supabase.rpc("complete_task", {
      p_task_id: task.id,
      p_answer: answer,
    });
    setBusy(false);
    waitingChanged();
    if (e) {
      if (e.code !== "22023")
        return setError("Kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.");
      // Anything else (a bad answer, a next step that cannot open) keeps what was typed.
      if (e.message !== "Bu görev artık açık değil") return setError(e.message);
      toast.error(e.message);
      return onDone();
    }
    toast.success(task.kind === "ask" ? "Yanıtınız gönderildi" : "Görev tamamlandı");
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Check}
        title={task.title}
        description={task.note ?? undefined}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" form="task-form" disabled={busy}>
              {busy ? "Kaydediliyor…" : task.kind === "ask" ? "Gönder" : "Tamamladım"}
            </Button>
          </>
        }
      >
        <form id="task-form" noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {error && <Alert tone="danger">{error}</Alert>}
          {task.fields.map((f) =>
            f.type === "bool" ? (
              <label key={f.key} className="flex items-center gap-2.5 text-sm font-medium">
                <Switch
                  checked={values[f.key] === true}
                  onCheckedChange={(v) => setValues({ ...values, [f.key]: v })}
                />
                {f.label}
              </label>
            ) : (
              <Field key={f.key} label={f.required ? f.label : `${f.label} (isteğe bağlı)`}>
                {(p) => {
                  const common = {
                    ...p,
                    value: String(values[f.key] ?? ""),
                    onChange: (e: { target: { value: string } }) =>
                      setValues({ ...values, [f.key]: e.target.value }),
                  };
                  return f.type === "text" ? (
                    <Textarea {...common} rows={3} maxLength={1000} />
                  ) : (
                    <Input
                      {...common}
                      type={f.type === "date" ? "date" : "text"}
                      inputMode={f.type === "number" ? "decimal" : undefined}
                    />
                  );
                }}
              </Field>
            ),
          )}
          <p className="text-sm text-foreground-muted">Gönderdikten sonra değiştirilemez.</p>
        </form>
      </DialogContent>
    </Dialog>
  );
}
