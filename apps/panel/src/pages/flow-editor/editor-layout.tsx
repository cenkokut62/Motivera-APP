import { t } from "@motivera/ui/i18n";
import { Button } from "@motivera/ui";
import { ArrowLeft } from "@motivera/ui/icons";
import type { ReactNode } from "react";

/** Canvas and settings side by side, parted by hairlines only (MASTER: card-free). */
export function EditorLayout({
  canvas,
  panel,
  label,
  trail,
  onClearTrail,
}: {
  canvas: ReactNode;
  panel: ReactNode;
  label: string;
  trail?: boolean;
  onClearTrail?: () => void;
}) {
  return (
    <div className="grid border-t border-border lg:grid-cols-[minmax(0,1fr)_23rem]">
      <div className="relative h-[clamp(28rem,calc(100vh-13rem),52rem)] overflow-hidden">
        {canvas}
        {trail && (
          <div
            role="status"
            className="absolute top-3 right-3 flex items-center gap-3 rounded-full border border-primary bg-surface py-1 pr-1 pl-4 text-sm"
          >
            {t("Deneme yolu gösteriliyor")}
            <Button variant="ghost" size="sm" onClick={onClearTrail}>
              {t("Temizle")}
            </Button>
          </div>
        )}
      </div>
      <aside
        className="flex min-w-0 flex-col gap-4 overflow-y-auto pt-5 lg:max-h-[clamp(28rem,calc(100vh-13rem),52rem)] lg:border-l lg:border-border lg:px-6"
        aria-label={label}
      >
        {panel}
      </aside>
    </div>
  );
}

/** From a step's settings back to the flow's own. */
export function BackToFlow({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="sm" className="-ml-3 self-start" onClick={onClick}>
      <ArrowLeft />
      {t("Akış ayarları")}
    </Button>
  );
}
