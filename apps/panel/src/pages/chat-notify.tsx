import { t } from "@motivera/ui/i18n";
import { Button, Dialog, DialogContent, Switch } from "@motivera/ui";
import { BellRing, Play, Volume2 } from "lucide-react";
import { useState } from "react";
import {
  SOUNDS,
  type SoundName,
  type SoundPrefs,
  play,
  saveSoundPrefs,
  soundPrefs,
} from "../lib/chat-sound";

const NAMES: Record<SoundName, string> = {
  cin: t("Çın"),
  damla: t("Damla"),
  zil: t("Zil"),
  yumusak: t("Yumuşak üçlü"),
};

/** Which sound a new message makes in this browser. */
export function SoundSettings() {
  const [open, setOpen] = useState(false);
  const [prefs, setPrefs] = useState<SoundPrefs>(soundPrefs);
  const set = (patch: Partial<SoundPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveSoundPrefs(next);
  };
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setPrefs(soundPrefs());
          setOpen(true);
        }}
        className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-xs font-medium hover:bg-surface-muted"
      >
        <span className="flex items-center gap-2">
          <BellRing aria-hidden className="size-4 text-foreground-muted" />
          {t("Bildirim sesi")}
        </span>
        <span className="text-foreground-muted">{prefs.on ? NAMES[prefs.sound] : t("Kapalı")}</span>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          icon={BellRing}
          title={t("Bildirim sesi")}
          description={t(
            "Panel açık bir sekmedeyken, başka sekmede olsanız da yeni mesajda çalar. Bu tercih yalnızca bu tarayıcı için geçerlidir.",
          )}
        >
          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            {t("Yeni mesajda ses çal")}
            <Switch
              checked={prefs.on}
              aria-label={t("Yeni mesajda ses çal")}
              onCheckedChange={(on) => set({ on })}
            />
          </label>
          <fieldset className="grid grid-cols-2 gap-2" disabled={!prefs.on}>
            <legend className="sr-only">{t("Ses")}</legend>
            {(Object.keys(SOUNDS) as SoundName[]).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={prefs.sound === key}
                onClick={() => {
                  set({ sound: key });
                  play(key, prefs.volume);
                }}
                className="flex items-center justify-between rounded-control border border-border px-3 py-2.5 text-sm aria-pressed:border-primary aria-pressed:bg-accent-soft disabled:opacity-50"
              >
                {NAMES[key]}
                <Play aria-hidden className="size-3.5 text-foreground-muted" />
              </button>
            ))}
          </fieldset>
          <label className="flex items-center gap-3 text-sm">
            <Volume2 aria-hidden className="size-4 text-foreground-muted" />
            <input
              type="range"
              min={0}
              max={100}
              aria-label={t("Ses düzeyi")}
              disabled={!prefs.on}
              value={prefs.volume}
              onChange={(e) => set({ volume: Number(e.target.value) })}
              onPointerUp={() => play(prefs.sound, prefs.volume)}
              className="flex-1 accent-(--color-primary)"
            />
          </label>
          <Button
            variant="secondary"
            disabled={!prefs.on}
            onClick={() => {
              play(prefs.sound, 0);
              setTimeout(() => play(prefs.sound, prefs.volume), 5000);
            }}
          >
            {t("Dene: 5 saniye sonra çal")}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
