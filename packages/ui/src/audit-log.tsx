import { TableFrame } from "./components/overview";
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
import { downloadCsv } from "./csv";
import { dateLocale, msg, t } from "./i18n";

const PAGE = 200;
const CSV_PAGE = 1000;
const CSV_LIMIT = 10_000;
const KINDS: Record<string, { label: string; actions?: string[] }> = {
  all: { label: msg("Tüm kayıtlar") },
  export: { label: msg("Veri kopyaları"), actions: ["export"] },
  reveal: { label: msg("Hassas bilgi görüntüleme"), actions: ["reveal"] },
  change: { label: msg("Değişiklikler"), actions: ["insert", "update", "delete"] },
  view: { label: msg("Destek ekibinin açtığı sayfalar"), actions: ["view"] },
};
const TONE: Record<string, BadgeTone> = { export: "warning", reveal: "accent", delete: "danger" };
const HEADER = [t("Zaman"), t("Kişi"), t("İşlem", undefined, "audit"), t("Konu"), t("Ayrıntı")];
const timeFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium", timeStyle: "short" });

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
}: {
  load: (filter: AuditFilter, before: number | null, limit: number) => Promise<AuditRow[] | null>;
  loadPeople: () => Promise<AuditPerson[] | null>;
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
    () => new Map(people?.map((p) => [p.user_id, p.name ?? (p.hq ? t("Motivera ekibi") : null)])),
    [people],
  );
  const cells = (e: AuditEntry) => [
    timeFmt.format(new Date(e.created_at)),
    // Without the list nobody is called deleted.
    e.actor_user_id
      ? (names.get(e.actor_user_id) ?? (people ? t("Silinmiş kullanıcı") : "—"))
      : t("Sistem"),
    t(AUDIT_ACTIONS[e.action] ?? e.action),
    // A data copy is logged on "tenants"; the topic is the whole firm.
    e.action === "export" && e.table_name === "tenants"
      ? t("Firma verisi")
      : t(
          AUDIT_TABLES[e.table_name] ?? e.table_name,
          undefined,
          e.table_name === "departments" ? "department" : undefined,
        ),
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
    if (!page) return toast.error(t("Dosya hazırlanamadı, tekrar deneyin."));
    downloadCsv("denetim-kayitlari.csv", HEADER, foldAudit(all).map(cells));
    if (page.length === CSV_PAGE)
      toast.info(
        t("Dosyada en yeni {n} kayıt var. Eskiler için tarih aralığı seçin.", { n: CSV_LIMIT }),
      );
  }

  const entries = useMemo(() => foldAudit(rows ?? []), [rows]);
  const filtered = kind !== "all" || who !== "all" || from !== "" || to !== "";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t("Kayıt türü")} className="w-full sm:w-56">
          {(p) => (
            <Select value={kind} onValueChange={setKind}>
              <SelectTrigger {...p}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(KINDS).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {t(v.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label={t("Kişi")} className="w-full sm:w-56">
          {(p) => (
            <Select value={who} onValueChange={setWho}>
              <SelectTrigger {...p}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("Herkes")}</SelectItem>
                <SelectItem value="system">{t("Sistem")}</SelectItem>
                {people?.some((x) => x.hq && !x.name) && (
                  <SelectItem value="hq">{t("Motivera ekibi")}</SelectItem>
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
        <Field label={t("Başlangıç")} className="w-[calc(50%-0.375rem)] sm:w-40">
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
        <Field label={t("Bitiş")} className="w-[calc(50%-0.375rem)] sm:w-40">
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
            {t("Temizle")}
          </Button>
        )}
        <Button
          variant="secondary"
          className="sm:ml-auto"
          disabled={exporting || !entries.length}
          onClick={() => void csv()}
        >
          {exporting ? t("Hazırlanıyor…") : t("CSV indir")}
        </Button>
      </div>
      {failed && (
        <Alert title={t("Kayıtlar yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      )}
      {rows === undefined ? (
        !failed && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
      ) : entries.length === 0 ? (
        <p className="framed px-4 py-6 text-sm text-foreground-muted">
          {filtered ? t("Bu seçime uyan kayıt yok.") : t("Henüz kayıt yok.")}
        </p>
      ) : (
        <div className="rounded-shell border border-border bg-card p-2 shadow-shell">
          <TableFrame
            label={t("Denetim kayıtları tablosu")}
            caption={t("Denetim kayıtları, yeniden eskiye")}
          >
            <thead>
              <tr>
                {HEADER.map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const [time, person, action, subject, detail] = cells(e);
                return (
                  <tr key={e.id}>
                    <td className="text-foreground-muted tabular-nums">{time}</td>
                    <td>{person}</td>
                    <td>
                      <Badge tone={TONE[e.action] ?? "neutral"}>{action}</Badge>
                    </td>
                    <td>{subject}</td>
                    <td className="text-foreground-muted">{detail}</td>
                  </tr>
                );
              })}
            </tbody>
          </TableFrame>
        </div>
      )}
      {rows && more && (
        <Button
          variant="secondary"
          className="self-center"
          disabled={busy}
          onClick={() => void fetchPage(rows)}
        >
          {busy ? t("Yükleniyor…") : t("Daha eski kayıtlar")}
        </Button>
      )}
    </div>
  );
}
