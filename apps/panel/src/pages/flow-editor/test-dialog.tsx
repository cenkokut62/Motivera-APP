import { Alert, Badge, Button, Dialog, DialogContent, Field, Input, Switch } from "@motivera/ui";
import { useState } from "react";
import { supabase } from "../../lib/supabase";
import { ExpenseLinesInput } from "../expense-lines";
import { type ExpenseLine, cleanValues } from "../request-form";
import type { FlowDef } from "./flow-model";
import type { FormDef } from "./form-model";
import { Pick } from "./node-forms";

interface Result {
  error?: string;
  status?: string;
  outcome?: string | null;
  steps?: { node: string; type: string }[];
  messages?: { channel: string; template: string }[];
  notifications?: string[];
}

const OUTCOME: Record<string, string> = {
  approved: "Onaylandı",
  rejected: "Reddedildi",
  completed: "Tamamlandı",
};

/** Dry run of the open draft with a sample person and form values (doc §8.4). Nothing is saved or sent. */
export function TestDialog({
  flowId,
  def,
  people,
  onClose,
}: {
  flowId: string;
  def: FlowDef;
  people: { id: string; name: string }[];
  onClose: () => void;
}) {
  const fields = ((def.form as FormDef | undefined)?.fields ?? []).filter(
    (f) => f.type !== "person" && f.type !== "file",
  );
  const [who, setWho] = useState(people[0]?.id ?? "");
  const [values, setValues] = useState<Record<string, string>>({});
  const [lines, setLines] = useState<Record<string, ExpenseLine[]>>({});
  const [dec, setDec] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const deciders = Object.entries(def.nodes).filter(
    ([, n]) => n.type === "approval" || (n.type === "rules" && n.exception),
  );

  async function run() {
    setBusy(true);
    const input: Record<string, unknown> = {};
    Object.assign(
      input,
      cleanValues(
        fields.filter((f) => f.type === "expense_lines"),
        lines,
      ),
    );
    for (const f of fields) {
      const v = values[f.key];
      if (v === undefined || v === "") continue;
      input[f.key] =
        f.type === "number" || f.type === "money"
          ? Number(v)
          : f.type === "date_range"
            ? { from: v.split("/")[0], to: v.split("/")[1] }
            : f.type === "consent"
              ? v === "true"
              : v;
    }
    const { data, error } = await supabase.rpc("test_flow", {
      p_flow_id: flowId,
      p_def: def,
      p_employee: who,
      p_input: input,
      p_decisions: dec,
    });
    setRes(error ? { error: error.message } : (data as Result));
    setBusy(false);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="max-w-xl"
        title="Akışı dene"
        description="Taslak, seçtiğiniz kişi ve örnek değerlerle çalıştırılır. Hiçbir talep, bildirim, e-posta veya SMS oluşmaz."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Kapat
            </Button>
            <Button onClick={() => void run()} disabled={busy || !who}>
              {busy ? "Deneniyor…" : "Dene"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Pick
            label="Talep eden kişi"
            value={who}
            options={people.map((p): [string, string] => [p.id, p.name])}
            onChange={setWho}
          />
          {fields.map((f) =>
            f.type === "expense_lines" ? (
              <ExpenseLinesInput
                key={f.key}
                field={f}
                value={lines[f.key]}
                onChange={(update) => setLines((all) => ({ ...all, [f.key]: update(all[f.key]) }))}
              />
            ) : (
              <Field
                key={f.key}
                label={f.label}
                hint={
                  f.type === "date_range"
                    ? "2026-01-05/2026-01-09"
                    : f.type === "date"
                      ? "2026-01-05"
                      : undefined
                }
              >
                {(p) =>
                  f.type === "consent" ? (
                    <Switch
                      id={p.id}
                      checked={values[f.key] === "true"}
                      onCheckedChange={(c) => setValues({ ...values, [f.key]: c ? "true" : "" })}
                    />
                  ) : (
                    <Input
                      {...p}
                      value={values[f.key] ?? ""}
                      onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                    />
                  )
                }
              </Field>
            ),
          )}
          {deciders.map(([id, n]) => (
            <label key={id} className="flex items-center gap-2 text-sm">
              <Switch
                checked={dec[id] ?? n.type !== "rules"}
                onCheckedChange={(c) => setDec({ ...dec, [id]: c })}
              />
              {n.type === "approval"
                ? `Onaylayan "${id}" adımında onaylasın`
                : `"${id}" adımında kişi istisna istesin`}
            </label>
          ))}
          {res?.error && (
            <Alert tone="danger" title="Denenemedi">
              {res.error}
            </Alert>
          )}
          {res && !res.error && (
            <div className="flex flex-col gap-2 rounded-card border border-border p-3 text-sm">
              <div className="flex items-center gap-2">
                <Badge
                  tone={res.outcome === "rejected" ? "danger" : res.outcome ? "success" : "warning"}
                >
                  {res.outcome ? (OUTCOME[res.outcome] ?? res.outcome) : `Durum: ${res.status}`}
                </Badge>
              </div>
              <ol className="list-decimal pl-5">
                {(res.steps ?? []).map((s, i) => (
                  <li key={i}>{s.node}</li>
                ))}
              </ol>
              {(res.messages?.length ?? 0) > 0 && (
                <p className="text-foreground-muted">
                  Gidecek mesajlar (gönderilmedi):{" "}
                  {res.messages!.map((m) => `${m.channel}: ${m.template}`).join(", ")}
                </p>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
