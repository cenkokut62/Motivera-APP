import { Alert, ConfirmDialog, Field, Textarea } from "@motivera/ui";
import { type ReactNode, useState } from "react";
import { type BillingCall, useBillingAction } from "./transfer-dialog";

export const reasonError = (reason: string) =>
  reason.trim().length < 3 ? "Gerekçe yazın (en az 3 karakter)" : undefined;

export function ReasonField({
  value,
  onChange,
  error,
  placeholder,
  hint = "Zaman çizelgesinde kalır. Kişi adı yazmayın.",
}: {
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  placeholder: string;
}) {
  return (
    <Field label="Gerekçe" error={error} hint={hint}>
      {(p) => (
        <Textarea
          {...p}
          rows={2}
          maxLength={300}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

/** A billing decision: what happens, why, then the change. */
export function ReasonDialog({
  placeholder,
  fn,
  args,
  done,
  onClose,
  ...dialog
}: {
  title: string;
  description?: string;
  icon?: ReactNode;
  points: string[];
  tone?: "danger" | "primary";
  confirmLabel: string;
  placeholder: string;
  fn: BillingCall;
  args: (reason: string) => Record<string, unknown>;
  done: string;
  onClose: () => void;
}) {
  const { busy, run } = useBillingAction();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [alert, setAlert] = useState<string | null>(null);

  async function confirm() {
    const wrong = reasonError(reason);
    setError(wrong);
    if (wrong) return;
    const failure = await run(fn, args(reason.trim()), done);
    if (failure) setAlert(failure);
    else onClose();
  }
  return (
    <ConfirmDialog
      {...dialog}
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      busy={busy}
      onConfirm={() => void confirm()}
    >
      {alert && <Alert>{alert}</Alert>}
      <ReasonField value={reason} onChange={setReason} error={error} placeholder={placeholder} />
    </ConfirmDialog>
  );
}
