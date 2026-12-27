import { Avatar, Button, Dialog, DialogContent, toast } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { MessageSquareMore, UsersRound } from "@motivera/ui/icons";
import { Link, useNavigate } from "react-router";
import { type Conversation, useChat, useSignedUrls } from "../lib/chat";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { UNKNOWN_PERSON } from "./chat-format";
import { WithStatus, useStatus } from "./chat-status";

/** Who a member is, over the chat: nothing written or attached is lost by looking. */
export function PersonCard({
  chat,
  userId,
  onClose,
}: {
  chat: Conversation;
  userId: string;
  onClose: () => void;
}) {
  const panel = usePanel();
  const navigate = useNavigate();
  const status = useStatus()(userId);
  const { reload } = useChat();
  const m = chat.members.find((x) => x.user_id === userId);
  const avatar = useSignedUrls("avatars", [m?.avatar_path]);
  if (!m) return null;
  const name = m.name ?? UNKNOWN_PERSON;
  const self = userId === panel.userId;
  async function write() {
    const { data, error } = await supabase.rpc("chat_start", {
      p_tenant_id: panel.tenantId,
      p_users: [userId],
      p_title: null,
    });
    if (error) return void toast.error(t("Sohbet açılamadı"));
    await reload();
    onClose();
    void navigate(`/${panel.slug}/sohbet/${data as string}`);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent icon={UsersRound} title={t("Kişi")} aria-describedby={undefined}>
        <div className="flex items-center gap-4">
          <WithStatus id={userId}>
            <Avatar name={name} id={userId} size={64} src={avatar(m.avatar_path)} />
          </WithStatus>
          <div className="flex min-w-0 flex-col pl-1">
            <p className="font-heading text-lg font-semibold break-words">{name}</p>
            {m.detail && <p className="text-sm text-foreground-muted">{m.detail}</p>}
            {(!m.active || status?.label) && (
              <p className="text-sm text-foreground-muted">
                {m.active ? status!.label : t("Panel erişimi yok")}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {m.employee_id && panel.permissions.has("employees.view") && (
            <Button asChild variant="secondary">
              <Link to={`/${panel.slug}/personel/${m.employee_id}`}>
                {t("Personel kartını aç")}
              </Link>
            </Button>
          )}
          {!self && m.active && !chat.direct && (
            <Button onClick={() => void write()}>
              <MessageSquareMore />
              {t("Mesaj gönder")}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
