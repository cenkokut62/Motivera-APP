import type { AuditFilter } from "@motivera/shared";
import { Page } from "@motivera/ui";
import { AuditLog } from "@motivera/ui/audit-log";
import { useCallback } from "react";
import { loadAudit, loadAuditPeople } from "../lib/audit";
import { usePanel } from "../lib/panel";
import { downloadCsv } from "./csv";

/** /:slug/denetim — who did what in the firm (audit.view); field names and counts, never values. */
export function AuditPage() {
  const { tenantId, permissions } = usePanel();
  const load = useCallback(
    (f: AuditFilter, before: number | null, limit: number) => loadAudit(tenantId, f, before, limit),
    [tenantId],
  );
  const loadPeople = useCallback(() => loadAuditPeople(tenantId), [tenantId]);

  return (
    <Page
      title="Denetim kayıtları"
      description="Firmanızda kimin ne zaman ne yaptığı. İşlem yapılan verinin içeriği burada gösterilmez."
    >
      {permissions.has("audit.view") ? (
        <AuditLog
          load={load}
          loadPeople={loadPeople}
          onCsv={(header, rows) => downloadCsv("denetim-kayitlari.csv", header, rows)}
        />
      ) : (
        <p className="text-sm text-foreground-muted">Denetim kayıtlarını görme yetkiniz yok.</p>
      )}
    </Page>
  );
}
