import {
  Alert,
  Badge,
  Button,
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
import { useEffect, useState } from "react";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { Row, SwitchDialog, own } from "./payroll-section";

/** public.employee_special: values only while the switch is on and consent is live. */
interface SpecialInfo {
  enabled: boolean;
  consent: { source: "mobile" | "paper"; version: string; given_at: string } | null;
  disability: "none" | "present" | null;
  disability_rate: number | null;
  blood_group: string | null;
  health_check_date: string | null;
}

export const BLOOD_GROUPS = [
  "0 Rh+",
  "0 Rh-",
  "A Rh+",
  "A Rh-",
  "B Rh+",
  "B Rh-",
  "AB Rh+",
  "AB Rh-",
];
const NONE = "__none";
const ERRORS: Record<string, string> = {
  "invalid special data": "Değerleri kontrol edin: oran 1–100 arasında olmalı.",
  "invalid consent": "Rıza tarihi ve metin sürümünü kontrol edin.",
  forbidden: "Bu işlem için yetkiniz yok, bölüm kapalı ya da rıza yok.",
};
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });
const fmtDate = (d: string) => dateFmt.format(new Date(d.length === 10 ? `${d}T00:00:00` : d));

/** "Sağlık ve özel" on the personnel card (doc §6, §17): tenant switch + employee consent. */
export function SpecialSection({
  panel,
  employeeId,
  name,
}: {
  panel: PanelState;
  employeeId: string;
  name: string;
}) {
  const can = (k: Parameters<typeof panel.permissions.has>[0]) => panel.permissions.has(k);
  const [info, setInfo] = useState<SpecialInfo | null>(null);
  const [dialog, setDialog] = useState<"edit" | "paper" | "withdraw" | "on" | "off" | null>(null);

  useEffect(() => {
    let cancelled = false;
    supabase
      .rpc("employee_special", { p_employee_id: employeeId })
      .maybeSingle<SpecialInfo>()
      .then(({ data }) => !cancelled && setInfo(data ?? null));
    return () => {
      cancelled = true;
    };
  }, [employeeId, panel.revision]);

  if (!info) return null;
  const canEdit = can("employees.special.edit");
  const canSwitch = can("settings.edit");
  const saved = () => panel.refresh();
  const empty = <span className="text-foreground-muted">Girilmedi</span>;

  return (
    <section
      aria-labelledby="ozel-veri-title"
      className="rounded-card border border-border bg-background p-5 sm:p-6"
    >
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2
            id="ozel-veri-title"
            className="font-heading text-base font-semibold tracking-[-0.01em]"
          >
            Sağlık ve özel nitelikli veriler
          </h2>
          <p className="text-[13px] text-foreground-muted">
            Firma ayarı ve çalışanın açık rızası birlikte gerekir. Şifreli saklanır, her görüntüleme
            denetim kaydına yazılır.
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
            Engellilik, kan grubu ve sağlık muayenesi tarihi, firma ayarı açılınca ve çalışan rıza
            verince tutulur.
            {canSwitch && (
              <Button type="button" size="sm" onClick={() => setDialog("on")}>
                Özel nitelikli verileri aç
              </Button>
            )}
          </span>
        </Alert>
      ) : !info.consent ? (
        <Alert tone="info" title="Çalışanın açık rızası yok">
          <span className="flex flex-col items-start gap-3">
            Çalışan rızayı mobil uygulamadan verir. İmzalı kâğıt rıza varsa buradan kaydedin.
            {canEdit && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setDialog("paper")}
              >
                Kâğıt rızayı kaydet
              </Button>
            )}
          </span>
        </Alert>
      ) : (
        <div className="flex flex-col divide-y divide-border">
          <Row
            label="Açık rıza"
            value={
              <span className="flex flex-wrap items-center gap-2">
                <Badge tone="success" dot>
                  {info.consent.source === "mobile" ? "Mobilde verildi" : "Kâğıt, imzalı"}
                </Badge>
                {fmtDate(info.consent.given_at)} · sürüm {info.consent.version}
              </span>
            }
            action={
              canEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setDialog("withdraw")}
                >
                  Rıza geri alındı
                </Button>
              )
            }
          />
          <div className="grid gap-x-6 sm:grid-cols-3">
            <Row
              label="Engellilik"
              value={
                info.disability === "present"
                  ? `Var${info.disability_rate ? ` · %${info.disability_rate}` : ""}`
                  : info.disability === "none"
                    ? "Yok"
                    : empty
              }
            />
            <Row label="Kan grubu" value={info.blood_group ?? empty} />
            <Row
              label="Periyodik sağlık muayenesi"
              value={info.health_check_date ? fmtDate(info.health_check_date) : empty}
            />
          </div>
          {canEdit && (
            <div className="pt-4">
              <Button type="button" variant="secondary" size="sm" onClick={() => setDialog("edit")}>
                Düzenle
              </Button>
            </div>
          )}
        </div>
      )}

      <EditDialog
        open={dialog === "edit"}
        onClose={() => setDialog(null)}
        employeeId={employeeId}
        name={name}
        info={info}
        onSaved={saved}
      />
      <PaperDialog
        open={dialog === "paper"}
        onClose={() => setDialog(null)}
        employeeId={employeeId}
        name={name}
        onSaved={saved}
      />
      <WithdrawDialog
        open={dialog === "withdraw"}
        onClose={() => setDialog(null)}
        employeeId={employeeId}
        name={name}
        onSaved={saved}
      />
      <SwitchDialog
        on={dialog === "on"}
        open={dialog === "on" || dialog === "off"}
        onClose={() => setDialog(null)}
        tenantId={panel.tenantId}
        onSaved={saved}
        column="special_data_enabled"
        title="Özel nitelikli veriler"
        onText="Personel kartlarında engellilik, kan grubu ve sağlık muayenesi tarihi tutulabilir. Bunlar KVKK'da özel nitelikli veridir: her çalışan için ayrıca açık rıza gerekir (mobilde ya da imzalı kâğıtla). Değerler şifreli saklanır, her görüntüleme denetim kaydına yazılır."
      />
    </section>
  );
}

type DialogProps = {
  open: boolean;
  onClose: () => void;
  employeeId: string;
  name: string;
  onSaved: () => void;
};

function EditDialog({
  open,
  onClose,
  employeeId,
  name,
  info,
  onSaved,
}: DialogProps & { info: SpecialInfo }) {
  const [disability, setDisability] = useState(NONE);
  const [rate, setRate] = useState("");
  const [blood, setBlood] = useState(NONE);
  const [health, setHealth] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDisability(info.disability ?? NONE);
    setRate(info.disability_rate ? String(info.disability_rate) : "");
    setBlood(info.blood_group ?? NONE);
    setHealth(info.health_check_date ?? "");
    setError(null);
  }, [open, info]);

  async function save() {
    if (disability === "present" && rate && !/^(100|[1-9][0-9]?)$/.test(rate))
      return setError(ERRORS["invalid special data"]!);
    setBusy(true);
    const { error: e } = await supabase.rpc("set_employee_special", {
      p_employee_id: employeeId,
      p_values: {
        disability: disability === NONE ? null : disability,
        disability_rate: disability === "present" && rate ? rate : null,
        blood_group: blood === NONE ? null : blood,
        health_check_date: health || null,
      },
    });
    setBusy(false);
    if (e) return setError(ERRORS[e.message] ?? "Kaydedilemedi. Tekrar deneyin.");
    onClose();
    toast.success("Kaydedildi", { description: name });
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Sağlık ve özel nitelikli veriler"
        description={name}
        className="max-w-md"
      >
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {error && <Alert>{error}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Engellilik">
              {(p) => (
                <Select value={disability} onValueChange={setDisability}>
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Belirtilmedi</SelectItem>
                    <SelectItem value="none">Yok</SelectItem>
                    <SelectItem value="present">Var</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="Engellilik oranı (%)">
              {(p) => (
                <Input
                  {...p}
                  inputMode="numeric"
                  maxLength={3}
                  disabled={disability !== "present"}
                  value={rate}
                  onChange={(e) => setRate(e.target.value.replace(/\D/g, ""))}
                />
              )}
            </Field>
            <Field label="Kan grubu">
              {(p) => (
                <Select value={blood} onValueChange={setBlood}>
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Belirtilmedi</SelectItem>
                    {BLOOD_GROUPS.map((b) => (
                      <SelectItem key={b} value={b}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="Periyodik sağlık muayenesi">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={health}
                  onChange={(e) => setHealth(e.target.value)}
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

function PaperDialog({ open, onClose, employeeId, name, onSaved }: DialogProps) {
  const [signedOn, setSignedOn] = useState("");
  const [version, setVersion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSignedOn(new Date().toISOString().slice(0, 10));
    setVersion("");
    setError(null);
  }, [open]);

  async function save() {
    if (!signedOn || !version.trim()) return setError("İmza tarihini ve metin sürümünü yazın.");
    setBusy(true);
    const { error: e } = await supabase.rpc("record_paper_consent", {
      p_employee_id: employeeId,
      p_version: version.trim(),
      p_signed_on: signedOn,
    });
    setBusy(false);
    if (e) return setError(ERRORS[e.message] ?? "Kaydedilemedi. Tekrar deneyin.");
    onClose();
    toast.success("Rıza kaydedildi", { description: name });
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Kâğıt rızayı kaydet"
        description={`${name} · İmzalı açık rıza metnini firmanızda saklayın; burada tarihi ve sürümü kaydedilir.`}
        className="max-w-md"
      >
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {error && <Alert>{error}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="İmza tarihi">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={signedOn}
                  onChange={(e) => setSignedOn(e.target.value)}
                />
              )}
            </Field>
            <Field label="Metin sürümü" hint="Ör. 2026-12">
              {(p) => (
                <Input
                  {...p}
                  maxLength={40}
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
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

function WithdrawDialog({ open, onClose, employeeId, name, onSaved }: DialogProps) {
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc("withdraw_employee_consent", {
      p_employee_id: employeeId,
    });
    setBusy(false);
    if (error) return toast.error("Kaydedilemedi", { description: ERRORS[error.message] });
    onClose();
    toast.success("Rıza geri alındı, veriler silindi", { description: name });
    onSaved();
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Rıza geri alındı"
        className="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button variant="danger" disabled={busy} onClick={save}>
              {busy ? "Kaydediliyor…" : "Geri al ve sil"}
            </Button>
          </>
        }
      >
        <p className="text-sm text-foreground-muted">
          {name} için kayıtlı engellilik, kan grubu ve sağlık muayenesi bilgileri kalıcı olarak
          silinir. Bu işlem geri alınamaz; yeni rızayla yeniden girilmesi gerekir.
        </p>
      </DialogContent>
    </Dialog>
  );
}
