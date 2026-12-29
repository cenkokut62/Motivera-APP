/**
 * What the other modules hold on one person, read-only: requests, trainings, performance and policy
 * acknowledgements. Each part shows only to those the database lets read it.
 */
import { dateLocale, t } from "@motivera/ui/i18n";
import { Alert, Badge, Block, Row, Rows } from "@motivera/ui";
import {
  Activity,
  BookText,
  CheckCheck,
  FileText,
  GraduationCap,
  UsersRound,
} from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router";
import { MODULE_ICONS } from "../lib/module-icons";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { STAGE, type Stage } from "./performance-data";
import { requestState } from "./request-state";

/** Which parts this viewer gets; the database checks each again. */
export function recordParts(panel: PanelState) {
  return {
    delegation: panel.permissions.has("employees.view"),
    requests: panel.permissions.has("flows.view"),
    trainings: panel.permissions.has("employees.training.view"),
    performance: panel.permissions.has("performance.manage") && panel.features.has("performance"),
    policies: panel.permissions.has("policies.manage"),
    documents: panel.permissions.has("documents.manage"),
  };
}

export interface Records {
  /** Null: delegation is off. */
  delegation?: { deputy_name: string; since: string } | null;
  requests?: {
    id: string;
    name: string;
    status: string;
    outcome: string | null;
    started_at: string;
  }[];
  /** Requests waiting for this person's decision. */
  approvals?: { id: string; name: string; subject: string; created_at: string }[];
  trainings?: {
    id: string;
    training_id: string;
    name: string;
    completed_on: string;
    expires_on: string | null;
    /** Only the latest record of a training counts; an older one is history. */
    latest: boolean;
  }[];
  performance?: { id: string; name: string; stage: Stage; score: number | null }[];
  /** Every published policy that asks for an acknowledgement, answered or not. */
  policies?: { id: string; name: string; version: number; acked_at: string | null }[];
  /** Waiting ones first; `acked_at` null means the current version is not acknowledged. */
  documents?: { id: string; name: string; acked_at: string | null }[];
  failed?: boolean;
}

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });
const date = (iso: string) => dateFmt.format(new Date(iso.length > 10 ? iso : `${iso}T00:00:00`));
/** Requests and review periods shown; the rest stays in the module. */
const REQUESTS = 10;
const PERIODS = 3;

type Named = { flow_versions: { flows: { name: string } | null } | null };
const flowName = (r: Named | null) => r?.flow_versions?.flows?.name ?? "—";

async function load(panel: PanelState, id: string): Promise<Records> {
  const parts = recordParts(panel);
  const out: Records = {};
  /** A part that could not be read is left out, never shown as empty. */
  async function get<T>(q: PromiseLike<{ data: unknown; error: unknown }>) {
    const { data, error } = await q;
    if (error) out.failed = true;
    return error ? undefined : ((data ?? []) as T[]);
  }
  await Promise.all([
    parts.delegation &&
      get<{ deputy_name: string; since: string }>(
        supabase.rpc("card_delegation", { p_employee_id: id }),
      ).then((rows) => {
        if (rows) out.delegation = rows[0] ?? null;
      }),
    parts.requests &&
      get<Named & { id: string; status: string; outcome: string | null; started_at: string }>(
        supabase
          .from("flow_runs")
          .select("id, status, outcome, started_at, flow_versions(flows(name))")
          .eq("subject_employee_id", id)
          // What a person asked for: not a sub-flow, not an automatic run.
          .eq("trigger", "form")
          .is("parent_run_id", null)
          .order("started_at", { ascending: false })
          .limit(REQUESTS),
      ).then((rows) => {
        out.requests = rows?.map((r) => ({ ...r, name: flowName(r) }));
      }),
    parts.requests &&
      get<{
        id: string;
        created_at: string;
        flow_runs: Named & { employees: { first_name: string; last_name: string } | null };
      }>(
        supabase
          .from("flow_approvals")
          .select(
            "id, created_at, flow_runs!inner(status, flow_versions(flows(name)), employees(first_name, last_name))",
          )
          .eq("approver_employee_id", id)
          .eq("status", "pending")
          .eq("flow_runs.status", "waiting")
          .order("created_at"),
      ).then((rows) => {
        out.approvals = rows?.map((r) => ({
          id: r.id,
          created_at: r.created_at,
          name: flowName(r.flow_runs),
          subject: r.flow_runs.employees
            ? `${r.flow_runs.employees.first_name} ${r.flow_runs.employees.last_name}`
            : "",
        }));
      }),
    parts.trainings &&
      get<{
        id: string;
        training_id: string;
        completed_on: string;
        expires_on: string | null;
        trainings: { name: string } | null;
      }>(
        supabase
          .from("training_records")
          .select("id, training_id, completed_on, expires_on, trainings(name)")
          .eq("employee_id", id)
          .order("completed_on", { ascending: false }),
      ).then((rows) => {
        out.trainings = rows?.map((r, i) => ({
          ...r,
          name: r.trainings?.name ?? "—",
          latest: rows.findIndex((x) => x.training_id === r.training_id) === i,
        }));
      }),
    parts.policies &&
      (async () => {
        const [policies, acks] = await Promise.all([
          get<{ id: string; name: string; policy_versions: { version: number }[] }>(
            supabase
              .from("policies")
              .select("id, name, policy_versions!inner(version)")
              .eq("tenant_id", panel.tenantId)
              .eq("require_ack", true)
              .eq("employee_visible", true)
              .eq("policy_versions.status", "published")
              .order("name"),
          ),
          get<{ policy_id: string; version: number; acked_at: string }>(
            supabase
              .from("policy_acks")
              .select("policy_id, version, acked_at")
              .eq("employee_id", id),
          ),
        ]);
        if (!policies || !acks) return;
        out.policies = policies.map((p) => {
          const version = p.policy_versions[0]!.version;
          const ack = acks.find((a) => a.policy_id === p.id && a.version === version);
          return { id: p.id, name: p.name, version, acked_at: ack?.acked_at ?? null };
        });
      })(),
    parts.documents &&
      (async () => {
        const [waiting, acks] = await Promise.all([
          get<{ document_id: string; title: string }>(
            supabase.rpc("card_pending_documents", { p_employee_id: id }),
          ),
          get<{
            document_id: string;
            acked_at: string;
            document_versions: { company_documents: { title: string } | null } | null;
          }>(
            supabase
              .from("document_acks")
              .select("document_id, acked_at, document_versions(company_documents(title))")
              .eq("employee_id", id)
              .order("acked_at", { ascending: false }),
          ),
        ]);
        if (!waiting || !acks) return;
        out.documents = [
          ...waiting.map((d) => ({ id: d.document_id, name: d.title, acked_at: null })),
          // Newest first: one line per document, and none for one that is waiting again.
          ...acks
            .filter(
              (r, i) =>
                acks.findIndex((x) => x.document_id === r.document_id) === i &&
                !waiting.some((w) => w.document_id === r.document_id),
            )
            .map((r) => ({
              id: r.document_id,
              name: r.document_versions?.company_documents?.title ?? "—",
              acked_at: r.acked_at,
            })),
        ];
      })(),
    parts.performance &&
      (async () => {
        const periods = await get<{ id: string; name: string; stage: Stage }>(
          supabase.rpc("perf_periods", { p_tenant_id: panel.tenantId }),
        );
        if (!periods) return;
        const seen = await Promise.all(
          periods.slice(0, PERIODS).map(async (p) => {
            const people = await get<{
              employee_id: string;
              raw_score: number | null;
              calibrated_score: number | null;
            }>(supabase.rpc("perf_overview", { p_period_id: p.id }));
            if (!people) return null;
            const me = people.find((x) => x.employee_id === id);
            return me && { ...p, score: me.calibrated_score ?? me.raw_score };
          }),
        );
        // One period unread and "no review" could be a lie: leave the whole part out.
        if (!seen.includes(null)) out.performance = seen.filter((x) => !!x);
      })(),
  ]);
  return out;
}

export function RecordsSection({
  panel,
  employeeId,
  initial,
}: {
  panel: PanelState;
  employeeId: string;
  /** Dev preview: sample data instead of a load. */
  initial?: Records;
}) {
  const [data, setData] = useState(initial);
  useEffect(() => {
    if (initial) return;
    let live = true;
    load(panel, employeeId).then(
      (d) => live && setData(d),
      () => live && setData({ failed: true }),
    );
    return () => {
      live = false;
    };
  }, [panel, employeeId, initial]);

  if (!data) return <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>;
  const module = (path: string, label: string) => (
    <Link
      to={`/${panel.slug}/${path}`}
      className="rounded-sm text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {label}
    </Link>
  );
  const none = (text: string): ReactNode => <p className="text-sm text-foreground-muted">{text}</p>;
  return (
    <div className="grid items-start gap-x-8 gap-y-6 xl:grid-cols-2">
      {data.failed && (
        <Alert tone="info" className="xl:col-span-2">
          {t("Bilgilerin bir kısmı alınamadı. Sayfayı yenileyin.")}
        </Alert>
      )}
      {data.delegation !== undefined && (
        <Block title={t("Vekâlet")} icon={UsersRound}>
          {data.delegation ? (
            <p className="text-sm">
              {t("Açık: yeni onaylar ve görevler {name} adlı kişiye gidiyor.", {
                name: data.delegation.deputy_name,
              })}{" "}
              <span className="text-foreground-muted">
                {t("{date} tarihinden beri", { date: date(data.delegation.since) })}
              </span>
            </p>
          ) : (
            none(t("Vekâlet kapalı."))
          )}
        </Block>
      )}
      {data.requests && (
        <Block title={t("Talepleri")} icon={MODULE_ICONS.talepler}>
          {data.requests.length === 0 ? (
            none(t("Bu kişi için açılmış talep yok."))
          ) : (
            <Rows>
              {data.requests.map((r) => {
                const state = requestState(r);
                return (
                  <Row key={r.id} title={r.name} detail={date(r.started_at)}>
                    <Badge tone={state.tone}>{state.label}</Badge>
                  </Row>
                );
              })}
            </Rows>
          )}
        </Block>
      )}
      {data.approvals && (
        <Block title={t("Onayını bekleyenler")} icon={CheckCheck}>
          {data.approvals.length === 0 ? (
            none(t("Kararını bekleyen talep yok."))
          ) : (
            <Rows>
              {data.approvals.map((r) => (
                <Row key={r.id} title={r.name} detail={r.subject}>
                  <span className="text-[0.8125rem] text-foreground-muted">
                    {date(r.created_at)}
                  </span>
                </Row>
              ))}
            </Rows>
          )}
        </Block>
      )}
      {data.trainings && (
        <Block
          title={t("Eğitimleri")}
          icon={GraduationCap}
          action={module("egitimler", t("Eğitimlere git"))}
        >
          {data.trainings.length === 0 ? (
            none(t("Görebildiğiniz eğitim kaydı yok."))
          ) : (
            <Rows>
              {data.trainings.map((r) => (
                <Row key={r.id} title={r.name} detail={date(r.completed_on)}>
                  {r.expires_on && r.latest && (
                    <Badge tone={r.expires_on < localToday() ? "danger" : "neutral"}>
                      {r.expires_on < localToday()
                        ? t("Süresi doldu: {date}", { date: date(r.expires_on) })
                        : t("{date} tarihine kadar", { date: date(r.expires_on) })}
                    </Badge>
                  )}
                </Row>
              ))}
            </Rows>
          )}
        </Block>
      )}
      {data.performance && (
        <Block
          title={t("Performans")}
          icon={Activity}
          action={module("performans", t("Performansa git"))}
        >
          {data.performance.length === 0 ? (
            none(t("Son dönemlerde değerlendirmesi yok."))
          ) : (
            <Rows>
              {data.performance.map((p) => (
                <Row key={p.id} title={p.name} detail={STAGE[p.stage]}>
                  {p.score !== null && <Badge>{p.score.toLocaleString(dateLocale())}</Badge>}
                </Row>
              ))}
            </Rows>
          )}
        </Block>
      )}
      {data.policies && (
        <Block title={t("Politika onayları")} icon={BookText}>
          {data.policies.length === 0 ? (
            none(t("Onay isteyen yayımlanmış politika yok."))
          ) : (
            <Rows>
              {data.policies.map((p) => (
                <Row
                  key={p.id}
                  title={p.name}
                  detail={t("Sürüm {version}", { version: p.version })}
                >
                  <Badge tone={p.acked_at ? "success" : "warning"}>
                    {p.acked_at
                      ? t("Onayladı: {date}", { date: date(p.acked_at) })
                      : t("Onay bekliyor")}
                  </Badge>
                </Row>
              ))}
            </Rows>
          )}
        </Block>
      )}
      {data.documents && (
        <Block title={t("Belge onayları")} icon={FileText}>
          {data.documents.length === 0 ? (
            none(t("Onay bekleyen ya da onaylanmış belge yok."))
          ) : (
            <Rows>
              {data.documents.map((d) => (
                <Row key={d.id} title={d.name}>
                  <Badge tone={d.acked_at ? "success" : "warning"}>
                    {d.acked_at
                      ? t("Onayladı: {date}", { date: date(d.acked_at) })
                      : t("Onay bekliyor")}
                  </Badge>
                </Row>
              ))}
            </Rows>
          )}
        </Block>
      )}
    </div>
  );
}

const localToday = () => new Date().toLocaleDateString("sv-SE");
