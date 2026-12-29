import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Alert,
  Avatar,
  Badge,
  Block,
  EmptyState,
  Figure,
  Figures,
  IconTile,
  Row,
  Rows,
  cn,
  figureLinkClass,
  Button,
} from "@motivera/ui";
import { CalendarClock, CalendarDays, ClipboardList, LogOut, UsersRound } from "@motivera/ui/icons";
import { MessageCircle } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router";
import { MODULE_ICONS } from "../lib/module-icons";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import type { Run } from "./checklists-parts";
import { type CardDate, cardDates, upcoming } from "./employee-dates";
import { kindLabel } from "./documents";
import { type Ctx, type Key, fullName, positionOf } from "./employee-form";
import { fmtDays } from "./leave";

/** What the overview reads beside the card; null: the viewer may not see it. */
export interface OverviewData {
  leave: { balance: number; used: number; next_accrual_on: string | null } | null;
  assets: { name: string; confirmed_at: string | null; returned_at: string | null }[] | null;
  runs: Run[] | null;
  documents: { kind: string; title: string | null; valid_until: string | null }[] | null;
  certificates: { name: string; expires_on: string | null }[];
  /** People whose line manager is this person. */
  reports: string[];
  failed?: boolean;
}

export interface OverviewShows {
  leave: boolean;
  assets: boolean;
  runs: boolean;
  documents: boolean;
}

async function load(id: string, show: OverviewShows): Promise<OverviewData> {
  let failed = false;
  /** A failed list is left out (null), never shown as "none"; the others still come. */
  async function get<T>(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[] | null> {
    const { data, error } = await q;
    if (error) {
      failed = true;
      return null;
    }
    return (data as T[] | null) ?? [];
  }
  const off = Promise.resolve(null);
  const [leave, assets, runs, documents, certificates, reports] = await Promise.all([
    show.leave
      ? get<NonNullable<OverviewData["leave"]>>(
          supabase.rpc("employee_leave", { p_employee_id: id }),
        )
      : off,
    show.assets
      ? get<NonNullable<OverviewData["assets"]>[number]>(
          supabase.rpc("employee_assets", { p_employee_id: id }),
        )
      : off,
    show.runs ? get<Run>(supabase.rpc("employee_checklist_runs", { p_employee_id: id })) : off,
    show.documents
      ? get<NonNullable<OverviewData["documents"]>[number]>(
          supabase
            .from("employee_documents")
            .select("kind, title, valid_until")
            .eq("employee_id", id),
        )
      : off,
    get<OverviewData["certificates"][number]>(
      supabase.from("employee_certificates").select("name, expires_on").eq("employee_id", id),
    ),
    get<{ employee_id: string }>(
      supabase.from("employee_managers").select("employee_id").eq("manager_employee_id", id),
    ),
  ]);
  return {
    leave: leave?.[0] ?? null,
    assets,
    runs,
    documents,
    certificates: certificates ?? [],
    reports: (reports ?? []).map((r) => r.employee_id),
    failed,
  };
}

/** Of several copies of one document the one valid longest counts: a renewed one no longer warns. */
function documentDates(docs: NonNullable<OverviewData["documents"]>): CardDate[] {
  const latest = new Map<string, CardDate>();
  for (const d of docs) {
    if (!d.valid_until) continue;
    const label = d.title || kindLabel(d.kind);
    const known = latest.get(`${d.kind}/${label}`);
    if (!known || known.on < d.valid_until)
      latest.set(`${d.kind}/${label}`, { label, on: d.valid_until, tab: "belgeler", renews: true });
  }
  return [...latest.values()];
}

/** Worth having on every card though none is required; with its tab and name. */
export const WANTED: [Key, string, string][] = [
  ["work_email", "iletisim", t("İş e-postası")],
  ["emergency_phone", "iletisim", t("Acil durum telefonu")],
  ["birth_date", "kisisel", t("Doğum tarihi")],
  ["nationality", "kisisel", t("Uyruk")],
  ["city", "kisisel", t("Adres")],
  ["education_level", "egitim", t("Öğrenim durumu")],
  ["sgk_no", "yasal", t("SGK sicil no")],
];

const dateFmt = new Intl.DateTimeFormat(dateLocale(), {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const localToday = () => new Date().toLocaleDateString("sv-SE");

function when(days: number) {
  if (days === 0) return t("bugün");
  if (days === 1) return t("yarın");
  return days < 0
    ? t("{count} gün geçti", { count: -days })
    : t("{count} gün kaldı", { count: days });
}

/** First tab of the personnel card: what is coming up, what is missing, and who they work with. */
export function EmployeeOverview({
  panel,
  ctx,
  show,
  canEdit,
  onOpen,
  initial,
  access,
  onContract,
  onOffboard,
  onAskMissing,
}: {
  /** Sign-in account and roles of the person, with their actions. */
  access?: ReactNode;
  panel: PanelState;
  /** Filled from the saved card, not from what is being typed. */
  ctx: Ctx;
  show: OverviewShows;
  /** The viewer may fill this field in. */
  canEdit: (k: Key) => boolean;
  onOpen: (tab: string, edit?: Key) => void;
  /** Dev preview: sample data instead of a load. */
  initial?: OverviewData;
  /** Each is left out when the viewer may not do it, or cannot just now. */
  onContract?: ((endsOn: string) => void) | undefined;
  onOffboard?: (() => void) | undefined;
  onAskMissing?: ((labels: string[]) => void) | undefined;
}) {
  const { form, data } = ctx;
  const id = data.employee!.id;
  // Computed, never stored: age from the card (hidden fields are empty), advances only for those who may see them.
  const [advances, setAdvances] = useState<{ open: number; year: number }>();
  const mayAdvances = panel.permissions.has("advances.view");
  useEffect(() => {
    if (!mayAdvances || !id) return;
    supabase
      .from("advances")
      .select("status, created_at")
      .eq("employee_id", id)
      .then(({ data: rows }) => {
        if (!rows) return;
        const year = String(new Date().getFullYear());
        setAdvances({
          open: rows.filter((r) => r.status === "approved" || r.status === "paid").length,
          year: rows.filter((r) => r.status !== "cancelled" && r.created_at.startsWith(year))
            .length,
        });
      });
  }, [id, mayAdvances]);

  const [more, setMore] = useState<OverviewData | undefined>(initial);
  useEffect(() => {
    if (initial) return;
    let live = true;
    load(id, show).then(
      (d) => live && setMore(d),
      () =>
        live &&
        setMore({
          leave: null,
          assets: null,
          runs: null,
          documents: null,
          certificates: [],
          reports: [],
          failed: true,
        }),
    );
    return () => {
      live = false;
    };
    // `show` is made anew on every render; its values change only with the panel.
  }, [id, panel, initial]);

  const today = localToday();
  const left = form.status === "left";
  const dates = left
    ? []
    : upcoming(
        [
          ...cardDates(form, today),
          ...documentDates(more?.documents ?? []),
          ...(more?.certificates ?? []).flatMap((c): CardDate[] =>
            c.expires_on ? [{ label: c.name, on: c.expires_on, tab: "egitim", renews: true }] : [],
          ),
        ],
        today,
      );
  const wanted = WANTED.filter(([k]) => canEdit(k));
  const missing = left ? [] : wanted.filter(([k]) => !form[k]);

  const openAssets = more?.assets?.filter((a) => !a.returned_at);
  const openRuns = more?.runs?.filter((r) => r.status === "open");
  const tasks = openRuns?.reduce((n, r) => n + r.total - r.done, 0) ?? 0;
  const late = openRuns?.reduce((n, r) => n + r.overdue, 0) ?? 0;
  const waiting = openAssets?.filter((a) => !a.confirmed_at).length ?? 0;

  // What waits on someone for this person; dates have their own list below.
  const pending = [
    waiting > 0 && {
      tab: "zimmet",
      title: t("{count} teslim onayı bekliyor", { count: waiting }),
    },
    tasks > 0 && { tab: "surecler", title: t("{count} açık görev", { count: tasks }) },
    (advances?.open ?? 0) > 0 && {
      tab: "avans",
      title: t("{count} açık avans", { count: advances!.open }),
    },
  ].filter((x): x is { tab: string; title: string } => !!x);

  const position = positionOf(ctx);
  const department = data.org.departments.find((d) => d.id === position?.department_id);
  const team = data.org.teams.find((t) => t.id === position?.team_id);
  const location = data.org.locations.find(
    (l) => l.id === (form.location_id || position?.location_id),
  );
  const person = (pid: string | null | undefined) => data.people.find((p) => p.id === pid);
  const manager = person(form.manager_employee_id || data.manager?.manager_employee_id);
  const deputy = person(form.deputy_employee_id);
  const reports = (more?.reports ?? [])
    .map(person)
    .filter((p) => p !== undefined)
    .filter((p) => p.status !== "left");

  const tabLink = (tab: string, label: string) => (
    <button
      type="button"
      onClick={() => onOpen(tab)}
      className={`${figureLinkClass} rounded-sm text-left focus-visible:outline-none focus-visible:after:rounded-shell focus-visible:after:ring-2 focus-visible:after:ring-ring`}
    >
      {label}
    </button>
  );

  const hasFigures = Boolean(advances || more?.leave || openAssets || openRuns);
  const hasMain = !left || missing.length > 0 || pending.length > 0;

  return (
    <div className="flex flex-col gap-4">
      {more?.failed && (
        <Alert tone="info">{t("Bilgilerin bir kısmı alınamadı. Sayfayı yenileyin.")}</Alert>
      )}
      {hasFigures && (
        <Figures>
          {advances && (
            <Figure
              icon={MODULE_ICONS.avanslar}
              label={t("Açık avans")}
              value={advances.open}
              note={t("Bu yıl {count} avans", { count: advances.year })}
            />
          )}
          {more?.leave && (
            <Figure
              icon={CalendarDays}
              label={tabLink("izin", t("Kalan izin"))}
              value={t("{days} gün", {
                days: fmtDays(more.leave.balance),
                count: more.leave.balance,
              })}
              note={t("{days} gün kullanıldı", {
                days: fmtDays(more.leave.used),
                count: more.leave.used,
              })}
            />
          )}
          {openAssets && (
            <Figure
              icon={MODULE_ICONS.zimmet}
              label={tabLink("zimmet", t("Zimmet"))}
              value={openAssets.length}
              note={
                waiting
                  ? t("{count} teslim onayı bekliyor", { count: waiting })
                  : openAssets.length
                    ? t("Hepsi teslim alındı")
                    : t("Üzerinde eşya yok")
              }
            />
          )}
          {openRuns && (
            <Figure
              icon={MODULE_ICONS.surecler}
              tone={late ? "warning" : "accent"}
              label={tabLink("surecler", t("Açık görev"))}
              value={tasks}
              note={
                late
                  ? t("{count} görev gecikti", { count: late })
                  : tasks
                    ? t("Zamanında ilerliyor")
                    : t("Açık görev yok")
              }
            />
          )}
        </Figures>
      )}
      <div className={cn("grid items-start gap-4", hasMain && "xl:grid-cols-[3fr_2fr]")}>
        {hasMain && (
          <div className="flex min-w-0 flex-col gap-6">
            {pending.length > 0 && (
              <Block title={t("Bekleyen işler")} icon={ClipboardList}>
                <Rows>
                  {pending.map((x) => (
                    <Row
                      key={x.tab}
                      title={
                        <button
                          type="button"
                          onClick={() => onOpen(x.tab)}
                          className="rounded-sm text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {x.title}
                        </button>
                      }
                    />
                  ))}
                </Rows>
              </Block>
            )}
            {!left && (
              <Block
                title={t("Yaklaşan tarihler")}
                icon={CalendarClock}
                note={t("Önümüzdeki 90 gün ve süresi geçenler")}
              >
                {dates.length ? (
                  <Rows>
                    {dates.map((d) => (
                      <Row
                        key={`${d.label}${d.on}`}
                        lead={
                          <IconTile
                            icon={CalendarDays}
                            tone={
                              d.days < 0
                                ? "danger"
                                : d.renews && d.days <= 30
                                  ? "warning"
                                  : "neutral"
                            }
                          />
                        }
                        title={
                          <button
                            type="button"
                            onClick={() => onOpen(d.tab)}
                            className="rounded-sm text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {d.label}
                          </button>
                        }
                        detail={dateFmt.format(new Date(`${d.on}T00:00:00`))}
                      >
                        {/* Above the title's stretched hit area. */}
                        {d.kind === "contract" && onContract && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="relative z-10"
                            onClick={() => onContract(d.on)}
                          >
                            {t("Uzat")}
                          </Button>
                        )}
                        {d.kind && onOffboard && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="relative z-10"
                            onClick={onOffboard}
                          >
                            <LogOut />
                            {t("İşten ayır")}
                          </Button>
                        )}
                        <Badge
                          tone={
                            d.days < 0 ? "danger" : d.renews && d.days <= 30 ? "warning" : undefined
                          }
                        >
                          {when(d.days)}
                        </Badge>
                      </Row>
                    ))}
                  </Rows>
                ) : !more ? (
                  <p className="p-3 text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
                ) : more.failed ? (
                  <p className="p-3 text-sm text-foreground-muted">
                    {t("Kartta yaklaşan tarih yok; belge ve sertifika tarihleri alınamadı.")}
                  </p>
                ) : (
                  <EmptyState
                    illustration="day"
                    title={t("Yaklaşan tarih yok")}
                    description={t(
                      "Sözleşme, ehliyet, belge ve sertifika bitişleri burada görünür.",
                    )}
                  />
                )}
              </Block>
            )}
            {missing.length > 0 && (
              <Block
                title={t("Eksik bilgiler")}
                icon={ClipboardList}
                note={t("{total} temel bilgiden {count} tanesi dolu", {
                  total: wanted.length,
                  count: wanted.length - missing.length,
                })}
              >
                <ul className="flex flex-wrap gap-2 p-3">
                  {missing.map(([k, tab, label]) => (
                    <li key={k}>
                      <button
                        type="button"
                        onClick={() => onOpen(tab, k)}
                        className="h-9 rounded-control border border-dashed border-border-strong bg-background px-3 text-sm transition-colors duration-(--duration-micro) hover:border-primary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {t("{label} ekle", { label })}
                      </button>
                    </li>
                  ))}
                </ul>
                {onAskMissing && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="mx-3 mb-3 self-start"
                    onClick={() => onAskMissing(missing.map(([, , label]) => label))}
                  >
                    <MessageCircle />
                    {t("Kişiden mesajla iste")}
                  </Button>
                )}
              </Block>
            )}
          </div>
        )}
        <div className="flex min-w-0 flex-col gap-4">
          <Block title={t("Görevi ve ekibi")} icon={UsersRound} bodyClassName="p-4 sm:p-5">
            <dl className="flex flex-col gap-3.5 text-sm">
              <Line label={t("Pozisyon")}>{position?.name}</Line>
              <Line label={t("Departman")}>
                {[department?.name, team?.name].filter(Boolean).join(", ")}
              </Line>
              <Line label={t("Lokasyon")}>{location?.name}</Line>
              <Line label={t("Yönetici")}>
                {manager ? (
                  <People panel={panel} people={[manager]} />
                ) : data.manager?.source === "ambiguous" ? (
                  t("Belirsiz")
                ) : null}
              </Line>
              <Line label={t("Vekil")}>{deputy && <People panel={panel} people={[deputy]} />}</Line>
              {reports.length > 0 && (
                <Line label={t("Ona bağlı {count} kişi", { count: reports.length })}>
                  <People panel={panel} people={reports} />
                </Line>
              )}
            </dl>
          </Block>
          {access}
        </div>
      </div>
    </div>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-4 gap-y-1 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <dt className="text-foreground-muted">{label}</dt>
      <dd className="min-w-0 font-medium">
        {children || <span className="font-normal text-foreground-muted">{t("Belirtilmedi")}</span>}
      </dd>
    </div>
  );
}

function People({
  panel,
  people,
}: {
  panel: PanelState;
  people: { id: string; first_name: string; last_name: string }[];
}) {
  return (
    <ul className="flex flex-col gap-2">
      {people.map((p) => (
        <li key={p.id}>
          <Link
            to={`/${panel.slug}/personel/${p.id}`}
            className="inline-flex max-w-full items-center gap-2 rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Avatar name={fullName(p)} id={p.id} size={24} />
            <span className="truncate">{fullName(p)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
