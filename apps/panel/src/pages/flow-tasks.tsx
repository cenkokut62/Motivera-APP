import { dateLocale, t } from "@motivera/ui/i18n";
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

/** The server\'s own wording, compared not shown. */
const TASK_CLOSED = "Bu görev artık açık değil"; // i18n-stored
const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long", timeStyle: "short" });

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
    return (
      <Alert title={t("Görevler yüklenemedi")}>
        {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
      </Alert>
    );
  return (
    <>
      {items.map((task) => (
        <Block
          key={task.id}
          icon={MODULE_ICONS.talepler}
          title={task.title}
          note={[
            task.flow_name,
            task.subject_name,
            t("Son gün {date}", { date: dateFmt.format(new Date(task.due_at)) }),
          ]
            .filter(Boolean)
            .join(" · ")}
          bodyClassName="px-4 py-3"
          action={
            <Button onClick={() => setOpen(task)}>
              <Check />
              {task.kind === "ask" ? t("Yanıtla") : t("Tamamladım")}
            </Button>
          }
        >
          <p className="whitespace-pre-line text-sm text-foreground-muted">
            {task.note ??
              (task.kind === "ask"
                ? t("Sizden bilgi isteniyor.")
                : t("Sizden bir işlem bekleniyor."))}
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
          return setError(
            t('"{label}" alanına binlik ayraç kullanmadan bir sayı yazın', { label: f.label }),
          );
        answer[f.key] = n ?? v.trim();
      } else if (f.required) return setError(t('"{label}" alanını doldurun', { label: f.label }));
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
        return setError(t("Kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin."));
      // Anything else (a bad answer, a next step that cannot open) keeps what was typed.
      if ((e.hint || e.message) !== TASK_CLOSED) return setError(e.message);
      toast.error(e.message);
      return onDone();
    }
    toast.success(task.kind === "ask" ? t("Yanıtınız gönderildi") : t("Görev tamamlandı"));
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
              {t("Vazgeç")}
            </Button>
            <Button type="submit" form="task-form" disabled={busy}>
              {busy ? t("Kaydediliyor…") : task.kind === "ask" ? t("Gönder") : t("Tamamladım")}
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
              <Field
                key={f.key}
                label={f.required ? f.label : t("{label} (isteğe bağlı)", { label: f.label })}
              >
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
          <p className="text-sm text-foreground-muted">{t("Gönderdikten sonra değiştirilemez.")}</p>
        </form>
      </DialogContent>
    </Dialog>
  );
}
