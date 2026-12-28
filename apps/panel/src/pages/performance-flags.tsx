import { Badge } from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { gap, type Period, type Row, score } from "./performance-data";

/** What HR should notice about one person in this stage. */
export function Flags({ row, period }: { row: Row; period: Period }) {
  const later = period.stage !== "goals";
  return (
    <>
      {row.goals === 0 && period.goal_weight > 0 && (
        <Badge tone={row.exempt ? "neutral" : "warning"}>
          {row.exempt ? t("Hedeften muaf") : t("Hedefi yok")}
        </Badge>
      )}
      {later && period.stage !== "review" && !row.manager_done && (
        <Badge tone="warning">{t("Yönetici değerlendirmesi yok")}</Badge>
      )}
      {later && gap(row) && (
        <Badge tone="warning">
          {t("Öz ve yönetici farkı {x}", {
            x: score(Math.abs(row.self_score! - row.manager_score!)),
          })}
        </Badge>
      )}
      {later && period.use_peers && row.peers_done < 3 && (
        <Badge tone="neutral">{t("Görüş yetersiz (n={n})", { n: row.peers_done })}</Badge>
      )}
      {row.stale && <Badge tone="warning">{t("Ham puan değişti")}</Badge>}
    </>
  );
}
