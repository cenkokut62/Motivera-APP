import { t } from "@motivera/ui/i18n";
import { cn } from "@motivera/ui";
import { ChevronRight } from "@motivera/ui/icons";
import { orgChecks, orgIssues } from "./org-health";
import type { OrgData } from "./organization";
import { Ring } from "./setup-checklist";

/** Warning beside the tabs; leads to the list of missing answers. Nothing is drawn when none are missing. */
export function OrgGaps({
  data,
  organizationId,
  onOpen,
}: {
  data: OrgData;
  organizationId: string;
  onOpen: () => void;
}) {
  const missing = orgIssues(data, organizationId).length;
  if (!missing) return null;
  const total = orgChecks(data, organizationId);
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex h-11 items-center gap-2.5 rounded-full border border-warning/40 bg-warning/[0.08] pr-3 pl-2.5 text-sm",
        "transition-colors duration-(--duration-micro) hover:border-warning/70 hover:bg-warning/[0.14]",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
      )}
    >
      <Ring
        value={total - missing}
        max={total}
        label={String(missing)}
        className="size-7 text-warning"
        stroke="stroke-warning"
      />
      <span className="font-medium text-warning">
        <span className="sr-only">{missing} </span>
        {t("eksik var")}
      </span>
      <ChevronRight aria-hidden className="size-4 text-warning" />
    </button>
  );
}
