import type { AuditRow, SupportAccess } from "@motivera/shared";
import {
  Alert,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  Field,
  Input,
  Textarea,
  toast,
} from "@motivera/ui";
import { SupportSessions } from "@motivera/ui/support-access";
import { useCallback, useEffect, useRef, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { PANEL_HOST } from "./tenants";

const PANEL_ORIGIN = import.meta.env.DEV ? "http://localhost:5175" : `https://${PANEL_HOST}`;
const untilFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

async function loadEntries(id: string): Promise<AuditRow[] | null> {
  const { data, error } = await supabase.rpc("support_session_entries", { p_session_id: id });
  if (error) return null;
  return (data as (AuditRow & { detail: object | null })[]).map((r) => ({ ...r, ...r.detail }));
}

/** Resolves once the opened panel tab listens; false when it never does. */
function panelReady(tab: Window): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      resolve(ok);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source === tab && e.origin === PANEL_ORIGIN && e.data?.type === "support-ready")
        done(true);
    };
    const timer = setTimeout(() => done(false), 25_000);
    window.addEventListener("message", onMessage);
  });
}

/** On the firm's page: whether the firm lets the team in, the way in (doc §22.3), and earlier visits. */
export function SupportAccessCard({
  tenantId,
  tenantName,
}: {
  tenantId: string;
  tenantName: string;
}) {
  const hq = useHq();
  const [data, setData] = useState<SupportAccess | null>();
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    const { data: d, error } = await supabase.rpc("support_access", { p_tenant_id: tenantId });
    setData(error ? null : (d as SupportAccess));
  }, [tenantId]);
  useEffect(() => {
    void load();
  }, [load, hq.revision]);

  return (
    <section
      aria-labelledby="destek-erisimi"
      className="flex flex-col gap-4 rounded-card border border-border bg-background p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex flex-col gap-1">
          <h2 id="destek-erisimi" className="font-heading text-base font-semibold">
            Destek erişimi
          </h2>
          {data && (
            <p className="text-sm text-foreground-muted">
              {data.until
                ? `Firma erişimi açtı, ${untilFmt.format(new Date(data.until))} tarihine kadar girilebilir.`
                : "Firma erişimi açmamış. Panelinde Yönetim > Destek erişimi sayfasından açabilir."}
            </p>
          )}
        </div>
        {data?.until && hq.permissions.has("hq.tenants.access") && (
          <Button size="sm" onClick={() => setAsking(true)}>
            Panele gir
          </Button>
        )}
      </div>
      {data === null && (
        <Alert title="Destek erişimi yüklenemedi">
          Bağlantınızı kontrol edip sayfayı yenileyin.
        </Alert>
      )}
      {data && <SupportSessions sessions={data.sessions} loadEntries={loadEntries} />}
      <Dialog open={asking} onOpenChange={setAsking}>
        {asking && (
          <EnterDialog
            tenantId={tenantId}
            tenantName={tenantName}
            onDone={() => {
              setAsking(false);
              void load();
            }}
          />
        )}
      </Dialog>
    </section>
  );
}

function EnterDialog({
  tenantId,
  tenantName,
  onDone,
}: {
  tenantId: string;
  tenantName: string;
  onDone: () => void;
}) {
  const hq = useHq();
  const [reason, setReason] = useState("");
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<{ reason?: string; name?: string }>({});
  const [alert, setAlert] = useState<string>();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  async function enter() {
    if (running.current) return;
    const next = {
      reason: reason.trim().length < 10 ? "En az 10 karakterlik bir gerekçe yazın" : undefined,
      name: !hq.fullName && name.trim().length < 3 ? "Adınızı ve soyadınızı yazın" : undefined,
    };
    setErrors(next);
    setAlert(undefined);
    if (next.reason || next.name) return;
    // Before anything async: browsers only open a tab straight from the click. The panel needs its opener.
    const tab = window.open(`${PANEL_ORIGIN}/_destek`, "_blank");
    if (!tab)
      return setAlert(
        "Tarayıcınız yeni sekmeyi engelledi. Bu site için açılır pencerelere izin verin.",
      );
    running.current = true;
    setBusy(true);
    const ready = panelReady(tab);
    const problem = await start(tab, ready);
    running.current = false;
    setBusy(false);
    if (problem) {
      tab.close();
      return setAlert(problem);
    }
    toast.success("Destek oturumu yeni sekmede açıldı");
    if (!hq.fullName) hq.refresh();
    onDone();
  }

  /** Returns what went wrong, or nothing. */
  async function start(tab: Window, ready: Promise<boolean>): Promise<string | undefined> {
    if (!hq.fullName) {
      const { error } = await supabase.auth.updateUser({ data: { full_name: name.trim() } });
      if (error) return "Adınız kaydedilemedi, tekrar deneyin.";
    }
    if (!(await ready)) return "Panel sekmesi açılamadı, tekrar deneyin.";
    // A fresh token, so that the session gets its full hour. The refresh token stays here.
    const { data: auth, error: authError } = await supabase.auth.refreshSession();
    if (authError || !auth.session) return "Oturumunuz yenilenemedi. Çıkış yapıp yeniden girin.";
    const { data, error } = await supabase
      .rpc("hq_start_support_session", { p_tenant_id: tenantId, p_reason: reason.trim() })
      .maybeSingle<{ id: string; slug: string; ends_at: string }>();
    if (error?.code === "55000") return "Firma destek erişimini kapatmış.";
    if (error?.code === "42501") return "Firma paneline girme yetkiniz yok.";
    if (error || !data) return "Destek oturumu açılamadı, tekrar deneyin.";
    tab.postMessage(
      {
        type: "support-session",
        token: auth.session.access_token,
        sessionId: data.id,
        slug: data.slug,
        endsAt: data.ends_at,
      },
      PANEL_ORIGIN,
    );
  }

  return (
    <DialogContent
      title={`${tenantName} paneline girilsin mi?`}
      description="Panel yeni sekmede açılır ve en çok 1 saat açık kalır. Daha uzun sürerse yeni bir gerekçeyle girersiniz."
      footer={
        <>
          <DialogClose asChild>
            <Button variant="secondary">Vazgeç</Button>
          </DialogClose>
          <Button disabled={busy} onClick={() => void enter()}>
            {busy ? "Açılıyor…" : "Panele gir"}
          </Button>
        </>
      }
    >
      {alert && <Alert>{alert}</Alert>}
      {!hq.fullName && (
        <Field label="Adınız ve soyadınız" error={errors.name} hint="Firma bu adı görür.">
          {(p) => (
            <Input
              {...p}
              autoComplete="name"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
      )}
      <Field
        label="Gerekçe"
        error={errors.reason}
        hint="Firma bu metni görür. Çalışanlar hakkında kişisel bilgi yazmayın."
      >
        {(p) => (
          <Textarea
            {...p}
            rows={3}
            maxLength={500}
            placeholder="Örn. 1042 numaralı destek kaydındaki izin bakiyesi hatasını inceleme"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm text-foreground-muted">
        <li>Firma, girişinizi bildirimle öğrenir. Açtığınız sayfaları ve işlemlerinizi görür.</li>
        <li>Kimlik, ücret, sağlık, disiplin ve kişisel bilgiler ile belgeler kapalıdır.</li>
        <li>HQ oturumunuzu kapatırsanız destek oturumu da biter.</li>
      </ul>
    </DialogContent>
  );
}
