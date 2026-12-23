import {
  PAY_TYPES,
  type PayType,
  bankName,
  isValidIban,
  isValidNationalId,
  normalizeIban,
} from "@motivera/shared";
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@motivera/ui";
import { Eye, EyeOff, Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";

/** public.employee_payroll: masked values only. */
interface PayrollInfo {
  enabled: boolean;
  national_id_masked: string | null;
  iban_masked: string | null;
  bank_code: string | null;
  salary_valid_from: string | null;
  salary_pay_type: PayType | null;
  salary_count: number;
}
interface SalaryRow {
  id: string;
  valid_from: string;
  pay_type: PayType;
  currency: string;
  net: number | null;
  gross: number | null;
}

const ERRORS: Record<string, string> = {
  "invalid national id": "Geçerli bir T.C. kimlik numarası yazın",
  "invalid iban": "Geçerli bir TR IBAN yazın",
  "invalid salary": "Tutarları kontrol edin: net brütten büyük olamaz",
  forbidden: "Bu işlem için yetkiniz yok ya da bölüm kapalı.",
};
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });
const fmtDate = (d: string) => dateFmt.format(new Date(`${d}T00:00:00`));
const money = (v: number | null, currency: string) =>
  v == null ? "—" : new Intl.NumberFormat("tr-TR", { style: "currency", currency }).format(v);
/** "45.000,50" or "45000.50" → 45000.5; empty → null. */
const parseMoney = (v: string) => {
  const t = v.trim().replace(/\s/g, "");
  if (!t) return null;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : Number.NaN;
};

/** "Ücret ve banka" on the personnel card (doc §6): masked by default, audited reveal. */
export function PayrollSection({
  panel,
  employeeId,
  name,
}: {
  panel: PanelState;
  employeeId: string;
  name: string;
}) {
  const can = (k: Parameters<typeof panel.permissions.has>[0]) => panel.permissions.has(k);
  const [info, setInfo] = useState<PayrollInfo | null>(null);
  const [open, setOpen] = useState<{ national_id?: string; iban?: string; salary?: SalaryRow[] }>(
    {},
  );
  const [dialog, setDialog] = useState<"ids" | "salary" | "on" | "off" | null>(null);

  useEffect(() => {
    let cancelled = false;
    setOpen({});
    supabase
      .rpc("employee_payroll", { p_employee_id: employeeId })
      .maybeSingle<PayrollInfo>()
      .then(({ data }) => !cancelled && setInfo(data ?? null));
    return () => {
      cancelled = true;
    };
  }, [employeeId, panel.revision]);

  if (!info) return null;

  async function reveal(field: "national_id" | "iban" | "salary") {
    if (field in open)
      return setOpen((o) => {
        const next = { ...o };
        delete next[field];
        return next;
      });
    const { data, error } = await supabase.rpc("reveal_employee_payroll", {
      p_employee_id: employeeId,
      p_field: field,
    });
    if (error) return toast.error("Açılamadı", { description: ERRORS[error.message] });
    setOpen((o) => ({ ...o, [field]: data }));
  }

  async function removeSalary(id: string) {
    const { error } = await supabase.rpc("delete_employee_salary", { p_salary_id: id });
    if (error) return toast.error("Silinemedi", { description: ERRORS[error.message] });
    toast.success("Maaş kaydı silindi");
    setOpen({});
    panel.refresh();
  }

  const canReveal = can("employees.payroll.reveal");
  const canEdit = can("employees.payroll.edit");
  const canSwitch = can("settings.edit");
  const revealButton = (field: "national_id" | "iban" | "salary", label: string) =>
    canReveal && (
      <Button type="button" variant="ghost" size="sm" onClick={() => reveal(field)}>
        {field in open ? <EyeOff /> : <Eye />}
        {field in open ? "Gizle" : label}
      </Button>
    );

  return (
    <section
      id="ucret-ve-banka"
      aria-labelledby="ucret-ve-banka-title"
      className="scroll-mt-6 rounded-card border border-border bg-background p-5 sm:p-6"
    >
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2
            id="ucret-ve-banka-title"
            className="font-heading text-lg font-semibold tracking-[-0.01em]"
          >
            Ücret ve banka
          </h2>
          <p className="text-sm text-foreground-muted">
            Şifreli saklanır, maskeli görünür. Açık değeri görmek denetim kaydına yazılır.
          </p>
        </div>
        {info.enabled && canSwitch && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setDialog("off")}>
            Firmada kapat
          </Button>
        )}
      </div>

      {!info.enabled ? (
        <Alert tone="info" title="Bu firmada kapalı">
          <span className="flex flex-col items-start gap-3">
            TCKN, IBAN ve maaş, firma ayarı açılınca tutulur.
            {canSwitch && (
              <Button type="button" size="sm" onClick={() => setDialog("on")}>
                Ücret ve banka bilgilerini aç
              </Button>
            )}
          </span>
        </Alert>
      ) : (
        <div className="flex flex-col divide-y divide-border">
          <Row
            label="T.C. kimlik no"
            value={
              open.national_id ??
              info.national_id_masked ?? (
                <Badge tone="warning" dot>
                  Girilmedi, zorunlu
                </Badge>
              )
            }
            action={info.national_id_masked && revealButton("national_id", "Göster")}
          />
          <Row
            label="IBAN"
            value={
              info.iban_masked ? (
                <span className="flex flex-col">
                  <span>{open.iban ?? info.iban_masked}</span>
                  <span className="text-[0.8125rem] text-foreground-muted">
                    {bankName(info.bank_code ?? "")}
                  </span>
                </span>
              ) : (
                <span className="text-foreground-muted">Girilmedi</span>
              )
            }
            action={info.iban_masked && revealButton("iban", "Göster")}
          />
          <Row
            label="Maaş"
            value={
              info.salary_valid_from ? (
                `${fmtDate(info.salary_valid_from)} tarihinden beri · ${PAY_TYPES[info.salary_pay_type!]}`
              ) : (
                <span className="text-foreground-muted">
                  {info.salary_count ? "Gelecek tarihli kayıt var" : "Girilmedi"}
                </span>
              )
            }
            action={info.salary_count > 0 && revealButton("salary", "Tutarları göster")}
          />
          {open.salary && (
            <div className="overflow-x-auto py-3">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Maaş geçmişi</caption>
                <thead className="text-xs text-foreground-muted">
                  <tr>
                    <th className="py-1.5 font-medium">Geçerlilik</th>
                    <th className="py-1.5 font-medium">Tip</th>
                    <th className="py-1.5 text-right font-medium">Net</th>
                    <th className="py-1.5 text-right font-medium">Brüt</th>
                    {canEdit && <th className="w-10" />}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {open.salary.map((s) => (
                    <tr key={s.id} className="border-t border-border/70">
                      <td className="py-2">{fmtDate(s.valid_from)}</td>
                      <td className="py-2">{PAY_TYPES[s.pay_type]}</td>
                      <td className="py-2 text-right">{money(s.net, s.currency)}</td>
                      <td className="py-2 text-right">{money(s.gross, s.currency)}</td>
                      {canEdit && (
                        <td className="py-2 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`${fmtDate(s.valid_from)} kaydını sil`}
                            onClick={() => removeSalary(s.id)}
                          >
                            <Trash2 />
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {canEdit && (
            <div className="flex flex-wrap gap-2 pt-4">
              <Button type="button" variant="secondary" size="sm" onClick={() => setDialog("ids")}>
                TCKN ve IBAN düzenle
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setDialog("salary")}
              >
                <Plus />
                Maaş ekle
              </Button>
            </div>
          )}
        </div>
      )}

      <IdsDialog
        open={dialog === "ids"}
        onClose={() => setDialog(null)}
        employeeId={employeeId}
        name={name}
        onSaved={() => {
          setOpen({});
          panel.refresh();
        }}
      />
      <SalaryDialog
        open={dialog === "salary"}
        onClose={() => setDialog(null)}
        employeeId={employeeId}
        name={name}
        onSaved={() => {
          setOpen({});
          panel.refresh();
        }}
      />
      <SwitchDialog
        on={dialog === "on"}
        open={dialog === "on" || dialog === "off"}
        onClose={() => setDialog(null)}
        tenantId={panel.tenantId}
        onSaved={() => panel.refresh()}
      />
    </section>
  );
}

export function Row({
  label,
  value,
  action,
}: {
  label: string;
  value: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
      <div className="flex min-w-0 flex-col gap-0.5 text-sm">
        <span className="text-foreground-muted">{label}</span>
        <span className="tabular-nums">{value}</span>
      </div>
      {action}
    </div>
  );
}

/** Forms in a dialog: the card around them is a form too, so the submit stays here. */
export const own = (handler: () => void) => (e: FormEvent) => {
  e.preventDefault();
  e.stopPropagation();
  handler();
};

function IdsDialog({
  open,
  onClose,
  employeeId,
  name,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  employeeId: string;
  name: string;
  onSaved: () => void;
}) {
  const [nid, setNid] = useState("");
  const [iban, setIban] = useState("");
  const [errors, setErrors] = useState<{ nid?: string; iban?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNid("");
    setIban("");
    setErrors({});
  }, [open]);

  async function save() {
    const next: typeof errors = {};
    if (nid && !isValidNationalId(nid.trim())) next.nid = ERRORS["invalid national id"];
    if (iban && !isValidIban(iban)) next.iban = ERRORS["invalid iban"];
    if (!nid && !iban) next.form = "Değiştirmek istediğiniz alanı doldurun.";
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    const values: Record<string, string> = {};
    if (nid) values.national_id = nid.trim();
    if (iban) values.iban = normalizeIban(iban);
    const { error } = await supabase.rpc("set_employee_payroll", {
      p_employee_id: employeeId,
      p_values: values,
    });
    setBusy(false);
    if (error)
      return setErrors({ form: ERRORS[error.message] ?? "Kaydedilemedi. Tekrar deneyin." });
    onClose();
    toast.success("Kaydedildi", { description: name });
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="TCKN ve IBAN"
        description={`${name} · Yalnızca değiştirmek istediğiniz alanı doldurun; boş alan olduğu gibi kalır.`}
        className="max-w-md"
      >
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {errors.form && <Alert>{errors.form}</Alert>}
          <Field label="T.C. kimlik no" error={errors.nid}>
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                autoComplete="off"
                maxLength={11}
                value={nid}
                onChange={(e) => setNid(e.target.value.replace(/\D/g, ""))}
              />
            )}
          </Field>
          <Field label="IBAN" error={errors.iban}>
            {(p) => (
              <Input
                {...p}
                autoComplete="off"
                placeholder="TR"
                maxLength={34}
                value={iban}
                onChange={(e) => setIban(e.target.value.toUpperCase())}
              />
            )}
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SalaryDialog({
  open,
  onClose,
  employeeId,
  name,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  employeeId: string;
  name: string;
  onSaved: () => void;
}) {
  const [from, setFrom] = useState("");
  const [payType, setPayType] = useState<PayType>("monthly");
  const [net, setNet] = useState("");
  const [gross, setGross] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFrom(new Date().toISOString().slice(0, 10));
    setPayType("monthly");
    setNet("");
    setGross("");
    setError(null);
  }, [open]);

  async function save() {
    const n = parseMoney(net);
    const g = parseMoney(gross);
    if (!from) return setError("Geçerlilik tarihini seçin.");
    if (Number.isNaN(n) || Number.isNaN(g) || (n == null && g == null))
      return setError("Net veya brüt tutarı yazın.");
    setBusy(true);
    const { error: e } = await supabase.rpc("set_employee_salary", {
      p_employee_id: employeeId,
      p_valid_from: from,
      p_pay_type: payType,
      p_currency: "TRY",
      p_net: n,
      p_gross: g,
    });
    setBusy(false);
    if (e) return setError(ERRORS[e.message] ?? "Kaydedilemedi. Tekrar deneyin.");
    onClose();
    toast.success("Maaş kaydedildi", { description: name });
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Maaş ekle"
        description={`${name} · Aynı tarihte kayıt varsa düzeltilir. Akışlar talep tarihindeki maaşı kullanır.`}
        className="max-w-md"
      >
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {error && <Alert>{error}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Geçerlilik başlangıcı">
              {(p) => (
                <Input {...p} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              )}
            </Field>
            <Field label="Ücret tipi">
              {(p) => (
                <Select value={payType} onValueChange={(v) => setPayType(v as PayType)}>
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(PAY_TYPES).map(([k, label]) => (
                      <SelectItem key={k} value={k}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="Net (TL)">
              {(p) => (
                <Input
                  {...p}
                  inputMode="decimal"
                  autoComplete="off"
                  value={net}
                  onChange={(e) => setNet(e.target.value)}
                />
              )}
            </Field>
            <Field label="Brüt (TL)">
              {(p) => (
                <Input
                  {...p}
                  inputMode="decimal"
                  autoComplete="off"
                  value={gross}
                  onChange={(e) => setGross(e.target.value)}
                />
              )}
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Tenant switch "Ücret ve banka bilgileri" (settings.edit). Off keeps the data but closes it. */
export function SwitchDialog({
  on,
  open,
  onClose,
  tenantId,
  onSaved,
  column = "payroll_data_enabled",
  title = "Ücret ve banka bilgileri",
  onPoints = [
    "Tüm personel kartlarında TCKN, IBAN ve maaş tutulabilir.",
    "Değerler şifreli saklanır; yetkili rollere maskeli görünür.",
    "Açık değeri görmek denetim kaydına yazılır.",
    "Her kartta TCKN zorunlu olur.",
  ],
  onNote = "Dayanak iş sözleşmesi ve kanuni yükümlülüktür; çalışandan ayrıca rıza istenmez.",
}: {
  on: boolean;
  open: boolean;
  onClose: () => void;
  tenantId: string;
  onSaved: () => void;
  column?: "payroll_data_enabled" | "special_data_enabled";
  title?: string;
  onPoints?: string[];
  onNote?: string;
}) {
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const { error } = await supabase
      .from("tenants")
      .update({ [column]: on })
      .eq("id", tenantId);
    setBusy(false);
    if (error) return toast.error("Kaydedilemedi", { description: "Tekrar deneyin." });
    onClose();
    toast.success(on ? `${title} açıldı` : `${title} kapatıldı`);
    onSaved();
  }
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      tone={on ? "primary" : "danger"}
      icon={on ? <LockOpen /> : <Lock />}
      title={on ? `${title} açılsın mı?` : `${title} kapatılsın mı?`}
      description="Bu ayar firmadaki tüm personel kartlarını etkiler."
      points={
        on
          ? onPoints
          : [
              "Kayıtlı değerler silinmez.",
              "Kartlarda kimse bu bilgileri göremez ve değiştiremez.",
              "Yeniden açtığınızda değerler geri gelir.",
            ]
      }
      note={on ? onNote : undefined}
      acknowledge={on ? "Okudum, anladım" : undefined}
      confirmLabel={on ? "Firmada aç" : "Firmada kapat"}
      busy={busy}
      onConfirm={save}
    />
  );
}
