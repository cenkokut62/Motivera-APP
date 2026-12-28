import {
  Avatar,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Field,
  Illustration,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import {
  Activity,
  ArrowRight,
  Bell,
  Check,
  Download,
  MessageSquareText,
  Plus,
  TriangleAlert,
  Users,
} from "@motivera/ui/icons";
import { t } from "@motivera/ui/i18n";
import { type ComponentType, useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { Calibration } from "./performance-calibration";
import {
  type Colleague,
  day,
  fail,
  gap,
  type Period,
  type Person,
  type Role,
  type Row,
  STAGE,
  type Stage,
} from "./performance-data";
import { Detail } from "./performance-detail";
import { NewPeriod } from "./performance-new";

const ROLE: Record<Role, string> = {
  self: t("Ben"),
  manager: t("Ekibim"),
  peer: t("Görüşüm istendi"),
  hr: t("Diğer"),
};
type Stat = [ComponentType<{ className?: string; "aria-hidden"?: boolean }>, string, string];

/** /:slug/performans — periods, goals, self, manager and colleague reviews, score and calibration. */
export function PerformancePage() {
  const panel = usePanel();
  const manage = panel.permissions.has("performance.manage");
  const [periods, setPeriods] = useState<Period[]>();
  const [chosen, setChosen] = useState("");
  // What is loaded belongs to one period; another period starts empty.
  const [data, setData] = useState<{ period: string; people: Person[]; rows: Row[] }>();
  const [colleagues, setColleagues] = useState<Colleague[]>([]);
  const [selfId, setSelfId] = useState<string>();
  const [selected, setSelected] = useState("");
  const [find, setFind] = useState("");
  const [tab, setTab] = useState("people");
  const [dialog, setDialog] = useState<"next" | "back" | "new">();
  const [exempt, setExempt] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const period = periods?.find((p) => p.id === chosen) ?? periods?.[0];
  const id = period?.id;

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("perf_periods", { p_tenant_id: panel.tenantId });
    setPeriods((data ?? []) as Period[]);
  }, [panel.tenantId]);
  useEffect(() => {
    void load();
  }, [load, panel.revision]);

  useEffect(() => {
    void supabase
      .from("employees")
      .select("id, first_name, last_name, user_id")
      .eq("tenant_id", panel.tenantId)
      .neq("status", "left")
      .order("first_name")
      .returns<(Colleague & { user_id: string | null })[]>()
      .then(({ data }) => setColleagues(data ?? []));
  }, [panel.tenantId]);
  useEffect(() => {
    void supabase.auth
      .getUser()
      .then(({ data }) =>
        setSelfId(
          (colleagues as (Colleague & { user_id?: string | null })[]).find(
            (c) => c.user_id && c.user_id === data.user?.id,
          )?.id,
        ),
      );
  }, [colleagues]);

  const loadPeople = useCallback(async () => {
    if (!id) return;
    const [people, rows] = await Promise.all([
      supabase.rpc("perf_people", { p_period_id: id }),
      manage ? supabase.rpc("perf_overview", { p_period_id: id }) : Promise.resolve({ data: [] }),
    ]);
    setData({
      period: id,
      people: (people.data ?? []) as Person[],
      rows: (rows.data ?? []) as Row[],
    });
  }, [id, manage]);
  useEffect(() => {
    void loadPeople();
  }, [loadPeople]);

  const current = data && data.period === id ? data : undefined;
  const rows = current?.rows ?? [];
  // One line per person: what the caller owes them wins over the HR view.
  const list = [
    ...new Map(
      [...(current?.people ?? [])]
        .sort((a, b) => Number(a.role !== "hr") - Number(b.role !== "hr"))
        .map((p) => [p.employee_id, p]),
    ).values(),
  ].sort(
    (a, b) =>
      Number(b.role === "self") - Number(a.role === "self") ||
      a.full_name.localeCompare(b.full_name, "tr"),
  );
  const q = find.trim().toLocaleLowerCase("tr");
  const shown = list.filter((p) => p.full_name.toLocaleLowerCase("tr").includes(q));
  // Start on someone the caller owes a review.
  const person =
    list.find((p) => p.employee_id === selected) ??
    (period?.stage === "review" ? list.find((p) => p.role !== "hr" && !p.done) : undefined) ??
    list[0];
  const stage = period?.stage;
  const stages = (Object.keys(STAGE) as Stage[]).filter(
    (s) => s !== "calibration" || period?.use_calibration,
  );
  const at = stage ? stages.indexOf(stage) : 0;
  const noGoals = rows.filter(
    (r) => r.goals === 0 && !r.exempt && period && period.goal_weight > 0,
  );
  // Who would get no score if the reviews closed now or are already closed.
  const unscored = rows.filter((r) =>
    stage === "review"
      ? !r.manager_done || (r.goals === 0 && !r.exempt && period!.goal_weight > 0)
      : r.employee_id !== selfId && r.raw_score === null,
  );
  const calibrating = manage && stage === "calibration";
  const view = calibrating && tab === "cal" ? "cal" : "people";
  const next =
    stage &&
    {
      goals: t("Değerlendirmeyi başlat"),
      review: period.use_calibration ? t("Kalibrasyona geç") : t("Sonuçları paylaş"),
      calibration: t("Sonuçları paylaş"),
      shared: "",
    }[stage];
  const sharing = stage === "calibration" || (stage === "review" && !period?.use_calibration);

  async function advance() {
    if (stage === "goals") {
      for (const employee of exempt) {
        const { error } = await supabase.rpc("perf_exempt", {
          p_period_id: id,
          p_employee_id: employee,
          p_exempt: true,
        });
        if (error) return void fail(error);
      }
    }
    const { error } = await supabase.rpc("perf_advance", {
      p_period_id: id,
      p_accept_missing: stage === "goals",
    });
    if (error) return void fail(error);
    setDialog(undefined);
    setExempt([]);
    await load();
    await loadPeople();
  }

  async function back() {
    const { error } = await supabase.rpc("perf_back", { p_period_id: id, p_reason: reason });
    if (error) return void fail(error);
    setDialog(undefined);
    setReason("");
    await load();
    await loadPeople();
  }

  async function remind() {
    const { data, error } = await supabase.rpc("perf_remind", { p_period_id: id });
    if (error) return void fail(error);
    toast.success(t("{n} kişiye hatırlatma gitti.", { n: Number(data) }));
  }

  const count = (test: (r: Row) => boolean) => String(rows.filter(test).length);
  const of = (test: (r: Row) => boolean) => `${count(test)} / ${rows.length}`;
  const stats: Stat[] =
    !period || !rows.length
      ? []
      : ({
          goals: [
            [Activity, of((r) => r.goals > 0), t("Hedefi girilen")],
            [TriangleAlert, String(noGoals.length), t("Hedefi eksik")],
            [Users, count((r) => r.exempt), t("Muaf")],
          ],
          review: [
            [Users, of((r) => r.self_done), t("Öz değerlendirme")],
            [Check, of((r) => r.manager_done), t("Yönetici değerlendirmesi")],
            ...(period.use_peers
              ? [
                  [
                    MessageSquareText,
                    `${rows.reduce((n, r) => n + r.peers_done, 0)} / ${rows.reduce((n, r) => n + r.peers_total, 0)}`,
                    t("Arkadaş görüşü"),
                  ] as Stat,
                ]
              : []),
          ],
          calibration: [
            [TriangleAlert, count(gap), t("Büyük fark")],
            [Activity, String(unscored.length), t("Puanı hesaplanamayan")],
            [Check, count((r) => r.calibrated_score !== null), t("Düzeltilen")],
          ],
          shared: [
            [Check, of((r) => r.acknowledged_on !== null), t("Okuyan")],
            [MessageSquareText, of((r) => r.planned), t("Gelişim planı")],
            [Activity, String(unscored.length), t("Puanı hesaplanamayan")],
          ],
        }[period.stage] as Stat[]);
  const due = period && {
    goals: period.goals_due,
    review: period.review_due,
    calibration: period.calibration_due,
    shared: null,
  };

  return (
    <Page
      title={t("Performans")}
      description={
        period
          ? [
              period.name,
              current && t("{n} kişi", { n: list.length }),
              t("hedeflerin payı %{n}", { n: period.goal_weight }),
            ]
              .filter(Boolean)
              .join(" · ")
          : t("Hedefler, yetkinlikler ve çok yönlü değerlendirme.")
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {periods && periods.length > 1 && (
            <Select
              value={id}
              onValueChange={(v) => {
                setChosen(v);
                setSelected("");
              }}
            >
              <SelectTrigger className="w-52" aria-label={t("Dönem")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {periods.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {manage && (
            <Button variant="secondary" onClick={() => setDialog("new")}>
              <Plus />
              {t("Yeni dönem")}
            </Button>
          )}
          {manage && (stage === "review" || stage === "calibration") && (
            <Button variant="ghost" onClick={() => setDialog("back")}>
              {t("Aşamayı geri al")}
            </Button>
          )}
          {manage && next && (
            <Button
              disabled={!current}
              onClick={() => {
                setExempt([]);
                setDialog("next");
              }}
            >
              {next}
              <ArrowRight />
            </Button>
          )}
          {manage && stage === "shared" && (
            <Button asChild>
              <Link to={`/${panel.slug}/raporlar?rapor=performans`}>
                <Download />
                {t("Dönem özeti")}
              </Link>
            </Button>
          )}
        </div>
      }
    >
      {periods && !period && <EmptyState title={t("Henüz değerlendirme dönemi yok")} />}
      {period && (
        <>
          <div>
            <ol
              className="grid gap-2"
              style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}
            >
              {stages.map((s, i) => (
                <li
                  key={s}
                  className="flex min-w-0 flex-col gap-2"
                  aria-current={i === at ? "step" : undefined}
                >
                  <span
                    className={cn(
                      "h-1.5 rounded-full",
                      i < at || stage === "shared"
                        ? "bg-primary"
                        : i === at
                          ? "bg-primary/40"
                          : "bg-border",
                    )}
                  />
                  <span
                    className={cn(
                      "text-sm max-sm:sr-only",
                      i === at ? "font-semibold" : "text-foreground-muted",
                    )}
                  >
                    {STAGE[s]}
                  </span>
                  {due?.[s] && (
                    <span className="text-xs text-foreground-muted max-sm:sr-only">
                      {t("Son gün {date}", { date: day(due[s]!) })}
                    </span>
                  )}
                </li>
              ))}
            </ol>
            <p className="mt-2 text-sm font-medium sm:hidden">
              {t("Aşama {n}/{total}: {name}", {
                n: at + 1,
                total: stages.length,
                name: STAGE[period.stage],
              })}
              {due?.[period.stage] &&
                ` · ${t("Son gün {date}", { date: day(due[period.stage]!) })}`}
            </p>
          </div>

          {stats.length > 0 && (
            <div className="grid grid-cols-3 items-start gap-4 border-b border-border pb-6 sm:flex sm:flex-wrap sm:items-center sm:gap-x-12">
              <Illustration name="people" className="h-20 w-auto max-sm:hidden" />
              {stats.map(([Icon, value, label]) => (
                <div key={label} className="flex min-w-0 items-center gap-3">
                  <Icon className="size-5 shrink-0 text-primary max-sm:hidden" aria-hidden />
                  <p>
                    <span className="block text-xl font-semibold tabular-nums">{value}</span>
                    <span className="text-sm text-foreground-muted">{label}</span>
                  </p>
                </div>
              ))}
              {(stage === "goals" || stage === "review") && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="col-span-3 justify-self-start sm:ml-auto"
                  onClick={() => void remind()}
                >
                  <Bell />
                  {t("Bekleyenlere hatırlat")}
                </Button>
              )}
            </div>
          )}

          {calibrating && (
            <Tabs value={view} onValueChange={setTab}>
              <TabsList className="w-fit max-w-full">
                <TabsTrigger value="people">{t("Kişiler")}</TabsTrigger>
                <TabsTrigger value="cal">{t("Kalibrasyon tablosu")}</TabsTrigger>
              </TabsList>
            </Tabs>
          )}

          {view === "cal" ? (
            <Calibration
              period={period}
              rows={rows}
              selfId={selfId}
              onPick={(p) => {
                setSelected(p);
                setTab("people");
              }}
              onSaved={loadPeople}
            />
          ) : (
            current &&
            person && (
              <div className="grid gap-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-3 lg:border-r lg:border-border lg:pr-4">
                  {list.length > 5 && (
                    <Input
                      type="search"
                      aria-label={t("Kişi ara")}
                      placeholder={t("Kişi ara")}
                      value={find}
                      onChange={(e) => setFind(e.target.value)}
                    />
                  )}
                  <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto lg:max-h-[36rem]">
                    {shown.map((p) => {
                      const row = rows.find((r) => r.employee_id === p.employee_id);
                      const owes = stage === "review" && p.role !== "hr" && !p.done;
                      return (
                        <li key={p.employee_id}>
                          <button
                            type="button"
                            aria-current={p.employee_id === person.employee_id}
                            onClick={() => setSelected(p.employee_id)}
                            className={cn(
                              "flex w-full items-center gap-3 rounded-control px-3 py-2 text-left hover:bg-surface-muted",
                              p.employee_id === person.employee_id && "bg-primary/10",
                            )}
                          >
                            <Avatar name={p.full_name} id={p.employee_id} size={36} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium">
                                {p.full_name}
                              </span>
                              <span className="block truncate text-xs text-foreground-muted">
                                {p.role === "hr" ? row?.team : ROLE[p.role]}
                              </span>
                            </span>
                            {owes && <Badge tone="accent">{t("Sırada siz")}</Badge>}
                            {manage && stage === "goals" && row && noGoals.includes(row) && (
                              <TriangleAlert
                                className="size-4 text-warning"
                                aria-label={t("Hedefi yok")}
                              />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
                <Detail
                  key={`${period.id}:${person.employee_id}:${period.stage}`}
                  period={period}
                  id={person.employee_id}
                  name={person.full_name}
                  role={person.role}
                  manage={manage}
                  selfId={selfId}
                  row={rows.find((r) => r.employee_id === person.employee_id)}
                  people={colleagues}
                  onChanged={loadPeople}
                />
              </div>
            )
          )}
        </>
      )}

      {manage && (
        <NewPeriod
          open={dialog === "new"}
          onOpenChange={(o) => setDialog(o ? "new" : undefined)}
          people={colleagues}
          onSaved={async () => {
            setChosen("");
            await load();
          }}
        />
      )}
      <ConfirmDialog
        open={dialog === "next"}
        onOpenChange={(o) => !o && setDialog(undefined)}
        tone="primary"
        title={`${next}?`}
        points={[
          ...(stage === "goals"
            ? [t("Hedefler değiştirilemez. Çalışanlara bildirim gider.")]
            : stage === "review"
              ? [t("Yeni değerlendirme alınmaz, puanlar yönetici değerlendirmesinden hesaplanır.")]
              : []),
          ...(sharing ? [t("Herkes kendi puanını görür. Paylaşımdan sonra geri alınamaz.")] : []),
          ...(stage !== "goals" && unscored.length
            ? [t("{n} kişinin puanı eksik veri nedeniyle hesaplanmaz.", { n: unscored.length })]
            : []),
          ...(stage === "goals" && noGoals.length
            ? [
                t("{n} kişinin hedefi yok. Muaf işaretlemediğinizin puanı hesaplanmaz.", {
                  n: noGoals.length,
                }),
              ]
            : []),
        ]}
        confirmLabel={t("Devam et")}
        onConfirm={() => void advance()}
      >
        {stage === "goals" && noGoals.length > 0 && period!.goal_weight < 100 && (
          <fieldset className="flex max-h-56 flex-col gap-2 overflow-y-auto">
            <legend className="mb-2 text-sm font-medium">{t("Hedeften muaf tutulacaklar")}</legend>
            {noGoals.map((r) => (
              <label key={r.employee_id} className="flex items-center gap-3 text-sm">
                <Checkbox
                  disabled={r.employee_id === selfId}
                  checked={exempt.includes(r.employee_id)}
                  onCheckedChange={(v) =>
                    setExempt((c) =>
                      v === true ? [...c, r.employee_id] : c.filter((x) => x !== r.employee_id),
                    )
                  }
                />
                <Avatar name={r.full_name} id={r.employee_id} size={28} />
                {r.full_name}
              </label>
            ))}
          </fieldset>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={dialog === "back"}
        onOpenChange={(o) => !o && setDialog(undefined)}
        tone="primary"
        title={t("Bir önceki aşamaya dönülsün mü?")}
        points={[
          t("Gönderilen değerlendirmeler ve düzeltmeler saklanır."),
          t("Gerekçe denetim kaydına yazılır."),
        ]}
        confirmLabel={t("Geri al")}
        onConfirm={() => void back()}
      >
        <Field label={t("Gerekçe")}>
          {(p) => (
            <Textarea
              {...p}
              rows={2}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </ConfirmDialog>
    </Page>
  );
}
