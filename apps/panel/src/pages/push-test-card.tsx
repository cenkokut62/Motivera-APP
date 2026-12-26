import { dateLocale, t } from "@motivera/ui/i18n";
import { Smartphone } from "@motivera/ui/icons";
import { Button, toast, Block, blockBodyClass } from "@motivera/ui";
import { useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

interface Device {
  platform: string;
  updated_at: string;
}
interface LastPush {
  status: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
  kind: string;
}

const STATUS: Record<string, string> = {
  pending: t("Gönderim bekliyor"),
  sent: t("Gönderildi"),
  failed: t("Gönderilemedi"),
};
const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium", timeStyle: "short" });

/** Profile card for testing mobile push: own devices, a test notification and the last push's state. */
export function PushTestCard() {
  const panel = usePanel();
  const [devices, setDevices] = useState<Device[]>();
  const [last, setLast] = useState<LastPush | null>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    supabase.rpc("my_push_devices").then(({ data, error }) => {
      if (error) setFailed(true);
      setDevices((data as Device[] | null) ?? []);
    });
    supabase
      .rpc("my_last_push", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setLast(((data as LastPush[] | null) ?? [])[0] ?? null));
  }, [panel.tenantId]);
  useEffect(load, [load]);

  async function send() {
    setBusy(true);
    const { error } = await supabase.rpc("send_test_notification", { p_tenant_id: panel.tenantId });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("Deneme bildirimi gönderildi"), {
      description: t("Telefonda birkaç saniye içinde görünür."),
    });
    load();
  }

  return (
    <Block
      title={t("Mobil bildirim denemesi")}
      icon={Smartphone}
      note={t("Telefonda giriş yapıp bildirim izni verdikten sonra cihazınız burada görünür.")}
      bodyClassName={blockBodyClass}
    >
      {devices === undefined ? (
        <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
      ) : failed ? (
        <p className="text-sm text-danger">
          {t(
            "Cihaz listesi yüklenemedi (cihaz yok anlamına gelmez). Sayfayı yenileyip tekrar deneyin.",
          )}
        </p>
      ) : devices.length === 0 ? (
        <p className="text-sm">
          {t("Kayıtlı cihaz yok. Telefonda giriş yapıp bildirim iznini verin.")}
        </p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {devices.map((d, i) => (
            <li key={i}>
              {d.platform === "ios" ? "iPhone / iPad" : "Android"} ·{" "}
              {t("son görülme {date}", { date: dateFmt.format(new Date(d.updated_at)) })}
            </li>
          ))}
        </ul>
      )}
      {last && (
        <p className="text-[0.8125rem] text-foreground-muted">
          {t("Son bildirim:")} {STATUS[last.status] ?? last.status}
          {last.last_error ? ` (${last.last_error})` : ""} ·{" "}
          {dateFmt.format(new Date(last.created_at))}
        </p>
      )}
      <div>
        <Button size="sm" variant="secondary" onClick={() => void send()} disabled={busy}>
          {t("Deneme bildirimi gönder")}
        </Button>
      </div>
    </Block>
  );
}
