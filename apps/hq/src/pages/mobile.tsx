import { Alert, Button, Field, Input, Page, PhoneInput, toast } from "@motivera/ui";
import { type FormEvent, useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { bffPost, supabase } from "../lib/supabase";

type Platform = "ios" | "android";

interface Row {
  platform: Platform;
  min_version: string;
  latest_version: string;
  store_url: string | null;
  updated_at: string;
}

const LABEL: Record<Platform, string> = {
  ios: "iOS (App Store)",
  android: "Android (Google Play)",
};
const SEMVER = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const parts = (v: string) => v.split(".").map(Number);
const below = (a: string, b: string) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! < y[i]!;
  return false;
};
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });

/** /mobil — supported mobile versions per platform (PR 2.4f, doc §13). */
export function MobilePage() {
  const hq = useHq();
  const [rows, setRows] = useState<Row[]>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    supabase
      .from("mobile_app_versions")
      .select("platform, min_version, latest_version, store_url, updated_at")
      .order("platform", { ascending: false })
      .then(({ data, error }) => (error ? setFailed(true) : setRows(data as Row[])));
  }, [hq.revision]);

  return (
    <Page
      title="Mobil uygulama"
      description="Minimum sürümün altındaki uygulama açılışta durur ve mağazaya yönlendirir. Son sürümün altındakine güncelleme önerilir."
      width="narrow"
    >
      {failed && <Alert>Sürümler yüklenemedi. Sayfayı yenileyin.</Alert>}
      {!rows && !failed && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {rows?.map((r) => (
          <PlatformForm key={r.platform} row={r} />
        ))}
      </div>
      <TestSmsForm />
    </Page>
  );
}

function PlatformForm({ row }: { row: Row }) {
  const [form, setForm] = useState({
    min: row.min_version,
    latest: row.latest_version,
    url: row.store_url ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(row.updated_at);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!SEMVER.test(form.min)) next.min = "Sürümü 1.2.0 biçiminde yazın";
    if (!SEMVER.test(form.latest)) next.latest = "Sürümü 1.2.0 biçiminde yazın";
    if (!next.min && !next.latest && below(form.latest, form.min))
      next.min = "Minimum sürüm son sürümden büyük olamaz";
    if (form.url && !/^https:\/\/\S+$/.test(form.url))
      next.url = "https:// ile başlayan adres yazın";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    const { data, error } = await supabase
      .from("mobile_app_versions")
      .update({ min_version: form.min, latest_version: form.latest, store_url: form.url || null })
      .eq("platform", row.platform)
      .select("updated_at")
      .single();
    setBusy(false);
    if (error) return setErrors({ form: "Kaydedilemedi. Tekrar deneyin." });
    setUpdatedAt(data.updated_at);
    toast.success("Sürümler kaydedildi", { description: LABEL[row.platform] });
  }

  return (
    <form
      noValidate
      onSubmit={onSubmit}
      className="flex flex-col gap-4 rounded-card border border-border bg-background p-5 sm:p-6"
    >
      <div className="flex flex-col gap-1">
        <h2 className="font-heading text-base font-semibold">{LABEL[row.platform]}</h2>
        <p className="text-sm text-foreground-muted">
          Son değişiklik {dateFmt.format(new Date(updatedAt))}
        </p>
      </div>
      {errors.form && <Alert>{errors.form}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Minimum sürüm" hint="Altı açılmaz" error={errors.min}>
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              value={form.min}
              onChange={(e) => setForm((f) => ({ ...f, min: e.target.value.trim() }))}
            />
          )}
        </Field>
        <Field label="Son sürüm" hint="Altına güncelleme önerilir" error={errors.latest}>
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              value={form.latest}
              onChange={(e) => setForm((f) => ({ ...f, latest: e.target.value.trim() }))}
            />
          )}
        </Field>
      </div>
      <Field label="Mağaza adresi" error={errors.url}>
        {(p) => (
          <Input
            {...p}
            type="url"
            placeholder="https://"
            value={form.url}
            onChange={(e) => setForm((f) => ({ ...f, url: e.target.value.trim() }))}
          />
        )}
      </Field>
      <Button type="submit" disabled={busy} className="self-end">
        {busy ? "Kaydediliyor…" : "Kaydet"}
      </Button>
    </form>
  );
}

const SMS_ERRORS: Record<number, string> = {
  0: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  400: "Numarayı kontrol edin.",
  401: "Oturumunuz sona erdi. Yeniden giriş yapın.",
  403: "SMS denemesi için Mobil uygulama yetkisi gerekir.",
  429: "Bir saatte en çok 5 deneme yapılabilir. Biraz sonra tekrar deneyin.",
};

/** One fixed SMS to a number, to check the provider, sender name and balance (BFF /v1/hq/sms/test). */
function TestSmsForm() {
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!phone) return setError("Numarayı yazın");
    setBusy(true);
    const { data: session } = await supabase.auth.getSession();
    const { status, data } = await bffPost<{
      error?: string;
      provider?: string;
      orderId?: string | null;
    }>("/v1/hq/sms/test", { phone }, session.session?.access_token);
    setBusy(false);
    if (status === 200)
      return toast.success("Deneme SMS'i gönderildi", {
        description: data.orderId
          ? `İleti Merkezi sipariş no: ${data.orderId}. Telefonunuza birkaç saniye içinde ulaşır.`
          : "Telefonunuza birkaç saniye içinde ulaşır.",
      });
    if (status === 502)
      return setError(
        `İleti Merkezi gönderimi reddetti (hata kodu ${data.provider ?? "?"}). Kodun anlamı İleti Merkezi API belgelerinde yazar.`,
      );
    if (status === 503)
      return setError(
        data.error === "sms_off"
          ? "SMS kapalı: sunucuda SMS_PROVIDER veya İleti Merkezi bilgileri eksik."
          : "Sunucu şu an hazır değil. Biraz sonra tekrar deneyin.",
      );
    setError(SMS_ERRORS[status] ?? "Gönderilemedi. Tekrar deneyin.");
  }

  return (
    <form
      noValidate
      onSubmit={onSubmit}
      className="flex flex-col gap-4 rounded-card border border-border bg-background p-5 sm:p-6"
    >
      <div className="flex flex-col gap-1">
        <h2 className="font-heading text-base font-semibold">SMS gönderimini dene</h2>
        <p className="text-sm text-foreground-muted">
          Yazdığınız numaraya sabit bir deneme mesajı gider. Gönderici adını, API bilgilerini ve
          bakiyeyi birlikte sınar. Her gönderim İleti Merkezi bakiyesinden düşer.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Alıcı numarası" error={error} className="min-w-64 flex-1">
          {(p) => (
            <PhoneInput
              {...p}
              countries={["TR"]}
              value={phone}
              onChange={(v) => {
                setPhone(v);
                setError(undefined);
              }}
            />
          )}
        </Field>
        <Button type="submit" disabled={busy}>
          {busy ? "Gönderiliyor…" : "Deneme SMS'i gönder"}
        </Button>
      </div>
    </form>
  );
}
