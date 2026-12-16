import { Alert, Button, Field, Input, Page, toast } from "@motivera/ui";
import { type FormEvent, useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";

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
