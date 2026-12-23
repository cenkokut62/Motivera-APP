import { Lock, LockKeyholeOpen } from "@motivera/ui/icons";
import {
  type AuditRow,
  SUPPORT_ACCESS_REQUEST,
  type SupportAccess,
  type SupportTicket,
} from "@motivera/shared";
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
  Block,
  blockBodyClass,
} from "@motivera/ui";
import { supportError, useSupportState } from "@motivera/ui/support";
import { SupportSessions } from "@motivera/ui/support-access";
import { useCallback, useEffect, useRef, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { PANEL_HOST } from "./tenants";

const PANEL_ORIGIN = import.meta.env.DEV ? "http://localhost:5175" : `https://${PANEL_HOST}`;
const untilFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

export async function loadEntries(id: string): Promise<AuditRow[] | null> {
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
    <Block
      title="Destek erişimi"
      icon={LockKeyholeOpen}
      note={
        data &&
        (data.until
          ? `Firma erişimi açtı, ${untilFmt.format(new Date(data.until))} tarihine kadar girilebilir.`
          : "Firma erişimi açmamış. Panelinde Yönetim > Destek erişimi sayfasından açabilir.")
      }
      action={
        data?.until &&
        hq.permissions.has("hq.tenants.access") && (
          <Button size="sm" onClick={() => setAsking(true)}>
            Panele gir
          </Button>
        )
      }
      bodyClassName={blockBodyClass}
    >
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
    </Block>
  );
}

/**
 * In a support ticket: the way into the firm's panel, or a message that asks the firm to open it. Shows nothing until
 * the state is known, and for a locked firm, whose panel nobody can enter.
 */
export function TicketAccess({ ticket, canManage }: { ticket: SupportTicket; canManage: boolean }) {
  const hq = useHq();
  const [door, setDoor] = useState<{ slug: string; until: string | null }>();
  const [dialog, setDialog] = useState<"enter" | "ask" | null>(null);
  const live = ticket.tenant_status === "trial" || ticket.tenant_status === "active";
  // The firm opens the door in its own panel: look again when it writes and when the person comes back to this tab.
  useEffect(() => {
    if (!live) return;
    let current = true;
    const look = () => {
      if (document.visibilityState !== "visible") return;
      void supabase
        .rpc("hq_support_door", { p_tenant_id: ticket.tenant_id })
        .maybeSingle<{ slug: string; until: string | null }>()
        .then(({ data }) => {
          if (current && data) setDoor(data);
        });
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      current = false;
      document.removeEventListener("visibilitychange", look);
    };
  }, [live, ticket.tenant_id, ticket.last_message_at]);

  if (!live || !door) return null;
  const open = door.until !== null && new Date(door.until).getTime() > Date.now();
  const mayEnter = hq.permissions.has("hq.tenants.access");
  const mayAsk = canManage && ticket.status !== "closed";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="flex items-center gap-2 text-[0.8125rem] text-foreground-muted">
        {open ? (
          <LockKeyholeOpen aria-hidden className="size-4 text-success" />
        ) : (
          <Lock aria-hidden className="size-4" />
        )}
        {open
          ? `Firma paneli ${untilFmt.format(new Date(door.until!))} tarihine kadar açık`
          : "Firma paneli destek ekibine kapalı"}
      </span>
      {open && mayEnter && (
        <Button size="sm" variant="secondary" onClick={() => setDialog("enter")}>
          Panele gir
        </Button>
      )}
      {!open && mayAsk && (
        <Button size="sm" variant="secondary" onClick={() => setDialog("ask")}>
          Erişim iste
        </Button>
      )}
      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog === "enter" && (
          <EnterDialog
            tenantId={ticket.tenant_id}
            tenantName={ticket.tenant_name}
            initialReason={`#${ticket.number} numaralı destek kaydındaki sorunu inceleme`}
            onDone={() => setDialog(null)}
          />
        )}
        {dialog === "ask" && (
          <AskDialog ticket={ticket} slug={door.slug} onDone={() => setDialog(null)} />
        )}
      </Dialog>
    </div>
  );
}

/** Sends the request as an ordinary answer, so the firm gets it like any other message (e-mail included). */
function AskDialog({
  ticket,
  slug,
  onDone,
}: {
  ticket: SupportTicket;
  slug: string;
  onDone: () => void;
}) {
  const { reload } = useSupportState();
  const [text, setText] = useState(
    SUPPORT_ACCESS_REQUEST(`https://${PANEL_HOST}/${slug}/destek-erisimi`),
  );
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string>();
  // The same id on a second try: the database writes the message once.
  const [id] = useState(() => crypto.randomUUID());

  async function send() {
    setBusy(true);
    setAlert(undefined);
    const { error } = await supabase.rpc("support_send", {
      p_ticket_id: ticket.id,
      p_hq: true,
      p_id: id,
      p_body: text,
      p_internal: false,
      p_files: [],
    });
    setBusy(false);
    if (error) return setAlert(supportError(error, "Mesaj gönderilemedi, tekrar deneyin."));
    toast.success("Erişim isteği gönderildi");
    void reload();
    onDone();
  }

  return (
    <DialogContent
      icon={LockKeyholeOpen}
      title="Firmadan panel erişimi istensin mi?"
      description={`Bu mesaj destek kaydına yanıt olarak ${ticket.tenant_name} firmasına gider. Firma erişimi açınca bu kayıtta "Panele gir" düğmesi görünür.`}
      footer={
        <>
          <DialogClose asChild>
            <Button variant="secondary">Vazgeç</Button>
          </DialogClose>
          <Button disabled={busy || !text.trim()} onClick={() => void send()}>
            {busy ? "Gönderiliyor…" : "Mesajı gönder"}
          </Button>
        </>
      }
    >
      {alert && <Alert>{alert}</Alert>}
      <Field label="Mesaj">
        {(p) => (
          <Textarea
            {...p}
            rows={8}
            maxLength={4000}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        )}
      </Field>
    </DialogContent>
  );
}

function EnterDialog({
  tenantId,
  tenantName,
  initialReason = "",
  onDone,
}: {
  tenantId: string;
  tenantName: string;
  initialReason?: string;
  onDone: () => void;
}) {
  const hq = useHq();
  const [reason, setReason] = useState(initialReason);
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
      icon={LockKeyholeOpen}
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
