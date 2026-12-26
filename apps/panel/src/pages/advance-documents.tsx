import { dateLocale, t } from "@motivera/ui/i18n";
import { contentProblem } from "@motivera/shared";
import { Alert, Button, Checkbox, Input, Row, Rows, toast } from "@motivera/ui";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import {
  ACCEPTED,
  type DocumentState,
  documentLine,
  EXTENSIONS,
  fileProblem,
  toBase64,
  toBlob,
} from "./advance-documents-state";

const day = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });

/** The supporting document of an emergency advance, for whoever may see the request. Renders nothing for others. */
export function AdvanceDocuments({ id, onChange }: { id: string; onChange?: () => void }) {
  const [state, setState] = useState<DocumentState | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error: e } = await supabase.rpc("advance_document_state", { p_run_id: id });
    // Most requests are not emergency advances: the answer is then empty.
    setState(e ? null : (data as unknown as DocumentState | null));
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!state) return null;
  const needsConsent = state.can_upload && !state.consent?.given;

  async function run(
    call: PromiseLike<{ error: { message: string; code?: string } | null }>,
    done: string,
  ) {
    setBusy(true);
    setError(undefined);
    const { error: e } = await call;
    setBusy(false);
    if (e) {
      // 22023 and 55000 carry a Turkish sentence written for the person.
      return setError(e.code === "22023" || e.code === "55000" ? e.message : t("İşlem yapılamadı"));
    }
    toast.success(done);
    await load();
    onChange?.();
  }

  async function upload(file: File) {
    const problem = fileProblem(file) ?? (await contentProblem(file, file.name));
    if (problem) return setError(problem);
    await run(
      supabase.rpc("add_advance_document", {
        p_run_id: state!.run_id,
        p_mime: file.type,
        p_content: await toBase64(file),
        p_consent_version: state!.consent?.version,
      }),
      t("Belge yüklendi"),
    );
  }

  async function download(docId: string) {
    const { data, error: e } = await supabase.rpc("open_advance_document", { p_id: docId });
    if (e) return setError(t("Belge açılamadı. Rıza geri alınmış ya da yetkiniz yok."));
    const { mime, content } = data as unknown as { mime: string; content: string };
    const url = URL.createObjectURL(toBlob(content, mime));
    const link = document.createElement("a");
    link.href = url;
    link.download = `avans-belgesi.${EXTENSIONS[mime] ?? "bin"}`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="flex flex-col gap-3 border-t border-border pt-3">
      <h3 className="text-sm font-semibold">{t("Destekleyici belge")}</h3>
      <p className="text-sm text-foreground-muted">
        {documentLine(state, day.format(new Date(`${state.due_on}T12:00:00`)))}
      </p>
      {error && <Alert tone="danger">{error}</Alert>}
      {state.documents.length > 0 && (
        <Rows>
          {state.documents.map((d, i) => (
            <Row
              key={d.id}
              title={t("Belge {x}", { x: i + 1 })}
              detail={`${day.format(new Date(d.created_at))} · ${Math.ceil(d.size / 1024)} KB`}
            >
              <span className="flex gap-2">
                <Button variant="secondary" onClick={() => void download(d.id)}>
                  {t("İndir")}
                </Button>
                {state.can_delete && (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        supabase.rpc("remove_advance_document", { p_id: d.id }),
                        t("Belge silindi"),
                      )
                    }
                  >
                    {t("Sil")}
                  </Button>
                )}
              </span>
            </Row>
          ))}
        </Rows>
      )}
      {needsConsent && state.consent && (
        <div className="flex flex-col gap-2">
          <p className="max-h-40 overflow-y-auto rounded-control bg-surface-muted p-3 text-sm whitespace-pre-line">
            {state.consent.body}
          </p>
          <label className="flex items-start gap-2.5 text-sm">
            <Checkbox checked={accepted} onCheckedChange={(on) => setAccepted(on === true)} />
            {t("Metni okudum, belgemin işlenmesine açık rıza veriyorum.")}
          </label>
        </div>
      )}
      {state.can_upload && state.documents.length < 3 && (
        <label className="flex flex-col gap-1 text-sm">
          {t("Belge ekle (PDF ya da fotoğraf, en çok 5 MB)")}
          <Input
            type="file"
            accept={ACCEPTED}
            disabled={busy || (needsConsent && !accepted)}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void upload(file);
            }}
          />
        </label>
      )}
      {state.own && state.consent?.given && (
        <Button
          variant="ghost"
          className="self-start"
          disabled={busy}
          onClick={() =>
            void run(
              supabase.rpc("withdraw_advance_consent", { p_tenant_id: state.tenant_id }),
              t("Rıza geri alındı, belgeleriniz silindi"),
            )
          }
        >
          {t("Rızamı geri al ve belgelerimi sil")}
        </Button>
      )}
    </section>
  );
}
