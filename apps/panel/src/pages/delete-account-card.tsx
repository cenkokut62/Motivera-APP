import { Block, Button, ConfirmDialog, blockBodyClass, toast } from "@motivera/ui";
import { Trash2 } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });
/** Database messages with this code are Turkish and written for the person. */
const say = (e: { code?: string; message: string }) =>
  e.code === "P0001" ? e.message : "Tekrar deneyin.";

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
    if (error) return toast.error("Hesap silinemedi", { description: say(error) });
    setAsking(false);
    setAfter(data as string);
    toast.success("Talebiniz alındı", {
      description: `Hesabınız ${dateFmt.format(new Date(data as string))} tarihinde silinecek.`,
    });
  }

  async function cancel() {
    setBusy(true);
    const { error } = await supabase.rpc("cancel_account_deletion");
    setBusy(false);
    if (error) return toast.error("Vazgeçilemedi", { description: say(error) });
    setAfter(null);
    toast.success("Hesabınız silinmeyecek");
  }

  if (after === undefined) return null;
  return (
    <Block title="Hesabımı sil" icon={Trash2} bodyClassName={blockBodyClass}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 text-sm text-foreground-muted">
          {panel.isOwner ? (
            <>
              Firma sahibi hesabını silemez. Önce{" "}
              <Link to={`/${panel.slug}/firma`} className={linkClass}>
                Firma profili
              </Link>{" "}
              sayfasından sahipliği devredin.
            </>
          ) : after ? (
            <>
              Hesabınız{" "}
              <strong className="text-foreground">{dateFmt.format(new Date(after))}</strong>{" "}
              tarihinde silinecek. O güne kadar vazgeçebilirsiniz.
            </>
          ) : (
            "Panel ve mobil girişiniz kapanır. Personel kartınız ve talepleriniz firmada kalır."
          )}
        </p>
        {!panel.isOwner &&
          (after ? (
            <Button type="button" variant="secondary" disabled={busy} onClick={cancel}>
              Vazgeç
            </Button>
          ) : (
            <Button type="button" variant="secondary" onClick={() => setAsking(true)}>
              Hesabımı sil
            </Button>
          ))}
      </div>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title="Hesabınız silinsin mi?"
        points={[
          "Hesap 7 gün sonra silinir, o güne kadar vazgeçebilirsiniz.",
          "Şifreniz, rolleriniz, bildirimleriniz ve profil fotoğrafınız silinir.",
          "Personel kartınız, talepleriniz ve belgeleriniz firmanızda kalır.",
          "Birden çok firmada çalışıyorsanız hepsine girişiniz kapanır.",
        ]}
        acknowledge="Okudum, anladım"
        confirmLabel="Hesabımı sil"
        busy={busy}
        onConfirm={request}
      />
    </Block>
  );
}
