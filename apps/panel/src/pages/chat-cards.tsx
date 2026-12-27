import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  cn,
  toast,
} from "@motivera/ui";
import { FileText, ClipboardList, Lock, Megaphone, Trash2 } from "@motivera/ui/icons";
import { type ComponentType, type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { recordLink } from "../lib/asked-record";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { waitingChanged } from "../lib/waiting";
import { own } from "./payroll-section";
import { textOf } from "./request-path";
import { requestState } from "./request-state";

export type CardKind = "request" | "document" | "announcement";

/** What chat_cards_of says: `info` is null for a reader who may not open the record. */
export interface Card {
  message_id: string;
  kind: CardKind;
  ref_id: string | null;
  info: null | {
    title: string;
    person?: string | null;
    status?: string;
    outcome?: string | null;
    date?: string;
    mine?: boolean;
    approval_id?: string | null;
    /** The form's amounts and dates, in the form's order. */
    values?: { key: string; type: string; value: unknown }[] | null;
    category?: string | null;
    requires_ack?: boolean;
    acked?: boolean;
    description?: string | null;
    note?: string | null;
    valid_until?: string | null;
    version?: number;
    file_path?: string;
    file_name?: string;
    updated_at?: string;
  };
}

const ICONS = { request: ClipboardList, document: FileText, announcement: Megaphone };
const day = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "long" });

function Box({
  icon: Icon,
  children,
}: {
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  children: ReactNode;
}) {
  return (
    <div className="relative flex w-80 max-w-full gap-2.5 rounded-control border border-border p-2.5 text-xs">
      <Icon aria-hidden className="size-4 shrink-0 text-primary" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">{children}</div>
    </div>
  );
}

export function CardBox({
  card,
  onDone,
  onOpen,
}: {
  card: Card;
  onDone: () => void;
  onOpen: () => void;
}) {
  const { slug } = usePanel();
  const [deciding, setDeciding] = useState<boolean | null>(null);
  const { info, kind, ref_id } = card;
  if (!info || !ref_id)
    return (
      <Box icon={Lock}>
        <p className="font-medium">{t("Bu kaydı görme yetkiniz yok")}</p>
        <p className="text-foreground-muted">
          {t("Paylaşılan kayıt yalnızca yetkisi olana açılır.")}
        </p>
      </Box>
    );
  const to = info.mine ? recordLink(`/${slug}/talepler`, ref_id) : `/${slug}/onaylar`;
  const line =
    kind === "request"
      ? [
          info.person,
          requestState({ status: info.status!, outcome: info.outcome ?? null }).label,
          info.approval_id && t("Onayınızı bekliyor"),
        ]
      : kind === "document"
        ? [
            t("Evrak"),
            info.category,
            info.requires_ack && (info.acked ? t("Onayladınız") : t("Onayınız bekleniyor")),
          ]
        : [
            t("Duyuru"),
            info.date && day.format(new Date(info.date)),
            info.requires_ack && (info.acked ? t("Onayladınız") : t("Onayınız bekleniyor")),
          ];
  const amounts = (info.values ?? [])
    .map((v) => textOf(v.value, v.key, { fields: [v] }))
    .join(" · ");
  async function decide(approve: boolean) {
    const { error } = await supabase.rpc("decide_approval", {
      p_approval_id: info!.approval_id!,
      p_approve: approve,
    });
    setDeciding(null);
    if (error) return void toast.error(t("Karar kaydedilemedi"));
    toast.success(approve ? t("Onayladınız") : t("Reddettiniz"));
    waitingChanged();
    onDone();
  }
  return (
    <Box icon={ICONS[kind]}>
      {kind === "request" ? (
        <Link to={to} className="font-medium break-words hover:underline">
          {info.title}
        </Link>
      ) : (
        // The whole card opens the record; the chat stays.
        <button
          type="button"
          onClick={onOpen}
          className="text-left font-medium break-words after:absolute after:inset-0 after:rounded-control hover:underline"
        >
          {info.title}
        </button>
      )}
      {amounts && <p className="font-medium">{amounts}</p>}
      <p className="text-foreground-muted">{line.filter(Boolean).join(" · ")}</p>
      {info.approval_id && (
        <div className="mt-1.5 flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setDeciding(true)}>
            {t("Onayla")}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setDeciding(false)}>
            {t("Reddet")}
          </Button>
        </div>
      )}
      <ConfirmDialog
        icon={<ClipboardList />}
        open={deciding !== null}
        onOpenChange={(o) => !o && setDeciding(null)}
        title={deciding ? t("Talep onaylansın mı?") : t("Talep reddedilsin mi?")}
        points={[
          [info.title, info.person, amounts].filter(Boolean).join(" · "),
          t("Ayrıntıları Onay kutusunda görebilirsiniz."),
          t("Bu işlem geri alınamaz."),
        ]}
        confirmLabel={deciding ? t("Onayla") : t("Reddet")}
        onConfirm={async () => {
          if (deciding !== null) await decide(deciding);
        }}
      />
    </Box>
  );
}

interface Choice {
  id: string;
  title: string;
  hint: string;
}

/** The records of one kind the sharer can open: their own lists. */
async function load(kind: CardKind, tenantId: string): Promise<Choice[] | null> {
  const args = { p_tenant_id: tenantId };
  if (kind === "request") {
    const [waiting, mine] = await Promise.all([
      supabase.rpc("my_approvals", args),
      supabase.rpc("my_requests", args),
    ]);
    if (waiting.error || mine.error) return null;
    return [
      ...(waiting.data as { run_id: string; flow_name: string; subject_name: string | null }[]).map(
        (r) => ({
          id: r.run_id,
          title: r.flow_name,
          hint: [r.subject_name, t("Onayınızı bekliyor")].filter(Boolean).join(" · "),
        }),
      ),
      ...(
        mine.data as {
          id: string;
          flow_name: string;
          status: string;
          outcome: string | null;
          started_at: string;
        }[]
      ).map((r) => ({
        id: r.id,
        title: r.flow_name,
        hint: `${day.format(new Date(r.started_at))} · ${requestState(r).label}`,
      })),
    ];
  }
  const { data, error } = await supabase.rpc(
    kind === "document" ? "my_documents" : "my_announcements",
    args,
  );
  if (error) return null;
  return (
    data as { id: string; title: string; category?: string | null; published_at?: string }[]
  ).map((r) => ({
    id: r.id,
    title: r.title,
    hint: r.published_at ? day.format(new Date(r.published_at)) : (r.category ?? ""),
  }));
}

const DEFAULT_NOTES = () => ({
  request: t("Bir talep paylaştı"),
  document: t("Bir evrak paylaştı"),
  announcement: t("Bir duyuru paylaştı"),
});

const TITLES = () => ({
  request: t("Talep paylaş"),
  document: t("Evrak paylaş"),
  announcement: t("Duyuru paylaş"),
});

export function ShareDialog({
  kind,
  conversationId,
  thread,
  onClose,
  onDone,
}: {
  kind: CardKind;
  conversationId: string;
  thread?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { tenantId } = usePanel();
  const [list, setList] = useState<Choice[] | null>();
  const [picked, setPicked] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useRef(crypto.randomUUID());
  useEffect(() => {
    void load(kind, tenantId).then(setList);
  }, [kind, tenantId]);
  async function send() {
    if (!picked) return;
    setBusy(true);
    const { error } = await supabase.rpc("chat_card_send", {
      p_conversation_id: conversationId,
      p_id: id.current,
      p_kind: kind,
      p_ref: picked,
      // In the sharer's language; the database has a fallback for other clients.
      p_note: note.trim() || DEFAULT_NOTES()[kind],
      p_thread: thread ?? null,
    });
    setBusy(false);
    if (error)
      return void toast.error(error.code === "22023" ? error.message : t("Kayıt paylaşılamadı"));
    onDone();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={ICONS[kind]}
        title={TITLES()[kind]}
        description={t("Sohbettekilerden yalnızca yetkisi olan açabilir.")}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button type="submit" form="chat-share" disabled={busy || !picked}>
              {t("Paylaş")}
            </Button>
          </>
        }
      >
        <form id="chat-share" onSubmit={own(send)} className="flex flex-col gap-4">
          {list === undefined ? (
            <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
          ) : list === null ? (
            <p className="text-sm text-danger">{t("Liste yüklenemedi, yeniden deneyin.")}</p>
          ) : list.length === 0 ? (
            <p className="text-sm text-foreground-muted">{t("Paylaşılacak kayıt yok.")}</p>
          ) : (
            <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
              {list.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-pressed={picked === c.id}
                    onClick={() => setPicked(c.id)}
                    className={cn(
                      "flex w-full flex-col rounded-control border border-transparent px-3 py-2 text-left text-sm hover:bg-surface-muted",
                      picked === c.id && "border-primary bg-accent-soft",
                    )}
                  >
                    <span className="font-medium">{c.title}</span>
                    <span className="text-xs text-foreground-muted">{c.hint}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Field label={t("Not (isteğe bağlı)")}>
            {(p) => (
              <Input
                {...p}
                value={note}
                maxLength={4000}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Texts the person writes often; picking one puts it in the writing box. */
export function QuickReplies({
  onClose,
  onPick,
}: {
  onClose: () => void;
  onPick: (body: string) => void;
}) {
  const { tenantId } = usePanel();
  const [list, setList] = useState<{ id: string; body: string }[] | null>();
  const [body, setBody] = useState("");
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    void supabase
      .rpc("chat_quick_replies_of", { p_tenant_id: tenantId })
      .then(({ data, error }) => {
        setList(error ? null : (data as { id: string; body: string }[]));
      });
  }, [tenantId, asked]);
  async function add() {
    if (!body.trim()) return;
    const { error } = await supabase.rpc("chat_quick_reply_add", {
      p_tenant_id: tenantId,
      p_body: body,
    });
    if (error)
      return void toast.error(
        error.code === "22023" ? error.message : t("Hazır yanıt kaydedilemedi"),
      );
    setBody("");
    setAsked((n) => n + 1);
  }
  async function remove(id: string) {
    const { error } = await supabase.rpc("chat_quick_reply_delete", { p_id: id });
    if (error) return void toast.error(t("Hazır yanıt silinemedi"));
    setAsked((n) => n + 1);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={t("Hazır yanıt")}
        description={t("Yalnızca siz görürsünüz. Seçtiğiniz metin yazma kutusuna gelir.")}
      >
        <div className="flex flex-col gap-4">
          {list === null && (
            <p className="text-sm text-danger">{t("Liste yüklenemedi, yeniden deneyin.")}</p>
          )}
          {!!list?.length && (
            <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
              {list.map((r) => (
                <li key={r.id} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onPick(r.body)}
                    className="line-clamp-3 min-w-0 flex-1 rounded-control px-3 py-2 text-left text-sm break-words hover:bg-surface-muted"
                  >
                    {r.body}
                  </button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("{x} yanıtını sil", { x: r.body.slice(0, 40) })}
                    onClick={() => void remove(r.id)}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form onSubmit={own(add)} className="flex items-end gap-2">
            <Field label={t("Yeni hazır yanıt")} className="flex-1">
              {(p) => (
                <Input
                  {...p}
                  value={body}
                  maxLength={1000}
                  onChange={(e) => setBody(e.target.value)}
                />
              )}
            </Field>
            <Button type="submit" disabled={!body.trim()}>
              {t("Ekle")}
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
