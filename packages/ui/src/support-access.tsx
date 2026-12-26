import {
  AUDIT_ACTIONS,
  AUDIT_TABLES,
  type AuditRow,
  type SupportSessionInfo,
  auditDetail,
  foldAudit,
} from "@motivera/shared";
import { dateLocale, t } from "./i18n";
import { ChevronDown } from "./icons";
import { type ComponentProps, type ReactNode, useState } from "react";
import { Badge } from "./components/badge";
import { Rows } from "./components/overview";
import { cn } from "./lib";

const dayFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" });
const timeFmt = new Intl.DateTimeFormat(dateLocale(), { timeStyle: "short" });

/** Visits of the Motivera team to a firm's panel, newest first; one opens to what was done. Used by the firm and HQ. */
export function SupportSessions({
  sessions,
  loadEntries,
  firm,
}: {
  sessions: SupportSessionInfo[];
  /** HQ's list of all firms: whose panel it was, shown above the visit. */
  firm?: (id: string) => ReactNode;
  /** null: could not be loaded. */
  loadEntries: (id: string) => Promise<AuditRow[] | null>;
}) {
  if (sessions.length === 0)
    return (
      <p className="text-sm text-foreground-muted">{t("Destek ekibi bu panele henüz girmedi.")}</p>
    );
  return (
    <Rows>
      {sessions.map((s) => (
        <Session key={s.id} session={s} loadEntries={loadEntries} firm={firm?.(s.id)} />
      ))}
    </Rows>
  );
}

function Session({
  session: s,
  loadEntries,
  firm,
  ...row
}: ComponentProps<"li"> & {
  session: SupportSessionInfo;
  firm?: ReactNode;
  loadEntries: (id: string) => Promise<AuditRow[] | null>;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<AuditRow[] | null>();
  const start = new Date(s.started_at);

  async function toggle() {
    setOpen(!open);
    if (open) return;
    setRows(undefined);
    setRows(await loadEntries(s.id));
  }

  return (
    <li {...row} className="relative py-1">
      {firm && <p className="px-2 pt-2 text-sm font-medium">{firm}</p>}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => void toggle()}
        className="flex w-full items-start gap-3 rounded-control px-2 py-3 text-left"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
            {s.name}
            {s.open && (
              <Badge tone="warning" dot>
                {t("Şu an içeride")}
              </Badge>
            )}
          </span>
          <span className="text-sm [overflow-wrap:anywhere]">{s.reason}</span>
          <span className="text-[0.8125rem] text-foreground-muted">
            {dayFmt.format(start)}, {timeFmt.format(start)}
            {s.open
              ? `, ${t("en geç {time}", { time: timeFmt.format(new Date(s.ends_at)) })}`
              : `–${timeFmt.format(new Date(s.ends_at))}`}
            {" · "}
            {t("{actions} işlem, {views} sayfa", { actions: s.actions, views: s.views })}
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            "mt-1 size-4 shrink-0 text-foreground-muted transition-transform duration-(--duration-micro)",
            open && "rotate-180",
          )}
        />
      </button>
      {open && (
        <div className="px-2 pb-3">
          {rows === undefined ? (
            <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
          ) : rows === null ? (
            <p role="alert" className="text-sm text-danger">
              {t("Kayıtlar yüklenemedi, tekrar açın.")}
            </p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-foreground-muted">{t("Bu oturumda kayıt yok.")}</p>
          ) : (
            <ol className="flex flex-col gap-2 border-l border-border pl-4">
              {foldAudit(rows).map((e) => (
                <li key={e.id} className="flex gap-3 text-sm">
                  <time
                    dateTime={e.created_at}
                    className="shrink-0 text-foreground-muted tabular-nums"
                  >
                    {timeFmt.format(new Date(e.created_at))}
                  </time>
                  <span className="min-w-0">
                    {t(AUDIT_ACTIONS[e.action] ?? e.action)}:{" "}
                    {e.action === "view"
                      ? auditDetail(e)
                      : [
                          t(
                            AUDIT_TABLES[e.table_name] ?? e.table_name,
                            undefined,
                            e.table_name === "departments" ? "department" : undefined,
                          ),
                          auditDetail(e),
                        ]
                          .filter(Boolean)
                          .join(", ")}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </li>
  );
}
