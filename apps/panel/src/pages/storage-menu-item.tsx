import { t } from "@motivera/ui/i18n";
import { fileSize } from "@motivera/shared";
import { DropdownMenuItem, Progress } from "@motivera/ui";
import { HardDrive } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";

interface Storage {
  used_bytes: number;
  /** null: no live subscription, or a package without a limit. */
  limit_gb: number | null;
}

/** Storage use in the firm menu. The menu mounts it when it opens, so it asks only then. */
export function StorageMenuItem({ panel }: { panel: PanelState }) {
  const [data, setData] = useState<Storage>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void supabase
      .rpc("tenant_storage", { p_tenant_id: panel.tenantId })
      .then(({ data: d, error }) => {
        if (!live) return;
        if (error) setFailed(true);
        else setData(d as Storage);
      });
    return () => {
      live = false;
    };
  }, [panel.tenantId]);

  const limit = data?.limit_gb ? data.limit_gb * 1024 ** 3 : null;
  const percent = data && limit ? Math.floor((data.used_bytes / limit) * 100) : 0;
  return (
    <DropdownMenuItem asChild className="mb-1 h-auto flex-col items-stretch gap-1.5 py-2">
      <Link to={`/${panel.slug}/abonelik`}>
        <span className="flex items-center gap-2.5">
          <HardDrive aria-hidden />
          {t("Depolama")}
          {percent >= 90 && (
            <span className="ml-auto text-xs font-medium text-warning">
              {t("%{percent} dolu", { percent })}
            </span>
          )}
        </span>
        <span className="flex h-5 items-center text-[0.8125rem] text-foreground-muted">
          {failed ? (
            t("Bilgi alınamadı")
          ) : !data ? null : limit ? (
            <Progress
              value={data.used_bytes}
              max={limit}
              label={t("Depolama kullanımı")}
              format={fileSize}
            />
          ) : (
            t("{size} kullanılıyor", { size: fileSize(data.used_bytes) })
          )}
        </span>
      </Link>
    </DropdownMenuItem>
  );
}
