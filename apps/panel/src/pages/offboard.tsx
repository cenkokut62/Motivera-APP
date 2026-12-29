/**
 * Ending someone's employment: one dialog, opened from the card, the personnel list and "Süreçler". The database
 * holds the rules (employees.offboard, date and SGK code, the owner); this asks for them and says what follows.
 */
import { serverText, SGK_LEAVE_REASONS } from "@motivera/shared";
import { storedLocale, t } from "@motivera/ui/i18n";
import {
  Alert,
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
import { LogOut, Undo2 } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

/** A row the update policy filters out answers without an error, so the row is asked back. */
const write = async (id: string, values: Record<string, string | null>) => {
  const { data, error } = await supabase.from("employees").update(values).eq("id", id).select("id");
  return error ?? (data?.length ? null : { code: "42501", message: "İşten ayırma yetkiniz yok." });
};

const localToday = () => new Date().toLocaleDateString("sv-SE");

/** The database's own sentences are meant for the person. */
const failText = (e: { code?: string; message: string }) =>
  e.code === "42501" || e.code === "22023" || e.code === "P0001"
    ? serverText(e.message, storedLocale())
    : e.code === "23514"
      ? t("İşe giriş tarihinden önce olamaz")
      : t("Kaydedilemedi. Tekrar deneyin.");

export interface Leaver {
  id: string;
  name: string;
  /** When known: a day before it is caught while typing (the database refuses it anyway). */
  hireDate?: string;
}

/** What is still open on the person. Each line is left out when the viewer may not read it. */
function useLoose(id: string) {
  const [lines, setLines] = useState<string[]>();
  useEffect(() => {
    let live = true;
    void Promise.all([
      supabase.rpc("employee_assets", { p_employee_id: id }),
      supabase.from("advances").select("status").eq("employee_id", id),
      supabase.rpc("employee_leave", { p_employee_id: id }),
      supabase.from("employee_managers").select("employee_id").eq("manager_employee_id", id),
    ]).then(([assets, advances, leave, reports]) => {
      if (!live) return;
      const held = ((assets.data ?? []) as { returned_at: string | null }[]).filter(
        (a) => !a.returned_at,
      ).length;
      const open = ((advances.data ?? []) as { status: string }[]).filter(
        (a) => a.status === "approved" || a.status === "paid",
      ).length;
      const balance = (leave.data as { balance: number }[] | null)?.[0]?.balance;
      const team = reports.data?.length ?? 0;
      setLines(
        [
          held > 0 && t("Üzerinde {count} zimmet var; iadesi istenir.", { count: held }),
          open > 0 && t("{count} açık avansı var.", { count: open }),
          balance !== undefined &&
            balance !== 0 &&
            t("Kalan izni {days} gün.", { days: balance.toLocaleString("tr-TR") }),
          team > 0 && t("Ona bağlı {count} kişinin yöneticisi değişmeli.", { count: team }),
        ].filter((x): x is string => !!x),
      );
    });
    return () => {
      live = false;
    };
  }, [id]);
  return lines;
}

export function OffboardDialog({
  person,
  onClose,
}: {
  person: Leaver;
  /** True when the card changed. */
  onClose: (saved: boolean) => void;
}) {
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const loose = useLoose(person.id);
  const today = localToday();
  const early = date !== "" && !!person.hireDate && date < person.hireDate;
  const later = date > today;

  async function save() {
    setTried(true);
    if (!date || !reason || early) return;
    setBusy(true);
    const failed = await write(person.id, {
      status: later ? "leaving" : "left",
      leave_date: date,
      leave_reason: reason,
    });
    setBusy(false);
    if (failed) return setError(failText(failed));
    toast.success(later ? t("Ayrılış planlandı") : t("İşten ayrıldı"), {
      description: person.name,
    });
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={LogOut}
        title={t("İşten ayır")}
        description={person.name}
        className="sm:max-w-lg"
      >
        <div className="flex flex-col gap-5">
          {error && <Alert>{error}</Alert>}
          <Field
            label={t("Son çalışma günü")}
            error={
              early
                ? t("İşe giriş tarihinden önce olamaz")
                : tried && !date
                  ? t("Tarih seçin")
                  : undefined
            }
          >
            {(p) => (
              <Input {...p} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            )}
          </Field>
          <Field
            label={t("SGK çıkış kodu")}
            error={tried && !reason ? t("Çıkış kodu seçin") : undefined}
          >
            {(p) => (
              <Select value={reason} onValueChange={setReason}>
                <SelectTrigger {...p}>
                  <SelectValue placeholder={t("Seçin")} />
                </SelectTrigger>
                <SelectContent>
                  {SGK_LEAVE_REASONS.map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {k} · {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          {date !== "" && !early && (
            <p role="status" className="text-sm font-medium">
              {later
                ? t(
                    "Kişi “Ayrılış sürecinde” görünür; erişimi son günün ertesinde kendiliğinden kapanır.",
                  )
                : t("Kaydettiğiniz anda panel ve mobil erişimi kapanır.")}
            </p>
          )}
          {loose && loose.length > 0 && (
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-foreground-muted">
              {loose.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          )}
          <p className="text-[0.8125rem] text-foreground-muted">
            {t("Rolleri silinir; bekleyen onayları yerine geçecek kişiye devredilir.")}
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => onClose(false)}>
              {t("Vazgeç")}
            </Button>
            <Button type="button" variant="danger" onClick={() => void save()} disabled={busy}>
              {busy ? t("Kaydediliyor…") : later ? t("Ayrılışı planla") : t("İşten ayır")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Calling a planned leave off, or taking back someone who already left. */
export function RestoreDialog({
  person,
  left,
  onClose,
}: {
  person: Leaver;
  left: boolean;
  onClose: (saved: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  async function restore() {
    setBusy(true);
    const error = await write(person.id, {
      status: "active",
      leave_date: null,
      leave_reason: null,
    });
    setBusy(false);
    if (error) return toast.error(t("Kaydedilemedi"), { description: failText(error) });
    toast.success(left ? t("İşe geri alındı") : t("Ayrılıştan vazgeçildi"), {
      description: person.name,
    });
    onClose(true);
  }
  return (
    <ConfirmDialog
      open
      tone="primary"
      icon={<Undo2 />}
      onOpenChange={(o) => !o && onClose(false)}
      title={left ? t("Kişi işe geri alınsın mı?") : t("Ayrılıştan vazgeçilsin mi?")}
      description={person.name}
      points={
        left
          ? [
              t("Kart yeniden “Aktif” olur ve ücretli kişi sayısına girer."),
              t("Silinen rolleri geri gelmez; gerekiyorsa yeniden verin."),
              t("Ayrılış tarihi ve çıkış kodu karttan silinir."),
            ]
          : [
              t("Kart yeniden “Aktif” olur."),
              t("Ayrılış tarihi ve çıkış kodu karttan silinir."),
              t("Başlamış işten çıkış listesi açık kalır; Süreçler’den kapatın."),
            ]
      }
      confirmLabel={left ? t("İşe geri al") : t("Vazgeçildi olarak işaretle")}
      busy={busy}
      onConfirm={() => void restore()}
    />
  );
}
