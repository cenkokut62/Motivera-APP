import { Alert, Button, CodeInput, Field } from "@motivera/ui";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { supabase } from "../lib/supabase";
import { AuthLayout } from "../lib/ui";

type Step =
  | { kind: "loading" }
  | { kind: "verify"; factorId: string }
  | { kind: "enroll"; factorId: string; qr: string; secret: string }
  | { kind: "error" };

/**
 * /2fa — HQ needs a TOTP second factor (doc §16); is_hq() only passes with an aal2 session.
 * First visit enrolls an authenticator app, later visits ask for its code.
 */
export function TwoFactorPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { data: session } = await supabase.auth.getSession();
      if (!session.session) return navigate("/giris", { replace: true });
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.currentLevel === "aal2") return navigate("/", { replace: true });

      const { data, error: listError } = await supabase.auth.mfa.listFactors();
      if (cancelled) return;
      if (listError || !data) return setStep({ kind: "error" });
      const verified = data.totp.find((f) => f.status === "verified");
      if (verified) return setStep({ kind: "verify", factorId: verified.id });

      // A setup left half-done has no QR to show again: start over.
      for (const f of data.all.filter((f) => f.status === "unverified"))
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data: enrolled, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        issuer: "Motivera HQ",
        friendlyName: "Motivera HQ",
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
  }, [navigate]);

  async function verify(code: string) {
    if (busy || (step.kind !== "verify" && step.kind !== "enroll")) return;
    if (!/^\d{6}$/.test(code)) return setError("Uygulamadaki 6 haneli kodu yazın");
    setBusy(true);
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
      factorId: step.factorId,
      code,
    });
    setBusy(false);
    if (verifyError) {
      setCode("");
      return setError(
        verifyError.status === 429
          ? "Çok fazla deneme yapıldı. Biraz bekleyip tekrar deneyin."
          : "Kod geçersiz veya süresi doldu. Uygulamadaki güncel kodu yazın.",
      );
    }
    navigate("/", { replace: true });
  }

  async function signOut() {
    await supabase.auth.signOut();
    navigate("/giris", { replace: true });
  }

  // The sixth digit submits by itself; the button stays for keyboard users and retries.
  const codeField = (
    <Field label="Doğrulama kodu" error={error ?? undefined}>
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
  );

  return (
    <AuthLayout
      title={step.kind === "enroll" ? "İki adımlı doğrulamayı kurun" : "İki adımlı doğrulama"}
      description={
        step.kind === "enroll"
          ? "HQ'ya her girişte doğrulama uygulamanızdaki kod istenir."
          : step.kind === "verify"
            ? "Doğrulama uygulamanızdaki 6 haneli kodu yazın."
            : undefined
      }
    >
      {step.kind === "loading" && (
        <p role="status" className="text-sm text-foreground-muted">
          Hazırlanıyor…
        </p>
      )}
      {step.kind === "error" && (
        <Alert>Doğrulama hazırlanamadı. Sayfayı yenileyin veya yeniden giriş yapın.</Alert>
      )}
      {(step.kind === "verify" || step.kind === "enroll") && (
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
                  <strong className="font-semibold">1.</strong> Google Authenticator, Microsoft
                  Authenticator veya 1Password gibi bir uygulamayla bu kodu okutun.
                </span>
                <span className="flex items-center gap-4 rounded-card bg-surface p-3 ring-1 ring-border/70">
                  <img
                    src={step.qr}
                    alt="Doğrulama uygulaması için QR kod"
                    className="size-36 shrink-0 rounded-[10px] bg-white p-1.5"
                  />
                  <span className="flex min-w-0 flex-col gap-1 text-[0.8125rem] text-foreground-muted">
                    Okutamıyorsanız bu anahtarı elle girin:
                    <code className="font-mono text-xs break-all text-foreground select-all">
                      {step.secret}
                    </code>
                  </span>
                </span>
              </li>
              <li>
                <strong className="font-semibold">2.</strong> Uygulamanın gösterdiği kodu aşağıya
                yazın.
              </li>
            </ol>
          )}
          {codeField}
          <Button type="submit" disabled={busy} size="lg" className="w-full">
            {busy ? "Doğrulanıyor…" : step.kind === "enroll" ? "Kurulumu tamamla" : "Doğrula"}
          </Button>
          {step.kind === "verify" && (
            <p className="text-[0.8125rem] text-foreground-muted">
              Telefonunuzu kaybettiyseniz teknik ekibe başvurun; doğrulamanız sunucudan sıfırlanır.
            </p>
          )}
        </form>
      )}
      <button
        type="button"
        onClick={signOut}
        className="self-start text-sm text-foreground-muted underline-offset-4 hover:text-foreground hover:underline"
      >
        Farklı hesapla giriş yap
      </button>
    </AuthLayout>
  );
}
