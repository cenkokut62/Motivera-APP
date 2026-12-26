import { t, rich } from "@motivera/ui/i18n";
import {
  Alert,
  Badge,
  Block,
  Button,
  CodeInput,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Switch,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { ShieldCheck, Smartphone } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { AuthLayout, linkClass } from "../lib/ui";

type Step =
  | { kind: "loading" }
  | { kind: "verify"; factorId: string }
  | { kind: "enroll"; factorId: string; qr: string; secret: string }
  | { kind: "error" };

/** The session has a verified app whose code it has not entered yet. */
export async function needsCode() {
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return data?.nextLevel === "aal2" && data.currentLevel !== "aal2";
}

/** Asks for the code of the person's authenticator app, or sets one up first; onDone runs with an aal2 session. */
export function TwoFactorForm({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<Step>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data, error: listError } = await supabase.auth.mfa.listFactors();
      if (cancelled) return;
      if (listError || !data) return setStep({ kind: "error" });
      // One app per account: whoever also works in HQ uses the same one.
      const verified = data.totp.find((f) => f.status === "verified");
      if (verified) return setStep({ kind: "verify", factorId: verified.id });

      // A setup left half-done has no QR to show again: start over.
      for (const f of data.all.filter((f) => f.status === "unverified"))
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      if (cancelled) return;
      const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        issuer: "Motivera",
        friendlyName: "Motivera",
      });
      if (cancelled) return;
      if (enrollError) return setStep({ kind: "error" });
      setStep({
        kind: "enroll",
        factorId: enrolled.id,
        qr: enrolled.totp.qr_code,
        secret: enrolled.totp.secret,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function verify(value: string) {
    if (busy || (step.kind !== "verify" && step.kind !== "enroll")) return;
    if (!/^\d{6}$/.test(value)) return setError(t("Uygulamadaki 6 haneli kodu yazın"));
    setBusy(true);
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: step.factorId,
      code: value,
    });
    setBusy(false);
    if (!verifyError) return onDone();
    setCode("");
    setError(
      verifyError.status === 429
        ? t("Çok fazla deneme yapıldı. Biraz bekleyip tekrar deneyin.")
        : t("Kod geçersiz veya süresi doldu. Uygulamadaki güncel kodu yazın."),
    );
  }

  if (step.kind === "loading")
    return (
      <p role="status" className="text-sm text-foreground-muted">
        {t("Hazırlanıyor…")}
      </p>
    );
  if (step.kind === "error")
    return <Alert>{t("Doğrulama hazırlanamadı. Sayfayı yenileyip tekrar deneyin.")}</Alert>;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void verify(code);
      }}
      className="flex flex-col gap-5"
    >
      {step.kind === "enroll" && (
        <ol className="flex flex-col gap-4 text-sm">
          <li className="flex flex-col gap-3">
            <span>
              <strong className="font-semibold">1.</strong>{" "}
              {t(
                "Telefonunuzda Google Authenticator veya Microsoft Authenticator gibi bir doğrulama uygulaması açın ve bu kodu okutun.",
              )}
            </span>
            <span className="flex flex-wrap items-center gap-4 rounded-card bg-surface p-3 ring-1 ring-border/70">
              <img
                src={step.qr}
                alt={t("Doğrulama uygulaması için QR kod")}
                className="size-36 shrink-0 rounded-[10px] bg-white p-1.5"
              />
              <span className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-[0.8125rem] text-foreground-muted">
                {t("Okutamıyorsanız bu anahtarı uygulamaya elle girin:")}
                <code className="font-mono text-xs break-all text-foreground select-all">
                  {step.secret}
                </code>
              </span>
            </span>
          </li>
          <li>
            <strong className="font-semibold">2.</strong>{" "}
            {t("Uygulamanın gösterdiği 6 haneli kodu yazın.")}
          </li>
        </ol>
      )}
      {/* The sixth digit submits by itself; the button stays for keyboard users and retries. */}
      <Field label={t("Doğrulama kodu")} error={error ?? undefined}>
        {(p) => (
          <CodeInput
            id={p.id}
            aria-describedby={p["aria-describedby"]}
            invalid={Boolean(error)}
            disabled={busy}
            autoFocus
            value={code}
            onChange={(v) => {
              setCode(v);
              setError(null);
            }}
            onComplete={(v) => void verify(v)}
          />
        )}
      </Field>
      <Button type="submit" disabled={busy} size="lg" className="w-full">
        {busy ? t("Doğrulanıyor…") : step.kind === "enroll" ? t("Kurulumu tamamla") : t("Doğrula")}
      </Button>
      <p className="text-[0.8125rem] text-foreground-muted">
        {step.kind === "enroll"
          ? t(
              "Kod girdiğinizde mobil uygulamadaki oturumunuz kapanır. Telefon numaranız ve şifrenizle yeniden girersiniz.",
            )
          : t(
              "Telefonunuzu kaybettiyseniz destek@motivera.app adresine yazın. Kimliğinizi doğrulayıp sıfırlarız.",
            )}
      </p>
    </form>
  );
}

/** /_dogrulama — between the password and the panel, for people with an app and firms that require one (doc §16). */
export function TwoFactorPage() {
  const navigate = useNavigate();
  const { state } = useLocation() as { state: { from?: string; enroll?: boolean } | null };
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) setReady(true);
      else void navigate("/", { replace: true });
    });
  }, [navigate]);

  if (!ready) return null;
  return (
    <AuthLayout
      title={state?.enroll ? t("İki adımlı doğrulamayı kurun") : t("İki adımlı doğrulama")}
      description={
        state?.enroll
          ? t("Firmanız, panele giren herkesin telefonundaki kodla doğrulama yapmasını istiyor.")
          : t("Doğrulama uygulamanızdaki 6 haneli kodu yazın.")
      }
    >
      <TwoFactorForm onDone={() => void navigate(state?.from ?? "/", { replace: true })} />
      <button
        type="button"
        onClick={async () => {
          await supabase.auth.signOut({ scope: "local" });
          void navigate("/", { replace: true });
        }}
        className={`self-start text-sm ${linkClass}`}
      >
        {t("Farklı hesapla giriş yap")}
      </button>
    </AuthLayout>
  );
}

/** Whether the firm requires the code from everyone who opens its panel. */
function useRequired(tenantId: string) {
  const [required, setRequired] = useState<boolean>();
  const load = useCallback(async () => {
    const { data } = await supabase
      .from("tenants")
      .select("require_two_factor")
      .eq("id", tenantId)
      .maybeSingle<{ require_two_factor: boolean }>();
    if (data) setRequired(data.require_two_factor);
  }, [tenantId]);
  useEffect(() => {
    void load();
  }, [load]);
  return [required, load] as const;
}

/** Profilim: set up or remove the person's own authenticator app. */
export function TwoFactorCard() {
  const { tenantId } = usePanel();
  const [required] = useRequired(tenantId);
  /** undefined while loading. */
  const [factorIds, setFactorIds] = useState<string[]>();
  const [dialog, setDialog] = useState<"setup" | "remove" | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.auth.mfa.listFactors();
    if (data) setFactorIds(data.totp.filter((f) => f.status === "verified").map((f) => f.id));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  async function remove() {
    setBusy(true);
    for (const factorId of factorIds ?? []) {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) {
        setBusy(false);
        return void toast.error(t("Kapatılamadı"), { description: t("Tekrar deneyin.") });
      }
    }
    // The open session still says it was confirmed by the app that is gone.
    await supabase.auth.refreshSession();
    setBusy(false);
    setDialog(null);
    toast.success(t("İki adımlı doğrulama kapatıldı"));
    void load();
  }

  if (!factorIds || required === undefined) return null;
  const on = factorIds.length > 0;
  return (
    <Block
      title={t("İki adımlı doğrulama")}
      icon={Smartphone}
      note={t("Şifreniz başkasının eline geçse bile paneliniz açılmaz.")}
      bodyClassName={blockBodyClass}
      action={<Badge tone={on ? "success" : "neutral"}>{on ? t("Açık") : t("Kapalı")}</Badge>}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 text-sm text-foreground-muted">
          {on
            ? required
              ? t(
                  "Panele girerken telefonunuzdaki kod istenir. Firmanız bunu zorunlu tuttuğu için kapatamazsınız.",
                )
              : t("Panele girerken telefonunuzdaki kod istenir.")
            : t(
                "Panele girerken şifrenizden sonra telefonunuzdaki doğrulama uygulamasının gösterdiği kod da istenir. Açmanızı öneririz.",
              )}
        </p>
        {on ? (
          !required && (
            <Button type="button" variant="secondary" onClick={() => setDialog("remove")}>
              {t("Kapat")}
            </Button>
          )
        ) : (
          <Button type="button" onClick={() => setDialog("setup")}>
            {t("Kurun")}
          </Button>
        )}
      </div>
      <Dialog open={dialog === "setup"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent
          title={t("İki adımlı doğrulamayı kurun")}
          description={t("Bir dakika sürer, bir kez yapılır.")}
        >
          <TwoFactorForm
            onDone={() => {
              setDialog(null);
              toast.success(t("İki adımlı doğrulama açıldı"));
              void load();
            }}
          />
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={dialog === "remove"}
        onOpenChange={(o) => !busy && !o && setDialog(null)}
        icon={<Smartphone />}
        title={t("İki adımlı doğrulama kapatılsın mı?")}
        points={[
          t("Panele yalnızca e-posta ve şifreyle girilir."),
          t("Uygulamadaki Motivera kaydı artık çalışmaz; yeniden açarsanız yeni kod okutursunuz."),
        ]}
        confirmLabel={t("Doğrulamayı kapat")}
        busy={busy}
        onConfirm={() => void remove()}
      />
    </Block>
  );
}

/** Firma profili: the code for everyone who opens the panel. */
export function RequireTwoFactorCard() {
  const { tenantId, slug } = usePanel();
  const [required, reload] = useRequired(tenantId);
  /** The person entered a code in this session: only they may lock the door for others. */
  const [own, setOwn] = useState<boolean>();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase.auth.mfa
      .getAuthenticatorAssuranceLevel()
      .then(({ data }) => setOwn(data?.currentLevel === "aal2"));
  }, []);

  async function change(on: boolean) {
    setBusy(true);
    const { error } = await supabase.rpc("set_require_two_factor", {
      p_tenant_id: tenantId,
      p_on: on,
    });
    setBusy(false);
    setAsking(false);
    if (error)
      return void toast.error(t("Ayar değiştirilemedi"), {
        description: error.code === "P0001" ? error.message : t("Tekrar deneyin."),
      });
    toast.success(on ? t("Artık herkesten kod istenecek") : t("Kod zorunluluğu kaldırıldı"));
    void reload();
  }

  if (required === undefined || own === undefined) return null;
  return (
    <Block
      title={t("Panel girişinin güvenliği")}
      icon={ShieldCheck}
      note={t(
        "Panelde personel, maaş ve sağlık bilgileri bulunur. Kod, çalınan bir şifreyle girilmesini önler.",
      )}
      bodyClassName={blockBodyClass}
    >
      <label className="flex items-center justify-between gap-3 text-sm font-medium">
        {t("Panele giren herkes telefonundaki kodla doğrulasın")}
        <Switch
          checked={required}
          disabled={busy || !own}
          onCheckedChange={(on) => (on ? setAsking(true) : void change(false))}
        />
      </label>
      {!own && (
        <p className="text-sm text-foreground-muted">
          {rich("Önce {profile} sayfasından kendi hesabınızda iki adımlı doğrulamayı kurun.", {
            profile: (
              <Link to={`/${slug}/profil?bolum=guvenlik`} className={linkClass}>
                {t("Profilim")}
              </Link>
            ),
          })}
        </p>
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={(o) => !busy && setAsking(o)}
        tone="primary"
        icon={<ShieldCheck />}
        title={t("Panele giren herkesten kod istensin mi?")}
        points={[
          t(
            "Doğrulaması olmayanlar, açık olan paneller dahil, hemen kurulum ekranına yönlendirilir. Kaydedilmemiş değişiklikleri kaybolur.",
          ),
          t("Kurmayan kişi panele giremez."),
          t(
            "Paneli kullanan kişiler mobil uygulamada yönetici yetkisi isteyen bilgileri göremez. Kendi talepleri ve onayları çalışır.",
          ),
          t("Panele girmeyen çalışanlar etkilenmez."),
        ]}
        confirmLabel={t("Herkesten kod iste")}
        busy={busy}
        onConfirm={() => void change(true)}
      />
    </Block>
  );
}
