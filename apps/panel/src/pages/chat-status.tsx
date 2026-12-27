import { dateLocale, t } from "@motivera/ui/i18n";
import { Button, Dialog, DialogContent, Switch, cn, toast } from "@motivera/ui";
import { Copy, Plane } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { useChat } from "../lib/chat";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

export interface Status {
  away: boolean;
  label: string;
}

/** Leave wins over online: a panel left open does not mean the person is at work. */
export function statusOf(
  id: string,
  away: Map<string, string | null>,
  online: Set<string>,
): Status | null {
  if (away.has(id)) {
    const back = away.get(id);
    // A plain date: read and shown as UTC, so it is the same day everywhere.
    const day =
      back &&
      new Date(back).toLocaleDateString(dateLocale(), {
        day: "numeric",
        month: "long",
        timeZone: "UTC",
      });
    return { away: true, label: day ? t("İzinde · dönüş {date}", { date: day }) : t("İzinde") };
  }
  return online.has(id) ? { away: false, label: t("Çevrimiçi") } : null;
}

export function useStatus() {
  const { away, online } = useChat();
  return (id: string | undefined) => (id ? statusOf(id, away, online) : null);
}

/** An avatar with the person's dot on its corner. */
export function WithStatus({ id, children }: { id?: string; children: ReactNode }) {
  const status = useStatus()(id);
  if (!status) return <>{children}</>;
  return (
    <span className="relative inline-flex shrink-0">
      {children}
      <span
        className={cn(
          "absolute right-0 bottom-0 size-2.5 rounded-full ring-2 ring-background",
          status.away ? "bg-warning" : "bg-success",
        )}
      >
        <span className="sr-only">{status.label}</span>
      </span>
    </span>
  );
}

const notice = () =>
  t(
    "Panel kullanan çalışma arkadaşlarınız, onaylı tam günlük izinde olduğunuz günlerde sohbette adınızın yanında “İzinde” ibaresini ve dönüş tarihinizi görür. İzin türü, başlangıç tarihi ve açıklamanız gösterilmez. Paneliniz açıkken çevrimiçi görünürsünüz; çevrimiçi bilgisi saklanmaz. Bu bilgiler ekip içi iletişimi planlamak için gösterilir.",
  );

/** The firm's switch for the leave status, with a note it can pass on to its employees. */
export function LeaveStatusSetting() {
  const panel = usePanel();
  const { reloadAway } = useChat();
  const [on, setOn] = useState<boolean>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const shown = panel.permissions.has("settings.edit") && panel.features.has("leave");
  useEffect(() => {
    if (!shown) return;
    let live = true;
    supabase
      .from("tenants")
      .select("chat_leave_status")
      .eq("id", panel.tenantId)
      .single()
      .then(({ data }) => live && data && setOn(!!data.chat_leave_status));
    return () => {
      live = false;
    };
  }, [shown, panel.tenantId, panel.revision]);
  if (!shown || on === undefined) return null;

  async function save(next: boolean) {
    setBusy(true);
    const { data, error } = await supabase
      .from("tenants")
      .update({ chat_leave_status: next })
      .eq("id", panel.tenantId)
      .select("id");
    setBusy(false);
    if (error || !data?.length) return toast.error(t("Ayar kaydedilemedi, yeniden deneyin"));
    setOn(next);
    void reloadAway();
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-2 border-t border-border px-4 py-2.5 text-left text-xs text-foreground-muted hover:bg-surface-muted"
      >
        <Plane aria-hidden className="size-3.5" />
        <span className="flex-1 font-medium">{t("İzin durumu")}</span>
        <span>{on ? t("Açık") : t("Kapalı")}</span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          icon={Plane}
          title={t("İzin durumu")}
          description={t(
            "Açıkken, onaylı izindeki kişinin yanında “İzinde” ve dönüş tarihi görünür. İzin türü gösterilmez.",
          )}
        >
          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            {t("Sohbette izin durumunu göster")}
            <Switch checked={on} disabled={busy} onCheckedChange={(next) => void save(next)} />
          </label>
          <div className="flex flex-col gap-2 rounded-card bg-surface-muted p-3 text-sm leading-relaxed">
            <p className="font-medium">{t("Çalışanlarınıza iletebileceğiniz bilgilendirme")}</p>
            <p className="text-foreground-muted">{notice()}</p>
            <Button
              variant="secondary"
              size="sm"
              className="self-start"
              onClick={() =>
                void navigator.clipboard.writeText(notice()).then(
                  () => toast.success(t("Metin kopyalandı")),
                  () => toast.error(t("Metin kopyalanamadı")),
                )
              }
            >
              <Copy />
              {t("Metni kopyala")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
