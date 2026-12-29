import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Alert,
  Avatar,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  cn,
  toast,
} from "@motivera/ui";
import { downloadCsv } from "@motivera/ui/csv";
import { Download, Printer, Send, Smartphone } from "lucide-react";
import { Fragment, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { framed, pdfBlob, renderedContent } from "./document-pdf";
import { ImportantSwitch, importantLabel } from "./important";
import { loadFrame } from "./pdf-firm";
import { RECORD_LOCALE } from "./pdf-frame";
import { PdfPane } from "./pdf-pane";
import { PhoneFrame } from "./phone-frame";
import { splitHeadings, versionChanges } from "./policy-diff";
import type { PolicyParameter } from "./policy-values";

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" });

export interface AckRow {
  employee_id: string;
  full_name: string;
  acked_at: string | null;
  department: string;
  job: string;
  reminded_at: string | null;
  has_account: boolean;
}

export interface VersionEntry {
  version: number;
  published_at: string;
  /** null when the reader may not see who it was. */
  publisher: { id: string; name: string } | null;
  changes: string[];
  body: string;
}

async function loadHistory(
  policyId: string,
  tenantId: string,
  roles: ReadonlyMap<string, string>,
): Promise<VersionEntry[] | null> {
  const { data, error } = await supabase
    .from("policy_versions")
    .select(
      "version, body, published_at, published_by, policy_parameters(id, code, label, sentence, type, unit, option_labels, value, policy_parameter_overrides(organization_id, value))",
    )
    .eq("policy_id", policyId)
    .neq("status", "draft")
    .order("version", { ascending: false });
  if (error) return null;
  const rows = data as unknown as {
    version: number;
    body: string;
    published_at: string;
    published_by: string | null;
    policy_parameters: (PolicyParameter & {
      policy_parameter_overrides: PolicyParameter["overrides"];
    })[];
  }[];
  // Without the right to see employees the names are simply left out.
  const people = await supabase
    .from("employees")
    .select("id, user_id, first_name, last_name")
    .eq("tenant_id", tenantId)
    .in("user_id", [...new Set(rows.flatMap((r) => r.published_by ?? []))]);
  const versions = rows.map((r) => ({
    ...r,
    params: r.policy_parameters.map((p) => ({ ...p, overrides: p.policy_parameter_overrides })),
  }));
  return versions.map((v, i) => {
    const who = people.data?.find((e) => e.user_id === v.published_by);
    return {
      version: v.version,
      published_at: v.published_at,
      body: v.body,
      publisher: who ? { id: who.id, name: `${who.first_name} ${who.last_name}` } : null,
      changes: versionChanges(versions[i + 1], v, roles),
    };
  });
}

/** "**bold**" inside a line of policy text. */
function inline(text: string) {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) =>
    i % 2 ? (
      <strong key={i} className="font-semibold">
        {part}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

/** Policy text as written: "## " headings, "- " lists and paragraphs. */
export function PolicyBody({ body, className }: { body: string; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-4 text-[0.9375rem] leading-relaxed", className)}>
      {splitHeadings(body)
        .trim()
        .split(/\n\s*\n/)
        .map((block, i) => {
          const lines = block.split("\n");
          if (block.startsWith("## "))
            return (
              <div key={i} className="flex flex-col gap-2 pt-2 first:pt-0">
                <h3 className="font-heading text-base font-semibold">
                  {block.slice(3).split("\n")[0]}
                </h3>
                {lines.slice(1).length > 0 && <p>{inline(lines.slice(1).join(" "))}</p>}
              </div>
            );
          if (lines.every((l) => l.startsWith("- ")))
            return (
              <ul
                key={i}
                className="flex list-disc flex-col gap-1.5 pl-5 marker:text-foreground-muted"
              >
                {lines.map((l, j) => (
                  <li key={j}>{inline(l.slice(2))}</li>
                ))}
              </ul>
            );
          if (lines.every((l) => /^\d+\. /.test(l)))
            return (
              <ol
                key={i}
                start={parseInt(lines[0]!, 10)}
                className="flex list-decimal flex-col gap-1.5 pl-5 marker:text-foreground-muted"
              >
                {lines.map((l, j) => (
                  <li key={j}>{inline(l.replace(/^\d+\. /, ""))}</li>
                ))}
              </ol>
            );
          return <p key={i}>{inline(lines.join(" "))}</p>;
        })}
    </div>
  );
}

export interface PrintedRule {
  code: string;
  label: string;
  value: string;
  sentence: ReactNode;
}

/** The text as shown, printed in the firm's frame. */
async function policyPdf(
  panel: { tenantId: string; tenantName: string },
  name: string,
  text: Element,
  draft: boolean,
  policyId: string | undefined,
): Promise<Blob> {
  const frame = {
    ...(await loadFrame(panel.tenantId, panel.tenantName)),
    label: policyId ? await importantLabel(panel.tenantId, "policies", [policyId]) : undefined,
  };
  const info = {
    title: name,
    // The file keeps the date it was printed on, in the language of the record.
    date: new Intl.DateTimeFormat(RECORD_LOCALE, { dateStyle: "long" }).format(new Date()),
    letterhead: true,
    signers: ["Çalışan", "Firma yetkilisi"] /* i18n-stored */,
    draft,
  };
  return pdfBlob(framed(frame, info, renderedContent(text)));
}

/** The policy as the firm's document: what it looks like printed, readable as text on a phone. */
export function PolicyDocument({
  policyId,
  name,
  body,
  rules,
  draft,
}: {
  policyId?: string | undefined;
  name: string;
  body: string;
  rules: PrintedRule[];
  draft: boolean;
}) {
  const panel = usePanel();
  const full = useRef<HTMLDivElement>(null);
  const text = (
    <>
      <PolicyBody body={body} />
      {rules.map((r) => (
        <div key={r.code}>{r.sentence}</div>
      ))}
    </>
  );
  return (
    <div className="min-w-0">
      <div ref={full} hidden>
        <div>{text}</div>
      </div>
      <PdfPane
        id={JSON.stringify([name, draft, body, rules.map((r) => [r.code, r.value])])}
        name={`${name.replace(/[\\/:*?"<>|]+/g, " ")}.pdf`}
        load={() => policyPdf(panel, name, full.current!.firstElementChild!, draft, policyId)}
        fallback={<div data-policy-text>{text}</div>}
      />
    </div>
  );
}

/** Beside the text: its headings, the rule values to write around, and how long it takes to read. */
export function TextAside({
  policyId,
  name,
  body,
  rules,
  draft,
  printed,
}: {
  policyId?: string | undefined;
  name: string;
  body: string;
  rules: PrintedRule[];
  /** Employees do not see this version yet. */
  draft: boolean;
  /** The document itself stands beside: it has its own download, and no headings to jump to on a wide screen. */
  printed?: boolean;
}) {
  const panel = usePanel();
  const [phone, setPhone] = useState(false);
  const [printing, setPrinting] = useState(false);
  const full = useRef<HTMLDivElement>(null);
  const headings = [...body.matchAll(/^## (.+)$/gm)].map((m) => m[1]!);
  const words = body.split(/\s+/).filter((w) => /\p{L}|\p{N}/u.test(w)).length;

  function jump(heading: string) {
    const all = [...document.querySelectorAll(".tiptap h2, [data-policy-text] h3")];
    all
      .find((h) => h.textContent === heading)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /** The text as shown, printed in the firm's frame. */
  async function print(text: Element) {
    setPrinting(true);
    try {
      const blob = await policyPdf(panel, name, text, draft, policyId);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${name.replace(/[\\/:*?"<>|]+/g, " ")}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch {
      toast.error(t("PDF hazırlanamadı, tekrar deneyin"));
    }
    setPrinting(false);
  }

  return (
    <aside
      className={
        printed
          ? // Above the document, which takes the whole width.
            "flex flex-col gap-6 lg:order-first lg:flex-row lg:flex-wrap lg:items-center lg:justify-between lg:gap-3"
          : "flex flex-col gap-6 lg:border-l lg:border-border lg:pl-5"
      }
    >
      {policyId && (
        <ImportantSwitch
          module="policies"
          recordId={policyId}
          disabled={!panel.permissions.has("policies.manage")}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => setPhone(true)}>
          <Smartphone />
          {t("Çalışan gözünden")}
        </Button>
        {!printed && (
          <Button
            variant="ghost"
            size="sm"
            disabled={printing}
            onClick={() => {
              const text = full.current?.firstElementChild;
              if (text) void print(text);
            }}
          >
            <Printer />
            {t("PDF indir")}
          </Button>
        )}
      </div>
      <div ref={full} hidden>
        <div>
          <PolicyBody body={body} />
          {rules.map((r) => (
            <div key={r.code}>{r.sentence}</div>
          ))}
        </div>
      </div>
      {headings.length > 0 && (
        <nav
          aria-label={t("İçindekiler")}
          className={cn("flex flex-col gap-1.5", printed && "lg:hidden")}
        >
          <h3 className="font-heading text-sm font-semibold">{t("İçindekiler")}</h3>
          {headings.map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => jump(h)}
              className="text-left text-sm text-foreground-muted hover:text-primary"
            >
              {h}
            </button>
          ))}
        </nav>
      )}
      {rules.length > 0 && (
        <div className={cn("flex flex-col gap-1", printed && "lg:hidden")}>
          <h3 className="font-heading text-sm font-semibold">{t("Güncel kural değerleri")}</h3>
          <dl className="flex max-h-72 flex-col divide-y divide-border overflow-y-auto text-[0.8125rem]">
            {rules.map((r) => (
              <div key={r.code} className="flex justify-between gap-3 py-2">
                <dt className="text-foreground-muted">{r.label}</dt>
                <dd className="text-right font-medium">{r.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <p className="text-[0.8125rem] text-foreground-muted tabular-nums">
        {t("{words} kelime · yaklaşık {minutes} dk okuma", {
          words,
          minutes: Math.max(1, Math.round(words / 180)),
        })}
      </p>
      <Dialog open={phone} onOpenChange={setPhone}>
        <DialogContent
          title={t("Çalışan gözünden")}
          description={draft ? t("Taslak: yayınlayana kadar çalışanlar görmez.") : name}
          className="sm:max-w-md"
        >
          <PhoneFrame label={name}>
            <h2 className="font-heading text-lg font-semibold">{name}</h2>
            <PolicyBody body={body} className="text-sm" />
            {rules.length > 0 && (
              <div className="flex flex-col divide-y divide-border border-t border-border text-sm">
                {rules.map((r) => (
                  <div key={r.code} className="py-2">
                    {r.sentence}
                  </div>
                ))}
              </div>
            )}
          </PhoneFrame>
        </DialogContent>
      </Dialog>
    </aside>
  );
}

/** The server sends one reminder a day; the same window hides the button. */
const remindedToday = (r: AckRow) =>
  !!r.reminded_at && Date.now() - new Date(r.reminded_at).getTime() < 23 * 3_600_000;

export function AckReport({
  policyId,
  name,
  version,
  sample,
  auto,
  busy,
  onAuto,
}: {
  policyId: string;
  name: string;
  version: number;
  sample?: AckRow[];
  auto: boolean;
  busy: boolean;
  onAuto: (on: boolean) => void;
}) {
  const [rows, setRows] = useState<AckRow[] | null | undefined>(sample);
  const [tab, setTab] = useState<"waiting" | "done" | "all">("waiting");
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState<string>();
  const [sending, setSending] = useState(false);
  const load = useCallback(
    () =>
      supabase
        .rpc("policy_ack_report", { p_policy_id: policyId })
        .then(({ data, error }) => setRows(error ? null : data)),
    [policyId],
  );
  useEffect(() => {
    if (!sample) void load();
  }, [load, sample]);
  if (rows === undefined)
    return <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>;
  if (rows === null)
    return <Alert title={t("Liste yüklenemedi")}>{t("Daha sonra tekrar deneyin.")}</Alert>;

  const waiting = rows.filter((r) => !r.acked_at);
  const done = rows.length - waiting.length;
  const rate = rows.length ? Math.round((done / rows.length) * 100) : 0;
  const departments = [...new Set(rows.map((r) => r.department))].map((d) => {
    const all = rows.filter((r) => r.department === d);
    return { name: d, total: all.length, done: all.filter((r) => r.acked_at).length };
  });
  const lower = query.toLocaleLowerCase("tr");
  const shown = rows.filter(
    (r) =>
      (tab === "all" || (tab === "done") === !!r.acked_at) &&
      (!department || r.department === department) &&
      r.full_name.toLocaleLowerCase("tr").includes(lower),
  );
  const remindable = shown.filter((r) => !r.acked_at && r.has_account && !remindedToday(r));

  async function remind(people: AckRow[]) {
    const ids = people.map((p) => p.employee_id);
    let count = ids.length;
    if (sample) {
      const now = new Date().toISOString();
      setRows(rows!.map((r) => (ids.includes(r.employee_id) ? { ...r, reminded_at: now } : r)));
    } else {
      setSending(true);
      const { data, error } = await supabase.rpc("remind_policy", {
        p_policy_id: policyId,
        p_employee_ids: ids,
      });
      setSending(false);
      if (error) return toast.error(t("Hatırlatma gönderilemedi. Tekrar deneyin."));
      count = data as number;
      void load();
    }
    if (count) toast.success(t("{count} kişiye hatırlatma gönderildi", { count }));
    else toast.info(t("Bu kişilere bugün zaten hatırlatıldı."));
  }
  const bar = (percent: number, label: string) => (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1.5 overflow-hidden rounded-full bg-surface-muted"
    >
      <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
    </div>
  );

  return (
    <div className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <p className="font-heading text-4xl font-semibold tabular-nums">%{rate}</p>
          <p className="text-sm text-foreground-muted">
            {t("Sürüm {version}: {count} çalışandan {done} kişi onayladı.", {
              version,
              count: rows.length,
              done,
            })}
          </p>
          {bar(rate, t("Onay oranı"))}
        </div>
        {departments.length > 1 && (
          <div className="flex flex-col gap-1">
            <h3 className="font-heading text-sm font-semibold">{t("Departmanlar")}</h3>
            {departments.map((d) => (
              <button
                key={d.name}
                type="button"
                aria-pressed={department === d.name}
                onClick={() => setDepartment(department === d.name ? undefined : d.name)}
                className="flex flex-col gap-1.5 py-2 text-left text-sm hover:text-primary aria-pressed:text-primary"
              >
                <span className="flex justify-between gap-3">
                  <span className="font-medium">{d.name}</span>
                  <span className="text-foreground-muted tabular-nums">
                    {d.done}/{d.total}
                  </span>
                </span>
                {bar(Math.round((d.done / d.total) * 100), d.name)}
              </button>
            ))}
          </div>
        )}
        <label className="flex items-start justify-between gap-3 border-t border-border pt-4 text-sm">
          <span>
            <span className="font-medium">{t("Otomatik hatırlat")}</span>
            <span className="block text-[0.8125rem] text-foreground-muted">
              {t("Onaylamayana 3 günde bir, en fazla 3 kez bildirim gider.")}
            </span>
          </span>
          <Switch checked={auto} disabled={busy} onCheckedChange={onAuto} />
        </label>
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
            <TabsList aria-label={t("Gösterilen kişiler")} className="w-auto">
              <TabsTrigger value="waiting">
                {t("Bekleyenler ({n})", { n: waiting.length })}
              </TabsTrigger>
              <TabsTrigger value="done">{t("Onaylayanlar ({n})", { n: done })}</TabsTrigger>
              <TabsTrigger value="all">{t("Tümü")}</TabsTrigger>
            </TabsList>
          </Tabs>
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Kişi ara")}
            aria-label={t("Kişi ara")}
            className="w-full sm:w-44"
          />
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                downloadCsv(
                  `${name} - ${t("onay durumu")}.csv`,
                  [t("Ad Soyad"), t("Departman"), t("Onay tarihi")],
                  shown.map((r) => [
                    r.full_name,
                    r.department,
                    r.acked_at ? dateFmt.format(new Date(r.acked_at)) : t("Bekliyor"),
                  ]),
                )
              }
            >
              <Download />
              {t("CSV indir")}
            </Button>
            {remindable.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                disabled={sending}
                onClick={() => void remind(remindable)}
              >
                <Send />
                {t("Bekleyenlere hatırlat")}
              </Button>
            )}
          </div>
        </div>
        <ul className="flex flex-col divide-y divide-border border-t border-border">
          {shown.map((r) => (
            <li key={r.employee_id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <Avatar name={r.full_name} id={r.employee_id} size={36} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{r.full_name}</span>
                <span className="truncate text-[0.8125rem] text-foreground-muted">
                  {r.job} · {r.department}
                </span>
              </span>
              <span
                className={cn(
                  "text-[0.8125rem]",
                  r.acked_at ? "text-foreground-muted" : "text-warning",
                )}
              >
                {r.acked_at ? dateFmt.format(new Date(r.acked_at)) : t("Bekliyor")}
              </span>
              <span className="flex w-28 justify-end text-[0.8125rem] text-foreground-muted">
                {r.acked_at ? null : !r.has_account ? (
                  t("Hesabı yok")
                ) : remindedToday(r) ? (
                  t("Hatırlatıldı")
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={sending}
                    onClick={() => void remind([r])}
                  >
                    {t("Hatırlat")}
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
        {shown.length === 0 && (
          <p className="text-sm text-foreground-muted">{t("Bu süzgeçte kimse yok.")}</p>
        )}
      </div>
    </div>
  );
}

/** Published versions, newest first. */
export function VersionHistory({
  policyId,
  name,
  tenantId,
  roles,
  sample,
}: {
  policyId: string;
  name: string;
  tenantId: string;
  roles: ReadonlyMap<string, string>;
  sample?: VersionEntry[];
}) {
  const [entries, setEntries] = useState<VersionEntry[] | null | undefined>(sample);
  const [open, setOpen] = useState<VersionEntry>();
  useEffect(() => {
    if (!sample) void loadHistory(policyId, tenantId, roles).then(setEntries);
  }, [policyId, tenantId]);
  if (entries === undefined)
    return <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>;
  if (entries === null)
    return <Alert title={t("Liste yüklenemedi")}>{t("Daha sonra tekrar deneyin.")}</Alert>;
  if (entries.length === 0)
    return <p className="text-sm text-foreground-muted">{t("Henüz yayınlanmış sürüm yok.")}</p>;
  return (
    <>
      <ol className="flex flex-col divide-y divide-border">
        {entries.map((e) => (
          <li key={e.version} className="flex flex-wrap items-start gap-3 py-4 first:pt-0">
            {e.publisher && <Avatar name={e.publisher.name} id={e.publisher.id} size={36} />}
            <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1 text-sm">
              <span className="font-medium">
                {t("Sürüm {version}", { version: e.version })}
                <span className="font-normal text-foreground-muted">
                  {" · "}
                  {[e.publisher?.name, dateFmt.format(new Date(e.published_at))]
                    .filter(Boolean)
                    .join(", ")}
                </span>
              </span>
              <ul className="list-disc pl-5 text-[0.8125rem] text-foreground-muted">
                {e.changes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setOpen(e)}>
              {t("Metni gör")}
            </Button>
          </li>
        ))}
      </ol>
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(undefined)}>
        <DialogContent
          title={t("Sürüm {version}", { version: open?.version ?? 0 })}
          description={name}
          className="sm:max-w-2xl"
        >
          <div data-policy-text className="max-h-[60vh] overflow-y-auto">
            <PolicyBody body={open?.body ?? ""} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** When the policy is due for another look; saved on leaving the field, a half-typed year is not a date yet. */
export function ReviewDate({
  value,
  onSave,
}: {
  value: string | null;
  /** Absent for a reader who may not change the date. */
  onSave?: (date: string | null) => void;
}) {
  return (
    <div className="flex flex-col gap-2 lg:border-l lg:border-border lg:pl-5">
      <Field label={t("Gözden geçirme tarihi")}>
        {(p) => (
          <Input
            {...p}
            key={value}
            type="date"
            defaultValue={value ?? ""}
            disabled={!onSave}
            onBlur={(e) => {
              const next = e.target.value || null;
              if (next !== value && (!next || next > "2000")) onSave?.(next);
            }}
          />
        )}
      </Field>
      <p className="text-[0.8125rem] text-foreground-muted">
        {t("Bu tarihten 30 gün önce yönetmelik yetkililerine hatırlatma gider.")}
      </p>
    </div>
  );
}
