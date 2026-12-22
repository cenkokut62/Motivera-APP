import type { AuditFilter } from "@motivera/shared";
import { Page } from "@motivera/ui";
import { AuditLog } from "@motivera/ui/audit-log";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { loadAudit, loadAuditPeople } from "../lib/audit";
import { useHq } from "../lib/hq";
import { linkClass } from "../lib/ui";
import { supabase } from "../lib/supabase";

/** /firmalar/:tenantId/denetim — who did what in one firm; field names and counts, never values. */
export function TenantAuditPage() {
  const hq = useHq();
  const { tenantId = "" } = useParams();
  const allowed = hq.permissions.has("hq.tenants.view");
  const [name, setName] = useState<string | null>(null);
  const load = useCallback(
    (f: AuditFilter, before: number | null, limit: number) => loadAudit(tenantId, f, before, limit),
    [tenantId],
  );
  const loadPeople = useCallback(() => loadAuditPeople(tenantId), [tenantId]);

  useEffect(() => {
    if (!allowed) return;
    void supabase
      .from("tenants")
      .select("name")
      .eq("id", tenantId)
      .maybeSingle()
      .then(({ data }) => setName(data?.name ?? null));
  }, [allowed, tenantId]);

  if (!allowed)
    return (
      <Page title="Denetim kayıtları">
        <p className="text-sm text-foreground-muted">Firmaları görüntüleme yetkiniz yok.</p>
      </Page>
    );

  return (
    <Page
      title={name ? `${name}: denetim kayıtları` : "Denetim kayıtları"}
      description="Firmada kimin ne zaman ne yaptığı. İşlem yapılan verinin içeriği burada gösterilmez."
    >
      <Link to={`/firmalar/${tenantId}`} className={linkClass}>
        Firma profiline dön
      </Link>
      <AuditLog load={load} loadPeople={loadPeople} />
    </Page>
  );
}
