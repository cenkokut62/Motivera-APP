import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Alert,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  toast,
} from "@motivera/ui";
import { Send, Trash2 } from "@motivera/ui/icons";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { usePanel } from "../../lib/panel";
import { supabase } from "../../lib/supabase";

export interface Endpoint {
  id: string;
  name: string;
  host: string;
  url: string | null;
  last_ok_at: string | null;
  last_error: string | null;
  last_error_at: string | null;
}

const ERRORS: Record<string, string> = {
  blocked_address: t("adres dışarıya açık değil"),
  timeout: t("10 saniyede yanıt vermedi"),
  unreachable: t("adrese ulaşılamadı"),
};
const when = (v: string) =>
  new Date(v).toLocaleString(dateLocale(), { dateStyle: "medium", timeStyle: "short" });

/** What happened the last time something was sent. */
function state(e: Endpoint) {
  if (e.last_error && e.last_error_at)
    return t("Son deneme başarısız ({when}): {reason}", {
      when: when(e.last_error_at),
      reason: ERRORS[e.last_error] ?? e.last_error.replace("http_", `${t("yanıt kodu")} `),
    });
  return e.last_ok_at
    ? t("Son gönderim {when}", { when: when(e.last_ok_at) })
    : t("Henüz gönderim olmadı");
}

/** The addresses flows may send to. The owner alone opens this. */
export function WebhooksDialog({ onClose }: { onClose: () => void }) {
  const panel = usePanel();
  const [items, setItems] = useState<Endpoint[] | null>(null);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Endpoint | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    supabase.rpc("webhook_endpoints", { p_tenant_id: panel.tenantId }).then(({ data, error }) => {
      if (error) setError(t("Adresler yüklenemedi."));
      setItems(data as Endpoint[] | null);
    });
  }, [panel.tenantId]);
  useEffect(load, [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.rpc("add_webhook_endpoint", {
      p_tenant_id: panel.tenantId,
      p_name: name,
      p_url: url,
    });
    setBusy(false);
    if (error) return setError(error.code === "22023" ? error.message : t("Adres eklenemedi."));
    setSecret((data as { secret: string }).secret);
    setName("");
    setUrl("");
    load();
  }

  async function remove(item: Endpoint) {
    const { error } = await supabase.rpc("delete_webhook_endpoint", { p_id: item.id });
    setRemoving(null);
    if (error) return setError(error.code === "22023" ? error.message : t("Adres silinemedi."));
    load();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Send}
        className="sm:max-w-xl"
        title={t("Webhook adresleri")}
        description={t("Akışlar, seçtiğiniz bilgileri yalnızca bu adreslere gönderebilir.")}
      >
        <div className="flex flex-col gap-4">
          {error && <Alert tone="danger">{error}</Alert>}
          {secret && (
            <div className="flex flex-col gap-2 rounded-card border border-border bg-surface p-3 text-sm">
              <p>
                {t(
                  "İmza anahtarı yalnızca şimdi görünür. Alan sistemde saklayın. İstekler Standard Webhooks biçiminde imzalanır (webhook-id, webhook-timestamp, webhook-signature başlıkları); yazılımcınız bu anahtarla doğrular.",
                )}
              </p>
              <code className="break-all font-mono text-[0.8125rem]">{secret}</code>
              <Button
                variant="secondary"
                className="self-start"
                onClick={() =>
                  navigator.clipboard.writeText(secret).then(() => toast(t("Anahtar kopyalandı")))
                }
              >
                {t("Kopyala")}
              </Button>
            </div>
          )}
          {items?.map((e) => (
            <div
              key={e.id}
              className="flex items-start gap-3 rounded-card border border-border p-3"
            >
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">{e.name}</p>
                <p className="break-all text-foreground-muted">{e.url ?? e.host}</p>
                <p className="text-[0.8125rem] text-foreground-muted">{state(e)}</p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${e.name} adresini sil`}
                onClick={() => setRemoving(e)}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <form onSubmit={add} className="flex flex-col gap-3 border-t border-border pt-4">
            <Field label={t("Adı")}>
              {(p) => (
                <Input
                  {...p}
                  required
                  maxLength={60}
                  placeholder={t("Muhasebe programı")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
            <Field label={t("Adres")}>
              {(p) => (
                <Input
                  {...p}
                  required
                  type="url"
                  maxLength={500}
                  placeholder={t("https://ornek.com.tr/motivera")}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              )}
            </Field>
            <Button type="submit" className="self-start" disabled={busy}>
              {busy ? t("Ekleniyor…") : t("Adres ekle")}
            </Button>
          </form>
        </div>
      </DialogContent>
      {removing && (
        <ConfirmDialog
          icon={<Trash2 />}
          open
          onOpenChange={(o) => !o && setRemoving(null)}
          title={t("Bu adres silinsin mi?")}
          points={[t("{name} adresine artık gönderim yapılmaz.", { name: removing.name })]}
          confirmLabel={t("Sil")}
          onConfirm={() => remove(removing)}
        />
      )}
    </Dialog>
  );
}
