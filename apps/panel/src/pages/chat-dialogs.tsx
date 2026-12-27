import { t } from "@motivera/ui/i18n";
import {
  Alert,
  Avatar,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  Switch,
  toast,
} from "@motivera/ui";
import { Info, MessageSquareText, Trash2, UsersRound } from "@motivera/ui/icons";
import { Copy, Settings2 } from "lucide-react";
import { useEffect, useState } from "react";
import { type Conversation, useChat, useSignedUrls } from "../lib/chat";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { matches } from "./audience";
import { UNKNOWN_PERSON } from "./chat-format";
import { GroupManage } from "./chat-group";
import { WithStatus, useStatus } from "./chat-status";

interface Person {
  user_id: string;
  name: string | null;
  detail: string | null;
  avatar_path: string | null;
}

/** Colleagues with panel access, to pick from; people in `except` are left out. */
export function PeoplePicker({
  except,
  picked,
  onChange,
}: {
  except: string[];
  picked: string[];
  onChange: (ids: string[]) => void;
}) {
  const panel = usePanel();
  const [people, setPeople] = useState<Person[] | null>();
  const [filter, setFilter] = useState("");
  const status = useStatus();
  const url = useSignedUrls("avatars", people?.map((p) => p.avatar_path) ?? []);
  useEffect(() => {
    let live = true;
    supabase
      .rpc("chat_people", { p_tenant_id: panel.tenantId })
      .then(({ data, error }) => live && setPeople(error ? null : (data as Person[])));
    return () => {
      live = false;
    };
  }, [panel.tenantId]);

  if (people === null)
    return <Alert title={t("Kişiler yüklenemedi")}>{t("Pencereyi kapatıp yeniden açın.")}</Alert>;
  if (!people) return <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>;
  const options = people.filter((p) => !except.includes(p.user_id));
  if (options.length === 0)
    return (
      <p className="text-sm leading-relaxed text-foreground-muted">
        {t(
          "Eklenebilecek başka panel kullanıcısı yok. Bir çalışana panel erişimi vermek için personel kartından rol atayın.",
        )}
      </p>
    );
  const shown = options.filter((p) => matches(`${p.name ?? ""} ${p.detail ?? ""}`, filter));
  return (
    <div className="flex flex-col gap-3">
      <Input
        type="search"
        aria-label={t("Kişi ara")}
        placeholder={t("Ad, unvan veya bölüm ara")}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <ul className="-mx-2 flex max-h-72 flex-col overflow-y-auto" aria-label={t("Kişiler")}>
        {shown.map((p) => (
          <li key={p.user_id}>
            <label className="flex cursor-pointer items-center gap-3 rounded-control px-2 py-2 hover:bg-surface-muted">
              <Checkbox
                checked={picked.includes(p.user_id)}
                onCheckedChange={(on) =>
                  onChange(
                    on === true ? [...picked, p.user_id] : picked.filter((id) => id !== p.user_id),
                  )
                }
              />
              <WithStatus id={p.user_id}>
                <Avatar
                  name={p.name ?? UNKNOWN_PERSON}
                  id={p.user_id}
                  size={34}
                  src={url(p.avatar_path)}
                />
              </WithStatus>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium">
                  {p.name ?? t("Firma yetkilisi")}
                </span>
                {(status(p.user_id)?.away || p.detail) && (
                  <span className="truncate text-xs text-foreground-muted">
                    {status(p.user_id)?.away ? status(p.user_id)!.label : p.detail}
                  </span>
                )}
              </span>
            </label>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="px-2 py-3 text-sm text-foreground-muted">{t("Eşleşen kişi yok.")}</li>
        )}
      </ul>
    </div>
  );
}

/** One person: the direct conversation. More people, or a name: a group. */
export function NewChatDialog({
  open,
  onOpenChange,
  onStarted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted: (id: string) => void;
}) {
  const panel = usePanel();
  const { reload } = useChat();
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (!open) return;
    setPicked([]);
    setTitle("");
    setError(undefined);
  }, [open]);
  const group = picked.length > 1;

  async function start() {
    if (group && !title.trim()) return setError(t("Gruba bir ad verin"));
    setBusy(true);
    const { data, error } = await supabase.rpc("chat_start", {
      p_tenant_id: panel.tenantId,
      p_users: picked,
      p_title: group ? title : null,
    });
    if (!error) await reload();
    setBusy(false);
    if (error)
      return setError(
        error.code === "22023" ? error.message : t("Sohbet açılamadı, yeniden deneyin"),
      );
    onOpenChange(false);
    onStarted(data as string);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        icon={MessageSquareText}
        title={t("Yeni sohbet")}
        description={t(
          "Bir kişi seçerseniz birebir, birden çok kişi seçerseniz grup sohbeti açılır.",
        )}
        footer={
          <Button disabled={busy || picked.length === 0} onClick={() => void start()}>
            {busy
              ? t("Açılıyor…")
              : group
                ? t("Grup kur ({count} kişi)", { count: picked.length + 1 })
                : t("Sohbeti aç")}
          </Button>
        }
      >
        {group && (
          <Field label={t("Grup adı")} error={error}>
            {(p) => (
              <Input
                {...p}
                value={title}
                maxLength={80}
                placeholder={t("Örneğin: Bordro ekibi")}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setError(undefined);
                }}
              />
            )}
          </Field>
        )}
        {error && !group && <Alert>{error}</Alert>}
        <PeoplePicker except={[panel.userId]} picked={picked} onChange={setPicked} />
      </DialogContent>
    </Dialog>
  );
}

/** Members and settings of a conversation. */
export function ChatInfo({
  chat,
  open,
  onOpenChange,
  onLeft,
}: {
  chat: Conversation;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLeft: () => void;
}) {
  const { reload } = useChat();
  const [busy, setBusy] = useState(false);
  // Both are this person's own settings of the conversation.
  async function set(rpc: "chat_mute" | "chat_pin_chat", args: object) {
    setBusy(true);
    const { error } = await supabase.rpc(rpc, { p_conversation_id: chat.id, ...args });
    if (!error) await reload();
    setBusy(false);
    if (error) toast.error(t("İşlem yapılamadı, yeniden deneyin"));
  }
  return (
    <Sheet
      icon={chat.direct ? Info : UsersRound}
      open={open}
      onOpenChange={onOpenChange}
      title={chat.direct ? t("Sohbet bilgisi") : t("Grup bilgisi")}
      description={
        chat.direct
          ? t("Bu sohbeti yalnızca ikiniz okursunuz.")
          : t(
              "Bu grubu yalnızca aşağıdaki kişiler okur. Sonradan eklenen kişi önceki mesajları görmez.",
            )
      }
    >
      <label className="flex items-center justify-between gap-4">
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-medium">{t("Sessize al")}</span>
          <span className="text-xs text-foreground-muted">
            {t("Yeni mesajda uyarı çıkmaz, okunmamış sayısına eklenmez.")}
          </span>
        </span>
        <Switch
          checked={chat.muted}
          disabled={busy}
          aria-label={t("Sessize al")}
          onCheckedChange={(on) => void set("chat_mute", { p_muted: on })}
        />
      </label>
      <label className="flex items-center justify-between gap-4">
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-medium">{t("Sohbeti üste sabitle")}</span>
          <span className="text-xs text-foreground-muted">
            {t("Yalnızca sizin listenizde en üstte durur.")}
          </span>
        </span>
        <Switch
          checked={!!chat.pinned}
          disabled={busy}
          aria-label={t("Sohbeti üste sabitle")}
          onCheckedChange={(on) => void set("chat_pin_chat", { p_on: on })}
        />
      </label>
      {!chat.direct && (
        <GroupManage
          chat={chat}
          onLeft={() => {
            onOpenChange(false);
            onLeft();
          }}
        />
      )}
    </Sheet>
  );
}

const KEEP = "0";
const PERIODS: [string, string][] = [
  [KEEP, t("Silinmesin")],
  ["1", "1 ay"],
  ["3", "3 ay"],
  ["6", "6 ay"],
  ["12", t("1 yıl")],
  ["24", t("2 yıl")],
  ["36", t("3 yıl")],
  ["60", t("5 yıl")],
];
const periodName = (months: number | null) =>
  PERIODS.find(([v]) => v === String(months ?? 0))?.[1] ?? t("{count} ay", { count: months ?? 0 });

const LEAVE_NOTICE = t(
  "Onaylı tam günlük izinde olduğunuz günlerde panel kullanan çalışma arkadaşlarınız sohbette adınızın yanında “İzinde” ibaresini ve dönüş tarihinizi görür. İzin türü, başlangıç tarihi ve açıklamanız gösterilmez.",
);
const ONLINE_NOTICE = t(
  "Paneliniz açıkken çalışma arkadaşlarınız sizi çevrimiçi görür; bu bilgi saklanmaz.",
);

/** Who reads, how long messages stay and what colleagues see: everybody reads it, settings.edit changes it. */
export function ChatSettings() {
  const panel = usePanel();
  const { reloadAway } = useChat();
  const [saved, setSaved] = useState<{ months: number | null; leave: boolean }>();
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState<number | null>();
  const [busy, setBusy] = useState(false);
  const editor = panel.permissions.has("settings.edit");
  const hasLeave = panel.features.has("leave");
  useEffect(() => {
    let live = true;
    supabase
      .from("tenants")
      .select("chat_retention_months, chat_leave_status")
      .eq("id", panel.tenantId)
      .single()
      .then(
        ({ data }) =>
          live &&
          data &&
          setSaved({
            months: data.chat_retention_months as number | null,
            leave: !!data.chat_leave_status,
          }),
      );
    return () => {
      live = false;
    };
  }, [panel.tenantId, panel.revision]);

  async function save(change: {
    chat_retention_months?: number | null;
    chat_leave_status?: boolean;
  }) {
    setBusy(true);
    const { data, error } = await supabase
      .from("tenants")
      .update(change)
      .eq("id", panel.tenantId)
      .select("id");
    setBusy(false);
    if (error || !data?.length) {
      toast.error(t("Ayar kaydedilemedi, yeniden deneyin"));
      return false;
    }
    setSaved((now) =>
      now
        ? {
            months:
              change.chat_retention_months === undefined
                ? now.months
                : change.chat_retention_months,
            leave: change.chat_leave_status ?? now.leave,
          }
        : now,
    );
    return true;
  }
  async function keep(months: number | null) {
    if (await save({ chat_retention_months: months })) {
      setNext(undefined);
      toast.success(t("Saklama süresi kaydedildi"));
    }
  }
  if (!saved) return null;
  const { months, leave } = saved;
  const notice = leave && hasLeave ? `${LEAVE_NOTICE} ${ONLINE_NOTICE}` : ONLINE_NOTICE;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 border-l border-border px-4 py-2.5 text-xs font-medium hover:bg-surface-muted"
      >
        <Settings2 aria-hidden className="size-4 text-foreground-muted" />
        {t("Sohbet ayarları")}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          icon={Settings2}
          title={t("Sohbet ayarları")}
          description={t("Konuşmaları yalnızca içindeki kişiler okur.")}
        >
          {editor ? (
            <Field label={t("Mesajlar ne kadar saklansın?")}>
              {(p) => (
                <Select
                  value={String(months ?? 0)}
                  disabled={busy}
                  onValueChange={(v) => {
                    const to = v === KEEP ? null : Number(v);
                    // Shortening deletes messages: asked first.
                    if (to !== null && (months === null || to < months)) setNext(to);
                    else void keep(to);
                  }}
                >
                  <SelectTrigger id={p.id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PERIODS.map(([v, label]) => (
                      <SelectItem key={v} value={v}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          ) : (
            <p className="text-sm">
              {months === null
                ? t("Mesajlar kendiliğinden silinmez.")
                : t("Mesajlar {period} sonra kendiliğinden silinir.", {
                    period: periodName(months),
                  })}
            </p>
          )}
          {editor && hasLeave && (
            <label className="flex items-center justify-between gap-3 text-sm font-medium">
              {t("Sohbette izin durumunu göster")}
              <Switch
                checked={leave}
                disabled={busy}
                aria-label={t("Sohbette izin durumunu göster")}
                onCheckedChange={(on) =>
                  void save({ chat_leave_status: on }).then((ok) => {
                    if (ok) void reloadAway();
                  })
                }
              />
            </label>
          )}
          <div className="flex flex-col gap-2 rounded-card bg-surface-muted p-3 text-sm leading-relaxed">
            <p className="font-medium">
              {editor
                ? t("Çalışanlarınıza iletebileceğiniz bilgilendirme")
                : t("Çalışma arkadaşlarınız ne görür?")}
            </p>
            <p className="text-foreground-muted">{notice}</p>
            {editor && (
              <Button
                variant="secondary"
                size="sm"
                className="self-start"
                onClick={() =>
                  void navigator.clipboard.writeText(notice).then(
                    () => toast.success(t("Metin kopyalandı")),
                    () => toast.error(t("Metin kopyalanamadı")),
                  )
                }
              >
                <Copy />
                {t("Metni kopyala")}
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        icon={<Trash2 />}
        open={next !== undefined}
        onOpenChange={(o) => !o && setNext(undefined)}
        title={t("{period} süresini aşan mesajlar silinsin mi?", {
          period: periodName(next ?? null),
        })}
        points={[
          t("Bütün konuşmalarda {period} süresini aşan mesajlar ve dosyalar bu gece silinir.", {
            period: periodName(next ?? null),
          }),
          t("Sonrasında süresi dolan mesajlar her gece silinir."),
          t("Silinen mesajlar geri getirilemez."),
        ]}
        acknowledge={t("Okudum, anladım")}
        confirmLabel={t("Süreyi kaydet")}
        busy={busy}
        onConfirm={() => void keep(next ?? null)}
      />
    </>
  );
}
