import { useSearchParams } from "react-router";
import { t } from "@motivera/ui/i18n";
import { contentProblem } from "@motivera/shared";
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Page,
  Textarea,
  toast,
  Block,
  blockBodyClass,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@motivera/ui";
import {
  Bell,
  CalendarDays,
  Check,
  Copy,
  Download,
  Plus,
  TriangleAlert,
  Undo2,
} from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { useWaitingChanged, waitingChanged } from "../lib/waiting";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { useAskedRecord } from "../lib/asked-record";
import { supabase } from "../lib/supabase";
import { type MyRequest, requestState } from "./request-state";
import { docPath, fileProblem } from "./documents";
import { RequestFields } from "./request-fields";
import { type FormField, cleanValues } from "./request-form";
import { own } from "./payroll-section";
import { AdvanceDocuments } from "./advance-documents";
import { timelineText } from "./request-timeline";
import {
  PDF,
  Facts,
  Path,
  Rules,
  Section,
  Split,
  calendarFile,
  dateTime,
  isFilePath,
  labelOf,
  pathSteps,
  rangeOf,
  recordPdf,
  saveFile,
  textOf,
  useRequest,
} from "./request-view";
import { type Draft, useCheck, useDraft } from "./request-draft";
import { Thread, useMessages } from "./request-thread";

interface RequestFlow {
  flow_id: string;
  name: string;
  form: { fields: FormField[] };
  defaults: Record<string, unknown>;
}
interface Exception {
  id: string;
  flow_name: string;
  violations: { id: string; label: string; detail?: unknown }[];
  due_at: string;
}
/** The server\'s own wording, searched for and not shown. */
const NO_APPROVER = "onaylayıcı bulunamadı"; // i18n-stored

/** /:slug/talepler — the signed-in person's own requests and the form to open one (doc §9). */
export function RequestsPage() {
  const panel = usePanel();
  const [flows, setFlows] = useState<RequestFlow[]>([]);
  const [items, setItems] = useState<MyRequest[] | null>();
  const [exceptions, setExceptions] = useState<Exception[]>([]);
  const [answering, setAnswering] = useState<Exception>();
  const [form, setForm] = useState<{ flow: RequestFlow; draft?: Draft }>();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [documentFor, setDocumentFor] = useState<string>();
  const [withdrawing, setWithdrawing] = useState<MyRequest>();
  const [tab, setTab] = useState<"all" | "open" | "done">("all");
  const [picked, setPicked] = useState<string>();
  const [open, setOpen] = useState(false);
  const reload = useCallback(() => {
    supabase.rpc("my_requests", { p_tenant_id: panel.tenantId }).then(({ data, error }) => {
      setItems(error ? null : (data as unknown as MyRequest[]));
    });
    supabase
      .rpc("my_exceptions", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setExceptions((data as unknown as Exception[]) ?? []));
    supabase
      .from("request_drafts")
      .select("id, flow_id, input, updated_at")
      .eq("tenant_id", panel.tenantId)
      .order("updated_at", { ascending: false })
      .then(({ data }) => setDrafts((data as unknown as Draft[] | null) ?? []));
  }, [panel.tenantId]);
  useEffect(() => {
    reload();
    supabase
      .rpc("request_flows", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setFlows((data as unknown as RequestFlow[]) ?? []));
  }, [reload, panel.tenantId]);
  useWaitingChanged(reload);
  useAskedRecord(
    items
      ? (id) => {
          const asked = items.some((r) => r.id === id);
          if (asked) {
            setTab("all");
            setPicked(id);
            setOpen(true);
          }
          return asked;
        }
      : undefined,
  );
  // An announcement links straight to a request form.
  const [params, setParams] = useSearchParams();
  const wanted = params.get("yeni");
  useEffect(() => {
    const flow = wanted && flows.find((f) => f.flow_id === wanted);
    if (!flow) return;
    setForm({ flow });
    setParams(
      (p) => {
        p.delete("yeni");
        return p;
      },
      { replace: true },
    );
  }, [wanted, flows, setParams]);
  const shown = (items ?? []).filter((r) => tab === "all" || (tab === "open") === !r.ended_at);
  const item = shown.find((r) => r.id === picked) ?? shown[0];

  return (
    <Page title={t("Taleplerim")} description={t("Açtığınız taleplerin nerede olduğunu görün.")}>
      {flows.length > 0 && (
        <section aria-labelledby="new-request" className="flex flex-col gap-3">
          <div>
            <h2 id="new-request" className="font-heading text-base font-semibold">
              {t("Yeni talep aç")}
            </h2>
            <p className="text-sm text-foreground-muted">
              {t("Bir tür seçin; şartlar ve onaylayan, göndermeden önce görünür.")}
            </p>
          </div>
          <div className="grid gap-x-8 border-y border-border sm:grid-cols-2 xl:grid-cols-4">
            {flows.map((f) => (
              <button
                key={f.flow_id}
                type="button"
                onClick={() => setForm({ flow: f })}
                className="group flex items-center gap-3 py-4 text-left text-sm focus-visible:outline-2 focus-visible:outline-primary"
              >
                <MODULE_ICONS.talepler className="size-5 shrink-0 text-foreground-muted" />
                <span className="min-w-0 flex-1 font-medium group-hover:text-primary">
                  {f.name}
                </span>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground">
                  <Plus className="size-4" />
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      {drafts.some((d) => flows.some((f) => f.flow_id === d.flow_id)) && (
        <section aria-labelledby="drafts" className="flex flex-col gap-2">
          <h2 id="drafts" className="font-heading text-base font-semibold">
            {t("Taslaklar")}
          </h2>
          <ul className="flex flex-col divide-y divide-border border-y border-border">
            {drafts.map((d) => {
              const flow = flows.find((f) => f.flow_id === d.flow_id);
              if (!flow) return null;
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <span className="flex min-w-0 flex-1 basis-48 flex-col">
                    <span className="font-medium">{flow.name}</span>
                    <span className="text-[0.8125rem] text-foreground-muted">
                      {dateTime.format(new Date(d.updated_at))}
                    </span>
                  </span>
                  <Button variant="secondary" size="sm" onClick={() => setForm({ flow, draft: d })}>
                    {t("Devam et")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      const { error } = await supabase
                        .from("request_drafts")
                        .delete()
                        .eq("id", d.id);
                      if (error) toast.error(t("Taslak silinemedi"));
                      else reload();
                    }}
                  >
                    {t("Taslağı sil")}
                  </Button>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-foreground-muted">
            {t("Taslaklar 30 gün dokunulmazsa silinir. Dosya ve onay kutuları saklanmaz.")}
          </p>
        </section>
      )}
      {exceptions.map((x) => (
        <Block
          key={x.id}
          icon={TriangleAlert}
          title={t("{flow_name}: şartlar sağlanmıyor", { flow_name: x.flow_name })}
          note={t("{date} tarihine kadar karar vermezseniz talep reddedilir.", {
            date: dateTime.format(new Date(x.due_at)),
          })}
          bodyClassName={blockBodyClass}
        >
          <ul className="flex flex-col gap-1 text-sm">
            {x.violations.map((v) => (
              <li key={v.id}>
                {v.label}
                {v.detail !== undefined && v.detail !== null && (
                  <span className="text-foreground-muted">
                    {" "}
                    ({t("değeriniz: {value}", { value: String(v.detail) })})
                  </span>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setAnswering(x)}>{t("Gerekçemle istisna iste")}</Button>
            <Button
              variant="secondary"
              onClick={async () => {
                const { error } = await supabase.rpc("answer_exception", {
                  p_id: x.id,
                  p_request: false,
                });
                if (error) toast.error(error.message);
                else reload();
              }}
            >
              {t("Vazgeç")}
            </Button>
          </div>
        </Block>
      ))}
      {items === null && (
        <Alert title={t("Talepler yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      )}
      {items === undefined && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
      {items?.length === 0 && (
        <EmptyState
          illustration="inbox"
          title={t("Henüz talebiniz yok")}
          description={
            flows.length > 0
              ? t("Yukarıdan bir tür seçerek ilk talebinizi açabilirsiniz.")
              : t("Firmanız henüz bir talep türü yayınlamamış.")
          }
        />
      )}
      {items && items.length > 0 && (
        <Split
          open={open}
          onBack={() => setOpen(false)}
          list={
            <>
              <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
                <TabsList aria-label={t("Durum")}>
                  <TabsTrigger value="all">{t("Tümü")}</TabsTrigger>
                  <TabsTrigger value="open">{t("Süreçte")}</TabsTrigger>
                  <TabsTrigger value="done">{t("Sonuçlanan")}</TabsTrigger>
                </TabsList>
              </Tabs>
              <ul className="flex flex-col divide-y divide-border">
                {shown.map((r) => {
                  const s = requestState(r);
                  return (
                    <li key={r.id} data-record={r.id}>
                      <button
                        type="button"
                        aria-current={item?.id === r.id}
                        onClick={() => {
                          setPicked(r.id);
                          setOpen(true);
                        }}
                        className="flex w-full items-center gap-3 border-l-2 border-transparent py-3 pl-3 text-left text-sm aria-[current=true]:border-primary"
                      >
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate font-medium">{r.flow_name}</span>
                          <span className="text-[0.8125rem] text-foreground-muted">
                            {dateTime.format(new Date(r.started_at))}
                          </span>
                        </span>
                        <Badge tone={s.tone}>{s.label}</Badge>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {shown.length === 0 && (
                <p className="text-sm text-foreground-muted">{t("Sonuç yok.")}</p>
              )}
            </>
          }
          detail={
            item ? (
              <RequestDetailView
                key={item.id}
                item={item}
                flows={flows}
                onWithdraw={() => setWithdrawing(item)}
                onSimilar={(flow) => setForm({ flow })}
              />
            ) : null
          }
        />
      )}
      {withdrawing && (
        <WithdrawDialog
          item={withdrawing}
          onClose={() => {
            setWithdrawing(undefined);
            waitingChanged();
            reload();
          }}
        />
      )}
      {answering && (
        <ExceptionDialog
          item={answering}
          onClose={() => setAnswering(undefined)}
          onDone={() => {
            setAnswering(undefined);
            reload();
          }}
        />
      )}
      {form && (
        <RequestDialog
          flow={form.flow}
          draft={form.draft}
          onClose={(saved) => {
            setForm(undefined);
            void saved.then(reload);
          }}
          onDone={(documentFor) => {
            setForm(undefined);
            setDocumentFor(documentFor);
            setPicked(undefined);
            reload();
          }}
        />
      )}
      {documentFor && (
        <Dialog open onOpenChange={(o) => !o && setDocumentFor(undefined)}>
          <DialogContent
            icon={MODULE_ICONS.talepler}
            title={t("Belge gerekiyor")}
            description={t("Talebiniz gönderildi. Belgeyi şimdi ya da süresi içinde ekleyin.")}
          >
            <AdvanceDocuments id={documentFor} />
          </DialogContent>
        </Dialog>
      )}
    </Page>
  );
}

function RequestDetailView({
  item,
  flows,
  onWithdraw,
  onSimilar,
}: {
  item: MyRequest;
  flows: RequestFlow[];
  onWithdraw: () => void;
  onSimilar: (flow: RequestFlow) => void;
}) {
  const panel = usePanel();
  const request = useRequest(item.id);
  const detail = request?.detail;
  const state = requestState(item);
  const steps = request ? pathSteps(request.events, detail?.approvals, detail?.upcoming) : [];
  const flow = flows.find((f) => f.flow_id === detail?.flow_id);
  const range = item.outcome === "approved" ? rangeOf(detail?.input) : undefined;
  const sent = dateTime.format(new Date(item.started_at));

  const { messages, reload: reloadMessages } = useMessages(
    detail?.can_message ? item.id : undefined,
  );
  const [reminded, setReminded] = useState(false);

  async function remind() {
    const { error } = await supabase.rpc("remind_request", { p_run_id: item.id });
    if (error) return toast.error(t("Hatırlatma gönderilemedi"));
    setReminded(true);
    toast.success(t("Hatırlatma gönderildi"));
  }

  /** The same answers in a new form; files and consents are given again. */
  function similar() {
    if (!flow || !detail) return;
    const again = Object.entries(detail.input ?? {}).filter(([key, v]) => {
      const type = detail.fields.find((f) => f.key === key)?.type;
      return (
        type && type !== "file" && type !== "consent" && type !== "expense_lines" && !isFilePath(v)
      );
    });
    onSimilar({ ...flow, defaults: { ...flow.defaults, ...Object.fromEntries(again) } });
  }

  return (
    <>
      <header className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 basis-56 flex-col">
          <h2 className="font-heading text-xl font-semibold">{item.flow_name}</h2>
          <p className="text-sm text-foreground-muted">
            {state.label} · {sent}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {detail?.can_remind && !reminded && (
            <Button variant="secondary" size="sm" onClick={() => void remind()}>
              <Bell />
              {t("Hatırlat")}
            </Button>
          )}
          {item.can_withdraw && (
            <Button variant="ghost" size="sm" onClick={onWithdraw}>
              <Undo2 />
              {t("Geri çek")}
            </Button>
          )}
          {flow && (
            <Button variant="ghost" size="sm" onClick={similar}>
              <Copy />
              {t("Benzerini aç")}
            </Button>
          )}
          {range && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                saveFile(
                  new Blob([calendarFile(item.id, item.flow_name, range.from, range.to)], {
                    type: "text/calendar",
                  }),
                  `${item.flow_name}.ics`,
                )
              }
            >
              <CalendarDays />
              {t("Takvime ekle")}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            disabled={!detail}
            onClick={() =>
              void recordPdf(
                panel.tenantId,
                panel.tenantName,
                item.flow_name,
                [
                  [t("Durum"), state.label],
                  [t("Gönderildi"), sent],
                  ...Object.entries(detail?.input ?? {}).map(([k, v]): [string, string] => [
                    labelOf(detail, k),
                    textOf(v, k, detail),
                  ]),
                ],
                steps,
                [t("Talep eden"), t("Onaylayan")],
              )
            }
          >
            <Download />
            {PDF}
          </Button>
        </div>
      </header>
      {request?.failed && (
        <Alert title={t("Ayrıntılar yüklenemedi")}>{t("Daha sonra tekrar deneyin.")}</Alert>
      )}
      {!request && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
      {detail && <Facts detail={detail} input={detail.input} />}
      {steps.length > 0 && <Path steps={steps} />}
      <Rules rules={detail?.rules ?? []} />
      <AdvanceDocuments id={item.id} />
      {detail?.can_message && (
        <Section title={t("Yazışma")}>
          <Thread
            runId={item.id}
            messages={messages}
            onSent={reloadMessages}
            canWrite={detail.can_write}
          />
        </Section>
      )}
      {request && request.events.length > 0 && (
        <Section title={t("Geçmiş")}>
          <ol className="flex flex-col gap-3">
            {request.events.map((e, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-x-4 text-sm">
                <span>{timelineText(e)}</span>
                <span className="text-foreground-muted">{dateTime.format(new Date(e.at))}</span>
              </li>
            ))}
          </ol>
        </Section>
      )}
    </>
  );
}

/** The list is read again however it closes: an approver may have decided in the meantime. */
function WithdrawDialog({ item, onClose }: { item: MyRequest; onClose: () => void }) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function withdraw() {
    setBusy(true);
    setError(undefined);
    const { error: e } = await supabase.rpc("withdraw_request", { p_run_id: item.id });
    setBusy(false);
    if (e) return setError(e.message);
    toast.success(t("Talebiniz geri çekildi"));
    onClose();
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      icon={<Undo2 />}
      title={t("“{flow_name}” geri çekilsin mi?", { flow_name: item.flow_name })}
      points={[
        t("Onay süreci durur, bekleyen onaylar kapanır."),
        t("Onaylayıcılara talebi geri çektiğiniz bildirilir."),
        t("Geri çekilen talep yeniden açılamaz, isterseniz yeni bir talep gönderirsiniz."),
      ]}
      confirmLabel={t("Talebi geri çek")}
      busy={busy}
      onConfirm={() => void withdraw()}
    >
      {error && (
        <Alert title={t("Talep geri çekilemedi")} className="mt-2">
          {error}
        </Alert>
      )}
    </ConfirmDialog>
  );
}

/** The message is above the fields; a long claim is scrolled down when it is sent. */
const showError = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

function RequestDialog({
  flow,
  draft,
  onClose,
  onDone,
}: {
  flow: RequestFlow;
  draft?: Draft;
  /** `saved` resolves when the draft has reached the server. */
  onClose: (saved: Promise<unknown>) => void;
  onDone: (documentFor?: string) => void;
}) {
  const panel = usePanel();
  const [values, setValues] = useState<Record<string, unknown>>(() => ({
    ...flow.defaults,
    // Fields the form no longer has are left behind.
    ...Object.fromEntries(
      Object.entries(draft?.input ?? {}).filter(([k]) => flow.form.fields.some((f) => f.key === k)),
    ),
  }));
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [fileNames, setFileNames] = useState<Record<string, string>>({});
  const set = (key: string, v: unknown) => setValues((all) => ({ ...all, [key]: v }));
  const saving = useDraft(
    {
      tenantId: panel.tenantId,
      userId: panel.userId,
      flowId: flow.flow_id,
      fields: flow.form.fields,
    },
    values,
    draft?.id,
  );
  const close = () => onClose(saving.flush());
  const check = useCheck(panel.tenantId, flow.flow_id, flow.form.fields, values);

  function fail(message: string) {
    setError(message);
    return null;
  }

  /** Uploads the chosen file at once and gives its storage path; the form carries only that. */
  async function upload(file: File): Promise<string | null> {
    const problem = fileProblem(file) ?? (await contentProblem(file, file.name));
    if (problem) return fail(problem);
    setError(undefined);
    const { data: me } = await supabase
      .from("employees")
      .select("id")
      .eq("tenant_id", panel.tenantId)
      .eq("user_id", panel.userId)
      .single();
    if (!me) return fail(t("Dosya yüklenemedi. Tekrar deneyin."));
    const path = docPath(panel.tenantId, me.id, file.type);
    const up = await supabase.storage
      .from("request-files")
      .upload(path, file, { contentType: file.type });
    return up.error ? fail(t("Dosya yüklenemedi. Tekrar deneyin.")) : path;
  }

  async function pick(key: string, file: File | undefined) {
    const path = file && (await upload(file));
    if (!path) return;
    setFileNames((n) => ({ ...n, [key]: file.name }));
    set(key, path);
  }

  useEffect(() => {
    if (!flow.form.fields.some((f) => f.type === "person")) return;
    supabase
      .from("employees")
      .select("id, first_name, last_name")
      .eq("tenant_id", panel.tenantId)
      .neq("status", "left")
      .order("first_name")
      .limit(500)
      .then(({ data }) =>
        setPeople((data ?? []).map((p) => ({ id: p.id, name: `${p.first_name} ${p.last_name}` }))),
      );
  }, [flow, panel.tenantId]);

  async function send() {
    setBusy(true);
    setError(undefined);
    const draftId = await saving.stop();
    const { data: runId, error: e } = await supabase.rpc("start_request", {
      p_tenant_id: panel.tenantId,
      p_flow_id: flow.flow_id,
      p_input: cleanValues(flow.form.fields, values) as never,
    });
    setBusy(false);
    // The database names the flow node here, which means nothing to the person asking.
    if (e) saving.resume();
    if (e)
      return setError(
        (e.hint || e.message).includes(NO_APPROVER)
          ? t(
              "Talebinizi onaylayacak kimse bulunamadı. Personel kartınıza bir yönetici atanması gerekir; İK'ya başvurun.",
            )
          : e.message,
      );
    if (draftId) await supabase.from("request_drafts").delete().eq("id", draftId);
    toast.success(t("Talebiniz gönderildi"));
    // An emergency advance asks for a supporting document: show that right away.
    const { data: doc } = await supabase.rpc("advance_document_state", { p_run_id: runId });
    onDone(doc ? (runId as string) : undefined);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent
        icon={MODULE_ICONS.talepler}
        title={flow.name}
        description={t("Alanları doldurup gönderin. Talebiniz onaya gider.")}
        footer={
          <>
            {saving.saved && (
              <span className="mr-auto text-xs text-foreground-muted">
                {t("Taslak kaydedildi")}
              </span>
            )}
            <Button variant="ghost" onClick={close}>
              {t("Kapat")}
            </Button>
            <Button onClick={send} disabled={busy}>
              {busy ? t("Gönderiliyor…") : t("Gönder")}
            </Button>
          </>
        }
      >
        <form onSubmit={own(send)} className="flex flex-col gap-4">
          {error && (
            <div ref={showError}>
              <Alert title={t("Talep gönderilemedi")}>{error}</Alert>
            </div>
          )}
          <RequestFields
            fields={flow.form.fields}
            values={values}
            onChange={setValues}
            people={people}
            upload={upload}
            onFile={(key, file) => void pick(key, file)}
            fileNames={fileNames}
          />
          <div aria-live="polite" className="flex flex-col gap-2 text-sm">
            {check?.rules.map((r, i) => (
              <p key={i} className="flex items-start gap-2">
                {r.ok ? (
                  <Check aria-label={t("Uygun")} className="mt-0.5 size-4 shrink-0 text-success" />
                ) : (
                  <TriangleAlert
                    aria-label={t("Sağlanmıyor")}
                    className="mt-0.5 size-4 shrink-0 text-warning"
                  />
                )}
                {r.label}
              </p>
            ))}
            {check && check.approvers.length > 0 && (
              <p className="text-foreground-muted">
                {t("İlk onay: {names}", { names: check.approvers.join(", ") })}
              </p>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ExceptionDialog({
  item,
  onClose,
  onDone,
}: {
  item: Exception;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    const { error: e } = await supabase.rpc("answer_exception", {
      p_id: item.id,
      p_request: true,
      p_reason: reason,
    });
    setBusy(false);
    if (e) return setError(e.message);
    toast.success(t("İstisna talebiniz onaya gönderildi"));
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={TriangleAlert}
        title={t("İstisna talebi")}
        description={t("Gerekçeniz onaylayıcılara gösterilir.")}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={send} disabled={busy}>
              {busy ? t("Gönderiliyor…") : t("Gönder")}
            </Button>
          </>
        }
      >
        <form onSubmit={own(send)} className="flex flex-col gap-4">
          {error && <Alert title={t("Gönderilemedi")}>{error}</Alert>}
          <Field label={t("Gerekçe")}>
            {(p) => (
              <Textarea
                {...p}
                rows={4}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
