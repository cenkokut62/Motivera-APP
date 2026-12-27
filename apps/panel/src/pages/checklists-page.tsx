import { t } from "@motivera/ui/i18n";
import {
  Avatar,
  AvatarStack,
  Badge,
  Button,
  EmptyState,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
  toast,
} from "@motivera/ui";
import { Check, ClipboardList, Plus, Search, SquareKanban } from "@motivera/ui/icons";
import { AnimatePresence } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { waitingChanged } from "../lib/waiting";
import {
  KIND_LABEL,
  type Kind,
  OwnerAvatar,
  Progress,
  type Run,
  RunSheet,
  StartDialog,
  TaskLine,
  type Who,
  dayText,
  daysUntil,
  fmtDay,
  ownerText,
} from "./checklists-parts";
import { type Drafts, type Template, TemplateTab } from "./checklists-template";

interface MyTask {
  id: string;
  title: string;
  due_on: string;
  kind: Kind;
  person_name: string;
  employee_id: string;
  shared: boolean;
  owner_name: string | null;
  comments: number;
  run_id: string;
}
interface RunRow extends Run {
  employee_id: string;
  full_name: string;
  next_title: string | null;
  next_due: string | null;
  next_who: Who | null;
  next_assignee_id: string | null;
  next_assignee: string | null;
  next_owner: string | null;
  waiting: { id: string; name: string }[];
  openTask?: string;
}

const PAGE = 10;
type State = "open" | "late" | "closed";

/** Süreçler: onboarding / offboarding lists. Everyone ticks their own tasks; HR prepares the lists and follows progress. */
export function ChecklistsPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("checklists.manage");
  const [mine, setMine] = useState<MyTask[]>();
  const [runs, setRuns] = useState<RunRow[]>();
  const [templates, setTemplates] = useState<Partial<Record<Kind, Template>>>({});
  const [drafts, setDrafts] = useState<Drafts>({});
  const [starting, setStarting] = useState(false);
  const [open, setOpen] = useState<RunRow | null>(null);
  const [talking, setTalking] = useState<string | null>(null);
  const [state, setState] = useState<State>("open");
  // A comment notification opens /surecler?gorev=<task>&liste=<run>.
  const [query, setQuery] = useSearchParams();
  const askedTask = query.get("gorev");
  const askedRun = query.get("liste");
  const askedTab = query.get("sekme");
  const [tab, setTab] = useState("gorevler");
  useEffect(() => {
    if (manage && askedTab === "takip") setTab("takip");
  }, [manage, askedTab]);

  const load = useCallback(() => {
    supabase.rpc("my_checklist_tasks", { p_tenant_id: panel.tenantId }).then(({ data }) => {
      setMine((data as MyTask[] | null) ?? []);
    });
    if (!manage) return;
    supabase
      .rpc("list_checklist_runs", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setRuns((data as RunRow[] | null) ?? []));
    supabase.rpc("list_checklist_templates", { p_tenant_id: panel.tenantId }).then(({ data }) => {
      const m: Partial<Record<Kind, Template>> = {};
      for (const x of (data as Template[] | null) ?? []) m[x.kind] = x;
      setTemplates(m);
    });
  }, [panel.tenantId, manage]);
  useEffect(load, [load]);

  useEffect(() => {
    if (!askedTask || !mine) return;
    const run = runs?.find((r) => r.id === askedRun);
    if (mine.some((x) => x.id === askedTask)) {
      setTab("gorevler");
      setTalking(askedTask);
    } else if (run) setOpen({ ...run, openTask: askedTask });
    else return;
    setQuery({}, { replace: true });
  }, [askedTask, askedRun, mine, runs, setQuery]);

  async function tick(task: MyTask) {
    const { error } = await supabase.rpc("complete_checklist_task", {
      p_task_id: task.id,
      p_done: true,
    });
    if (error) return toast.error(error.message);
    waitingChanged();
    load();
  }

  const openRuns = runs?.filter((r) => r.status === "open") ?? [];
  const late = openRuns.reduce((n, r) => n + r.overdue, 0);
  const figures = [
    {
      label: t("Açık süreç"),
      value: openRuns.length,
      note: t("Giriş ve ayrılış"),
      go: () => (setTab("takip"), setState("open")),
    },
    {
      label: t("Sizi bekleyen görev"),
      value: mine?.length ?? 0,
      note: t("Birim görevleri dahil"),
      go: () => setTab("gorevler"),
    },
    {
      label: t("Geciken görev"),
      value: late,
      note: t("Tüm süreçlerde"),
      danger: late > 0,
      go: () => (setTab("takip"), setState("late")),
    },
  ];
  const groups: [string, (d: number) => boolean, boolean?][] = [
    [t("Geciken"), (d) => d < 0, true],
    [t("Bu hafta"), (d) => d >= 0 && d <= 7],
    [t("Sonra"), (d) => d > 7],
  ];

  return (
    <Page
      title={t("Süreçler")}
      description={t("Yeni gelen ve ayrılan kişiler için yapılacak işleri tek listede toplar.")}
      actions={
        manage && (
          <Button onClick={() => setStarting(true)}>
            <Plus />
            {t("Süreç başlat")}
          </Button>
        )
      }
    >
      {manage && runs?.length === 0 && (
        <ol className="grid gap-6 border-t border-border pt-5 text-sm sm:grid-cols-3">
          {[
            [
              t("Listeyi hazırlayın"),
              t(
                "İşe giriş ve işten çıkış için hazır bir örnek var; “Listeler” sekmesinden kendinize göre değiştirin.",
              ),
            ],
            [
              t("Kişi için başlatın"),
              t(
                "“Süreç başlat”: kişiyi ve tarihi seçin. Görevler, sahipleri ve son günleriyle açılır; herkese bildirim gider.",
              ),
            ],
            [
              t("İzleyin"),
              t(
                "Görev sahipleri kendi işini işaretler; “Takip” sekmesinde kimin neyi beklettiğini görürsünüz.",
              ),
            ],
          ].map(([h, p], i) => (
            <li key={h} className="flex gap-3">
              <span className="flex size-6 flex-none items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                {i + 1}
              </span>
              <span>
                <b className="block font-medium">{h}</b>
                <span className="text-foreground-muted">{p}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {manage && !!runs?.length && (
        <div className="grid gap-6 border-t border-border pt-5 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-border">
          {figures.map((f) => (
            <button
              key={f.label}
              type="button"
              onClick={f.go}
              className="flex flex-col gap-1 text-left sm:px-6 sm:first:pl-0"
            >
              <span className="text-sm text-foreground-muted">{f.label}</span>
              <span
                className={cn(
                  "font-heading text-2xl font-semibold tabular-nums",
                  f.danger && "text-danger",
                )}
              >
                {f.value}
              </span>
              <span className="text-xs text-foreground-muted">{f.note}</span>
            </button>
          ))}
        </div>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="gorevler">
            <Check className="size-4" />
            {t("Görevlerim")}
            {mine?.length ? ` (${mine.length})` : ""}
          </TabsTrigger>
          {manage && (
            <TabsTrigger value="takip">
              <SquareKanban className="size-4" />
              {t("Takip")}
            </TabsTrigger>
          )}
          {manage && (
            <TabsTrigger value="listeler">
              <ClipboardList className="size-4" />
              {t("Listeler")}
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="gorevler">
          {mine === undefined ? (
            <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
          ) : mine.length === 0 ? (
            <EmptyState
              title={t(
                "Sizi bekleyen görev yok. Size bir görev atandığında burada ve bildirimlerde görünür.",
              )}
            />
          ) : (
            <div className="flex flex-col gap-6 pt-2">
              {groups.map(([title, match, danger]) => {
                const list = mine.filter((m) => match(daysUntil(m.due_on)));
                if (!list.length) return null;
                return (
                  <section key={title}>
                    <h2
                      className={cn(
                        "border-b border-border pb-2 font-heading text-base font-semibold",
                        danger && "text-danger",
                      )}
                    >
                      {title} <span className="text-foreground-muted">{list.length}</span>
                    </h2>
                    <ul className="divide-y divide-border">
                      <AnimatePresence initial={false}>
                        {list.map((task) => {
                          const run = runs?.find((r) => r.id === task.run_id);
                          const face = (
                            <Avatar name={task.person_name} id={task.employee_id} size={36} />
                          );
                          return (
                            <TaskLine
                              key={task.id}
                              taskId={task.id}
                              title={task.title}
                              sub={[
                                task.person_name,
                                KIND_LABEL[task.kind],
                                task.shared &&
                                  (task.owner_name
                                    ? t("{name} ortak görevi", { name: task.owner_name })
                                    : t("Süreç yetkilileri ortak görevi")),
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                              lead={
                                run ? (
                                  <button
                                    type="button"
                                    className="rounded-full"
                                    onClick={() => setOpen(run)}
                                    aria-label={t("{name} sürecini aç", { name: task.person_name })}
                                  >
                                    {face}
                                  </button>
                                ) : (
                                  face
                                )
                              }
                              done={false}
                              due={task.due_on}
                              count={task.comments ?? 0}
                              talking={talking === task.id}
                              canWrite
                              onTick={() => void tick(task)}
                              onTalk={() => setTalking(talking === task.id ? null : task.id)}
                              onCount={(n) =>
                                setMine((xs) =>
                                  xs?.map((x) => (x.id === task.id ? { ...x, comments: n } : x)),
                                )
                              }
                            />
                          );
                        })}
                      </AnimatePresence>
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </TabsContent>

        {manage && (
          <TabsContent value="takip">
            <FollowUp runs={runs} state={state} setState={setState} onOpen={setOpen} />
          </TabsContent>
        )}
        {manage && (
          <TabsContent value="listeler">
            <TemplateTab
              templates={templates}
              drafts={drafts}
              setDrafts={setDrafts}
              onSaved={load}
            />
          </TabsContent>
        )}
      </Tabs>

      {starting && (
        <StartDialog
          onClose={(s) => {
            setStarting(false);
            if (s) load();
          }}
        />
      )}
      {open && (
        <RunSheet
          run={open}
          title={open.full_name}
          openTask={open.openTask}
          onClose={(c) => {
            setOpen(null);
            if (c) load();
          }}
        />
      )}
    </Page>
  );
}

function FollowUp({
  runs,
  state,
  setState,
  onOpen,
}: {
  runs: RunRow[] | undefined;
  state: State;
  setState: (s: State) => void;
  onOpen: (r: RunRow) => void;
}) {
  const [find, setFind] = useState("");
  const [kind, setKind] = useState<Kind | "all">("all");
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [find, kind, state]);

  if (runs === undefined)
    return <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>;
  if (runs.length === 0)
    return (
      <EmptyState
        title={t("Henüz başlatılmış liste yok. Sağ üstteki “Süreç başlat” ile ilk listeyi açın.")}
      />
    );
  const q = find.trim().toLocaleLowerCase("tr");
  const shown = runs.filter(
    (r) =>
      (kind === "all" || r.kind === kind) &&
      (state === "closed"
        ? r.status === "closed"
        : r.status === "open" && (state === "open" || r.overdue > 0)) &&
      r.full_name.toLocaleLowerCase("tr").includes(q),
  );
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const at = Math.min(page, pages);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 py-3">
        <div className="relative min-w-44 flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
          />
          <Input
            aria-label={t("Kişi ara")}
            placeholder={t("Kişi ara")}
            className="pl-9"
            value={find}
            onChange={(e) => setFind(e.target.value)}
          />
        </div>
        <Select value={kind} onValueChange={(v) => setKind(v as Kind | "all")}>
          <SelectTrigger aria-label={t("Tür")} className="w-full sm:w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("Tüm türler")}</SelectItem>
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <SelectItem key={k} value={k}>
                {KIND_LABEL[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={state} onValueChange={(v) => setState(v as State)}>
          <SelectTrigger aria-label={t("Durum")} className="w-full sm:w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">{t("Açık")}</SelectItem>
            <SelectItem value="late">{t("Gecikmesi olan")}</SelectItem>
            <SelectItem value="closed">{t("Kapanmış")}</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {shown.length === 0 ? (
        <EmptyState title={t("Bu süzgeçle süreç yok")} />
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {shown.slice((at - 1) * PAGE, at * PAGE).map((r) => {
            const owner = r.next_who && ownerText(r.next_who, r.next_assignee, r.next_owner);
            return (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => onOpen(r)}
                  className="grid w-full items-center gap-x-6 gap-y-2 py-4 text-left hover:bg-card lg:grid-cols-[minmax(0,1.2fr)_17rem_minmax(0,1.4fr)_5rem]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Avatar name={r.full_name} id={r.employee_id} size={40} />
                    <span className="min-w-0">
                      <b className="block truncate text-sm font-medium">{r.full_name}</b>
                      <span className="text-xs text-foreground-muted">
                        {KIND_LABEL[r.kind]} · {fmtDay(r.anchor_on)}
                      </span>
                    </span>
                  </span>
                  <Progress run={r} />
                  <span className="flex min-w-0 items-center gap-2">
                    {r.status === "closed" ? (
                      <Badge tone="neutral">{t("Kapanmış")}</Badge>
                    ) : r.next_title && r.next_due ? (
                      <>
                        <OwnerAvatar id={r.next_assignee_id} name={r.next_assignee} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm">{r.next_title}</span>
                          <span
                            className={cn(
                              "text-xs",
                              daysUntil(r.next_due) < 0 ? "text-danger" : "text-foreground-muted",
                            )}
                          >
                            {owner} · {dayText(daysUntil(r.next_due))}
                          </span>
                        </span>
                      </>
                    ) : (
                      <Badge tone="success">{t("Tamamlandı")}</Badge>
                    )}
                  </span>
                  <span>
                    {r.status === "open" && !!r.waiting?.length && (
                      <AvatarStack size={24} max={3} people={r.waiting} />
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 pt-3 text-sm">
          <span className="text-foreground-muted">
            {t("Sayfa {page}/{pages}", { page: at, pages })}
          </span>
          <Button variant="secondary" size="sm" disabled={at === 1} onClick={() => setPage(at - 1)}>
            {t("Önceki")}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={at === pages}
            onClick={() => setPage(at + 1)}
          >
            {t("Sonraki")}
          </Button>
        </div>
      )}
    </>
  );
}
