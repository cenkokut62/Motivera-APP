import { t } from "@motivera/ui/i18n";
import {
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
  Switch,
  toast,
} from "@motivera/ui";
import { CalendarClock } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { parsePeriod } from "./employee-form";

const MAX = { M: 4, D: 120 };

/** The firm's probation period (settings.edit): the card adds it to the hire date. */
export function ProbationDialog({
  open,
  period,
  tenantId,
  onClose,
  onSaved,
}: {
  open: boolean;
  period: string | null | undefined;
  tenantId: string;
  onClose: () => void;
  onSaved: (period: string | null) => void;
}) {
  const [on, setOn] = useState(true);
  const [count, setCount] = useState("2");
  const [unit, setUnit] = useState<"M" | "D">("M");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    const p = parsePeriod(period);
    setOn(p !== null);
    setCount(String(p?.[0] ?? 2));
    setUnit(p?.[1] ?? "M");
  }, [open, period]);

  const n = Number(count);
  const error =
    on && !(n >= 1 && n <= MAX[unit])
      ? unit === "M"
        ? t("1 ile {max} ay arasında olmalı", { max: MAX[unit] })
        : t("1 ile {max} gün arasında olmalı", { max: MAX[unit] })
      : undefined;

  async function save() {
    if (error) return;
    const next = on ? `P${n}${unit}` : null;
    setBusy(true);
    // The row comes back only when it was really changed: RLS skips it without an error.
    const { data, error: failed } = await supabase
      .from("tenants")
      .update({ probation_period: next })
      .eq("id", tenantId)
      .select("id");
    setBusy(false);
    if (failed || !data.length)
      return toast.error(t("Kaydedilemedi"), { description: t("Tekrar deneyin.") });
    toast.success(t("Deneme süresi ayarı kaydedildi"));
    onSaved(next);
    onClose();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={CalendarClock}
        title={t("Deneme süresi")}
        description={t(
          "İşe giriş tarihi girilince deneme süresi bitişi bu süreyle kendiliğinden dolar. Kartta elle değiştirilebilir, kayıtlı kartlar değişmez.",
        )}
        className="sm:max-w-md"
      >
        <div className="flex flex-col gap-5">
          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            {t("Bitiş tarihi kendiliğinden dolsun")}
            <Switch checked={on} onCheckedChange={setOn} />
          </label>
          {on && (
            <div className="grid grid-cols-2 items-start gap-3">
              <Field label={t("Süre")} error={error}>
                {(p) => (
                  <Input
                    {...p}
                    inputMode="numeric"
                    maxLength={3}
                    value={count}
                    onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))}
                  />
                )}
              </Field>
              <Field label={t("Birim")}>
                {(p) => (
                  <Select value={unit} onValueChange={(v) => setUnit(v as "M" | "D")}>
                    <SelectTrigger {...p}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="M">{t("Ay")}</SelectItem>
                      <SelectItem value="D">{t("Gün")}</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </Field>
              <p className="col-span-2 text-[0.8125rem] text-foreground-muted">
                {t(
                  "İş Kanunu'na göre (madde 15) en çok 2 ay; toplu iş sözleşmesiyle 4 aya kadar uzatılabilir.",
                )}
              </p>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button type="button" onClick={() => void save()} disabled={busy || Boolean(error)}>
              {busy ? t("Kaydediliyor…") : t("Kaydet")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
