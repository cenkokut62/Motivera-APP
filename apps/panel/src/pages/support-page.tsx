import { storedLocale, t } from "@motivera/ui/i18n";
import {
  MAX_FILES,
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  type SupportTicket,
  fileProblem,
  fileSize,
} from "@motivera/shared";
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import {
  SUPPORT_FILE_ACCEPT,
  SupportList,
  SupportStatusBadge,
  SupportThread,
  supportError,
  uploadSupportFile,
  useSupportState,
} from "@motivera/ui/support";
import { ArrowLeft, Paperclip, Plus, X, Headphones, MessageSquareText } from "@motivera/ui/icons";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { matches } from "./audience";

/** The public help centre, in the panel's language (slugs: apps/site/src/mk/i18n/core.js). */
const HELP_CENTRE = {
  tr: "sik-sorulanlar",
  en: "en/faq",
  de: "de/haeufige-fragen",
  fr: "fr/questions",
  es: "es/preguntas",
};

/** /:slug/destek/:ticketId? — tickets on the left, the open one on the right; one at a time on a phone. */
export function SupportPage() {
  const { slug } = usePanel();
  const { ticketId } = useParams();
  const navigate = useNavigate();
  const support = useSupportState();
  const { tickets, failed, reload } = support;
  const [opening, setOpening] = useState(false);
  const [query, setQuery] = useState("");
  const base = `/${slug}/destek`;
  const ticket = tickets?.find((t) => t.id === ticketId);
  const q = query.trim();
  const shown = (tickets ?? []).filter((t) => !q || matches(`${t.number} ${t.subject}`, q));
  const active = shown.filter((t) => t.status === "open" || t.status === "waiting");
  const done = shown.filter((t) => t.status === "resolved" || t.status === "closed");
  const link = (p: { id: string; className: string; current: boolean; children: ReactNode }) => (
    <Link
      to={`${base}/${p.id}`}
      className={p.className}
      aria-current={p.current ? "page" : undefined}
    >
      {p.children}
    </Link>
  );

  return (
    <div className="mx-auto h-[calc(100dvh-3.5rem)] min-h-96 w-full max-w-[90rem] p-3 md:h-auto md:flex-1">
      <h1 className="sr-only">{t("Destek")}</h1>
      <div className="flex h-full overflow-hidden rounded-shell bg-background shadow-(--shadow-shell) ring-1 ring-border/70">
        <div
          className={cn(
            "min-h-0 w-full shrink-0 flex-col border-border lg:flex lg:w-[21.25rem] lg:border-r",
            ticketId ? "hidden" : "flex",
          )}
        >
          <div className="flex h-16 shrink-0 items-center justify-between gap-2 pr-3 pl-4">
            <p aria-hidden className="font-heading text-lg font-semibold tracking-[-0.01em]">
              {t("Destek")}
            </p>
            <Button size="sm" onClick={() => setOpening(true)}>
              <Plus />
              {t("Yeni kayıt")}
            </Button>
          </div>
          {(tickets?.length ?? 0) > 5 && (
            <div className="px-3 pb-3">
              <Input
                type="search"
                aria-label={t("Konu veya numara ara")}
                placeholder={t("Konu veya numara ara")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}
          <HelpArticles />
          <a
            href={`https://motivera.app/${HELP_CENTRE[storedLocale()]}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 pb-3 text-sm text-primary underline underline-offset-2"
          >
            {t("Yardım merkezi")}
          </a>
          <nav
            aria-label={t("Destek kayıtları")}
            className="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
          >
            {failed && !tickets && (
              <Alert title={t("Destek kayıtları yüklenemedi")} className="mx-1">
                <button type="button" className="underline" onClick={() => void reload()}>
                  {t("Yeniden dene")}
                </button>
              </Alert>
            )}
            {!tickets && !failed && (
              <p className="px-2 py-3 text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
            )}
            {tickets?.length === 0 && (
              <p className="px-2 py-3 text-sm leading-relaxed text-foreground-muted">
                {t(
                  "Henüz destek kaydınız yok. Bir sorunuz olduğunda “Yeni kayıt” ile bize yazın, yanıtı burada okuyun.",
                )}
              </p>
            )}
            {q && tickets && shown.length === 0 && (
              <p className="px-2 py-3 text-sm text-foreground-muted">{t("Eşleşen kayıt yok.")}</p>
            )}
            <SupportList tickets={active} openId={ticketId} hq={false} link={link} />
            {done.length > 0 && (
              <>
                <p className="px-3 pt-4 pb-1 text-xs font-medium text-foreground-muted">
                  {t("Tamamlananlar")}
                </p>
                <SupportList tickets={done} openId={ticketId} hq={false} link={link} />
              </>
            )}
          </nav>
        </div>
        <div className={cn("min-w-0 flex-1", ticketId ? "flex" : "hidden lg:flex")}>
          {ticket ? (
            <Ticket key={ticket.id} ticket={ticket} base={base} onNew={() => setOpening(true)} />
          ) : ticketId ? (
            <div className="m-auto flex flex-col items-center gap-3 p-6 text-sm text-foreground-muted">
              <p role={tickets || failed ? "alert" : "status"}>
                {tickets
                  ? t("Bu destek kaydı bulunamadı ya da size açık değil.")
                  : failed
                    ? t("Destek kaydı yüklenemedi.")
                    : t("Yükleniyor…")}
              </p>
              {failed && !tickets && (
                <Button variant="secondary" onClick={() => void reload()}>
                  {t("Yeniden dene")}
                </Button>
              )}
              {(tickets || failed) && (
                <Button asChild variant="link">
                  <Link to={base}>{t("Destek kayıtlarına dön")}</Link>
                </Button>
              )}
            </div>
          ) : (
            !failed && (
              <EmptyState
                className="m-auto"
                illustration="inbox"
                title={t("Size nasıl yardımcı olalım?")}
                description={t(
                  "Motivera destek ekibine yazın, ekran görüntüsü ekleyin, yazışmayı buradan sürdürün.",
                )}
                action={<Button onClick={() => setOpening(true)}>{t("Destek kaydı aç")}</Button>}
              />
            )
          )}
        </div>
      </div>
      <NewTicketDialog
        open={opening}
        onOpenChange={setOpening}
        onOpened={(id) => navigate(`${base}/${id}`)}
      />
    </div>
  );
}

function Ticket({
  ticket,
  base,
  onNew,
}: {
  ticket: SupportTicket;
  base: string;
  onNew: () => void;
}) {
  const support = useSupportState();
  const [busy, setBusy] = useState(false);
  const closed = ticket.status === "closed";
  const done = closed || ticket.status === "resolved";
  const solved = ticket.status === "resolved";
  const [closeDays, setCloseDays] = useState<number | null>(null);
  useEffect(() => {
    if (!solved) return;
    let live = true;
    void supabase.rpc("support_auto_close_days").then(({ data }) => {
      if (live) setCloseDays(data as number | null);
    });
    return () => {
      live = false;
    };
  }, [solved]);

  async function run(call: PromiseLike<{ error: { code?: string; message: string } | null }>) {
    setBusy(true);
    const { error } = await call;
    setBusy(false);
    if (error) return toast.error(supportError(error, t("Kaydedilemedi, yeniden deneyin")));
    await support.reload();
  }

  return (
    <section aria-label={ticket.subject} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-border px-3 py-3 sm:px-5">
        <Button asChild variant="ghost" size="icon" className="lg:hidden">
          <Link to={base} aria-label={t("Destek kayıtlarına dön")}>
            <ArrowLeft />
          </Link>
        </Button>
        <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
          <h2 className="font-heading text-[0.9375rem] font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">
            {ticket.subject}
          </h2>
          <p className="text-xs text-foreground-muted">
            #{ticket.number} · {t(SUPPORT_CATEGORIES[ticket.category])} · {t("Öncelik:")}{" "}
            {t(SUPPORT_PRIORITIES[ticket.priority])}
            {!ticket.mine && ` · ${ticket.opener_name ?? t("Eski kullanıcı")}`}
          </p>
        </div>
        <SupportStatusBadge status={ticket.status} hq={false} />
        {!done && (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() =>
              void run(
                supabase.rpc("support_set_status", {
                  p_ticket_id: ticket.id,
                  p_hq: false,
                  p_status: "resolved",
                }),
              )
            }
          >
            {t("Sorunum çözüldü")}
          </Button>
        )}
      </header>
      <SupportThread
        support={support}
        ticket={ticket}
        readOnly={
          closed && (
            <>
              {t("Bu kayıt kapatıldı.")}{" "}
              <button type="button" className="underline underline-offset-4" onClick={onNew}>
                {t("Yeni kayıt açın")}
              </button>
            </>
          )
        }
      >
        {solved && closeDays !== null && (
          <p className="border-t border-border px-5 py-3 text-[0.8125rem] text-foreground-muted">
            {t(
              "Sorun sürüyorsa buraya yazın, kayıt yeniden açılır. Çözüldükten sonra {count} gün içinde yazmazsanız kayıt kendiliğinden kapanır.",
              { count: closeDays },
            )}
          </p>
        )}
        {done && ticket.mine && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-5 py-3 text-sm">
            <span id="support-rating" className="font-medium">
              {ticket.rating
                ? t("Değerlendirmeniz için teşekkürler")
                : t("Destekten memnun kaldınız mı?")}
            </span>
            <span role="group" aria-labelledby="support-rating" className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={busy}
                  aria-pressed={ticket.rating === n}
                  aria-label={t("5 üzerinden {n}", { n })}
                  onClick={() =>
                    void run(supabase.rpc("support_rate", { p_ticket_id: ticket.id, p_rating: n }))
                  }
                  className={cn(
                    "size-9 rounded-control text-sm font-medium tabular-nums ring-1 ring-border-input transition-colors duration-(--duration-micro) ring-inset",
                    ticket.rating === n
                      ? "bg-primary text-on-primary ring-primary"
                      : "hover:bg-surface-muted",
                  )}
                >
                  {n}
                </button>
              ))}
            </span>
            <span className="text-xs text-foreground-muted">{t("1 hiç, 5 çok")}</span>
          </div>
        )}
      </SupportThread>
    </section>
  );
}

function NewTicketDialog({
  open,
  onOpenChange,
  onOpened,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpened: (id: string) => void;
}) {
  const panel = usePanel();
  const { reload } = useSupportState();
  // Kept until the ticket is open, so sending again after an error does not open a second one.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState<SupportTicket["category"]>("question");
  const [priority, setPriority] = useState<SupportTicket["priority"]>("normal");
  const [files, setFiles] = useState<File[]>([]);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const picker = useRef<HTMLInputElement>(null);
  const badSubject = subject.trim().length < 3;
  const badBody = body.trim() === "";

  function attach(list: File[]) {
    const good = list.filter((f) => {
      const problem = fileProblem(f);
      if (problem) toast.error(problem);
      return !problem;
    });
    if (files.length + good.length > MAX_FILES)
      toast.error(t("En çok {MAX_FILES} dosya eklenebilir", { MAX_FILES }));
    setFiles([...files, ...good].slice(0, MAX_FILES));
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (badSubject || badBody || busy) return;
    setBusy(true);
    setFailed(undefined);
    const { error } = await supabase.rpc("support_open", {
      p_id: id,
      p_tenant_id: panel.tenantId,
      p_category: category,
      p_priority: priority,
      p_subject: subject,
      p_body: body,
    });
    if (error) {
      setBusy(false);
      return setFailed(supportError(error, t("Kayıt açılamadı, yeniden deneyin.")));
    }
    // Files need an open ticket: they follow as its second message.
    if (files.length > 0) {
      const sent = await Promise.all(
        files.map((f) => uploadSupportFile(supabase, { id, tenant_id: panel.tenantId }, f)),
      );
      const ready = sent.filter((f) => f !== null);
      const attached =
        ready.length > 0 &&
        !(
          await supabase.rpc("support_send", {
            p_ticket_id: id,
            p_hq: false,
            p_id: crypto.randomUUID(),
            p_body: null,
            p_files: ready.map((f) => ({ path: f.path, name: f.name })),
          })
        ).error;
      if (!attached || ready.length < files.length)
        toast.error(t("Kayıt açıldı ama bazı dosyalar eklenemedi. Yazışmadan yeniden ekleyin."));
    }
    await reload();
    setBusy(false);
    setId(crypto.randomUUID());
    setSubject("");
    setBody("");
    setFiles([]);
    setPriority("normal");
    setCategory("question");
    setTried(false);
    onOpenChange(false);
    onOpened(id);
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent
        icon={Headphones}
        title={t("Destek kaydı aç")}
        description={t(
          "Motivera destek ekibine iletilir. Yanıt gelince burada ve e-postayla haber veririz.",
        )}
        className="max-w-lg"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
              {t("Vazgeç")}
            </Button>
            <Button type="submit" form="new-ticket" disabled={busy}>
              {busy ? t("Gönderiliyor…") : t("Kaydı aç")}
            </Button>
          </>
        }
      >
        <form
          id="new-ticket"
          noValidate
          onSubmit={(e) => void submit(e)}
          className="flex flex-col gap-5"
        >
          {failed && <Alert title={failed} />}
          <Field
            label={t("Konu")}
            error={tried && badSubject ? t("Kısaca konuyu yazın") : undefined}
          >
            {(p) => (
              <Input
                {...p}
                value={subject}
                maxLength={150}
                placeholder={t("Örneğin: İzin bakiyesi eksik görünüyor")}
                onChange={(e) => setSubject(e.target.value)}
              />
            )}
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label={t("Tür")}>
              {(p) => (
                <Select
                  value={category}
                  onValueChange={(v) => setCategory(v as SupportTicket["category"])}
                >
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(SUPPORT_CATEGORIES).map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {t(label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label={t("Öncelik")}>
              {(p) => (
                <Select
                  value={priority}
                  onValueChange={(v) => setPriority(v as SupportTicket["priority"])}
                >
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(SUPPORT_PRIORITIES).map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {t(label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          </div>
          <Field
            label={t("Açıklama", undefined, "description")}
            hint={t(
              "Ne yapmak istediğinizi ve ne olduğunu yazın. TCKN, IBAN, maaş veya sağlık bilgisi yazmayın.",
            )}
            error={tried && badBody ? t("Açıklama yazın") : undefined}
          >
            {(p) => (
              <Textarea
                {...p}
                rows={5}
                value={body}
                maxLength={4000}
                onChange={(e) => setBody(e.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-col items-start gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => picker.current?.click()}
            >
              <Paperclip />
              {t("Dosya ekle")}
            </Button>
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              accept={SUPPORT_FILE_ACCEPT}
              onChange={(e) => {
                attach([...(e.target.files ?? [])]);
                e.target.value = "";
              }}
            />
            {files.length > 0 && (
              <ul className="flex w-full flex-col gap-1" aria-label={t("Eklenen dosyalar")}>
                {files.map((f, i) => (
                  <li key={i} className="flex min-w-0 items-center gap-2 text-sm">
                    <span className="truncate">{f.name}</span>
                    <span className="shrink-0 text-xs text-foreground-muted">
                      {fileSize(f.size)}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("{name}: kaldır", { name: f.name })}
                      onClick={() => setFiles(files.filter((x) => x !== f))}
                    >
                      <X />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Motivera's how-to texts, above the tickets; nothing shows until there is one. */
function HelpArticles() {
  const [articles, setArticles] = useState<{ id: string; title: string; body: string }[]>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    let live = true;
    supabase
      .from("help_articles")
      .select("id, title, body")
      .order("title")
      .then(({ data }) => live && setArticles(data ?? []));
    return () => {
      live = false;
    };
  }, []);
  if (articles.length === 0) return null;
  const q = query.trim();
  const shown = articles.filter((a) => !q || matches(`${a.title} ${a.body}`, q));
  return (
    <div className="px-3 pb-3">
      <Button variant="secondary" className="w-full" onClick={() => setOpen(true)}>
        {t("Yardım yazıları")}
      </Button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent icon={MessageSquareText} title={t("Yardım yazıları")}>
            <Input
              type="search"
              aria-label={t("Yazılarda ara")}
              placeholder={t("Yazılarda ara")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="flex max-h-[55dvh] flex-col divide-y divide-border overflow-y-auto">
              {shown.length === 0 && (
                <p className="py-3 text-sm text-foreground-muted">{t("Eşleşen yazı yok.")}</p>
              )}
              {shown.map((a) => (
                <details key={a.id} className="py-3 text-sm">
                  <summary className="cursor-pointer font-medium">{a.title}</summary>
                  <p className="pt-2 leading-relaxed whitespace-pre-wrap">{a.body}</p>
                </details>
              ))}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
