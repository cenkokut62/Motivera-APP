import type { SupportSessionInfo } from "@motivera/shared";
import { Alert, Block, Button, EmptyState, Page } from "@motivera/ui";
import { ArrowLeft, LockKeyholeOpen } from "@motivera/ui/icons";
import { SupportSessions } from "@motivera/ui/support-access";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import { loadEntries } from "./support-access";

const PAGE = 50;
interface Visit extends SupportSessionInfo {
  tenant_id: string;
  tenant_name: string;
}

/** /destek/firma-girisleri — every visit of the team to a firm's panel, newest first. */
export function SupportVisitsPage() {
  const allowed = useHq().permissions.has("hq.tenants.view");
  const [visits, setVisits] = useState<Visit[]>();
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (before: string | null) => {
    setBusy(true);
    const { data, error } = await supabase.rpc("hq_support_visits", {
      p_before: before,
      p_limit: PAGE,
    });
    setBusy(false);
    setFailed(!!error);
    if (error) return;
    const page = data as Visit[];
    setMore(page.length === PAGE);
    setVisits((old) => (before ? [...(old ?? []), ...page] : page));
  }, []);
  useEffect(() => {
    if (allowed) void load(null);
  }, [allowed, load]);

  return (
    <Page
      title="Firma girişleri"
      description="Ekibin destek için firma panellerine yaptığı bütün girişler. Birine basınca açılan sayfalar ve yapılan işlemler görünür; firma da aynı kaydı görür."
      width="narrow"
      actions={
        <Button asChild variant="ghost">
          <Link to="/destek">
            <ArrowLeft />
            Destek kayıtları
          </Link>
        </Button>
      }
    >
      {!allowed && (
        <p className="text-sm text-foreground-muted">Firmaları görüntüleme yetkiniz yok.</p>
      )}
      {failed && (
        <Alert title="Girişler yüklenemedi">
          <button
            type="button"
            className="underline"
            onClick={() => void load(visits?.at(-1)?.started_at ?? null)}
          >
            Yeniden dene
          </button>
        </Alert>
      )}
      {allowed && !visits && !failed && (
        <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      )}
      {visits?.length === 0 && (
        <EmptyState
          illustration="firms"
          title="Henüz giriş yok"
          description="Firma erişimi açınca panele destek kaydından ya da firmanın sayfasından girilir."
        />
      )}
      {visits && visits.length > 0 && (
        <Block title="Girişler" icon={LockKeyholeOpen}>
          <SupportSessions
            sessions={visits}
            loadEntries={loadEntries}
            firm={(id) => {
              const v = visits.find((x) => x.id === id)!;
              return (
                <Link to={`/firmalar/${v.tenant_id}`} className={linkClass}>
                  {v.tenant_name}
                </Link>
              );
            }}
          />
        </Block>
      )}
      {more && (
        <Button
          variant="secondary"
          className="self-center"
          disabled={busy}
          onClick={() => void load(visits!.at(-1)!.started_at)}
        >
          {busy ? "Yükleniyor…" : "Daha eskileri göster"}
        </Button>
      )}
    </Page>
  );
}
