import { dateLocale, t } from "@motivera/ui/i18n";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
  Block,
  blockBodyClass,
  IconTile,
  Row,
  Rows,
} from "@motivera/ui";
import { Plus, TriangleAlert, Undo2 } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { useWaitingChanged } from "../lib/waiting";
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
import { type TimelineEvent, timelineText } from "./request-timeline";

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
const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long", timeStyle: "short" });

function TimelineDialog({ item, onClose }: { item: MyRequest; onClose: () => void }) {
  const [events, setEvents] = useState<TimelineEvent[] | null>();
  useEffect(() => {
    supabase.rpc("request_timeline", { p_run_id: item.id }).then(({ data, error }) => {
      setEvents(error ? null : (data as unknown as TimelineEvent[]));
    });
  }, [item.id]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={MODULE_ICONS.talepler}
        title={item.flow_name}
        description={t("Talebin şu ana kadarki yolu")}
      >
        {events === undefined && (
          <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
        )}
        {events === null && (
          <Alert title={t("Geçmiş yüklenemedi")}>{t("Daha sonra tekrar deneyin.")}</Alert>
        )}
        {events && (
          <ol className="flex flex-col gap-3">
            {events.map((e, i) => (
              <li key={i} className="flex flex-col">
                <span className="text-sm">{timelineText(e)}</span>
                <span className="text-xs text-foreground-muted">
                  {dateFmt.format(new Date(e.at))}
                </span>
              </li>
            ))}
          </ol>
        )}
        <AdvanceDocuments id={item.id} />
      </DialogContent>
    </Dialog>
  );
}

/** /:slug/talepler — the signed-in person's own requests and the form to open one (doc §9, PR F2.5a). */
export function RequestsPage() {
  const panel = usePanel();
  const [flows, setFlows] = useState<RequestFlow[]>([]);
  const [items, setItems] = useState<MyRequest[] | null>();
  const [picked, setPicked] = useState<RequestFlow>();
  const [exceptions, setExceptions] = useState<Exception[]>([]);
  const [answering, setAnswering] = useState<Exception>();
  const [history, setHistory] = useState<MyRequest>();
  const [documentFor, setDocumentFor] = useState<string>();
  const [withdrawing, setWithdrawing] = useState<MyRequest>();
  const reload = useCallback(() => {
    supabase.rpc("my_requests", { p_tenant_id: panel.tenantId }).then(({ data, error }) => {
      setItems(error ? null : (data as unknown as MyRequest[]));
    });
    supabase
      .rpc("my_exceptions", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setExceptions((data as unknown as Exception[]) ?? []));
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
          const asked = items.find((r) => r.id === id);
          setHistory(asked);
          return asked !== undefined;
        }
      : undefined,
  );

  return (
    <Page
      title={t("Taleplerim")}
      description={t("Açtığınız talepler ve durumları.")}
      actions={
        flows.length > 0 && (
          <Select value="" onValueChange={(id) => setPicked(flows.find((f) => f.flow_id === id))}>
            <SelectTrigger className="w-56">
              <Plus className="size-4" />
              <SelectValue placeholder={t("Yeni talep")} />
            </SelectTrigger>
            <SelectContent>
              {flows.map((f) => (
                <SelectItem key={f.flow_id} value={f.flow_id}>
                  {f.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      }
    >
      {exceptions.map((x) => (
        <Block
          key={x.id}
          icon={TriangleAlert}
          title={t("{flow_name}: şartlar sağlanmıyor", { flow_name: x.flow_name })}
          note={`${dateFmt.format(new Date(x.due_at))} tarihine kadar karar vermezseniz talep reddedilir.`}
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
              ? t("Sağ üstteki listeden yeni bir talep açabilirsiniz.")
              : t("Firmanız henüz bir talep türü yayınlamamış.")
          }
        />
      )}
      {items && items.length > 0 && (
        <Block title={t("Açtığınız talepler")} icon={MODULE_ICONS.talepler}>
          <Rows>
            {items.map((r) => {
              const s = requestState(r);
              return (
                <Row
                  key={r.id}
                  lead={<IconTile icon={MODULE_ICONS.talepler} tone={s.tone} />}
                  title={r.flow_name}
                  detail={dateFmt.format(new Date(r.started_at))}
                >
                  <Badge tone={s.tone}>{s.label}</Badge>
                  {r.can_withdraw && (
                    <Button variant="ghost" size="sm" onClick={() => setWithdrawing(r)}>
                      {t("Geri çek")}
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" onClick={() => setHistory(r)}>
                    {t("Geçmiş")}
                  </Button>
                </Row>
              );
            })}
          </Rows>
        </Block>
      )}
      {history && <TimelineDialog item={history} onClose={() => setHistory(undefined)} />}
      {withdrawing && (
        <WithdrawDialog
          item={withdrawing}
          onClose={() => {
            setWithdrawing(undefined);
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
      {picked && (
        <RequestDialog
          flow={picked}
          onClose={() => setPicked(undefined)}
          onDone={(documentFor) => {
            setPicked(undefined);
            setDocumentFor(documentFor);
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
  onClose,
  onDone,
}: {
  flow: RequestFlow;
  onClose: () => void;
  onDone: (documentFor?: string) => void;
}) {
  const panel = usePanel();
  const [values, setValues] = useState<Record<string, unknown>>(flow.defaults);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [fileNames, setFileNames] = useState<Record<string, string>>({});
  const set = (key: string, v: unknown) => setValues((all) => ({ ...all, [key]: v }));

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
    const { data: runId, error: e } = await supabase.rpc("start_request", {
      p_tenant_id: panel.tenantId,
      p_flow_id: flow.flow_id,
      p_input: cleanValues(flow.form.fields, values) as never,
    });
    setBusy(false);
    // The database names the flow node here, which means nothing to the person asking.
    if (e)
      return setError(
        (e.hint || e.message).includes(NO_APPROVER)
          ? t(
              "Talebinizi onaylayacak kimse bulunamadı. Personel kartınıza bir yönetici atanması gerekir; İK'ya başvurun.",
            )
          : e.message,
      );
    toast.success(t("Talebiniz gönderildi"));
    // An emergency advance asks for a supporting document: show that right away.
    const { data: doc } = await supabase.rpc("advance_document_state", { p_run_id: runId });
    onDone(doc ? (runId as string) : undefined);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={MODULE_ICONS.talepler}
        title={flow.name}
        description={t("Alanları doldurup gönderin. Talebiniz onaya gider.")}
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
