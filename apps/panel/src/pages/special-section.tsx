import { dateLocale, t } from "@motivera/ui/i18n";
import { HeartPulse } from "lucide-react";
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
  Block,
  blockBodyClass,
} from "@motivera/ui";
import { FileText, Trash2 } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { addYears, EXAM_YEARS, useHazard } from "../lib/isg";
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
  "invalid special data": t("Değerleri kontrol edin: oran 1–100 arasında olmalı."),
  "invalid consent": t("Rıza tarihi ve metin sürümünü kontrol edin."),
  forbidden: t("Bu işlem için yetkiniz yok, bölüm kapalı ya da rıza yok."),
};
const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });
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
  const hazard = useHazard(panel.tenantId);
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
  const empty = <span className="text-foreground-muted">{t("Girilmedi")}</span>;

  return (
    <Block
      title={t("Sağlık ve özel nitelikli veriler")}
      icon={HeartPulse}
      note={t(
        "Firma ayarı ve çalışanın açık rızası birlikte gerekir. Şifreli saklanır, her görüntüleme denetim kaydına yazılır.",
      )}
      action={
        info.enabled &&
        canSwitch && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setDialog("off")}>
            {t("Firmada kapat")}
          </Button>
        )
      }
      bodyClassName={blockBodyClass}
    >
      {!info.enabled ? (
        <Alert tone="info" title={t("Bu firmada kapalı")}>
          <span className="flex flex-col items-start gap-3">
            {t(
              "Engellilik, kan grubu ve sağlık muayenesi tarihi, firma ayarı açılınca ve çalışan rıza verince tutulur.",
            )}
            {canSwitch && (
              <Button type="button" size="sm" onClick={() => setDialog("on")}>
                {t("Özel nitelikli verileri aç")}
              </Button>
            )}
          </span>
        </Alert>
      ) : !info.consent ? (
        <Alert tone="info" title={t("Çalışanın açık rızası yok")}>
          <span className="flex flex-col items-start gap-3">
            {t("Çalışan rızayı mobil uygulamadan verir. İmzalı kâğıt rıza varsa buradan kaydedin.")}
            {canEdit && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setDialog("paper")}
              >
                {t("Kâğıt rızayı kaydet")}
              </Button>
            )}
          </span>
        </Alert>
      ) : (
        <div className="flex flex-col divide-y divide-border">
          <Row
            label={t("Açık rıza")}
            value={
              <span className="flex flex-wrap items-center gap-2">
                <Badge tone="success" dot>
                  {info.consent.source === "mobile" ? t("Mobilde verildi") : t("Kâğıt, imzalı")}
                </Badge>
                {t("{date} · sürüm {version}", {
                  date: fmtDate(info.consent.given_at),
                  version: info.consent.version,
                })}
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
                  {t("Rıza geri alındı")}
                </Button>
              )
            }
          />
          <div className="grid gap-x-6 sm:grid-cols-3">
            <Row
              label={t("Engellilik")}
              value={
                info.disability === "present"
                  ? `${t("Var")}${info.disability_rate ? ` · %${info.disability_rate}` : ""}`
                  : info.disability === "none"
                    ? t("Yok")
                    : empty
              }
            />
            <Row label={t("Kan grubu")} value={info.blood_group ?? empty} />
            <Row
              label={t("Periyodik sağlık muayenesi")}
              value={info.health_check_date ? fmtDate(info.health_check_date) : empty}
            />
          </div>
          {hazard && info.health_check_date && (
            <NextExam
              due={addYears(info.health_check_date, EXAM_YEARS[hazard])}
              years={EXAM_YEARS[hazard]}
            />
          )}
          {canEdit && (
            <div className="pt-4">
              <Button type="button" variant="secondary" size="sm" onClick={() => setDialog("edit")}>
                {t("Düzenle")}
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
        title={t("Özel nitelikli veriler")}
        onPoints={[
          t("Personel kartlarında engellilik, kan grubu ve sağlık muayenesi tarihi tutulabilir."),
          t("Her çalışan için ayrıca açık rıza gerekir: mobilde ya da imzalı kâğıtla."),
          t("Değerler şifreli saklanır; her görüntüleme denetim kaydına yazılır."),
          t(
            "Acil durum avansı belgeleri, ayrı bir açık rıza metniyle yüklenebilir; yalnızca bu yetkiyle açılır.",
          ),
        ]}
        onNote={t(
          "Bu bilgiler KVKK'da özel nitelikli veridir. Rıza vermeyen çalışanın kartına girilemez.",
        )}
      />
    </Block>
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
    if (e) return setError(ERRORS[e.message] ?? t("Kaydedilemedi. Tekrar deneyin."));
    onClose();
    toast.success(t("Kaydedildi"), { description: name });
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={HeartPulse}
        title={t("Sağlık ve özel nitelikli veriler")}
        description={name}
        className="max-w-md"
      >
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {error && <Alert>{error}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Engellilik")}>
              {(p) => (
                <Select value={disability} onValueChange={setDisability}>
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("Belirtilmedi")}</SelectItem>
                    <SelectItem value="none">{t("Yok")}</SelectItem>
                    <SelectItem value="present">{t("Var")}</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label={t("Engellilik oranı (%)")}>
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
            <Field label={t("Kan grubu")}>
              {(p) => (
                <Select value={blood} onValueChange={setBlood}>
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>{t("Belirtilmedi")}</SelectItem>
                    {BLOOD_GROUPS.map((b) => (
                      <SelectItem key={b} value={b}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label={t("Periyodik sağlık muayenesi")}>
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
              {t("Vazgeç")}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? t("Kaydediliyor…") : t("Kaydet")}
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
    setSignedOn(new Date().toLocaleDateString("sv-SE"));
    setVersion("");
    setError(null);
  }, [open]);

  async function save() {
    if (!signedOn || !version.trim()) return setError(t("İmza tarihini ve metin sürümünü yazın."));
    setBusy(true);
    const { error: e } = await supabase.rpc("record_paper_consent", {
      p_employee_id: employeeId,
      p_version: version.trim(),
      p_signed_on: signedOn,
    });
    setBusy(false);
    if (e) return setError(ERRORS[e.message] ?? t("Kaydedilemedi. Tekrar deneyin."));
    onClose();
    toast.success(t("Rıza kaydedildi"), { description: name });
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={FileText}
        title={t("Kâğıt rızayı kaydet")}
        description={t(
          "{name} · İmzalı açık rıza metnini firmanızda saklayın; burada tarihi ve sürümü kaydedilir.",
          {
            name,
          },
        )}
        className="max-w-md"
      >
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {error && <Alert>{error}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("İmza tarihi")}>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={signedOn}
                  onChange={(e) => setSignedOn(e.target.value)}
                />
              )}
            </Field>
            <Field label={t("Metin sürümü")} hint={t("Ör. 2026-12")}>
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
              {t("Vazgeç")}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? t("Kaydediliyor…") : t("Kaydet")}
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
    if (error) return toast.error(t("Kaydedilemedi"), { description: ERRORS[error.message] });
    onClose();
    toast.success(t("Rıza geri alındı, veriler silindi"), { description: name });
    onSaved();
  }
  return (
    <ConfirmDialog
      icon={<Trash2 />}
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("{name} için rıza geri alınsın mı?", { name })}
      points={[
        t("Kayıtlı engellilik, kan grubu ve sağlık muayenesi bilgileri kalıcı olarak silinir."),
        t("Bu bilgiler ancak yeni bir rızayla yeniden girilebilir."),
        t("Bu işlem geri alınamaz."),
      ]}
      acknowledge={t("Bilgilerin kalıcı olarak silineceğini anladım")}
      confirmLabel={t("Rızayı geri al ve sil")}
      busy={busy}
      onConfirm={save}
    />
  );
}

/** The latest day the next periodic examination may fall on. */
function NextExam({ due, years }: { due: string; years: number }) {
  const late = due < new Date().toLocaleDateString("sv-SE");
  return (
    <Alert tone={late ? "danger" : "info"} className="mt-3">
      {late
        ? t("Periyodik muayenenin süresi {date} tarihinde doldu.", { date: fmtDate(due) })
        : t("Sonraki periyodik muayene en geç {date}.", { date: fmtDate(due) })}{" "}
      {t(
        "Tehlike sınıfınızda süre en çok {years} yıl; çocuk, genç ve gebe çalışanlarda 6 ay. İşyeri hekimi kısaltabilir.",
        { years },
      )}
    </Alert>
  );
}
