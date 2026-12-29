import { dateLocale, t } from "@motivera/ui/i18n";
import { Avatar, cn, toast } from "@motivera/ui";
import { ArrowLeft, Check, TriangleAlert } from "@motivera/ui/icons";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useWaitingChanged } from "../lib/waiting";
import { supabase } from "../lib/supabase";
import { framed, pdfBlob } from "./document-pdf";
import { ExpenseLinesView, isExpenseValue } from "./expense-lines";
import { loadFrame } from "./pdf-firm";
import { RECORD_LOCALE } from "./pdf-frame";
import type { TimelineEvent } from "./request-timeline";
import { type PathApproval, type Step, isFilePath, textOf } from "./request-path";

export * from "./request-path";

export interface RequestDetail {
  input: Record<string, unknown> | null;
  fields: { key: string; label: string; type: string }[];
  flow_id: string;
  rules: { label: string; ok: boolean }[];
  /** Approver selectors of the steps still ahead. */
  upcoming: { kind: string }[][];
  approvals: PathApproval[];
  people: Record<string, string>;
  can_message: boolean;
  can_write: boolean;
  can_remind: boolean;
  /** Approvers only, for claims in a department with a budget. */
  budget: null | { budget: number; spent: number; this: number; month: string };
  decider: null | {
    position: string | null;
    department: string | null;
    previous: {
      started_at: string;
      status: string;
      outcome: string | null;
      input: Record<string, unknown> | null;
    }[];
    team_off: { name: string; from: string; to: string }[];
  };
}

export const dateTime = new Intl.DateTimeFormat(dateLocale(), {
  dateStyle: "long",
  timeStyle: "short",
});
export const dayOnly = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" });

async function openFile(path: string) {
  const { data, error } = await supabase.storage.from("request-files").createSignedUrl(path, 120);
  if (error || !data) return toast.error(t("Dosya açılamadı"));
  window.open(data.signedUrl, "_blank", "noopener,noreferrer");
}

/** A form value on screen: files open, expenses are a table. */
export function show(v: unknown, key?: string, detail?: RequestDetail): ReactNode {
  if (isFilePath(v))
    return (
      <button
        type="button"
        className="text-accent underline underline-offset-2"
        onClick={() => void openFile(v)}
      >
        {t("Dosyayı aç")}
      </button>
    );
  if (isExpenseValue(v)) return <ExpenseLinesView value={v} file={(f) => show(f)} />;
  return textOf(v, key, detail);
}

/** The form's own label for a stored key; keys the database adds have a label here. */
export function labelOf(detail: RequestDetail | undefined, key: string): string {
  if (key === "exception_reason") return t("İstisna gerekçesi");
  return detail?.fields.find((f) => f.key === key)?.label ?? key;
}

/** One request with its history, read again when something waiting changes. */
export function useRequest(runId: string | undefined) {
  const [state, setState] = useState<{
    id: string;
    detail?: RequestDetail;
    events: TimelineEvent[];
    failed?: boolean;
  }>();
  const [tick, setTick] = useState(0);
  useWaitingChanged(useCallback(() => setTick((n) => n + 1), []));
  useEffect(() => {
    if (!runId) return;
    let stale = false;
    Promise.all([
      supabase.rpc("request_detail", { p_run_id: runId }),
      supabase.rpc("request_timeline", { p_run_id: runId }),
    ]).then(([d, e]) => {
      if (stale) return;
      setState({
        id: runId,
        detail: (d.data as unknown as RequestDetail | null) ?? undefined,
        events: (e.data as unknown as TimelineEvent[] | null) ?? [],
        failed: !!(d.error || e.error),
      });
    });
    return () => {
      stale = true;
    };
  }, [runId, tick]);
  // Never the previous record's answer under the new one's name.
  return state && state.id === runId ? state : undefined;
}

export function saveFile(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/[\\/:*?"<>|]/g, "-");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** A record on the firm's own page design (Yönetim > Belge tasarımı). */
export async function recordPdf(
  tenantId: string,
  firm: string,
  title: string,
  rows: [string, string][],
  steps: Step[],
  signers: string[],
  label?: () => Promise<string | undefined>,
) {
  try {
    const frame = { ...(await loadFrame(tenantId, firm)), label: await label?.() };
    const table = (body: string[][], widths: (string | number)[]) => ({
      table: { widths, body },
      layout: "lightHorizontalLines",
      margin: [0, 0, 0, 14] as [number, number, number, number],
    });
    const content = [
      table(rows, [150, "*"]),
      ...(steps.length
        ? [
            { text: t("Onay yolu"), bold: true, margin: [0, 6, 0, 6] as [0, 6, 0, 6] },
            table(
              steps.map((s) => [s.title, s.detail]),
              ["*", "*"],
            ),
          ]
        : []),
    ];
    const date = new Date().toLocaleDateString(RECORD_LOCALE, { dateStyle: "long" });
    const blob = await pdfBlob(framed(frame, { title, date, letterhead: true, signers }, content));
    saveFile(blob, `${title}.pdf`);
  } catch {
    toast.error(t("PDF hazırlanamadı"));
  }
}

/** The approval path as a band of people; stacks on a narrow screen. */
export function Path({ steps, aside }: { steps: Step[]; aside?: ReactNode }) {
  return (
    <div className="rounded-xl bg-surface-muted/60 px-4 py-4">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="font-heading text-sm font-semibold">{t("Onay yolu")}</h3>
        {aside}
      </div>
      <ol className="flex flex-col gap-4 sm:flex-row sm:gap-0">
        {steps.map((s, i) => (
          <li
            key={i}
            aria-current={s.state === "now" ? "step" : undefined}
            className="relative flex min-w-0 flex-1 items-center gap-3 text-sm sm:flex-col sm:gap-2 sm:px-1 sm:text-center"
          >
            {i > 0 && (
              <span
                aria-hidden
                className={cn(
                  "absolute top-[18px] right-[calc(50%+26px)] left-[calc(-50%+26px)] h-0.5 max-sm:hidden",
                  s.state === "next" ? "bg-border" : "bg-primary",
                )}
              />
            )}
            <span
              className={cn(
                "relative rounded-full",
                s.state === "now" && "ring-2 ring-primary ring-offset-2 ring-offset-surface",
                s.state === "next" && "opacity-50",
              )}
            >
              <Avatar name={s.title} id={s.title} size={36} />
              {s.state === "done" && (
                <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Check className="size-2.5" />
                </span>
              )}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className={cn("font-medium", s.state === "next" && "text-foreground-muted")}>
                {s.title}
              </span>
              <span className="text-[0.8125rem] text-foreground-muted">{s.detail}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The form's values as a two-column list. */
export function Facts({
  detail,
  input,
}: {
  detail: RequestDetail | undefined;
  input: Record<string, unknown> | null;
}) {
  const entries = Object.entries(input ?? {});
  if (entries.length === 0)
    return <p className="text-sm text-foreground-muted">{t("Bu talebin formu boş.")}</p>;
  return (
    <dl className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
      {entries.map(([k, v]) => (
        <div key={k} className={isExpenseValue(v) ? "sm:col-span-full" : "min-w-0"}>
          <dt className="text-[0.8125rem] text-foreground-muted">{labelOf(detail, k)}</dt>
          <dd className="font-medium break-words">{show(v, k, detail)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-4">
      <h3 className="font-heading text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

export function Rules({ rules }: { rules: RequestDetail["rules"] }) {
  if (rules.length === 0) return null;
  return (
    <Section title={t("Kural kontrolü")}>
      <ul className="flex flex-col gap-2 text-sm">
        {rules.map((r, i) => (
          <li key={i} className="flex items-start gap-2">
            {r.ok ? (
              <Check className="mt-0.5 size-4 shrink-0 text-success" />
            ) : (
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
            )}
            <span className="flex-1">{r.label}</span>
            <span className="text-foreground-muted">{r.ok ? t("Uygun") : t("Sağlanmıyor")}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** List on the left, the picked record on the right; on a phone one at a time. */
export function Split({
  open,
  onBack,
  list,
  detail,
}: {
  open: boolean;
  onBack: () => void;
  list: ReactNode;
  detail: ReactNode;
}) {
  return (
    <div className="grid items-start gap-y-6 lg:grid-cols-[21rem_minmax(0,1fr)]">
      <div className={cn("flex min-w-0 flex-col gap-3 lg:pr-6", open && "max-lg:hidden")}>
        {list}
      </div>
      <div
        className={cn(
          "flex min-w-0 flex-col gap-5 lg:border-l lg:border-border lg:pl-6",
          !open && "max-lg:hidden",
        )}
      >
        <button
          type="button"
          className="flex items-center gap-2 text-sm lg:hidden"
          onClick={onBack}
        >
          <ArrowLeft className="size-4" />
          {t("Listeye dön")}
        </button>
        {detail}
      </div>
    </div>
  );
}
