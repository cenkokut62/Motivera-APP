import { Button, toast } from "@motivera/ui";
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
  pending: "Gönderim bekliyor (dakikada bir gönderilir)",
  sent: "Gönderildi",
  failed: "Gönderilemedi",
};
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });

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
    toast.success("Deneme bildirimi gönderildi", {
      description: "Telefonda 1–2 dakika içinde görünür.",
    });
    load();
  }

  return (
    <section className="flex flex-col gap-3 rounded-card border border-border bg-background p-5 sm:p-6">
      <div className="flex flex-col gap-0.5">
        <h3 className="font-heading text-sm font-semibold">Mobil bildirim denemesi</h3>
        <p className="text-[0.8125rem] text-foreground-muted">
          Telefonda giriş yapıp bildirim izni verdikten sonra cihazınız burada görünür.
        </p>
      </div>
      {devices === undefined ? (
        <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      ) : failed ? (
        <p className="text-sm text-danger">
          Cihaz listesi yüklenemedi (cihaz yok anlamına gelmez). Sayfayı yenileyip tekrar deneyin.
        </p>
      ) : devices.length === 0 ? (
        <p className="text-sm">Kayıtlı cihaz yok. Telefonda giriş yapıp bildirim iznini verin.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {devices.map((d, i) => (
            <li key={i}>
              {d.platform === "ios" ? "iPhone / iPad" : "Android"} · son görülme{" "}
              {dateFmt.format(new Date(d.updated_at))}
            </li>
          ))}
        </ul>
      )}
      {last && (
        <p className="text-[0.8125rem] text-foreground-muted">
          Son bildirim: {STATUS[last.status] ?? last.status}
          {last.last_error ? ` (${last.last_error})` : ""} ·{" "}
          {dateFmt.format(new Date(last.created_at))}
        </p>
      )}
      <div>
        <Button size="sm" variant="secondary" onClick={() => void send()} disabled={busy}>
          Deneme bildirimi gönder
        </Button>
      </div>
    </section>
  );
}
