import { t } from "@motivera/ui/i18n";
import { Avatar, Button, ConfirmDialog, Input, Switch, cn, toast } from "@motivera/ui";
import { LogOut, Trash2, X } from "@motivera/ui/icons";
import { Camera, ShieldCheck, ShieldOff, UserMinus, UserPlus } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type ChatMember, type Conversation, useChat, useSignedUrls } from "../lib/chat";
import { usePanel } from "../lib/panel";
import { shrink } from "../lib/photo";
import { supabase } from "../lib/supabase";
import { matches } from "./audience";
import { PeoplePicker } from "./chat-dialogs";
import { UNKNOWN_PERSON } from "./chat-format";
import { WithStatus, useStatus } from "./chat-status";

type Confirm = { kind: "leave" } | { kind: "delete" } | { kind: "remove"; member: ChatMember };

/** A group's photo, details, members, admins and permissions. */
export function GroupManage({
  chat,
  onLeft,
  onPerson,
}: {
  chat: Conversation;
  onLeft: () => void;
  onPerson: (userId: string) => void;
}) {
  const status = useStatus();
  const panel = usePanel();
  const { reload } = useChat();
  const admin = chat.manageable;
  const canEdit = admin || !chat.info_admins_only;
  const canAdd = admin || !chat.add_admins_only;
  const [title, setTitle] = useState(chat.title ?? "");
  const [about, setAbout] = useState(chat.about ?? "");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const avatar = useSignedUrls(
    "avatars",
    chat.members.map((m) => m.avatar_path),
  );
  const photo = useSignedUrls("chat-files", [chat.photo_path]);
  useEffect(() => setTitle(chat.title ?? ""), [chat.title]);
  useEffect(() => setAbout(chat.about ?? ""), [chat.about]);
  const changed = title.trim() !== chat.title || about.trim() !== (chat.about ?? "");

  async function call(fn: string, args: Record<string, unknown>, done?: string) {
    setBusy(true);
    const { error } = await supabase.rpc(fn, { p_conversation_id: chat.id, ...args });
    await reload();
    setBusy(false);
    if (error) {
      toast.error(error.code === "22023" ? error.message : t("İşlem yapılamadı, yeniden deneyin"));
      return false;
    }
    if (done) toast.success(done);
    return true;
  }
  async function saveDetails() {
    if (title.trim() !== chat.title && !(await call("chat_rename", { p_title: title }))) return;
    if (about.trim() !== (chat.about ?? "") && !(await call("chat_set_about", { p_about: about })))
      return;
    toast.success(t("Grup bilgisi kaydedildi"));
  }
  async function changePhoto(chosen: File) {
    setBusy(true);
    const small = await shrink(chosen).catch(() => null);
    if (!small) {
      setBusy(false);
      return void toast.error(t("Bu dosya bir fotoğraf olarak açılamadı"));
    }
    const ext = small.type === "image/webp" ? "webp" : "png";
    const path = `${panel.tenantId}/${chat.id}/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage
      .from("chat-files")
      .upload(path, small, { contentType: small.type });
    if (error) {
      setBusy(false);
      return void toast.error(t("Fotoğraf yüklenemedi, yeniden deneyin"));
    }
    await call("chat_set_photo", { p_path: path }, t("Grup fotoğrafı değişti"));
  }
  async function confirmed() {
    if (!confirm) return;
    if (confirm.kind === "remove") {
      if (await call("chat_remove", { p_user_id: confirm.member.user_id })) setConfirm(null);
      return;
    }
    const ok =
      confirm.kind === "delete"
        ? await call("chat_delete_group", {}, t("Grup silindi"))
        : await call("chat_remove", { p_user_id: panel.userId });
    if (!ok) return;
    setConfirm(null);
    onLeft();
  }
  const rule = (arg: string, checked: boolean, label: string) => (
    <label className="flex items-center justify-between gap-3 py-1.5 text-sm">
      {label}
      <Switch
        checked={checked}
        disabled={!admin || busy}
        aria-label={label}
        onCheckedChange={(on) => void call("chat_set_rules", { [arg]: on })}
      />
    </label>
  );
  const section = (name: string, children: ReactNode) => (
    <section aria-label={name} className="flex flex-col gap-2 border-t border-border pt-4">
      <h3 className="font-heading text-sm font-semibold">{name}</h3>
      {children}
    </section>
  );
  const onlyAdmin =
    admin && !chat.members.some((m) => m.manager && m.active && m.user_id !== panel.userId);
  const shown = chat.members.filter((m) => matches(m.name ?? "", query));

  return (
    <>
      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          disabled={!canEdit || busy}
          onClick={() => file.current?.click()}
          aria-label={t("Grup fotoğrafını değiştir")}
          className="relative grid size-24 place-items-center overflow-hidden rounded-full bg-accent-soft text-on-accent-soft"
        >
          {photo(chat.photo_path) ? (
            <img src={photo(chat.photo_path)} alt="" className="size-full object-cover" />
          ) : (
            <span aria-hidden className="font-heading text-2xl font-semibold">
              {(chat.title ?? "").slice(0, 1).toLocaleUpperCase("tr")}
            </span>
          )}
          {canEdit && (
            <span className="absolute inset-x-0 bottom-0 grid place-items-center bg-black/55 py-1 text-white">
              <Camera aria-hidden className="size-4" />
            </span>
          )}
        </button>
        <input
          ref={file}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(e) => {
            const chosen = e.target.files?.[0];
            e.target.value = "";
            if (chosen) void changePhoto(chosen);
          }}
        />
        {chat.photo_path && canEdit && (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void call("chat_set_photo", { p_path: null })}
          >
            {t("Fotoğrafı kaldır")}
          </Button>
        )}
      </div>

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void saveDetails();
        }}
      >
        <Input
          aria-label={t("Grup adı")}
          value={title}
          maxLength={80}
          disabled={!canEdit}
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          aria-label={t("Grup açıklaması")}
          placeholder={t("Bu grup ne için?")}
          value={about}
          rows={2}
          maxLength={500}
          disabled={!canEdit}
          onChange={(e) => setAbout(e.target.value)}
          className="resize-none rounded-control border border-border-input bg-background px-3 py-2 text-sm disabled:opacity-60 pointer-coarse:text-base"
        />
        {canEdit && changed && (
          <Button size="sm" type="submit" className="self-start" disabled={busy || !title.trim()}>
            {t("Kaydet")}
          </Button>
        )}
      </form>

      {section(
        t("{count} kişi", { count: chat.members.length }),
        <>
          {chat.members.length > 6 && (
            <Input
              type="search"
              aria-label={t("Üye ara")}
              placeholder={t("Üye ara")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          {canAdd && (
            <Button
              size="sm"
              variant="secondary"
              className="self-start"
              aria-expanded={adding}
              onClick={() => {
                setPicked([]);
                setAdding(!adding);
              }}
            >
              {adding ? <X /> : <UserPlus />}
              {adding ? t("Vazgeç") : t("Kişi ekle")}
            </Button>
          )}
          {adding && canAdd && (
            <div className="flex flex-col gap-3 rounded-card border border-border p-3">
              <PeoplePicker
                except={chat.members.map((m) => m.user_id)}
                picked={picked}
                onChange={setPicked}
              />
              <p className="text-xs text-foreground-muted">
                {t("Sonradan eklenen kişi önceki mesajları görmez.")}
              </p>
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
            {shown.map((m) => {
              const name = m.name ?? UNKNOWN_PERSON;
              return (
                <li key={m.user_id} className="flex items-center gap-2 py-1.5">
                  <button
                    type="button"
                    aria-label={t("{name}: kişi kartı", { name })}
                    onClick={() => onPerson(m.user_id)}
                    className="rounded-full"
                  >
                    <WithStatus id={m.user_id}>
                      <Avatar name={name} id={m.user_id} size={34} src={avatar(m.avatar_path)} />
                    </WithStatus>
                  </button>
                  <span className="flex min-w-0 flex-1 flex-col pl-1">
                    <span className="truncate text-sm font-medium">
                      {name}
                      {m.user_id === panel.userId && ` ${t("(siz)")}`}
                    </span>
                    {(!m.active || status(m.user_id)?.away || m.detail) && (
                      <span className="truncate text-xs text-foreground-muted">
                        {!m.active
                          ? t("Panel erişimi yok")
                          : status(m.user_id)?.away
                            ? status(m.user_id)!.label
                            : m.detail}
                      </span>
                    )}
                  </span>
                  {m.manager && (
                    <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[0.6875rem] font-medium text-on-accent-soft">
                      {t("Yönetici")}
                    </span>
                  )}
                  {admin && m.user_id !== panel.userId && (
                    <>
                      {(m.active || m.manager) && (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          disabled={busy}
                          className={cn(!m.active && "text-foreground-muted")}
                          aria-label={
                            m.manager
                              ? t("{name}: yöneticiliği al", { name })
                              : t("{name}: yönetici yap", { name })
                          }
                          title={m.manager ? t("Yöneticiliği al") : t("Yönetici yap")}
                          onClick={() =>
                            void call("chat_set_admin", {
                              p_user_id: m.user_id,
                              p_admin: !m.manager,
                            })
                          }
                        >
                          {m.manager ? <ShieldOff /> : <ShieldCheck />}
                        </Button>
                      )}
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={t("{name}: gruptan çıkar", { name })}
                        title={t("Gruptan çıkar")}
                        onClick={() => setConfirm({ kind: "remove", member: m })}
                      >
                        <UserMinus />
                      </Button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </>,
      )}

      {section(
        t("Grup izinleri"),
        <>
          {!admin && (
            <p className="text-xs text-foreground-muted">{t("Yalnızca yöneticiler değiştirir.")}</p>
          )}
          {rule("p_send_admins", chat.send_admins_only, t("Yalnızca yöneticiler yazsın"))}
          {rule(
            "p_info_admins",
            chat.info_admins_only,
            t("Bilgileri yalnızca yöneticiler değiştirsin"),
          )}
          {rule("p_add_admins", chat.add_admins_only, t("Kişiyi yalnızca yöneticiler eklesin"))}
        </>,
      )}

      <div className="flex flex-col items-start gap-1 border-t border-border pt-3">
        <Button variant="ghost" size="sm" onClick={() => setConfirm({ kind: "leave" })}>
          <LogOut />
          {t("Gruptan ayrıl")}
        </Button>
        {admin && (
          <Button
            variant="ghost"
            size="sm"
            className="text-danger"
            onClick={() => setConfirm({ kind: "delete" })}
          >
            <Trash2 />
            {t("Grubu sil")}
          </Button>
        )}
      </div>

      <ConfirmDialog
        icon={confirm?.kind === "leave" ? <LogOut /> : <Trash2 />}
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={
          confirm?.kind === "delete"
            ? t("Grup silinsin mi?")
            : confirm?.kind === "remove"
              ? t("{name} gruptan çıkarılsın mı?", {
                  name: confirm.member.name ?? UNKNOWN_PERSON,
                })
              : t("Gruptan ayrılmak istiyor musunuz?")
        }
        points={
          confirm?.kind === "delete"
            ? [
                t("Grubun bütün mesajları ve dosyaları herkes için silinir."),
                t("Bu işlem geri alınamaz."),
              ]
            : confirm?.kind === "remove"
              ? [
                  t("Grubun mesajlarını artık göremez."),
                  t("Yazdığı mesajlar grupta kalır."),
                  t("Gruptakiler çıkarıldığını görür."),
                ]
              : chat.members.length === 1
                ? [t("Grupta başka kimse yok: grup ve bütün mesajları silinir.")]
                : [
                    t("Grubun mesajlarını artık göremezsiniz."),
                    t("Yazdığınız mesajlar grupta kalır."),
                    onlyAdmin
                      ? t("Tek yönetici sizsiniz: en eski üye yönetici olur.")
                      : t("Yeniden eklenirseniz yalnızca yeni mesajları görürsünüz."),
                  ]
        }
        confirmLabel={
          confirm?.kind === "delete"
            ? t("Grubu sil")
            : confirm?.kind === "remove"
              ? t("Gruptan çıkar")
              : t("Gruptan ayrıl")
        }
        busy={busy}
        onConfirm={() => void confirmed()}
      />
    </>
  );
}
