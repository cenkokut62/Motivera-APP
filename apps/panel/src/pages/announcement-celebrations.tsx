import { Avatar, Button, Dialog, DialogContent, Switch, toast } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { PartyPopper } from "@motivera/ui/icons";
import { AvatarGroup, AvatarGroupTooltip } from "@animate-ui/react/primitives/avatar-group";
import { Award, Cake, UserPlus } from "lucide-react";
import { useReducedMotion } from "motion/react";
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
const ICON = { birthday: Cake, anniversary: Award, hire: UserPlus };
const what = (p: Today) =>
  p.kind === "birthday"
    ? t("Bugün doğum günü")
    : p.kind === "hire"
      ? t("Aramıza katıldı")
      : t("{years}. yıl dönümü", { years: p.years ?? "" });

/** Today's birthdays, anniversaries and new hires as one quiet line; nothing on a day without any. */
export function CelebrationStrip({ tenantId }: { tenantId: string }) {
  const [today, setToday] = useState<Today[]>([]);
  const still = useReducedMotion();
  useEffect(() => {
    let live = true;
    supabase
      .rpc("celebrations", { p_tenant_id: tenantId })
      .then(({ data }) => live && setToday((data as Today[] | null) ?? []));
    return () => {
      live = false;
    };
  }, [tenantId]);
  if (today.length === 0) return null;
  const count = (k: Today["kind"]) => today.filter((p) => p.kind === k).length;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-border py-3">
      <span className="flex items-center gap-2 text-sm font-medium">
        <PartyPopper className="size-4 text-primary" />
        {t("Bugün kutlananlar")}
      </span>
      <AvatarGroup
        side="top"
        sideOffset={8}
        translate={still ? 0 : "-18%"}
        className="flex flex-wrap [&>*+*]:-ml-2"
      >
        {today.slice(0, 12).map((p) => {
          const name = `${p.first_name} ${p.last_name}`;
          const Icon = ICON[p.kind];
          return (
            <span
              key={p.employee_id + p.kind}
              tabIndex={0}
              role="img"
              aria-label={`${name}: ${what(p)}`}
              className="relative flex rounded-full ring-2 ring-background focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Avatar name={name} id={p.employee_id} size={40} />
              <span className="absolute -bottom-0.5 -left-0.5 grid size-4.5 place-items-center rounded-full bg-primary text-on-primary ring-2 ring-background">
                <Icon className="size-2.5" />
              </span>
              <AvatarGroupTooltip className="z-50 flex items-center gap-2 rounded-control bg-ink px-3 py-2 text-xs whitespace-nowrap text-background">
                <Icon className="size-4" />
                <span>
                  <b className="block font-semibold">{name}</b>
                  {what(p)}
                </span>
              </AvatarGroupTooltip>
            </span>
          );
        })}
      </AvatarGroup>
      <span className="flex flex-wrap gap-4 text-xs text-foreground-muted">
        {(
          [
            ["birthday", t("{count} doğum günü", { count: count("birthday") })],
            ["anniversary", t("{count} yıl dönümü", { count: count("anniversary") })],
            ["hire", t("{count} yeni arkadaş", { count: count("hire") })],
          ] as const
        ).map(([kind, label]) => {
          const Icon = ICON[kind];
          return (
            count(kind) > 0 && (
              <span key={kind} className="flex items-center gap-1.5">
                <Icon className="size-3.5" />
                {label}
              </span>
            )
          );
        })}
      </span>
    </div>
  );
}

const ROWS: { key: keyof Settings; label: string }[] = [
  { key: "birthday_push", label: t("Doğum günleri") },
  { key: "hire_push", label: t("Aramıza yeni katılanlar") },
  { key: "anniversary_push", label: t("Çalışma yıl dönümleri") },
];

/** Celebrations always show in the app; the firm chooses which kinds also send a push. */
export function CelebrationDialog({
  tenantId,
  onClose,
}: {
  tenantId: string;
  onClose: () => void;
}) {
  const [s, setS] = useState<Settings>();

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("celebration_settings")
      .select("birthday_push, hire_push, anniversary_push")
      .eq("tenant_id", tenantId)
      .maybeSingle();
    setS(
      (data as Settings | null) ?? {
        birthday_push: false,
        hire_push: false,
        anniversary_push: false,
      },
    );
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

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={PartyPopper}
        title={t("Kutlama ayarları")}
        description={t(
          "Doğum günü, yeni katılım ve yıl dönümü personel kartlarından otomatik gelir ve uygulamada her gün görünür. Hangilerinde bildirim de gitsin?",
        )}
        footer={<Button onClick={onClose}>{t("Tamam")}</Button>}
      >
        {!s ? (
          <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
        ) : (
          ROWS.map((r) => (
            <label key={r.key} className="flex items-center justify-between gap-3 text-sm">
              {r.label}
              <Switch checked={s[r.key]} onCheckedChange={(on) => void set(r.key, on)} />
            </label>
          ))
        )}
      </DialogContent>
    </Dialog>
  );
}
