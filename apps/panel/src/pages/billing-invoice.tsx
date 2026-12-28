import { COMPANY_TYPES, PROVINCES, isValidNationalId, isValidTaxNo } from "@motivera/shared";
import {
  Alert,
  Button,
  Field,
  IconTile,
  Input,
  SearchSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { CircleCheck, Pencil, TriangleAlert } from "@motivera/ui/icons";
import { type FormEvent, useState } from "react";
import { supabase } from "../lib/supabase";
import type { InvoiceInfo } from "./billing-parts";

const LABELS: Record<string, string> = {
  legal_name: t("Ticari unvan"),
  tax_no: t("Vergi kimlik no"),
  tax_office: t("Vergi dairesi"),
  billing_email: t("Fatura e-postası"),
  province: t("İl"),
  district: t("İlçe"),
  address: t("Açık adres"),
};

type Key =
  "legal_name" | "tax_no" | "tax_office" | "billing_email" | "province" | "district" | "address";

type Draft = Record<Key | "company_type" | "national_id", string>;

const draftOf = (info: InvoiceInfo | null, email: string): Draft => ({
  legal_name: info?.legal_name ?? "",
  tax_no: info?.tax_no ?? "",
  tax_office: info?.tax_office ?? "",
  billing_email: info?.billing_email ?? email,
  province: info?.province ?? "",
  district: info?.district ?? "",
  address: info?.address ?? "",
  company_type: info?.company_type ?? "",
  // Never sent back: the server shows only its mask.
  national_id: "",
});

function check(d: Draft, mask: string | null) {
  const errors: Partial<Record<keyof Draft, string>> = {};
  const sole = d.company_type === "sole";
  const hasId = sole && Boolean(d.national_id || mask);
  if (d.legal_name.trim().length < 2) errors.legal_name = t("Bu alanı doldurun");
  if (d.tax_no.trim() ? !isValidTaxNo(d.tax_no.trim()) : !hasId)
    errors.tax_no = d.tax_no.trim()
      ? t("Vergi kimlik no hatalı: 10 rakam olmalı ve kontrol hanesi tutmalı")
      : t("Bu alanı doldurun");
  if (sole && d.national_id && !isValidNationalId(d.national_id.trim()))
    errors.national_id = t("T.C. kimlik numarası hatalı");
  if (d.tax_office.trim().length < 2) errors.tax_office = t("Bu alanı doldurun");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.billing_email.trim()))
    errors.billing_email = t("Geçerli bir e-posta adresi girin");
  if (d.province.trim().length < 2) errors.province = t("Bu alanı doldurun");
  if (d.district.trim().length < 2) errors.district = t("Bu alanı doldurun");
  if (d.address.trim().length < 10) errors.address = t("Açık adresi yazın");
  return errors;
}

/** Who the invoice is made out to; nothing can be paid while a field is missing or wrong. */
export function InvoiceStep({
  tenantId,
  email,
  info,
  problems,
  editing,
  onEditing,
  onSaved,
}: {
  tenantId: string;
  /** Offered when no billing address is stored yet. */
  email: string;
  info: InvoiceInfo | null;
  problems: string[];
  editing: boolean;
  onEditing: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => draftOf(info, email));
  const [errors, setErrors] = useState<ReturnType<typeof check>>({});
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const mask = info?.national_id_mask ?? null;
  const sole = draft.company_type === "sole";
  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

  async function save(e: FormEvent) {
    e.preventDefault();
    const next = check(draft, mask);
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setAlert(null);
    const { national_id, ...rest } = draft;
    const { data, error } = await supabase.rpc("save_invoice_info", {
      p_tenant_id: tenantId,
      p_data: {
        ...rest,
        // Left out keeps the stored number; a firm that is no sole trader has none.
        ...(sole ? national_id && { national_id: national_id.trim() } : { national_id: "" }),
      },
    });
    if (error) {
      setBusy(false);
      if (error.message === "tax_no")
        return setErrors({
          tax_no: t("Vergi kimlik no hatalı: 10 rakam olmalı ve kontrol hanesi tutmalı"),
        });
      if (error.message === "national_id")
        return setErrors({ national_id: t("T.C. kimlik numarası hatalı") });
      return setAlert(t("Kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin."));
    }
    await onSaved();
    setBusy(false);
    if ((data as string[]).length === 0) {
      onEditing(false);
      toast.success(t("Fatura bilgileri kaydedildi"));
    }
  }

  const input = (key: Key, hint?: string, type = "text") => (
    <Field
      label={LABELS[key]!}
      error={errors[key]}
      hint={hint}
      className={key === "address" || key === "legal_name" ? "sm:col-span-2" : undefined}
    >
      {(p) => (
        <Input
          {...p}
          type={type}
          value={draft[key]}
          onChange={(e) => patch({ [key]: e.target.value })}
        />
      )}
    </Field>
  );

  const done = problems.length === 0;
  return (
    <>
      {!done && (
        <div
          role="alert"
          className="flex gap-3 rounded-card border-2 border-danger bg-danger/5 p-4 text-sm"
        >
          <TriangleAlert aria-hidden className="size-5 shrink-0 text-danger" />
          <div>
            <p className="font-semibold">
              {t("Ödemeye geçmeden önce fatura bilgilerini tamamlayın")}
            </p>
            <p className="text-foreground-muted">
              {t("Eksik ya da hatalı: {fields}", {
                fields: problems.map((k) => LABELS[k] ?? k).join(", "),
              })}
            </p>
          </div>
        </div>
      )}
      <div className="rounded-card border-2 border-border">
        <div className="flex flex-wrap items-center gap-3 border-b-2 border-border px-4 py-3">
          <IconTile
            icon={done ? CircleCheck : TriangleAlert}
            tone={done ? "success" : "danger"}
            size="md"
          />
          <h3 className="min-w-0 flex-1 font-heading font-semibold">
            {done
              ? t("Bilgiler tamam")
              : t("{count} alan düzeltilmeli", { count: problems.length })}
          </h3>
          {done && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setDraft(draftOf(info, email));
                setErrors({});
                onEditing(!editing);
              }}
            >
              <Pencil />
              {editing ? t("Vazgeç") : t("Düzenle")}
            </Button>
          )}
        </div>
        {editing ? (
          <form noValidate onSubmit={(e) => void save(e)} className="grid gap-4 p-4 sm:grid-cols-2">
            <Field label={t("Firma türü")} className="sm:col-span-2">
              {(p) => (
                <Select
                  value={draft.company_type}
                  onValueChange={(v) => patch({ company_type: v })}
                >
                  <SelectTrigger {...p}>
                    <SelectValue placeholder={t("Seçin")} />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(COMPANY_TYPES).map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {t(label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            {input("legal_name")}
            {input(
              "tax_no",
              sole ? t("Vergi numaranız yoksa boş bırakıp T.C. kimlik no yazın.") : undefined,
            )}
            {input("tax_office")}
            {sole && (
              <Field
                label={t("T.C. kimlik no")}
                error={errors.national_id}
                hint={
                  mask
                    ? t("Kayıtlı: {mask}. Değiştirmeyecekseniz boş bırakın.", { mask })
                    : t("Şifreli saklanır.")
                }
              >
                {(p) => (
                  <Input
                    {...p}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={11}
                    value={draft.national_id}
                    onChange={(e) => patch({ national_id: e.target.value })}
                  />
                )}
              </Field>
            )}
            {input(
              "billing_email",
              t("Birden fazla firmanız varsa her biri için ayrı adres kullanın."),
              "email",
            )}
            <Field label={LABELS.province!} error={errors.province}>
              {(p) => (
                <SearchSelect
                  {...p}
                  options={PROVINCES.map((x) => ({ value: x, label: x }))}
                  value={draft.province}
                  onChange={(province) => patch({ province })}
                  label={LABELS.province!}
                  placeholder={t("İl seçin")}
                  searchPlaceholder={t("İl ara")}
                  empty={t("İl bulunamadı")}
                />
              )}
            </Field>
            {input("district")}
            {input("address")}
            {alert && <Alert className="sm:col-span-2">{alert}</Alert>}
            <Button type="submit" className="justify-self-start" disabled={busy}>
              {busy ? t("Kaydediliyor…") : t("Bilgileri kaydet")}
            </Button>
          </form>
        ) : (
          <p className="p-4 text-sm [overflow-wrap:anywhere]">
            <b>{info?.legal_name}</b> · {info?.tax_office} · {info?.tax_no ?? mask}
            <br />
            <span className="text-foreground-muted">
              {info?.address}, {info?.district} / {info?.province} · {info?.billing_email}
            </span>
          </p>
        )}
      </div>
    </>
  );
}
