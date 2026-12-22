import {
  AUDIT_ACTIONS,
  AUDIT_TABLES,
  type AuditEntry,
  type AuditFilter,
  type AuditPerson,
  type AuditRow,
  auditDetail,
  foldAudit,
} from "@motivera/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, type BadgeTone } from "./components/badge";
import { Button } from "./components/button";
import { Alert, Field } from "./components/field";
import { Input } from "./components/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./components/select";
import { toast } from "./components/toast";

const PAGE = 200;
const CSV_PAGE = 1000;
const CSV_LIMIT = 10_000;
const KINDS: Record<string, { label: string; actions?: string[] }> = {
  all: { label: "Tüm kayıtlar" },
  export: { label: "Veri kopyaları", actions: ["export"] },
  reveal: { label: "Hassas bilgi görüntüleme", actions: ["reveal"] },
  change: { label: "Değişiklikler", actions: ["insert", "update", "delete"] },
  view: { label: "Destek ekibinin açtığı sayfalar", actions: ["view"] },
};
const TONE: Record<string, BadgeTone> = { export: "warning", reveal: "accent", delete: "danger" };
const HEADER = ["Zaman", "Kişi", "İşlem", "Konu", "Ayrıntı"];
const timeFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });

/** Start of a local day (yyyy-mm-dd), moved by some days. */
function dayStart(day: string, add = 0): string | undefined {
  if (!day) return undefined;
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + add);
  return d.toISOString();
}

/**
 * The audit log of a firm or of HQ, newest first, with filters: field names and counts, never values. Both callbacks must be stable
 * (useCallback) and return null on failure; load returns rows with an id below `before`.
 */
export function AuditLog({
  load,
  loadPeople,
  onCsv,
}: {
  load: (filter: AuditFilter, before: number | null, limit: number) => Promise<AuditRow[] | null>;
  loadPeople: () => Promise<AuditPerson[] | null>;
  /** Shows "CSV indir" and gets every row that matches the filters. */
  onCsv?: (header: string[], rows: string[][]) => void;
}) {
  const [kind, setKind] = useState("all");
  const [who, setWho] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [people, setPeople] = useState<AuditPerson[] | null>(null);
  const [rows, setRows] = useState<AuditRow[]>();
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [failed, setFailed] = useState(false);
  // Only the newest request may write: a filter can change while one is on its way.
  const request = useRef(0);

  useEffect(() => {
    void loadPeople().then(setPeople);
  }, [loadPeople]);

  const filter = useMemo<AuditFilter>(
    () => ({
      actions: KINDS[kind]?.actions,
      actors:
        who === "all"
          ? undefined
          : who === "system"
            ? null
            : who === "hq"
              ? (people ?? []).filter((p) => p.hq && !p.name).map((p) => p.user_id)
              : [who],
      from: dayStart(from),
      until: dayStart(to, 1),
    }),
    // people only matters for "hq", which exists only once they are loaded.
    [kind, who, from, to],
  );

  async function fetchPage(before: AuditRow[]) {
    const mine = ++request.current;
    setBusy(true);
    setFailed(false);
    const next = await load(filter, before.at(-1)?.id ?? null, PAGE);
    if (mine !== request.current) return;
    setBusy(false);
    if (!next) return setFailed(true);
    setRows([...before, ...next]);
    setMore(next.length === PAGE);
  }

  useEffect(() => {
    setRows(undefined);
    void fetchPage([]);
  }, [load, filter]);

  const names = useMemo(
    () => new Map(people?.map((p) => [p.user_id, p.name ?? (p.hq ? "Motivera ekibi" : null)])),
    [people],
  );
  const cells = (e: AuditEntry) => [
    timeFmt.format(new Date(e.created_at)),
    // Without the list nobody is called deleted.
    e.actor_user_id
      ? (names.get(e.actor_user_id) ?? (people ? "Silinmiş kullanıcı" : "—"))
      : "Sistem",
    AUDIT_ACTIONS[e.action] ?? e.action,
    e.action === "export" ? "Firma verisi" : (AUDIT_TABLES[e.table_name] ?? e.table_name),
    auditDetail(e),
  ];

  async function csv() {
    setExporting(true);
    const all: AuditRow[] = [];
    let page: AuditRow[] | null;
    do {
      page = await load(filter, all.at(-1)?.id ?? null, CSV_PAGE);
      if (page) all.push(...page);
    } while (page?.length === CSV_PAGE && all.length < CSV_LIMIT);
    setExporting(false);
    if (!page) return toast.error("Dosya hazırlanamadı, tekrar deneyin.");
    onCsv?.(HEADER, foldAudit(all).map(cells));
    if (page.length === CSV_PAGE)
      toast.info(
        `Dosyada en yeni ${CSV_LIMIT.toLocaleString("tr-TR")} kayıt var. Eskiler için tarih aralığı seçin.`,
      );
  }

  const entries = useMemo(() => foldAudit(rows ?? []), [rows]);
  const filtered = kind !== "all" || who !== "all" || from !== "" || to !== "";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Kayıt türü" className="w-full sm:w-56">
          {(p) => (
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger {...p}>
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
          )}
        </Field>
        <Field label="Kişi" className="w-full sm:w-56">
          {(p) => (
            <Select value={who} onValueChange={setWho}>
              <SelectTrigger {...p}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Herkes</SelectItem>
                <SelectItem value="system">Sistem</SelectItem>
                {people?.some((x) => x.hq && !x.name) && (
                  <SelectItem value="hq">Motivera ekibi</SelectItem>
                )}
                {people?.map(
                  (x) =>
                    x.name && (
                      <SelectItem key={x.user_id} value={x.user_id}>
                        {x.name}
                      </SelectItem>
                    ),
                )}
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label="Başlangıç" className="w-[calc(50%-0.375rem)] sm:w-40">
          {(p) => (
            <Input
              {...p}
              type="date"
              value={from}
              max={to || undefined}
              onChange={(e) => setFrom(e.target.value)}
            />
          )}
        </Field>
        <Field label="Bitiş" className="w-[calc(50%-0.375rem)] sm:w-40">
          {(p) => (
            <Input
              {...p}
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => setTo(e.target.value)}
            />
          )}
        </Field>
        {filtered && (
          <Button
            variant="ghost"
            onClick={() => {
              setKind("all");
              setWho("all");
              setFrom("");
              setTo("");
            }}
          >
            Temizle
          </Button>
        )}
        {onCsv && (
          <Button
            variant="secondary"
            className="sm:ml-auto"
            disabled={exporting || !entries.length}
            onClick={() => void csv()}
          >
            {exporting ? "Hazırlanıyor…" : "CSV indir"}
          </Button>
        )}
      </div>
      {failed && (
        <Alert title="Kayıtlar yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      {rows === undefined ? (
        !failed && <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      ) : entries.length === 0 ? (
        <p className="rounded-card border border-border bg-background px-4 py-6 text-sm text-foreground-muted">
          {filtered ? "Bu seçime uyan kayıt yok." : "Henüz kayıt yok."}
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
                {HEADER.map((h) => (
                  <th key={h} scope="col" className="px-4 py-2.5 font-medium whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {entries.map((e) => {
                const [time, person, action, subject, detail] = cells(e);
                return (
                  <tr key={e.id} className="whitespace-nowrap">
                    <td className="px-4 py-2.5 text-foreground-muted tabular-nums">{time}</td>
                    <td className="px-4 py-2.5">{person}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={TONE[e.action] ?? "neutral"}>{action}</Badge>
                    </td>
                    <td className="px-4 py-2.5">{subject}</td>
                    <td className="px-4 py-2.5 text-foreground-muted">{detail}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows && more && (
        <Button
          variant="secondary"
          className="self-center"
          disabled={busy}
          onClick={() => void fetchPage(rows)}
        >
          {busy ? "Yükleniyor…" : "Daha eski kayıtlar"}
        </Button>
      )}
    </div>
  );
}
