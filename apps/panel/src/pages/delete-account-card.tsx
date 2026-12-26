import { dateLocale, rich, t } from "@motivera/ui/i18n";
import { Block, Button, ConfirmDialog, blockBodyClass, toast } from "@motivera/ui";
import { Trash2 } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" });
/** Database messages with this code are Turkish and written for the person. */
const say = (e: { code?: string; message: string }) =>
  e.code === "P0001" ? e.message : t("Tekrar deneyin.");

/** The person deletes their own sign-in account; seven days to change their mind (doc §13). */
export function DeleteAccountCard() {
  const panel = usePanel();
  /** undefined while loading; null when nothing is pending. */
  const [after, setAfter] = useState<string | null>();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    supabase.rpc("my_account_deletion").then(({ data, error }) => {
      if (!cancelled && !error) setAfter(data as string | null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function request() {
    setBusy(true);
    const { data, error } = await supabase.rpc("request_account_deletion");
    setBusy(false);
    if (error) return toast.error(t("Hesap silinemedi"), { description: say(error) });
    setAsking(false);
    setAfter(data as string);
    toast.success(t("Talebiniz alındı"), {
      description: t("Hesabınız {date} tarihinde silinecek.", {
        date: dateFmt.format(new Date(data as string)),
      }),
    });
  }

  async function cancel() {
    setBusy(true);
    const { error } = await supabase.rpc("cancel_account_deletion");
    setBusy(false);
    if (error) return toast.error(t("Vazgeçilemedi"), { description: say(error) });
    setAfter(null);
    toast.success(t("Hesabınız silinmeyecek"));
  }

  if (after === undefined) return null;
  return (
    <Block title={t("Hesabımı sil")} icon={Trash2} bodyClassName={blockBodyClass}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 text-sm text-foreground-muted">
          {panel.isOwner ? (
            <>
              {rich("Firma sahibi hesabını silemez. Önce {link} sayfasından sahipliği devredin.", {
                link: (
                  <Link to={`/${panel.slug}/firma`} className={linkClass}>
                    {t("Firma profili")}
                  </Link>
                ),
              })}
            </>
          ) : after ? (
            <>
              {rich("Hesabınız {date} tarihinde silinecek. O güne kadar vazgeçebilirsiniz.", {
                date: (
                  <strong className="text-foreground">{dateFmt.format(new Date(after))}</strong>
                ),
              })}
            </>
          ) : (
            t("Panel ve mobil girişiniz kapanır. Personel kartınız ve talepleriniz firmada kalır.")
          )}
        </p>
        {!panel.isOwner &&
          (after ? (
            <Button type="button" variant="secondary" disabled={busy} onClick={cancel}>
              {t("Vazgeç")}
            </Button>
          ) : (
            <Button type="button" variant="secondary" onClick={() => setAsking(true)}>
              {t("Hesabımı sil")}
            </Button>
          ))}
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t("Hesabınız silinsin mi?")}
        points={[
          t("Hesap 7 gün sonra silinir, o güne kadar vazgeçebilirsiniz."),
          t("Şifreniz, rolleriniz, bildirimleriniz ve profil fotoğrafınız silinir."),
          t("Personel kartınız, talepleriniz ve belgeleriniz firmanızda kalır."),
          t("Birden çok firmada çalışıyorsanız hepsine girişiniz kapanır."),
        ]}
        acknowledge={t("Okudum, anladım")}
        confirmLabel={t("Hesabımı sil")}
        busy={busy}
        onConfirm={request}
      />
    </Block>
  );
}
