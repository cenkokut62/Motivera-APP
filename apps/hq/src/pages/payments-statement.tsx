import {
  findColumns,
  hasDirection,
  readStatement,
  type StatementCell,
  type StatementColumns,
  statementEntries,
  type StatementLine,
  decodeCsv,
  textCells,
} from "@motivera/shared";
import {
  Alert,
  Avatar,
  Badge,
  type BadgeTone,
  Button,
  EmptyState,
  FileDrop,
  Row,
  Rows,
  SearchSelect,
  formatKurus,
} from "@motivera/ui";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { RefundDialog } from "./refunds";

/** private.hq_statement(). Amounts in kuruş. */
interface Data {
  accounts: { id: string; bank_name: string; last4: string }[];
  open: { code: string; tenant: string; amount: number }[];
  lines: {
    id: string;
    tenant_id: string;
    tenant: string;
    code: string;
    paid_on: string;
    amount: number;
    expected: number;
    received: number;
    approved: boolean;
    owed: number;
    notice_id: string | null;
    declared: number | null;
    status: keyof typeof STATUS;
  }[];
}

const STATUS = {
  match: ["Eşleşti", "success"],
  short: ["Eksik ödeme", "warning"],
  over: ["Fazla ödeme", "accent"],
  duplicate: ["Mükerrer", "danger"],
  recorded: ["Zaten onaylı", "neutral"],
  check: ["Kontrol edin", "warning"],
  no_notice: ["Bildirim yok", "warning"],
  rejected: ["Reddedilen bildirim", "danger"],
} satisfies Record<string, [string, BadgeTone]>;

const day = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const MAX_BYTES = 5_000_000;
const NO_PICK = { header: 0, date: -1, description: -1, amount: -1, mark: -1 };
const select =
  "h-10 rounded-control border border-border bg-surface px-3 text-sm focus-visible:ring-2 focus-visible:ring-ring";

async function cells(file: File): Promise<StatementCell[][]> {
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import("read-excel-file/browser");
    return (await readSheet(file)) as StatementCell[][];
  }
  return textCells(decodeCsv(await file.arrayBuffer()));
}

/** A statement is read here; only lines with a transfer code go to the server, without their text. */
export function Statement({
  review,
}: {
  /** Opens a transfer report; absent for who may not handle transfers. */
  review?: (filter: "open" | "approved", noticeId: string) => void;
}) {
  const { permissions, revision } = useHq();
  const [data, setData] = useState<Data>();
  const [failed, setFailed] = useState(false);
  const [account, setAccount] = useState("");
  const [fileName, setFileName] = useState<string>();
  const [error, setError] = useState<string>();
  /** Lines of the file with no code to go by; they stay in the browser. */
  const [loose, setLoose] = useState<StatementLine[]>([]);
  // Set when the columns could not be told: the user points at them.
  const [rows, setRows] = useState<StatementCell[][]>();
  const [pick, setPick] = useState(NO_PICK);
  /** Coded lines of this file, sent together so identical ones keep their numbers. */
  const [placed, setPlaced] = useState<(StatementLine & { code: string })[]>([]);
  const [noDirection, setNoDirection] = useState(false);
  const [choice, setChoice] = useState<{ line: StatementLine; code: string }>();
  const [refund, setRefund] = useState<Data["lines"][number]>();

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("hq_statement");
    setFailed(Boolean(error));
    if (!error) setData(data as Data);
  }, []);
  useEffect(() => void load(), [load, revision]);

  // With several accounts the user says which one; a wrong one would count the money twice.
  const accountId = account || (data?.accounts.length === 1 ? data.accounts[0]!.id : "");

  /** Stores the coded lines; returns the codes the server knows nothing about, or null on failure. */
  async function save(lines: (StatementLine & { code: string })[]) {
    const entries = statementEntries(lines);
    const unknown = new Set<string>();
    for (let i = 0; i < entries.length; i += 500) {
      const { data, error } = await supabase.rpc("hq_statement_save", {
        p_account_id: accountId,
        p_lines: entries.slice(i, i + 500),
      });
      if (error) {
        setError("Satırlar kaydedilemedi. Dosyayı yeniden yükleyin.");
        return null;
      }
      for (const code of (data as { unknown: string[] }).unknown) unknown.add(code);
    }
    await load();
    return unknown;
  }

  async function match(all: StatementCell[][], cols: StatementColumns) {
    const lines = readStatement(all, cols);
    if (!lines.length) return setError("Dosyada gelen ödeme satırı bulunamadı.");
    setRows(undefined);
    setNoDirection(!hasDirection(all, cols));
    const known = lines
      .filter((l) => l.codes.length === 1)
      .map((l) => ({ ...l, code: l.codes[0]! }));
    const unknown = await save(known);
    if (!unknown) return;
    setPlaced(known.filter((l) => !unknown.has(l.code)));
    setLoose(lines.filter((l) => l.codes.length !== 1 || unknown.has(l.codes[0]!)));
  }

  async function place() {
    if (!choice) return;
    const next = [...placed, { ...choice.line, code: choice.code }];
    if (!(await save(next))) return;
    setPlaced(next);
    setLoose((all) => all.filter((l) => l !== choice.line));
    setChoice(undefined);
  }

  async function remove(id: string) {
    const { error } = await supabase.rpc("hq_statement_delete", { p_id: id });
    if (error) return setError("Satır kaldırılamadı.");
    // The file's memory would send it again on the next save.
    setPlaced([]);
    setFileName(undefined);
    setLoose([]);
    await load();
  }

  async function read(next: File | undefined) {
    if (!next) return;
    setError(undefined);
    setLoose([]);
    setPlaced([]);
    setRows(undefined);
    setNoDirection(false);
    setChoice(undefined);
    setFileName(next.name);
    if (/\.xls$/i.test(next.name))
      return setError("Eski .xls dosyası okunamıyor. Excel'de .xlsx olarak kaydedip yükleyin.");
    if (!/\.(xlsx|csv|txt)$/i.test(next.name) || next.size > MAX_BYTES)
      return setError("En fazla 5 MB'lık bir Excel (.xlsx) ya da CSV dosyası seçin.");
    try {
      const all = await cells(next);
      const cols = findColumns(all);
      if (cols) return await match(all, cols);
      setPick(NO_PICK);
      setRows(all);
    } catch {
      setError("Dosya okunamadı.");
    }
  }

  if (failed) return <Alert>Ekstre kayıtları yüklenemedi. Sayfayı yenileyin.</Alert>;
  if (!data)
    return (
      <p role="status" className="text-sm text-foreground-muted">
        Yükleniyor…
      </p>
    );
  if (!data.accounts.length)
    return <Alert tone="info">Önce "Banka hesapları" sekmesinden bir hesap ekleyin.</Alert>;

  const button = (label: string, onClick: () => void) => (
    <Button size="sm" variant="secondary" onClick={onClick}>
      {label}
    </Button>
  );
  const columns = rows?.[pick.header] ?? [];

  return (
    <div className="flex flex-col gap-4">
      {data.accounts.length > 1 && (
        <label className="flex flex-wrap items-center gap-2 text-sm">
          Ekstrenin hesabı
          <select
            className={select}
            value={accountId}
            onChange={(e) => {
              setAccount(e.target.value);
              setFileName(undefined);
              setPlaced([]);
              setLoose([]);
              setRows(undefined);
            }}
          >
            <option value="" disabled>
              Hesap seçin
            </option>
            {data.accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.bank_name} · ••{a.last4}
              </option>
            ))}
          </select>
        </label>
      )}
      {accountId ? (
        <FileDrop
          files={[]}
          onAdd={(files) => void read(files[0])}
          onRemove={() => {}}
          accept=".xlsx,.xls,.csv,.txt"
          hint="Banka ekstresi (Excel ya da CSV). Dosya tarayıcıda okunur; yalnızca havale kodu olan satırların tarihi, tutarı ve kodu saklanır."
        />
      ) : (
        <p className="text-sm text-foreground-muted">Ekstre yüklemek için önce hesabı seçin.</p>
      )}
      {fileName && !error && (
        <p role="status" className="text-sm text-foreground-muted">
          {fileName} okundu.
        </p>
      )}
      {error && <Alert>{error}</Alert>}
      {noDirection && (
        <Alert tone="info">
          Dosyada gelen ve giden ayrımı görünmüyor; bütün satırlar gelen ödeme sayıldı.
        </Alert>
      )}
      {rows && (
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <p className="w-full">Sütunlar tanınamadı. Başlık satırını ve sütunları seçin.</p>
          <label className="flex flex-col gap-1">
            Başlık satırı
            <input
              type="number"
              min={1}
              max={rows.length}
              className={select}
              value={pick.header + 1}
              onChange={(e) => setPick({ ...pick, header: Math.max(0, +e.target.value - 1) })}
            />
          </label>
          {(
            [
              ["date", "Tarih"],
              ["description", "Açıklama"],
              ["amount", "Tutar"],
              ["mark", "Borç/Alacak (varsa)"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex flex-col gap-1">
              {label}
              <select
                className={select}
                value={pick[key]}
                onChange={(e) => setPick({ ...pick, [key]: +e.target.value })}
              >
                <option value={-1}>Seçin</option>
                {Array.from(columns, (c, i) => (
                  <option key={i} value={i}>
                    {String(c ?? "") || `${i + 1}. sütun`}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <Button
            disabled={pick.date < 0 || pick.description < 0 || pick.amount < 0}
            onClick={() => {
              const { mark, ...cols } = pick;
              void match(rows, mark < 0 ? cols : pick);
            }}
          >
            Eşleştir
          </Button>
        </div>
      )}
      {loose.length > 0 && (
        <>
          <h3 className="text-sm font-semibold">
            Eşleşmeyen satırlar ({loose.length}), saklanmadı
          </h3>
          <Rows framed>
            {loose.map((l, i) => (
              <Row
                key={i}
                lead={<Avatar square name="?" id="loose" size={36} />}
                title={l.description || "Açıklama yok"}
                detail={day(l.paid_on)}
              >
                <span className="text-sm font-semibold whitespace-nowrap tabular-nums">
                  {formatKurus(l.amount)}
                </span>
                <SearchSelect
                  className="w-64"
                  label="Firma"
                  placeholder="Firma seç"
                  searchPlaceholder="Firma ara"
                  empty="Bekleyen bildirim yok"
                  value={choice?.line === l ? choice.code : ""}
                  onChange={(code) => setChoice({ line: l, code })}
                  options={data.open.map((o) => ({
                    value: o.code,
                    label: `${o.tenant} · ${o.code} · ${formatKurus(o.amount)}`,
                  }))}
                />
                {choice?.line === l && button("Eşleştir", () => void place())}
              </Row>
            ))}
          </Rows>
        </>
      )}
      {data.lines.length ? (
        <Rows framed>
          {data.lines.map((l) => {
            const [label, tone] = STATUS[l.status];
            const diff = l.received - l.expected;
            return (
              <Row
                key={l.id}
                lead={<Avatar square name={l.tenant} id={l.tenant_id} size={36} />}
                title={<Link to={`/firmalar/${l.tenant_id}`}>{l.tenant}</Link>}
                detail={[
                  l.code,
                  day(l.paid_on),
                  (l.status === "short" || l.status === "over") &&
                    `${formatKurus(Math.abs(diff))} ${diff < 0 ? "eksik" : "fazla"}`,
                  l.declared !== null &&
                    l.declared !== l.amount &&
                    `bildirilen ${formatKurus(l.declared)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              >
                <span className="text-sm font-semibold whitespace-nowrap tabular-nums">
                  {formatKurus(l.amount)}
                </span>
                <Badge dot tone={tone}>
                  {label}
                </Badge>
                {review &&
                  l.notice_id &&
                  !l.approved &&
                  (l.status === "match" || l.status === "short" || l.status === "over") &&
                  // Approval records the reported amount: offered only when the bank agrees.
                  button(l.declared === l.received ? "Onayla" : "İncele", () =>
                    review("open", l.notice_id!),
                  )}
                {review &&
                  l.notice_id &&
                  l.status === "check" &&
                  button("İncele", () => review("approved", l.notice_id!))}
                {permissions.has("hq.refunds.open") &&
                  l.notice_id &&
                  l.owed > 0 &&
                  (l.status === "duplicate" ||
                    l.status === "rejected" ||
                    (l.status === "over" && l.approved)) &&
                  button("İade kaydı aç", () => setRefund(l))}
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`${l.tenant} satırını kaldır`}
                  onClick={() => void remove(l.id)}
                >
                  Kaldır
                </Button>
              </Row>
            );
          })}
        </Rows>
      ) : (
        <EmptyState illustration="clear" title="Henüz eşleşen satır yok" />
      )}
      <Alert tone="info" title="Otomatik banka bağlantısı">
        Ekstreyi elle yüklemeden almak için bankayla hizmet sözleşmesi gerekir.
      </Alert>
      {refund && (
        <RefundDialog
          notice={{
            id: refund.notice_id!,
            tenantId: refund.tenant_id,
            tenant: refund.tenant,
            amount: refund.received,
            expected: refund.expected,
            rejected: refund.status === "rejected",
            owed: {
              amount: refund.owed,
              reason:
                refund.status === "rejected"
                  ? "rejected"
                  : refund.status === "over"
                    ? "excess"
                    : "duplicate",
            },
          }}
          onClose={() => {
            setRefund(undefined);
            void load();
          }}
        />
      )}
    </div>
  );
}
