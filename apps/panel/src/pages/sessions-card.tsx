import {
  Badge,
  Block,
  Button,
  ConfirmDialog,
  Row,
  Rows,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { Smartphone } from "@motivera/ui/icons";
import { Monitor } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { deviceName } from "../lib/device-name";
import { supabase } from "../lib/supabase";

interface Session {
  id: string;
  created_at: string;
  last_seen_at: string;
  user_agent: string | null;
  is_current: boolean;
}

const fmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

/** Profilim: where the person's account is signed in, panel and mobile, and signing the others out. */
export function SessionsCard() {
  /** undefined while loading. */
  const [sessions, setSessions] = useState<Session[]>();
  /** A session, or "others". */
  const [ending, setEnding] = useState<Session | "others" | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("my_sessions");
    if (data) setSessions(data as Session[]);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function end() {
    if (!ending) return;
    setBusy(true);
    const { error } =
      ending === "others"
        ? await supabase.rpc("end_other_sessions")
        : await supabase.rpc("end_session", { p_session_id: ending.id });
    setBusy(false);
    if (error) return void toast.error("Oturum kapatılamadı", { description: "Tekrar deneyin." });
    setEnding(null);
    toast.success(ending === "others" ? "Diğer oturumlar kapatıldı" : "Oturum kapatıldı");
    void load();
  }

  if (!sessions) return null;
  const others = sessions.filter((s) => !s.is_current).length;
  return (
    <Block
      title="Açık oturumlar"
      icon={Monitor}
      note="Tanımadığınız bir cihaz görürseniz oturumunu kapatın ve şifrenizi değiştirin."
      bodyClassName={blockBodyClass}
      action={
        others > 0 ? (
          <Button size="sm" variant="secondary" onClick={() => setEnding("others")}>
            Diğerlerini kapat
          </Button>
        ) : undefined
      }
    >
      <Rows>
        {sessions.map((s) => {
          const device = deviceName(s.user_agent);
          const Icon = device.phone ? Smartphone : Monitor;
          return (
            <Row
              key={s.id}
              lead={<Icon aria-hidden className="size-5 shrink-0 text-foreground-muted" />}
              title={device.name}
              detail={`Son kullanım ${fmt.format(new Date(s.last_seen_at))}`}
            >
              {s.is_current ? (
                <Badge tone="success">Bu cihaz</Badge>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setEnding(s)}>
                  Kapat
                </Button>
              )}
            </Row>
          );
        })}
      </Rows>
      <ConfirmDialog
        open={ending !== null}
        onOpenChange={(o) => !busy && !o && setEnding(null)}
        icon={<Monitor />}
        title={ending === "others" ? "Diğer oturumlar kapatılsın mı?" : "Bu oturum kapatılsın mı?"}
        points={[
          "O cihazda yeniden şifreyle giriş istenir.",
          "Açık kalan ekran en geç bir saat içinde kapanır; bildirim gitmesi hemen durur.",
        ]}
        confirmLabel={ending === "others" ? "Diğerlerini kapat" : "Oturumu kapat"}
        busy={busy}
        onConfirm={() => void end()}
      />
    </Block>
  );
}
