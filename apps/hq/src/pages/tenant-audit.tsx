import {
  AUDIT_ACTIONS,
  AUDIT_TABLES,
  type AuditRow,
  auditDetail,
  foldAudit,
} from "@motivera/shared";
import {
  Alert,
  Badge,
  type BadgeTone,
  Button,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@motivera/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import { useHq } from "../lib/hq";
import { linkClass } from "../lib/ui";
import { supabase } from "../lib/supabase";

const PAGE = 200;
const KINDS = {
  all: { label: "Tüm kayıtlar", actions: null },
  export: { label: "Veri kopyaları", actions: ["export"] },
  reveal: { label: "Hassas bilgi görüntüleme", actions: ["reveal"] },
  change: { label: "Değişiklikler", actions: ["insert", "update", "delete"] },
} as const;
type Kind = keyof typeof KINDS;

const TONE: Record<string, BadgeTone> = { export: "warning", reveal: "accent", delete: "danger" };
const timeFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });

/** /firmalar/:tenantId/denetim — who did what in one firm; field names and counts, never values. */
export function TenantAuditPage() {
  const hq = useHq();
  const { tenantId = "" } = useParams();
  const allowed = hq.permissions.has("hq.tenants.view");
  const [name, setName] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>("all");
  const [rows, setRows] = useState<AuditRow[]>();
  const [people, setPeople] = useState<ReadonlyMap<string, string>>(new Map());
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Only the newest request may write: the filter can change while one is on its way.
  const request = useRef(0);

  const load = useCallback(
    async (before: AuditRow[]) => {
      const mine = ++request.current;
      setBusy(true);
      setFailed(false);
      let q = supabase
        .from("audit_log")
        .select(
          "id, created_at, actor_user_id, action, table_name, field:new_data->field, changed:new_data->changed, sensitive:new_data->sensitive, files:new_data->files",
        )
        .eq("tenant_id", tenantId)
        .order("id", { ascending: false })
        .limit(PAGE);
      const actions = KINDS[kind].actions;
      if (actions) q = q.in("action", actions);
      const last = before.at(-1);
      if (last) q = q.lt("id", last.id);
      const { data, error } = await q;
      if (mine !== request.current) return;
      if (error) {
        setFailed(true);
        return setBusy(false);
      }
      const next = [...before, ...(data as unknown as AuditRow[])];
      const ids = [...new Set(next.flatMap((r) => r.actor_user_id ?? []))];
      const { data: profiles } = ids.length
        ? await supabase
            .from("user_profiles")
            .select("user_id, email, full_name")
            .in("user_id", ids)
        : { data: [] };
      if (mine !== request.current) return;
      setPeople(new Map((profiles ?? []).map((p) => [p.user_id, p.full_name || p.email])));
      setRows(next);
      setMore(data.length === PAGE);
      setBusy(false);
    },
    [tenantId, kind],
  );

  useEffect(() => {
    if (!allowed) return;
    setRows(undefined);
    void load([]);
  }, [allowed, load]);

  useEffect(() => {
    if (!allowed) return;
    void supabase
      .from("tenants")
      .select("name")
      .eq("id", tenantId)
      .maybeSingle()
      .then(({ data }) => setName(data?.name ?? null));
  }, [allowed, tenantId]);

  const entries = useMemo(() => foldAudit(rows ?? []), [rows]);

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/firmalar" className={linkClass}>
          Firmalara dön
        </Link>
        <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
          <SelectTrigger aria-label="Kayıt türü" className="w-64">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(KINDS).map(([k, v]) => (
              <SelectItem key={k} value={k}>
                {v.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {failed && (
        <Alert title="Kayıtlar yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      {rows === undefined ? (
        !failed && <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      ) : entries.length === 0 ? (
        <p className="rounded-card border border-border bg-background px-4 py-6 text-sm text-foreground-muted">
          {kind === "all" ? "Bu firmada henüz kayıt yok." : "Bu türde kayıt yok."}
        </p>
      ) : (
        <div
          role="region"
          aria-label="Denetim kayıtları tablosu"
          tabIndex={0}
          className="overflow-x-auto rounded-card border border-border bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Denetim kayıtları, yeniden eskiye</caption>
            <thead className="bg-surface text-xs text-foreground-muted">
              <tr>
                {["Zaman", "Kişi", "İşlem", "Konu", "Ayrıntı"].map((h) => (
                  <th key={h} scope="col" className="px-4 py-2.5 font-medium whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-2.5 whitespace-nowrap text-foreground-muted tabular-nums">
                    {timeFmt.format(new Date(e.created_at))}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {e.actor_user_id
                      ? (people.get(e.actor_user_id) ?? "Silinmiş kullanıcı")
                      : "Sistem"}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <Badge tone={TONE[e.action] ?? "neutral"}>
                      {AUDIT_ACTIONS[e.action] ?? e.action}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {e.action === "export"
                      ? "Firma verisi"
                      : (AUDIT_TABLES[e.table_name] ?? e.table_name)}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-foreground-muted">
                    {auditDetail(e)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && more && (
        <Button
          variant="secondary"
          className="self-center"
          disabled={busy}
          onClick={() => void load(rows)}
        >
          {busy ? "Yükleniyor…" : "Daha eski kayıtlar"}
        </Button>
      )}
    </Page>
  );
}
