import { t } from "@motivera/ui/i18n";
import { Alert, Badge, Button, Dialog, DialogContent, IconTile, Switch } from "@motivera/ui";
import { Eye } from "@motivera/ui/icons";
import { useState } from "react";
import { supabase } from "../../lib/supabase";
import { RequestFields } from "../request-fields";
import { type FormField, cleanValues } from "../request-form";
import { Pick } from "./controls";
import type { FlowDef, RunStep } from "./flow-model";
import { CHANNEL, OUTCOME, humanize } from "./flow-text";
import type { FormDef } from "./form-model";
import { stepIcon } from "./step-icons";

interface Result {
  error?: string;
  status?: string;
  outcome?: string | null;
  steps?: (RunStep & { type: string })[];
  messages?: { channel: string; template: string }[];
  notifications?: string[];
}

const STATUS: Record<string, string> = {
  failed: t("Akış durdu"),
  waiting: t("Bekliyor"),
  running: t("Sürüyor"),
  cancelled: t("İptal edildi"),
};
/** What the sent messages are about, by the template the engine uses. */
const MESSAGE: Record<string, string> = {
  approval_requested: t("onay isteği"),
  approval_reminder: t("onay hatırlatması"),
  task_assigned: t("yeni görev"),
  flow_webhook: t("bilgi gönderimi (denemede gönderilmez)"),
  flow_document: t("belge (denemede üretilmez)"),
  flow_failed: t("akış durdu uyarısı"),
  approval_decided: "talebin sonucu",
  rules_rejected: "talebin sonucu",
  request_completed: "talebin sonucu",
  exception_offered: "istisna teklifi",
  flow_message: t("sizin yazdığınız mesaj"),
};

/** Dry run of the open draft with a sample person and form values (doc §8.4). Nothing is saved or sent. */
export function TestDialog({
  flowId,
  def,
  people,
  titles,
  onShow,
  onClose,
}: {
  flowId: string;
  def: FlowDef;
  people: { id: string; name: string }[];
  titles: Record<string, string>;
  /** Draws the path of the last run on the canvas. */
  onShow: (path: RunStep[]) => void;
  onClose: () => void;
}) {
  const form = def.form as FormDef | undefined;
  const fields = (form?.fields ?? []).filter(
    (f) => f.type !== "person" && f.type !== "file",
  ) as FormField[];
  const [who, setWho] = useState(people[0]?.id ?? "");
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [dec, setDec] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const deciders = Object.entries(def.nodes).filter(
    ([, n]) => n.type === "approval" || (n.type === "rules" && n.exception),
  );

  async function run() {
    setBusy(true);
    const { data, error } = await supabase.rpc("test_flow", {
      p_flow_id: flowId,
      p_def: def as never,
      p_employee: who,
      p_input: cleanValues(fields, values) as never,
      p_decisions: dec,
    });
    setRes(error ? { error: error.message } : (data as Result));
    setBusy(false);
  }

  const messages = [
    ...new Set(
      // A push repeats the in-app notification, so it is not listed twice.
      [
        ...(res?.messages ?? []).filter((m) => m.channel !== "push"),
        ...(res?.notifications ?? []).map((template) => ({ channel: "app", template })),
      ].map(
        (m) => `${CHANNEL[m.channel] ?? t("Mesaj")}: ${MESSAGE[m.template] ?? t("bilgilendirme")}`,
      ),
    ),
  ];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Eye}
        className="sm:max-w-xl"
        title={t("Akışı dene")}
        description={t(
          "Seçtiğiniz kişi talep açmış gibi çalışır. Gerçek talep, bildirim ya da mesaj oluşmaz.",
        )}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Kapat", undefined, "close")}
            </Button>
            <Button onClick={() => void run()} disabled={busy || !who}>
              {busy ? t("Deneniyor…") : t("Dene")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Pick
            label={t("Talep eden kişi")}
            value={who}
            options={people.map((p): [string, string] => [p.id, p.name])}
            onChange={setWho}
          />
          <RequestFields fields={fields} values={values} onChange={setValues} />
          {deciders.length > 0 && (
            <fieldset className="flex flex-col gap-2.5">
              <legend className="mb-2 text-sm font-medium">{t("Kararlar")}</legend>
              {deciders.map(([id, n]) => (
                <label key={id} className="flex items-center gap-2.5 text-sm">
                  <Switch
                    checked={dec[id] ?? n.type !== "rules"}
                    onCheckedChange={(c) => setDec({ ...dec, [id]: c })}
                  />
                  {n.type === "approval"
                    ? t("{step}: onaylansın", { step: titles[id] ?? "" })
                    : t("{step}: şart sağlanmazsa istisna istensin", { step: titles[id] ?? "" })}
                </label>
              ))}
            </fieldset>
          )}
          {res?.error && (
            <Alert tone="danger" title={t("Denenemedi")}>
              {humanize(res.error, titles, form)}
            </Alert>
          )}
          {res && !res.error && (
            <section
              aria-label={t("Sonuç")}
              className="flex flex-col gap-3 rounded-card border border-border p-4 text-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">{t("Talebin izlediği yol")}</h3>
                <Badge
                  tone={res.outcome === "rejected" ? "danger" : res.outcome ? "success" : "warning"}
                >
                  {OUTCOME[res.outcome ?? ""] ?? STATUS[res.status ?? ""] ?? t("Tamamlanmadı")}
                </Badge>
              </div>
              <ol className="flex flex-col gap-2">
                {(res.steps ?? []).map((s, i) => {
                  const n = def.nodes[s.node];
                  return (
                    <li key={i} className="flex items-center gap-2.5">
                      {n && <IconTile icon={stepIcon(n)} />}
                      {titles[s.node] ?? t("Adım")}
                    </li>
                  );
                })}
              </ol>
              {!!res.steps?.length && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="self-start"
                  onClick={() => onShow(res.steps!)}
                >
                  {t("Tuvalde göster")}
                </Button>
              )}
              {messages.length > 0 && (
                <p className="text-foreground-muted">
                  {t("Gerçek talepte şunlar da gider: {list}.", { list: messages.join(", ") })}
                </p>
              )}
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
