import type { AuditFilter } from "@motivera/shared";
import { Page } from "@motivera/ui";
import { AuditLog } from "@motivera/ui/audit-log";
import { loadAudit, loadAuditPeople } from "../lib/audit";
import { useHq } from "../lib/hq";

const load = (f: AuditFilter, before: number | null, limit: number) =>
  loadAudit(null, f, before, limit);
const loadPeople = () => loadAuditPeople(null);

/** /denetim — HQ's own records (team, HQ roles, plans, role templates); a firm's are on its own page. */
export function HqAuditPage() {
  const allowed = useHq().permissions.has("hq.staff.view");
  return (
    <Page
      title="Denetim kayıtları"
      description="HQ ekibi, HQ rolleri, paketler ve hazır rol şablonlarında kimin ne yaptığı. Bir firmanın kayıtları, Firmalar'da o firmanın panelindedir."
    >
      {allowed ? (
        <AuditLog load={load} loadPeople={loadPeople} />
      ) : (
        <p className="text-sm text-foreground-muted">HQ ekibini görüntüleme yetkiniz yok.</p>
      )}
    </Page>
  );
}
