import { t } from "@motivera/ui/i18n";
import { Alert, Block, Button, Field, Input, Switch, blockBodyClass, toast } from "@motivera/ui";
import { BellRing } from "@motivera/ui/icons";
import { type FormEvent, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

/** The hours a firm starts with; the same values are the column defaults. */
const DEFAULT = { from: "22:00", until: "08:00" };

interface Hours {
  on: boolean;
  from: string;
  until: string;
}

/** Quiet hours of the firm's phone notifications (doc §12): news waits for the morning, approvals never do. */
export function QuietHoursCard() {
  const { tenantId } = usePanel();
  const [hours, setHours] = useState<Hours>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void supabase
      .from("tenants")
      .select("quiet_from, quiet_until")
      .eq("id", tenantId)
      .single<{ quiet_from: string | null; quiet_until: string | null }>()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) return setFailed(true);
        setHours({
          on: data.quiet_from !== null,
          from: data.quiet_from?.slice(0, 5) ?? DEFAULT.from,
          until: data.quiet_until?.slice(0, 5) ?? DEFAULT.until,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId]);

  const wrong =
    hours?.on && (!hours.from || !hours.until || hours.from === hours.until)
      ? t("Başlangıç ve bitiş için iki farklı saat seçin")
      : undefined;

  async function save(next: Hours) {
    setBusy(true);
    const { data, error } = await supabase
      .from("tenants")
      .update({
        quiet_from: next.on ? next.from : null,
        quiet_until: next.on ? next.until : null,
      })
      .eq("id", tenantId)
      .select("id");
    setBusy(false);
    if (error || data.length === 0) {
      toast.error(t("Sessiz saatler kaydedilemedi"), { description: t("Tekrar deneyin.") });
      return false;
    }
    toast.success(next.on ? t("Sessiz saatler kaydedildi") : t("Sessiz saatler kapatıldı"));
    return true;
  }
  async function toggle(on: boolean) {
    if (!hours) return;
    const next = wrong ? { on, ...DEFAULT } : { ...hours, on };
    if (await save(next)) setHours(next);
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (hours && !wrong) void save(hours);
  }

  if (failed)
    return (
      <Alert title={t("Sessiz saatler yüklenemedi")}>
        {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
      </Alert>
    );
  if (!hours) return null;
  return (
    <Block
      title={t("Sessiz saatler")}
      icon={BellRing}
      note={t(
        "Duyuru, kutlama, evrak ve görev gibi telefon bildirimleri bu saatlerde gönderilmez, bitince gider. Onay bekleyen işler hemen gelir.",
      )}
      bodyClassName={blockBodyClass}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex items-center justify-between gap-3 text-sm font-medium">
          {t("Gece telefon bildirimlerini beklet")}
          <Switch checked={hours.on} disabled={busy} onCheckedChange={(on) => void toggle(on)} />
        </label>
        {hours.on && (
          <div className="flex flex-wrap items-end gap-3">
            <Field label={t("Başlangıç")} error={wrong}>
              {(p) => (
                <Input
                  {...p}
                  type="time"
                  className="w-32"
                  value={hours.from}
                  onChange={(e) => setHours({ ...hours, from: e.target.value })}
                />
              )}
            </Field>
            <Field label={t("Bitiş")}>
              {(p) => (
                <Input
                  {...p}
                  type="time"
                  className="w-32"
                  value={hours.until}
                  onChange={(e) => setHours({ ...hours, until: e.target.value })}
                />
              )}
            </Field>
            <Button type="submit" variant="secondary" disabled={busy || Boolean(wrong)}>
              {t("Saatleri kaydet")}
            </Button>
          </div>
        )}
      </form>
    </Block>
  );
}
