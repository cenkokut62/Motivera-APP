import {
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUS,
  type SupportTemplate,
  type SupportTicket,
  listTime,
} from "@motivera/shared";
import {
  Alert,
  Button,
  EmptyState,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  toast,
} from "@motivera/ui";
import {
  SupportList,
  SupportStatusBadge,
  SupportThread,
  supportError,
  useSupportState,
} from "@motivera/ui/support";
import { ArrowLeft } from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import { TicketAccess } from "./support-access";
import { STATUS, type Tenant } from "./tenants";

type View = "mine" | "unassigned" | "all";
const VIEWS: Record<View, string> = { mine: "Bana atanan", unassigned: "Atanmamış", all: "Tümü" };
const low = (s: string) => s.toLocaleLowerCase("tr-TR");
const RANK = { urgent: 0, high: 1, normal: 2, low: 3 };

/** Waiting for the team first: by priority, then who has waited longest. The rest by last message. */
function byNeed(a: SupportTicket, b: SupportTicket) {
  const open = Number(b.status === "open") - Number(a.status === "open");
  if (open !== 0) return open;
  if (a.status !== "open") return Date.parse(b.last_message_at) - Date.parse(a.last_message_at);
  return (
    RANK[a.priority] - RANK[b.priority] ||
    Date.parse(a.waiting_since ?? a.created_at) - Date.parse(b.waiting_since ?? b.created_at)
  );
}

/** /destek/:ticketId? — tickets of every firm on the left, the open one on the right. */
export function SupportPage() {
  const hq = useHq();
  const { ticketId } = useParams();
  const support = useSupportState();
  const { tickets, failed, reload } = support;
  const canManage = hq.permissions.has("hq.support.manage");
  const [view, setView] = useState<View>(canManage ? "mine" : "all");
  const [finished, setFinished] = useState(false);
  const [query, setQuery] = useState("");

  if (!canManage && !hq.permissions.has("hq.support.view"))
    return (
      <Page title="Destek">
        <p className="text-sm text-foreground-muted">
          Destek kayıtlarını görüntüleme yetkiniz yok.
        </p>
      </Page>
    );

  const q = low(query.trim());
  const inView = (t: SupportTicket, v: View) =>
    v === "all" || (v === "mine" ? t.assignee_id === hq.userId : !t.assignee_id);
  const isDone = (t: SupportTicket) => t.status === "resolved" || t.status === "closed";
  const shown = (tickets ?? [])
    .filter(
      (t) =>
        inView(t, view) &&
        isDone(t) === finished &&
        (!q || low(`${t.number} ${t.subject} ${t.tenant_name} ${t.opener_name ?? ""}`).includes(q)),
    )
    .sort(byNeed);
  const ticket = tickets?.find((t) => t.id === ticketId);

  return (
    <div className="mx-auto h-[calc(100dvh-3.5rem)] min-h-96 w-full max-w-[90rem] p-3 md:h-auto md:flex-1">
      <h1 className="sr-only">Destek</h1>
      <div className="flex h-full overflow-hidden rounded-shell bg-background shadow-(--shadow-shell) ring-1 ring-border/70">
        <div
          className={cn(
            "min-h-0 w-full shrink-0 flex-col border-border lg:flex lg:w-[22.5rem] lg:border-r",
            ticketId ? "hidden" : "flex",
          )}
        >
          <div className="flex flex-col gap-3 p-3">
            <div role="group" aria-label="Kimin kayıtları" className="flex gap-1">
              {(Object.keys(VIEWS) as View[]).map((v) => {
                const waiting = (tickets ?? []).filter(
                  (t) => t.status === "open" && inView(t, v),
                ).length;
                return (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={view === v}
                    onClick={() => setView(v)}
                    className={cn(
                      "flex h-9 items-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-medium transition-colors duration-(--duration-micro)",
                      view === v
                        ? "bg-accent-soft text-on-accent-soft"
                        : "text-foreground-muted hover:bg-surface-muted",
                    )}
                  >
                    {VIEWS[v]}
                    {waiting > 0 && (
                      <span className="text-xs tabular-nums opacity-80">
                        {waiting}
                        <span className="sr-only"> yanıt bekliyor</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <Input
              type="search"
              aria-label="Firma, konu, kişi veya numara ara"
              placeholder="Firma, konu, kişi veya numara ara"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Select value={String(finished)} onValueChange={(v) => setFinished(v === "true")}>
              <SelectTrigger size="sm" aria-label="Gösterilen kayıtlar">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="false">Devam eden kayıtlar</SelectItem>
                <SelectItem value="true">Çözülen ve kapatılan kayıtlar</SelectItem>
              </SelectContent>
            </Select>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]">
              <Link to="/destek/sablon-yanitlar" className={linkClass}>
                Şablon yanıtlar
              </Link>
              <Link to="/destek/yardim-yazilari" className={linkClass}>
                Yardım yazıları
              </Link>
              <Link to="/destek/otomatik-mesajlar" className={linkClass}>
                Otomatik mesajlar
              </Link>
              <Link to="/destek/rapor" className={linkClass}>
                Rapor
              </Link>
              {hq.permissions.has("hq.tenants.view") && (
                <Link to="/destek/firma-girisleri" className={linkClass}>
                  Firma girişleri
                </Link>
              )}
            </p>
          </div>
          <nav aria-label="Destek kayıtları" className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {failed && !tickets && (
              <Alert title="Destek kayıtları yüklenemedi" className="mx-1">
                <button type="button" className="underline" onClick={() => void reload()}>
                  Yeniden dene
                </button>
              </Alert>
            )}
            {!tickets && !failed && (
              <p className="px-2 py-3 text-sm text-foreground-muted">Yükleniyor…</p>
            )}
            {tickets && shown.length === 0 && (
              <p className="px-2 py-3 text-sm text-foreground-muted">
                {q ? "Eşleşen kayıt yok." : "Bu listede kayıt yok."}
              </p>
            )}
            <SupportList
              tickets={shown}
              openId={ticketId}
              hq
              link={(p) => (
                <Link
                  to={`/destek/${p.id}`}
                  className={p.className}
                  aria-current={p.current ? "page" : undefined}
                >
                  {p.children}
                </Link>
              )}
            />
          </nav>
        </div>
        <div className={cn("min-w-0 flex-1", ticketId ? "flex" : "hidden lg:flex")}>
          {ticket ? (
            <Ticket key={ticket.id} ticket={ticket} canManage={canManage} />
          ) : ticketId ? (
            <div className="m-auto flex flex-col items-center gap-3 p-6 text-sm text-foreground-muted">
              <p role={tickets || failed ? "alert" : "status"}>
                {tickets
                  ? "Bu destek kaydı bulunamadı."
                  : failed
                    ? "Destek kaydı yüklenemedi."
                    : "Yükleniyor…"}
              </p>
              {(tickets || failed) && (
                <Button asChild variant="secondary">
                  <Link to="/destek">Destek kayıtlarına dön</Link>
                </Button>
              )}
            </div>
          ) : (
            !failed && (
              <EmptyState
                className="m-auto"
                illustration="inbox"
                title="Bir destek kaydı seçin"
                description="Yanıt bekleyenler önceliğe ve bekleme süresine göre sıralanır."
              />
            )
          )}
        </div>
      </div>
    </div>
  );
}

interface Staff {
  user_id: string;
  name: string | null;
}

function Ticket({ ticket, canManage }: { ticket: SupportTicket; canManage: boolean }) {
  const hq = useHq();
  const support = useSupportState();
  const [staff, setStaff] = useState<Staff[]>([]);
  const [templates, setTemplates] = useState<SupportTemplate[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void supabase.rpc("hq_support_staff").then(({ data }) => {
      if (live && data) setStaff(data as Staff[]);
    });
    void supabase
      .from("support_reply_templates")
      .select("id, title, body")
      .order("title")
      .then(({ data }) => {
        if (live && data) setTemplates(data as SupportTemplate[]);
      });
    return () => {
      live = false;
    };
  }, [hq.revision]);

  async function run(fn: string, args: Record<string, unknown>) {
    setBusy(true);
    const { error } = await supabase.rpc(fn, { p_ticket_id: ticket.id, ...args });
    setBusy(false);
    if (error) return toast.error(supportError(error, "Kaydedilemedi, yeniden deneyin"));
    await support.reload();
  }
  const pick = (
    label: string,
    value: string,
    options: [string, string][],
    onChange: (v: string) => void,
  ): ReactNode => (
    <div className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-52">
      <span className="text-xs text-foreground-muted">{label}</span>
      <Select value={value} disabled={!canManage || busy} onValueChange={onChange}>
        <SelectTrigger size="sm" aria-label={label} className="w-full">
          {/* The assigned name is known before the list of people is. */}
          <SelectValue placeholder="Atanmamış">
            {options.find(([k]) => k === value)?.[1] ?? ticket.assignee_name ?? "Atanmamış"}
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map(([k, text]) => (
            <SelectItem key={k} value={k}>
              {text}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
  const status = STATUS[ticket.tenant_status as Tenant["status"]];

  return (
    <section aria-label={ticket.subject} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-col gap-3 border-b border-border px-3 py-3 sm:px-5">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" className="lg:hidden">
            <Link to="/destek" aria-label="Destek kayıtlarına dön">
              <ArrowLeft />
            </Link>
          </Button>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2 className="font-heading text-[0.9375rem] font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">
              {ticket.subject}
            </h2>
            <p className="text-xs leading-relaxed text-foreground-muted">
              #{ticket.number} · {SUPPORT_CATEGORIES[ticket.category]} ·{" "}
              {hq.permissions.has("hq.tenants.view") ? (
                <Link to={`/firmalar/${ticket.tenant_id}`} className={linkClass}>
                  {ticket.tenant_name}
                </Link>
              ) : (
                ticket.tenant_name
              )}
              {status && ` (${status.label})`} · {ticket.opener_name ?? "Eski kullanıcı"}
              {ticket.waiting_since && ` · Bekliyor: ${listTime(ticket.waiting_since)}`}
              {ticket.rating && ` · Değerlendirme: ${ticket.rating}/5`}
            </p>
          </div>
          <SupportStatusBadge status={ticket.status} hq />
        </div>
        <div className="flex flex-wrap gap-3">
          {pick(
            "Sorumlu",
            ticket.assignee_id ?? "",
            staff.map((s) => [s.user_id, s.name ?? "Adsız kullanıcı"]),
            (v) => void run("hq_support_assign", { p_user_id: v }),
          )}
          {pick(
            "Öncelik",
            ticket.priority,
            Object.entries(SUPPORT_PRIORITIES),
            (v) => void run("hq_support_priority", { p_priority: v }),
          )}
          {pick(
            "Durum",
            ticket.status,
            Object.entries(SUPPORT_STATUS).map(([k, s]) => [k, s.hq]),
            (v) => void run("support_set_status", { p_hq: true, p_status: v }),
          )}
        </div>
        <TicketAccess ticket={ticket} canManage={canManage} />
      </header>
      <SupportThread
        support={support}
        ticket={ticket}
        templates={templates}
        readOnly={!canManage && "Bu kaydı okuyabilirsiniz, yanıt yazma yetkiniz yok."}
      />
    </section>
  );
}
