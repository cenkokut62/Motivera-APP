import { dateLocale, t } from "@motivera/ui/i18n";
import { Alert, Button, Dialog, DialogContent, Field, Input, toast } from "@motivera/ui";
import { CalendarClock } from "@motivera/ui/icons";
import { useState } from "react";
import { supabase } from "../lib/supabase";

/** Extends a fixed-term contract or turns it into an open-ended one, from the date that is running out. */
export function ContractDialog({
  employee,
  canChangeType,
  onClose,
}: {
  employee: { id: string; name: string; endsOn: string };
  canChangeType: boolean;
  /** True when the card changed. */
  onClose: (changed: boolean) => void;
}) {
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function save(change: { contract_end_date: string } | { contract_type: "indefinite" }) {
    setBusy(true);
    setError(undefined);
    // The row comes back only when it was really changed: RLS skips it without an error.
    const { data, error: failed } = await supabase
      .from("employees")
      .update(change)
      .eq("id", employee.id)
      .select("id");
    setBusy(false);
    if (failed || !data.length) return setError(t("Kaydedilemedi"));
    toast.success(t("Sözleşme güncellendi"));
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={CalendarClock}
        title={t("Sözleşmeyi güncelle")}
        description={employee.name}
        className="sm:max-w-md"
      >
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (date > employee.endsOn) void save({ contract_end_date: date });
            else setError(t("Yeni bitiş tarihi eskisinden sonra olmalı"));
          }}
        >
          {error && <Alert>{error}</Alert>}
          <Field
            label={t("Yeni bitiş tarihi")}
            hint={t("Şimdiki bitiş: {date}", {
              date: new Date(`${employee.endsOn}T00:00:00`).toLocaleDateString(dateLocale()),
            })}
          >
            {(p) => (
              <Input
                {...p}
                type="date"
                required
                min={employee.endsOn}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-wrap justify-end gap-3">
            {canChangeType && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => void save({ contract_type: "indefinite" })}
              >
                {t("Süresize çevir")}
              </Button>
            )}
            <Button type="submit" disabled={busy || !date}>
              {t("Süreyi uzat")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
