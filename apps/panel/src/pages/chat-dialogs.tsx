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
import { Clock, Info, LogOut, MessageSquareText, Trash2, UsersRound, X } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { type ChatMember, type Conversation, useChat, useSignedUrls } from "../lib/chat";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { matches } from "./audience";
import { UNKNOWN_PERSON } from "./chat-format";

interface Person {
  user_id: string;
  name: string | null;
  detail: string | null;
  avatar_path: string | null;
}

/** Colleagues with panel access, to pick from; people in `except` are left out. */
function PeoplePicker({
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
              <Avatar
                name={p.name ?? UNKNOWN_PERSON}
                id={p.user_id}
                size={34}
                src={url(p.avatar_path)}
              />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium">
                  {p.name ?? t("Firma yetkilisi")}
                </span>
                {p.detail && (
                  <span className="truncate text-xs text-foreground-muted">{p.detail}</span>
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
  const panel = usePanel();
  const { reload } = useChat();
  const [title, setTitle] = useState(chat.title ?? "");
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [removing, setRemoving] = useState<ChatMember | null>(null);
  const [busy, setBusy] = useState(false);
  const url = useSignedUrls(
    "avatars",
    chat.members.map((m) => m.avatar_path),
  );
  useEffect(() => setTitle(chat.title ?? ""), [chat.title, open]);
  const leaving = removing?.user_id === panel.userId;

  async function call(fn: string, args: Record<string, unknown>, done?: string) {
    setBusy(true);
    const { error } = await supabase.rpc(fn, { p_conversation_id: chat.id, ...args });
    if (!error) await reload();
    setBusy(false);
    if (error) {
      toast.error(error.code === "22023" ? error.message : t("İşlem yapılamadı, yeniden deneyin"));
      return false;
    }
    if (done) toast.success(done);
    return true;
  }

  return (
    <>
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
        footer={
          !chat.direct && (
            <Button
              variant="secondary"
              className="text-danger"
              onClick={() =>
                setRemoving(chat.members.find((m) => m.user_id === panel.userId) ?? null)
              }
            >
              {t("Gruptan ayrıl")}
            </Button>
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
            onCheckedChange={(on) => void call("chat_mute", { p_muted: on })}
          />
        </label>

        {chat.manageable && (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void call("chat_rename", { p_title: title }, t("Grup adı değişti"));
            }}
          >
            <Field label={t("Grup adı")} className="flex-1">
              {(p) => (
                <Input
                  {...p}
                  value={title}
                  maxLength={80}
                  onChange={(e) => setTitle(e.target.value)}
                />
              )}
            </Field>
            <Button
              type="submit"
              variant="secondary"
              disabled={busy || !title.trim() || title.trim() === chat.title}
            >
              {t("Kaydet")}
            </Button>
          </form>
        )}

        <section className="flex flex-col gap-3" aria-label={t("Kişiler")}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-heading text-sm font-semibold">
              {t("{count} kişi", { count: chat.members.length })}
            </h3>
            {chat.manageable && (
              <Button
                size="sm"
                variant="ghost"
                aria-expanded={adding}
                onClick={() => {
                  setPicked([]);
                  setAdding(!adding);
                }}
              >
                {adding ? t("Vazgeç") : t("Kişi ekle")}
              </Button>
            )}
          </div>
          {adding && (
            <div className="flex flex-col gap-3 rounded-card border border-border p-3">
              <PeoplePicker
                except={chat.members.map((m) => m.user_id)}
                picked={picked}
                onChange={setPicked}
              />
              <Button
                size="sm"
                className="self-start"
                disabled={busy || picked.length === 0}
                onClick={async () => {
                  if (await call("chat_add", { p_users: picked }, t("Gruba eklendi")))
                    setAdding(false);
                }}
              >
                {t("Gruba ekle")}
              </Button>
            </div>
          )}
          <ul className="flex flex-col">
            {chat.members.map((m) => (
              <li key={m.user_id} className="flex items-center gap-3 py-2">
                <Avatar
                  name={m.name ?? UNKNOWN_PERSON}
                  id={m.user_id}
                  size={34}
                  src={url(m.avatar_path)}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">
                    {m.name ?? UNKNOWN_PERSON}
                    {m.user_id === panel.userId && ` ${t("(siz)")}`}
                  </span>
                  {(m.manager || !m.active) && (
                    <span className="text-xs text-foreground-muted">
                      {[m.manager && t("Grup yöneticisi"), !m.active && t("Panel erişimi yok")]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}
                </span>
                {chat.manageable && m.user_id !== panel.userId && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t("{name}: gruptan çıkar", { name: m.name ?? UNKNOWN_PERSON })}
                    onClick={() => setRemoving(m)}
                  >
                    {t("Çıkar")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      </Sheet>
      <ConfirmDialog
        icon={leaving ? <LogOut /> : <X />}
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={
          leaving
            ? t("Gruptan ayrılmak istiyor musunuz?")
            : t("{name} gruptan çıkarılsın mı?", { name: removing?.name ?? UNKNOWN_PERSON })
        }
        points={
          leaving
            ? [
                t("Grubun mesajlarını artık göremezsiniz."),
                t("Yazdığınız mesajlar grupta kalır."),
                ...(chat.members.length === 1
                  ? [t("Grupta başka kimse yok: grup ve bütün mesajları silinir.")]
                  : [t("Yeniden eklenirseniz yalnızca yeni mesajları görürsünüz.")]),
              ]
            : [
                t("Grubun mesajlarını artık göremez."),
                t("Yazdığı mesajlar grupta kalır."),
                t("Gruptakiler çıkarıldığını görür."),
              ]
        }
        confirmLabel={leaving ? t("Gruptan ayrıl") : t("Gruptan çıkar")}
        busy={busy}
        onConfirm={async () => {
          if (!removing) return;
          const self = leaving;
          if (!(await call("chat_remove", { p_user_id: removing.user_id }))) return;
          setRemoving(null);
          if (self) {
            onOpenChange(false);
            onLeft();
          }
        }}
      />
    </>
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

/** How long the firm keeps messages: everybody reads it, settings.edit changes it. */
export function RetentionNote() {
  const panel = usePanel();
  const [months, setMonths] = useState<number | null>();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [value, setValue] = useState(KEEP);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    supabase
      .from("tenants")
      .select("chat_retention_months")
      .eq("id", panel.tenantId)
      .single()
      .then(({ data }) => live && data && setMonths(data.chat_retention_months as number | null));
    return () => {
      live = false;
    };
  }, [panel.tenantId, panel.revision]);
  if (months === undefined) return null;

  const next = value === KEEP ? null : Number(value);
  const deletes = next !== null && (months === null || next < months);
  async function save() {
    setBusy(true);
    const { data, error } = await supabase
      .from("tenants")
      .update({ chat_retention_months: next })
      .eq("id", panel.tenantId)
      .select("id");
    setBusy(false);
    if (error || !data?.length) return toast.error(t("Süre kaydedilemedi, yeniden deneyin"));
    setMonths(next);
    setConfirm(false);
    setOpen(false);
    toast.success(t("Saklama süresi kaydedildi"));
  }
  return (
    <div className="border-t border-border px-4 py-3 text-xs leading-relaxed text-foreground-muted">
      {t("Konuşmaları yalnızca içindeki kişiler okur.")}{" "}
      {months === null
        ? t("Mesajlar kendiliğinden silinmez.")
        : t("Mesajlar {period} sonra kendiliğinden silinir.", { period: periodName(months) })}{" "}
      {panel.permissions.has("settings.edit") && (
        <button
          type="button"
          className="font-medium text-primary underline-offset-4 hover:underline"
          onClick={() => {
            setValue(String(months ?? 0));
            setOpen(true);
          }}
        >
          {t("Süreyi değiştir")}
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          icon={Clock}
          title={t("Mesajların saklama süresi")}
          description={t(
            "Firmadaki bütün konuşmalar için geçerlidir. Süreyi veri sorumlusu olarak firmanız belirler.",
          )}
          footer={
            <Button
              disabled={busy || next === months}
              onClick={() => (deletes ? setConfirm(true) : void save())}
            >
              {t("Kaydet")}
            </Button>
          }
        >
          <Field label={t("Mesajlar ne kadar saklansın?")}>
            {(p) => (
              <Select value={value} onValueChange={setValue}>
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
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        icon={<Trash2 />}
        open={confirm}
        onOpenChange={setConfirm}
        title={t("{period} süresini aşan mesajlar silinsin mi?", { period: periodName(next) })}
        points={[
          t("Bütün konuşmalarda {period} süresini aşan mesajlar ve dosyalar bu gece silinir.", {
            period: periodName(next),
          }),
          t("Sonrasında süresi dolan mesajlar her gece silinir."),
          t("Silinen mesajlar geri getirilemez."),
        ]}
        acknowledge={t("Okudum, anladım")}
        confirmLabel={t("Süreyi kaydet")}
        busy={busy}
        onConfirm={() => void save()}
      />
    </div>
  );
}
