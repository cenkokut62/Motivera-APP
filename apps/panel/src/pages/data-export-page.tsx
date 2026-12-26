import { t, dateLocale } from "@motivera/ui/i18n";
import {
  Block,
  blockBodyClass,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  Input,
  Page,
  Turnstile,
  type TurnstileHandle,
  cn,
} from "@motivera/ui";
import { Archive, CloudDownload } from "@motivera/ui/icons";
import { strToU8, zipSync } from "fflate";
import { type FormEvent, useRef, useState } from "react";
import { usePanel } from "../lib/panel";
import { TURNSTILE_SITE_KEY, bffPost, supabase } from "../lib/supabase";
import { Field, FormAlert } from "../lib/ui";
import { type ExportData, exportTables, zipPaths } from "./data-export";
import { TwoFactorForm, needsCode } from "./two-factor";

const CONTENTS = [
  [t("Personel"), t("Kartlar, özel alanlar, diller, sertifikalar, onam kayıtları, disiplin")],
  [t("Organizasyon"), t("Bölümler, pozisyonlar, lokasyonlar")],
  [t("İzin ve talepler"), t("Bakiyeler, izin hareketleri, talepler, form bilgileri, onaylar")],
  [t("Duyuru ve evrak"), t("Duyurular, okunma kayıtları, evrak sürümleri ve dosyaları")],
  [t("Zimmet ve süreçler"), t("Kalemler, teslim ve iadeler, işe giriş ve çıkış görevleri")],
  [t("Kurallar"), t("Yönetmelikler, parametreler, yasal metinler")],
];

const LOGIN_ERRORS: Record<string, string> = {
  invalid_credentials: t("Şifre hatalı."),
  locked: t("Çok fazla hatalı deneme. Bir süre sonra tekrar deneyin."),
  rate_limited: t("Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar deneyin."),
};

/** /:slug/veri-kopyasi — the owner downloads the firm's data as one ZIP; works while the firm is locked. */
export function DataExportPage() {
  const panel = usePanel();
  const turnstile = useRef<TurnstileHandle>(null);
  const [sensitive, setSensitive] = useState(false);
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [errors, setErrors] = useState<{ password?: string; token?: string }>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [askCode, setAskCode] = useState(false);
  const [done, setDone] = useState<{ files: number; missing: string[] } | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setAlert(null);
    setDone(null);
    const next = {
      password: password ? undefined : t("Şifrenizi yazın"),
      token: token ? undefined : t("Güvenlik doğrulamasını tamamlayın"),
    };
    setErrors(next);
    if (next.password || next.token) return;
    try {
      setProgress(t("Şifreniz doğrulanıyor…"));
      const { data: login } = await bffPost<{
        error?: string;
        session?: { access_token: string; refresh_token: string };
      }>("/v1/auth/login", {
        email: panel.email,
        password,
        slug: panel.slug,
        turnstileToken: token,
      });
      turnstile.current?.reset();
      setToken("");
      setPassword("");
      // The server accepts an export only from a session with a fresh password entry.
      const before = (await supabase.auth.getClaims()).data?.claims.session_id;
      if (!login.session || (await supabase.auth.setSession(login.session)).error)
        return setAlert(
          LOGIN_ERRORS[login.error ?? ""] ?? t("Şifre doğrulanamadı. Tekrar deneyin."),
        );
      // The new sign-in replaces the old one; without this the list of open sessions grows with every copy.
      if (before) await supabase.rpc("end_session", { p_session_id: before });
      // The new sign-in has not entered the authenticator code yet.
      if (await needsCode()) return setAskCode(true);
    } catch {
      return setAlert(t("Kopya hazırlanamadı. Bağlantınızı kontrol edip tekrar deneyin."));
    } finally {
      setProgress(null);
    }
    await download();
  }

  async function download() {
    setAskCode(false);
    try {
      setProgress(t("Tablolar hazırlanıyor…"));
      const { data, error } = await supabase.rpc("export_tenant_data", {
        p_tenant_id: panel.tenantId,
        p_sensitive: sensitive,
      });
      if (error) return setAlert(t("Veriler hazırlanamadı. Tekrar deneyin."));
      const result = data as ExportData;
      const zip = exportTables(result);

      // shortcut: the ZIP is built in the browser's memory, move it to a server job when a firm's files pass about 1 GB.
      const paths = zipPaths(result.files);
      const missing: string[] = [];
      for (const [i, f] of result.files.entries()) {
        setProgress(
          t("Dosyalar indiriliyor: {x} / {count}", { x: i + 1, count: result.files.length }),
        );
        const { data: blob } = await supabase.storage.from(f.bucket).download(f.path);
        // Photos and PDFs are already compressed.
        if (blob) zip[paths[i]!] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
        else missing.push(paths[i]!);
      }
      zip["OKUBENI.txt"] = strToU8(
        [
          t("{tenantName}, firma verisi kopyası", { tenantName: panel.tenantName }),
          t("Hazırlanma: {x}", { x: new Date().toLocaleString(dateLocale()) }),
          t("Hassas bilgiler: {x}", { x: sensitive ? t("dahil") : t("dahil değil") }),
          t("Tablolar Excel'de açılır. Kaydı olmayan bölümün tablosu yoktur."),
          ...(missing.length ? ["", t("İndirilemeyen dosyalar:"), ...missing] : []),
          "",
        ].join("\r\n"),
      );
      setProgress(t("ZIP hazırlanıyor…"));
      const url = URL.createObjectURL(
        new Blob([zipSync(zip) as Uint8Array<ArrayBuffer>], { type: "application/zip" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `motivera-${panel.slug}-${new Date().toLocaleDateString("sv-SE")}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setDone({ files: result.files.length - missing.length, missing });
    } catch {
      setAlert(t("Kopya hazırlanamadı. Bağlantınızı kontrol edip tekrar deneyin."));
    } finally {
      setProgress(null);
    }
  }

  if (!panel.isOwner)
    return (
      <Page title={t("Veri kopyası")}>
        <p className="text-sm text-foreground-muted">
          {t("Firma verisinin kopyasını yalnızca Firma Sahibi indirebilir.")}
        </p>
      </Page>
    );

  return (
    <Page
      title={t("Veri kopyası")}
      description={t("Firmanızın Motivera'daki kayıtlarını tek bir ZIP dosyası olarak indirin.")}
    >
      {/* Closing it leaves a session without the code: the panel asks for it again. */}
      <Dialog
        open={askCode}
        onOpenChange={(o) => {
          if (o) return;
          setAskCode(false);
          panel.refresh();
        }}
      >
        <DialogContent
          title={t("İki adımlı doğrulama")}
          description={t("Kopyayı indirmek için doğrulama uygulamanızdaki kodu yazın.")}
        >
          <TwoFactorForm onDone={() => void download()} />
        </DialogContent>
      </Dialog>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <Block title={t("Dosyada neler var")} icon={Archive} bodyClassName={blockBodyClass}>
          <dl className="divide-y divide-border text-sm">
            {CONTENTS.map(([title, text]) => (
              <div key={title} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr] sm:gap-4">
                <dt className="font-medium">{title}</dt>
                <dd className="text-foreground-muted">{text}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-foreground-muted">
            {t(
              "Tablolar Excel'de açılan CSV biçimindedir. Her indirme, kimin ne zaman ve hangi kapsamda indirdiğiyle denetim kaydına yazılır. Ekip içi sohbet mesajları kopyada yer almaz; onları yalnızca konuşmanın içindeki kişiler okur. Motivera destek kayıtları da kopyada yer almaz.",
            )}
          </p>
        </Block>

        <Block
          as="form"
          title={t("Kopyayı indirin")}
          icon={CloudDownload}
          noValidate
          onSubmit={onSubmit}
          bodyClassName={blockBodyClass}
        >
          {alert && <FormAlert>{alert}</FormAlert>}
          {done && (
            <FormAlert tone={done.missing.length ? "danger" : "success"}>
              {done.missing.length
                ? t(
                    "Kopya indirildi, ancak {count} dosya alınamadı. Listesi ZIP içindeki OKUBENI.txt dosyasında. Tekrar deneyebilirsiniz.",
                    { count: done.missing.length },
                  )
                : t("Kopya indirildi. Tabloların yanında {files} dosya var.", {
                    files: done.files,
                  })}
            </FormAlert>
          )}
          <label
            htmlFor="export-sensitive"
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-control border border-border p-3.5 text-sm",
              sensitive && "border-primary",
            )}
          >
            <Checkbox
              id="export-sensitive"
              checked={sensitive}
              disabled={progress !== null}
              onCheckedChange={(v) => setSensitive(v === true)}
              className="mt-0.5"
            />
            <span className="flex flex-col gap-1">
              <span className="font-medium">{t("Hassas bilgileri de ekle")}</span>
              <span className="text-foreground-muted">
                {t(
                  "TCKN, SGK sicil no, IBAN, maaş, sağlık bilgisi, disiplin açıklamaları, personel belgeleri ve taleplere eklenen dosyalar. Dosyayı şifreli bir yerde saklayın.",
                )}
              </span>
            </span>
          </label>
          <Field
            label={t("Şifreniz")}
            hint={t("Güvenlik için panel şifrenizi yeniden yazın.")}
            error={errors.password}
          >
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-col gap-1.5">
            <Turnstile ref={turnstile} siteKey={TURNSTILE_SITE_KEY} onToken={setToken} />
            {errors.token && <p className="text-sm text-danger">{errors.token}</p>}
          </div>
          <Button type="submit" disabled={progress !== null}>
            {progress ? t("Hazırlanıyor…") : t("Kopyayı indir")}
          </Button>
          <p aria-live="polite" className="text-sm text-foreground-muted empty:hidden">
            {progress && t("{progress} Bu sayfayı kapatmayın.", { progress })}
          </p>
        </Block>
      </div>
    </Page>
  );
}
