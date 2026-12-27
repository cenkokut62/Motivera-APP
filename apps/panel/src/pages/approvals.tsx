import { t } from "@motivera/ui/i18n";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Page,
  Tabs,
  TabsList,
  Switch,
  TabsTrigger,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import { Check, Download, X } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { useAskedRecord } from "../lib/asked-record";
import { useSignedUrls } from "../lib/chat";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { useWaitingChanged, waitingChanged } from "../lib/waiting";
import { AdvanceDocuments } from "./advance-documents";
import { type ChatTask, ChatTaskDetail } from "./chat-tasks";
import { type Task, TaskDialog } from "./flow-tasks";
import { type IbanWaiting, IbanDetail } from "./iban-section";
import { own } from "./payroll-section";
import { Thread, useMessages } from "./request-thread";
import {
  IBAN,
  PDF,
  Facts,
  Path,
  type RequestDetail,
  Rules,
  Section,
  Split,
  dateTime,
  dayOnly,
  labelOf,
  pathSteps,
  recordPdf,
  textOf,
  trDay,
  useRequest,
} from "./request-view";
import { requestState } from "./request-state";

interface Approval {
  id: string;
  run_id: string;
  flow_name: string;
  subject_name: string | null;
  requested_at: string;
  input: Record<string, unknown> | null;
}

interface Decision {
  id: string;
  run_id: string;
  flow_name: string;
  subject_name: string | null;
  decision: "approved" | "rejected";
  note: string | null;
  decided_at: string;
}

type Item =
  | { key: string; kind: "approval"; name: string; title: string; approval: Approval }
  | { key: string; kind: "task"; name: string; title: string; task: Task }
  | { key: string; kind: "iban"; name: string; title: string; iban: IbanWaiting }
  | { key: string; kind: "chat"; name: string; title: string; chat: ChatTask };

/** Hours left to decide; negative is late. */
const hoursLeft = (due: string | null | undefined) =>
  !due ? undefined : (Date.parse(due) - Date.now()) / 3_600_000;

function dueText(hours: number): string {
  if (hours < 0) return t("Süresi geçti");
  if (hours < 24) return t("{n} saat kaldı", { n: Math.max(1, Math.round(hours)) });
  return t("{n} gün kaldı", { n: Math.round(hours / 24) });
}

function Due({ at }: { at: string | null | undefined }) {
  const hours = hoursLeft(at);
  if (hours === undefined) return null;
  return (
    <span
      className={cn("text-xs tabular-nums", hours < 24 ? "text-warning" : "text-foreground-muted")}
    >
      {dueText(hours)}
    </span>
  );
}

/** /:slug/onaylar — what waits for the signed-in person: decisions, flow tasks, IBAN changes. */
export function ApprovalsPage() {
  const panel = usePanel();
  const [approvals, setApprovals] = useState<Approval[] | null>();
  const [tasks, setTasks] = useState<Task[] | null>();
  const [ibans, setIbans] = useState<IbanWaiting[]>();
  const [chatTasks, setChatTasks] = useState<ChatTask[]>([]);
  const [dues, setDues] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<{ approval_id: string; avatar_path: string }[]>([]);
  const photoUrls = useSignedUrls(
    "avatars",
    photos.map((p) => p.avatar_path),
  );
  const [box, setBox] = useState<"waiting" | "decided">("waiting");
  const [kind, setKind] = useState<"all" | Item["kind"]>("all");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string>();
  const [open, setOpen] = useState(false);
  const [marked, setMarked] = useState<string[]>([]);
  // The dialog holds its own records: the list may refresh while it is open.
  const [deciding, setDeciding] = useState<{ items: Approval[]; approve: boolean }>();
  const [answering, setAnswering] = useState<Task>();

  const reload = useCallback(() => {
    supabase.rpc("my_approvals", { p_tenant_id: panel.tenantId }).then(({ data, error }) => {
      setApprovals(error ? null : (data as unknown as Approval[]));
    });
    supabase.rpc("my_tasks", { p_tenant_id: panel.tenantId }).then(({ data, error }) => {
      setTasks(error ? null : (data as unknown as Task[]));
    });
    // A firm without chat, or a failure, leaves the box without chat tasks.
    if (panel.features.has("chat"))
      supabase.rpc("chat_my_tasks", { p_tenant_id: panel.tenantId }).then(({ data }) => {
        setChatTasks((data as ChatTask[] | null) ?? []);
      });
    supabase.rpc("iban_requests", { p_tenant_id: panel.tenantId }).then(({ data }) => {
      setIbans((data as IbanWaiting[] | null) ?? []);
    });
    supabase.rpc("my_approval_dues", { p_tenant_id: panel.tenantId }).then(({ data }) => {
      setDues(
        Object.fromEntries(
          ((data ?? []) as { id: string; due_at: string }[]).map((d) => [d.id, d.due_at]),
        ),
      );
    });
    // Only for cards the approver may see; a failure leaves the initials.
    supabase
      .rpc("approval_photos", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setPhotos((data as typeof photos | null) ?? []));
  }, [panel.tenantId, panel.features]);
  useEffect(reload, [reload, panel.revision]);
  useWaitingChanged(reload);

  const nobody = t("Kişi belirtilmemiş");
  const all: Item[] = [
    ...(approvals ?? []).map((a): Item => ({
      key: `a:${a.id}`,
      kind: "approval",
      name: a.subject_name ?? nobody,
      title: a.flow_name,
      approval: a,
    })),
    ...(tasks ?? []).map((task): Item => ({
      key: `t:${task.id}`,
      kind: "task",
      name: task.subject_name ?? task.flow_name ?? nobody,
      title: task.title,
      task,
    })),
    ...chatTasks.map((chat): Item => ({
      key: `c:${chat.id}`,
      kind: "chat",
      name: chat.from_name ?? nobody,
      title: chat.title,
      chat,
    })),
    ...(ibans ?? []).map((iban): Item => ({
      key: `i:${iban.id}`,
      kind: "iban",
      name: iban.name,
      title: t("IBAN değişikliği"),
      iban,
    })),
  ];
  const shown = all.filter(
    (i) =>
      (kind === "all" || (i.kind === "chat" ? kind === "task" : i.kind === kind)) &&
      `${i.name} ${i.title}`
        .toLocaleLowerCase(dateTime.resolvedOptions().locale)
        .includes(query.toLocaleLowerCase(dateTime.resolvedOptions().locale)),
  );
  const loaded = approvals !== undefined && tasks !== undefined && ibans !== undefined;

  // The first record is picked once; after that a record that leaves the list is not
  // silently replaced by another person's.
  const first = loaded ? shown[0]?.key : undefined;
  useEffect(() => {
    if (first) setPicked((p) => p ?? first);
  }, [first]);
  const item = shown.find((i) => i.key === picked);
  // A notification about a message leads here with the request's id.
  useAskedRecord(
    loaded
      ? (runId) => {
          const asked = (approvals ?? []).find((a) => a.run_id === runId);
          if (asked) {
            setBox("waiting");
            setKind("all");
            setQuery("");
            setPicked(`a:${asked.id}`);
            setOpen(true);
          }
          return true;
        }
      : undefined,
  );
  const bulk = (approvals ?? []).filter((a) => marked.includes(a.id));

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (box !== "waiting" || deciding || answering) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, textarea, select, [role=dialog]")) return;
      const at = shown.findIndex((i) => i.key === picked);
      const k = e.key.toLowerCase();
      if (k === "j" || k === "k") {
        const next = shown[Math.min(Math.max(at + (k === "j" ? 1 : -1), 0), shown.length - 1)];
        if (next) setPicked(next.key);
      }
      const current = shown[at];
      if (current?.kind === "approval" && (k === "o" || k === "r")) {
        e.preventDefault();
        setDeciding({ items: [current.approval], approve: k === "o" });
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const photoOf = (i: Item) =>
    i.kind === "approval"
      ? photoUrls(photos.find((p) => p.approval_id === i.approval.id)?.avatar_path)
      : undefined;

  return (
    <Page
      title={t("Onay kutusu")}
      actions={<Delegation />}
      description={t(
        "Kararınızı ya da yanıtınızı bekleyen işler. Liste kendiliğinden güncellenir.",
      )}
    >
      {(approvals === null || tasks === null) && (
        <Alert title={t("Onaylar yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      )}
      <Tabs className="self-start" value={box} onValueChange={(v) => setBox(v as typeof box)}>
        <TabsList aria-label={t("Görünüm")} className="w-auto self-start">
          <TabsTrigger value="waiting">{t("Bekleyen ({n})", { n: all.length })}</TabsTrigger>
          <TabsTrigger value="decided">{t("Verdiğim kararlar")}</TabsTrigger>
        </TabsList>
      </Tabs>
      {box === "decided" ? (
        <Decisions />
      ) : !loaded ? (
        <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
      ) : all.length === 0 && approvals && tasks ? (
        <EmptyState
          illustration="inbox"
          title={t("Bekleyen onay yok")}
          description={t("Onayınıza gelen işler burada görünür.")}
        />
      ) : (
        <Split
          open={open}
          onBack={() => setOpen(false)}
          list={
            <>
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("Kişi ya da konu ara")}
                aria-label={t("Kişi ya da konu ara")}
              />
              <Tabs value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
                <TabsList aria-label={t("Tür")}>
                  <TabsTrigger value="all" className="flex-1">
                    {t("Tümü")}
                  </TabsTrigger>
                  <TabsTrigger value="approval" className="flex-1">
                    {t("Onay")}
                  </TabsTrigger>
                  <TabsTrigger value="task" className="flex-1">
                    {t("Görev")}
                  </TabsTrigger>
                  <TabsTrigger value="iban" className="flex-1">
                    {IBAN}
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              {bulk.length > 0 && (
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span>{t("{n} seçili", { n: bulk.length })}</span>
                  <Button size="sm" onClick={() => setDeciding({ items: bulk, approve: true })}>
                    <Check />
                    {t("Seçilenleri onayla")}
                  </Button>
                </div>
              )}
              <ul className="flex flex-col divide-y divide-border">
                {shown.map((i) => (
                  <li key={i.key} className="flex items-center gap-3">
                    {i.kind === "approval" ? (
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        aria-label={t("{name} seç", { name: i.name })}
                        checked={marked.includes(i.approval.id)}
                        onChange={(e) =>
                          setMarked(
                            e.target.checked
                              ? [...marked, i.approval.id]
                              : marked.filter((m) => m !== i.approval.id),
                          )
                        }
                      />
                    ) : (
                      <span className="size-4" />
                    )}
                    <button
                      type="button"
                      aria-current={picked === i.key}
                      onClick={() => {
                        setPicked(i.key);
                        setOpen(true);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 border-l-2 border-transparent py-3 pl-3 text-left text-sm aria-[current=true]:border-primary"
                    >
                      <Avatar name={i.name} id={i.name} size={36} src={photoOf(i)} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium">{i.name}</span>
                        <span className="truncate text-[0.8125rem] text-foreground-muted">
                          {i.title}
                        </span>
                      </span>
                      <Due
                        at={
                          i.kind === "approval"
                            ? dues[i.approval.id]
                            : i.kind === "task"
                              ? i.task.due_at
                              : i.kind === "chat" && i.chat.due_on
                                ? `${i.chat.due_on}T23:59:00`
                                : undefined
                        }
                      />
                    </button>
                  </li>
                ))}
              </ul>
              {shown.length === 0 && (
                <p className="text-sm text-foreground-muted">{t("Sonuç yok.")}</p>
              )}
              <p className="text-xs text-foreground-muted max-lg:hidden">
                {t("J ve K: gezin · O: onayla · R: reddet")}
              </p>
            </>
          }
          detail={
            !item ? (
              <p className="text-sm text-foreground-muted">
                {picked && !all.some((i) => i.key === picked)
                  ? t("Bu iş artık bekleyenler arasında değil. Listeden başka bir iş seçin.")
                  : t("Listeden bir iş seçin.")}
              </p>
            ) : item.kind === "approval" ? (
              <ApprovalDetail
                key={item.key}
                approval={item.approval}
                photo={photoOf(item)}
                due={dues[item.approval.id]}
                onDecide={(approve) => setDeciding({ items: [item.approval], approve })}
              />
            ) : item.kind === "task" ? (
              <>
                <header className="flex flex-wrap items-center gap-3">
                  <div className="flex min-w-0 flex-1 basis-56 flex-col">
                    <h2 className="font-heading text-xl font-semibold">{item.task.title}</h2>
                    <p className="text-sm text-foreground-muted">
                      {[
                        item.task.flow_name,
                        item.task.subject_name,
                        t("Son gün {date}", {
                          date: dateTime.format(new Date(item.task.due_at)),
                        }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <Button onClick={() => setAnswering(item.task)}>
                    <Check />
                    {item.task.kind === "ask" ? t("Yanıtla") : t("Tamamladım")}
                  </Button>
                </header>
                <p className="whitespace-pre-line text-sm">
                  {item.task.note ??
                    (item.task.kind === "ask"
                      ? t("Sizden bilgi isteniyor.")
                      : t("Sizden bir işlem bekleniyor."))}
                </p>
              </>
            ) : item.kind === "chat" ? (
              <ChatTaskDetail key={item.key} task={item.chat} onDone={reload} />
            ) : (
              <IbanDetail key={item.key} item={item.iban} onDone={reload} />
            )
          }
        />
      )}
      {answering && (
        <TaskDialog
          task={answering}
          onClose={() => setAnswering(undefined)}
          onDone={() => {
            setAnswering(undefined);
            reload();
          }}
        />
      )}
      {deciding && (
        <DecideDialog
          items={deciding.items}
          approve={deciding.approve}
          onClose={() => setDeciding(undefined)}
          onDone={() => {
            const done = new Set(deciding.items.map((i) => `a:${i.id}`));
            const at = shown.findIndex((i) => i.key === picked);
            const rest = shown.filter((i) => !done.has(i.key));
            if (picked && done.has(picked)) setPicked(rest[Math.min(at, rest.length - 1)]?.key);
            setMarked((m) => m.filter((id) => !deciding.items.some((i) => i.id === id)));
            setDeciding(undefined);
            setOpen(false);
            reload();
          }}
        />
      )}
    </Page>
  );
}

function ApprovalDetail({
  approval,
  photo,
  due,
  onDecide,
}: {
  approval: Approval;
  photo: string | undefined;
  due: string | undefined;
  onDecide: (approve: boolean) => void;
}) {
  const panel = usePanel();
  const request = useRequest(approval.run_id);
  const [view, setView] = useState("request");
  const detail = request?.detail;
  const decider = detail?.decider;
  const name = approval.subject_name ?? t("Kişi belirtilmemiş");
  const steps = request ? pathSteps(request.events, detail?.approvals, detail?.upcoming) : [];
  const previous = decider?.previous ?? [];
  const { messages, reload: reloadMessages } = useMessages(
    detail?.can_message ? approval.run_id : undefined,
  );

  return (
    <>
      <header className="flex flex-wrap items-center gap-3">
        <Avatar name={name} id={name} size={48} src={photo} />
        <div className="flex min-w-0 flex-1 basis-56 flex-col">
          <h2 className="font-heading text-xl font-semibold">{approval.flow_name}</h2>
          <p className="text-sm text-foreground-muted">
            {[
              name,
              decider?.position,
              decider?.department,
              dateTime.format(new Date(approval.requested_at)),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={!request}
            onClick={() =>
              void recordPdf(
                panel.tenantId,
                panel.tenantName,
                approval.flow_name,
                [
                  [t("Talep eden"), name],
                  [t("Gönderildi"), dateTime.format(new Date(approval.requested_at))],
                  ...Object.entries(approval.input ?? {}).map(([k, v]): [string, string] => [
                    labelOf(detail, k),
                    textOf(v, k, detail),
                  ]),
                ],
                steps,
                [name, t("Onaylayan")],
              )
            }
          >
            <Download />
            {PDF}
          </Button>
          <Button variant="secondary" onClick={() => onDecide(false)}>
            <X />
            {t("Reddet")}
          </Button>
          <Button onClick={() => onDecide(true)}>
            <Check />
            {t("Onayla")}
          </Button>
        </div>
      </header>
      {request?.failed && (
        <Alert title={t("Ayrıntılar yüklenemedi")}>{t("Daha sonra tekrar deneyin.")}</Alert>
      )}
      {steps.length > 0 && <Path steps={steps} aside={<Due at={due} />} />}
      {decider && (
        <Tabs className="self-start" value={view} onValueChange={setView}>
          <TabsList aria-label={t("Ayrıntı")} className="w-auto self-start">
            <TabsTrigger value="request">{t("Talep")}</TabsTrigger>
            <TabsTrigger value="past">
              {t("Önceki talepler ({n})", { n: previous.length })}
            </TabsTrigger>
            {detail?.can_message && (
              <TabsTrigger value="talk">{t("Yazışma ({n})", { n: messages.length })}</TabsTrigger>
            )}
          </TabsList>
        </Tabs>
      )}
      {view === "talk" ? (
        <Thread
          runId={approval.run_id}
          messages={messages}
          onSent={reloadMessages}
          canWrite={!!detail?.can_write}
        />
      ) : view === "request" ? (
        <div className="flex flex-col gap-5">
          <Facts detail={detail} input={approval.input} />
          <Rules rules={detail?.rules ?? []} />
          {decider && decider.team_off.length > 0 && (
            <Section title={t("Aynı tarihlerde ekipte izinli")}>
              <ul className="flex flex-wrap gap-4 text-sm">
                {decider.team_off.map((p, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <Avatar name={p.name} id={p.name} size={28} />
                    <span>
                      {p.name}
                      <span className="text-foreground-muted">
                        {" "}
                        {trDay(p.from)} – {trDay(p.to)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {detail?.budget && <Budget budget={detail.budget} />}
          <AdvanceDocuments id={approval.id} />
        </div>
      ) : previous.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t("Bu türde daha önce talebi yok.")}</p>
      ) : (
        <>
          <dl className="flex flex-wrap gap-x-10 gap-y-3">
            {[
              [previous.length, t("son talep")],
              [previous.filter((p) => p.outcome === "approved").length, t("onaylanan")],
              [previous.filter((p) => p.outcome === "rejected").length, t("reddedilen")],
            ].map(([n, label]) => (
              <div key={label} className="flex flex-col-reverse">
                <dt className="text-[0.8125rem] text-foreground-muted">{label}</dt>
                <dd className="font-heading text-3xl font-semibold tabular-nums">{n}</dd>
              </div>
            ))}
          </dl>
          <ul className="flex flex-col divide-y divide-border border-t border-border">
            {previous.map((p, i) => {
              const state = requestState(p);
              return (
                <li key={i} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <span className="flex min-w-0 flex-col">
                    <span className="font-medium">{dayOnly.format(new Date(p.started_at))}</span>
                    <span className="truncate text-foreground-muted">
                      {Object.entries(p.input ?? {})
                        .map(([k, v]) => textOf(v, k, detail))
                        .join(" · ")}
                    </span>
                  </span>
                  <Badge tone={state.tone}>{state.label}</Badge>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </>
  );
}

const lira = new Intl.NumberFormat(dateTime.resolvedOptions().locale, {
  style: "currency",
  currency: "TRY",
});
const month = new Intl.DateTimeFormat(dateTime.resolvedOptions().locale, {
  month: "long",
  year: "numeric",
});

function Budget({ budget }: { budget: NonNullable<RequestDetail["budget"]> }) {
  const share = (n: number) => `${Math.min(100, (n / Math.max(budget.budget, 1)) * 100)}%`;
  const over = budget.spent + budget.this > budget.budget;
  return (
    <Section title={t("Bölüm bütçesi, {month}", { month: month.format(new Date(budget.month)) })}>
      <div aria-hidden className="flex h-2 overflow-hidden rounded-full bg-surface-muted">
        <div className="shrink-0 bg-primary" style={{ width: share(budget.spent) }} />
        <div
          className={over ? "bg-warning" : "bg-primary/40"}
          style={{ width: share(budget.this) }}
        />
      </div>
      <p className="text-sm text-foreground-muted">
        {t("Kullanılan {used}, bu talep {this}, bütçe {total}.", {
          used: lira.format(budget.spent),
          this: lira.format(budget.this),
          total: lira.format(budget.budget),
        })}
        {over && <span className="text-warning"> {t("Bütçe aşılıyor.")}</span>}
      </p>
    </Section>
  );
}

/** "I am away": new approvals and tasks go to the deputy on the card. */
function Delegation() {
  const panel = usePanel();
  const [state, setState] = useState<{ deputy: string | null; on: boolean } | null>();
  const load = useCallback(() => {
    supabase
      .rpc("my_delegation", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setState(data as unknown as typeof state));
  }, [panel.tenantId]);
  useEffect(load, [load]);
  if (!state) return null;
  if (!state.deputy && !state.on)
    return (
      <p className="text-sm text-foreground-muted">
        {t("İzindeyken devredebilmek için kartınızda vekil tanımlı olmalı.")}
      </p>
    );

  async function toggle(on: boolean) {
    const { error } = await supabase.rpc("set_delegation", {
      p_tenant_id: panel.tenantId,
      p_on: on,
    });
    if (error) toast.error(t("Kaydedilemedi"));
    else
      toast.success(on ? t("Devir açıldı") : t("Devir kapatıldı"), {
        description: on
          ? t("Yeni onay ve görevler {name} kişisine gider. Bekleyenler sizde kalır.", {
              name: state!.deputy ?? "",
            })
          : undefined,
      });
    load();
  }

  return (
    <label className="flex items-center gap-2 text-sm">
      <Switch checked={state.on} onCheckedChange={(on) => void toggle(on)} />
      {state.deputy
        ? t("İzindeyim, {name} kişisine devret", { name: state.deputy })
        : t("İzindeyim, vekilime devret")}
    </label>
  );
}

/** What the signed-in person decided, with their own note. */
function Decisions() {
  const panel = usePanel();
  const [items, setItems] = useState<Decision[] | null>();
  useEffect(() => {
    supabase.rpc("my_decisions", { p_tenant_id: panel.tenantId }).then(({ data, error }) => {
      setItems(error ? null : (data as unknown as Decision[]));
    });
  }, [panel.tenantId]);
  if (items === undefined)
    return <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>;
  if (items === null)
    return (
      <Alert title={t("Kararlar yüklenemedi")}>
        {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
      </Alert>
    );
  if (items.length === 0)
    return <p className="text-sm text-foreground-muted">{t("Henüz karar vermediniz.")}</p>;

  async function print(d: Decision) {
    const { data } = await supabase.rpc("request_detail", { p_run_id: d.run_id });
    const detail = (data as unknown as RequestDetail | null) ?? undefined;
    const name = d.subject_name ?? t("Kişi belirtilmemiş");
    await recordPdf(
      panel.tenantId,
      panel.tenantName,
      t("Onay kararı"),
      [
        [t("Talep eden"), name],
        [t("Konu"), d.flow_name],
        [t("Karar"), d.decision === "approved" ? t("Onaylandı") : t("Reddedildi")],
        [t("Tarih"), dateTime.format(new Date(d.decided_at))],
        ...Object.entries(detail?.input ?? {}).map(([k, v]): [string, string] => [
          labelOf(detail, k),
          textOf(v, k, detail),
        ]),
      ],
      [],
      [name, t("Onaylayan")],
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border border-t border-border">
      {items.map((d) => {
        const name = d.subject_name ?? t("Kişi belirtilmemiş");
        return (
          <li
            key={d.id}
            className="grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-1 py-3 text-sm lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)_8rem_12rem_auto]"
          >
            <Avatar name={name} id={name} size={36} />
            <span className="font-medium">{name}</span>
            <span className="max-lg:col-start-2">{d.flow_name}</span>
            <span className="text-foreground-muted max-lg:col-start-2">
              {d.note ?? t("Not yok")}
            </span>
            <span className="max-lg:col-start-2">
              <Badge tone={d.decision === "approved" ? "success" : "danger"}>
                {d.decision === "approved" ? t("Onayladınız") : t("Reddettiniz")}
              </Badge>
            </span>
            <span className="text-foreground-muted max-lg:col-start-2">
              {dateTime.format(new Date(d.decided_at))}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="max-lg:col-start-3 max-lg:row-start-1"
              aria-label={t("{name} kararını PDF indir", { name })}
              onClick={() => void print(d)}
            >
              <Download />
              {PDF}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

function DecideDialog({
  items,
  approve,
  onClose,
  onDone,
}: {
  items: Approval[];
  approve: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // What is still to be decided: after a partial failure only the failed ones are sent again.
  const [left, setLeft] = useState(items);
  const single = left.length === 1 ? left[0] : undefined;
  const who = (a: Approval) => `${a.flow_name}${a.subject_name ? ` · ${a.subject_name}` : ""}`;

  async function save() {
    if (comment.length > 500) return setError(t("Açıklama en fazla 500 karakter olabilir"));
    setBusy(true);
    let done = 0;
    const gone: Approval[] = [];
    const failed: Approval[] = [];
    // One by one, so that a refusal names the request it belongs to.
    for (const item of left) {
      const { error: e } = await supabase.rpc("decide_approval", {
        p_approval_id: item.id,
        p_approve: approve,
        p_comment: comment.trim() || undefined,
      });
      // 22023: already decided or the request moved on.
      if (!e) done += 1;
      else if (e.code === "22023") gone.push(item);
      else failed.push(item);
    }
    setBusy(false);
    waitingChanged();
    if (gone.length > 0)
      toast.error(t("Bu iş artık onay beklemiyor"), { description: gone.map(who).join(", ") });
    if (failed.length > 0) {
      setLeft(failed);
      setError(
        single
          ? t("Karar kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.")
          : t("Şunlar kaydedilemedi: {list}", { list: failed.map(who).join(", ") }),
      );
      return;
    }
    if (done > 0)
      toast.success(approve ? t("Onaylandı") : t("Reddedildi"), {
        description: single ? single.flow_name : t("{n} talep", { n: done }),
      });
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        icon={approve ? Check : X}
        title={approve ? t("Onaylıyor musunuz?") : t("Reddediyor musunuz?")}
        description={left.map(who).join(", ")}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button
              type="submit"
              form="decide-form"
              variant={approve ? "primary" : "danger"}
              disabled={busy}
            >
              {busy ? t("Kaydediliyor…") : approve ? t("Onayla") : t("Reddet")}
            </Button>
          </>
        }
      >
        {single && <AdvanceDocuments id={single.id} />}
        <form id="decide-form" noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="flex flex-wrap gap-2">
            {[t("Uygundur."), t("Tarih değişirse tekrar bakalım."), t("Belge eksik.")].map(
              (note) => (
                <Button
                  key={note}
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setComment(note)}
                >
                  {note}
                </Button>
              ),
            )}
          </div>
          <Field label={t("Açıklama (isteğe bağlı)")}>
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                maxLength={500}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            )}
          </Field>
          <p className="text-sm text-foreground-muted">
            {t("Kararınız geri alınamaz. Açıklamayı yalnızca akış yöneticileri görür.")}
          </p>
        </form>
      </DialogContent>
    </Dialog>
  );
}
