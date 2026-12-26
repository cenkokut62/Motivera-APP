import { t } from "@motivera/ui/i18n";
import { Avatar, Block, Switch, toast } from "@motivera/ui";
import { PartyPopper } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

interface Today {
  employee_id: string;
  kind: "birthday" | "hire" | "anniversary";
  first_name: string;
  last_name: string;
  position_name: string;
  years: number | null;
}
interface Settings {
  birthday_push: boolean;
  hire_push: boolean;
  anniversary_push: boolean;
}
const ROWS: { key: keyof Settings; kind: Today["kind"]; label: string }[] = [
  { key: "birthday_push", kind: "birthday", label: t("Doğum günleri") },
  { key: "hire_push", kind: "hire", label: t("Aramıza yeni katılanlar") },
  { key: "anniversary_push", kind: "anniversary", label: t("Çalışma yıl dönümleri") },
];
const INFO = (p: Today) =>
  p.kind === "birthday"
    ? t("Doğum günü")
    : p.kind === "hire"
      ? t("Aramıza katıldı")
      : t("{years}. yıl dönümü", { years: p.years ?? "" });

/** Automatic celebrations: always shown in the app every day; the firm chooses which kinds also send a push. */
export function CelebrationSettings({ tenantId }: { tenantId: string }) {
  const [s, setS] = useState<Settings | undefined>();
  const [today, setToday] = useState<Today[]>([]);

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase
        .from("celebration_settings")
        .select("birthday_push, hire_push, anniversary_push")
        .eq("tenant_id", tenantId)
        .maybeSingle(),
      supabase.rpc("celebrations", { p_tenant_id: tenantId }),
    ]);
    setS(
      (a.data as Settings | null) ?? {
        birthday_push: false,
        hire_push: false,
        anniversary_push: false,
      },
    );
    setToday((b.data as Today[] | null) ?? []);
  }, [tenantId]);
  useEffect(() => void load(), [load]);

  async function set(key: keyof Settings, on: boolean) {
    if (!s) return;
    const next = { ...s, [key]: on };
    const { error } = await supabase.rpc("set_celebration_settings", {
      p_tenant_id: tenantId,
      p_birthday: next.birthday_push,
      p_hire: next.hire_push,
      p_anniversary: next.anniversary_push,
    });
    if (error) return toast.error(t("Ayar kaydedilemedi"));
    setS(next);
  }

  if (!s) return null;
  return (
    <Block
      title={t("Otomatik kutlamalar")}
      icon={PartyPopper}
      note={t(
        "Doğum günü, yeni katılım ve yıl dönümü personel kartlarından otomatik gelir ve uygulamada her gün görünür. Hangilerinde bildirim de gitsin?",
      )}
      bodyClassName="grid gap-6 p-4 sm:p-5 md:grid-cols-2"
    >
      <div className="flex flex-col gap-3">
        {ROWS.map((r) => (
          <label key={r.key} className="flex items-center justify-between gap-3 text-sm">
            {r.label}
            <Switch checked={s[r.key]} onCheckedChange={(on) => set(r.key, on)} />
          </label>
        ))}
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">{t("Bugün")}</h3>
        {today.length === 0 ? (
          <p className="text-sm text-foreground-muted">{t("Bugün kutlanacak kimse yok.")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {today.map((t) => (
              <li key={t.employee_id + t.kind} className="flex items-center gap-3 text-sm">
                <Avatar name={`${t.first_name} ${t.last_name}`} id={t.employee_id} size={32} />
                <span className="flex flex-col">
                  <span className="font-medium">
                    {t.first_name} {t.last_name}
                  </span>
                  <span className="text-xs text-foreground-muted">
                    {INFO(t)} · {t.position_name}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Block>
  );
}
