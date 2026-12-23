import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Page,
  Textarea,
  Select,
  Switch,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@motivera/ui";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { docPath, fileProblem } from "./documents";
import { ExpenseLinesInput } from "./expense-lines";
import { type FormField, cleanValues, isVisible, type ExpenseLine } from "./request-form";
import { own } from "./payroll-section";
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
interface MyRequest {
  id: string;
  flow_name: string;
  status: string;
  outcome: string | null;
  started_at: string;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

function state(r: MyRequest): {
  label: string;
  tone: "neutral" | "success" | "danger" | "warning";
} {
  if (r.outcome === "approved") return { label: "Onaylandı", tone: "success" };
  if (r.outcome === "rejected") return { label: "Reddedildi", tone: "danger" };
  if (r.status === "failed") return { label: "Durdu", tone: "warning" };
  if (r.status === "cancelled") return { label: "İptal edildi", tone: "neutral" };
  return { label: "Süreçte", tone: "neutral" };
}

function TimelineDialog({ item, onClose }: { item: MyRequest; onClose: () => void }) {
  const [events, setEvents] = useState<TimelineEvent[] | null>();
  useEffect(() => {
    supabase.rpc("request_timeline", { p_run_id: item.id }).then(({ data, error }) => {
      setEvents(error ? null : (data as unknown as TimelineEvent[]));
    });
  }, [item.id]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={item.flow_name} description="Talebin şu ana kadarki yolu">
        {events === undefined && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
        {events === null && <Alert title="Geçmiş yüklenemedi">Daha sonra tekrar deneyin.</Alert>}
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
  const reload = useCallback(() => {
    supabase.rpc("my_requests", { p_tenant_id: panel.tenantId }).then(({ data, error }) => {
      setItems(error ? null : (data as unknown as MyRequest[]));
    });
  }, [panel.tenantId]);
  useEffect(() => {
    reload();
    supabase
      .rpc("my_exceptions", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setExceptions((data as unknown as Exception[]) ?? []));
    supabase
      .rpc("request_flows", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setFlows((data as unknown as RequestFlow[]) ?? []));
  }, [reload, panel.tenantId]);

  return (
    <Page
      title="Taleplerim"
      description="Açtığınız talepler ve durumları."
      actions={
        flows.length > 0 && (
          <Select value="" onValueChange={(id) => setPicked(flows.find((f) => f.flow_id === id))}>
            <SelectTrigger className="w-56">
              <Plus className="size-4" />
              <SelectValue placeholder="Yeni talep" />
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
        <div
          key={x.id}
          className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
        >
          <div className="flex flex-col gap-0.5">
            <span className="font-heading text-base font-semibold">
              {x.flow_name}: şartlar sağlanmıyor
            </span>
            <span className="text-sm text-foreground-muted">
              {dateFmt.format(new Date(x.due_at))} tarihine kadar karar vermezseniz talep
              reddedilir.
            </span>
          </div>
          <ul className="flex flex-col gap-1 text-sm">
            {x.violations.map((v) => (
              <li key={v.id}>
                {v.label}
                {v.detail !== undefined && v.detail !== null && (
                  <span className="text-foreground-muted"> (değeriniz: {String(v.detail)})</span>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setAnswering(x)}>Gerekçemle istisna iste</Button>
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
              Vazgeç
            </Button>
          </div>
        </div>
      ))}
      {items === null && (
        <Alert title="Talepler yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      {items === undefined && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
      {items?.length === 0 && (
        <EmptyState
          illustration="inbox"
          title="Henüz talebiniz yok"
          description={
            flows.length > 0
              ? "Sağ üstteki listeden yeni bir talep açabilirsiniz."
              : "Firmanız henüz bir talep türü yayınlamamış."
          }
        />
      )}
      {items && items.length > 0 && (
        <ul className="divide-y divide-border rounded-card border border-border bg-surface">
          {items.map((r) => {
            const s = state(r);
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
                <span className="min-w-0 flex-1 font-medium">{r.flow_name}</span>
                <span className="text-sm text-foreground-muted">
                  {dateFmt.format(new Date(r.started_at))}
                </span>
                <Badge tone={s.tone}>{s.label}</Badge>
                <Button variant="ghost" size="sm" onClick={() => setHistory(r)}>
                  Geçmiş
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {history && <TimelineDialog item={history} onClose={() => setHistory(undefined)} />}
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
          onDone={() => {
            setPicked(undefined);
            reload();
          }}
        />
      )}
    </Page>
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
  onDone: () => void;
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
    const problem = fileProblem(file);
    if (problem) return fail(problem);
    setError(undefined);
    const { data: me } = await supabase
      .from("employees")
      .select("id")
      .eq("tenant_id", panel.tenantId)
      .eq("user_id", panel.userId)
      .single();
    if (!me) return fail("Dosya yüklenemedi. Tekrar deneyin.");
    const path = docPath(panel.tenantId, me.id, file.type);
    const up = await supabase.storage
      .from("request-files")
      .upload(path, file, { contentType: file.type });
    return up.error ? fail("Dosya yüklenemedi. Tekrar deneyin.") : path;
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
    const { error: e } = await supabase.rpc("start_request", {
      p_tenant_id: panel.tenantId,
      p_flow_id: flow.flow_id,
      p_input: cleanValues(flow.form.fields, values) as never,
    });
    setBusy(false);
    if (e) return setError(e.message);
    toast.success("Talebiniz gönderildi");
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={flow.name}
        description="Alanları doldurup gönderin. Talebiniz onaya gider."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Vazgeç
            </Button>
            <Button onClick={send} disabled={busy}>
              {busy ? "Gönderiliyor…" : "Gönder"}
            </Button>
          </>
        }
      >
        <form onSubmit={own(send)} className="flex flex-col gap-4">
          {error && (
            <div ref={showError}>
              <Alert title="Talep gönderilemedi">{error}</Alert>
            </div>
          )}
          {flow.form.fields
            .filter((f) => isVisible(f, values))
            .map((f) =>
              f.type === "expense_lines" ? (
                <ExpenseLinesInput
                  key={f.key}
                  field={f}
                  value={values[f.key] as ExpenseLine[] | undefined}
                  onChange={(update) =>
                    setValues((all) => ({
                      ...all,
                      [f.key]: update(all[f.key] as ExpenseLine[] | undefined),
                    }))
                  }
                  upload={upload}
                />
              ) : (
                <Field
                  key={f.key}
                  label={f.label + (f.required || f.type === "consent" ? "" : " (isteğe bağlı)")}
                >
                  {(p) => {
                    const v = values[f.key];
                    if (f.type === "list" || f.type === "person") {
                      const opts =
                        f.type === "list"
                          ? (f.options ?? []).map((o) => ({ id: o, name: o }))
                          : people;
                      return (
                        <Select value={(v as string) ?? ""} onValueChange={(x) => set(f.key, x)}>
                          <SelectTrigger id={p.id}>
                            <SelectValue placeholder="Seçin" />
                          </SelectTrigger>
                          <SelectContent>
                            {opts.map((o) => (
                              <SelectItem key={o.id} value={o.id}>
                                {o.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      );
                    }
                    if (f.type === "consent") {
                      return (
                        <Switch
                          id={p.id}
                          checked={v === true}
                          onCheckedChange={(c) => set(f.key, c)}
                        />
                      );
                    }
                    if (f.type === "file") {
                      return (
                        <>
                          <Input
                            {...p}
                            type="file"
                            accept="application/pdf,image/jpeg,image/png,image/webp"
                            onChange={(e) => void pick(f.key, e.target.files?.[0])}
                          />
                          {fileNames[f.key] && (
                            <span className="text-[0.8125rem] text-foreground-muted">
                              Yüklendi: {fileNames[f.key]}
                            </span>
                          )}
                        </>
                      );
                    }
                    if (f.type === "date_range") {
                      const r = (v as { from?: string; to?: string } | undefined) ?? {};
                      return (
                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            {...p}
                            type="date"
                            aria-label={`${f.label}, başlangıç`}
                            value={r.from ?? ""}
                            onChange={(e) => set(f.key, { ...r, from: e.target.value })}
                          />
                          <Input
                            type="date"
                            aria-label={`${f.label}, bitiş`}
                            value={r.to ?? ""}
                            onChange={(e) => set(f.key, { ...r, to: e.target.value })}
                          />
                        </div>
                      );
                    }
                    return (
                      <Input
                        {...p}
                        type={f.type === "text" ? "text" : f.type === "date" ? "date" : "number"}
                        step={f.type === "money" ? "0.01" : undefined}
                        value={(v as string | number | undefined) ?? ""}
                        onChange={(e) => set(f.key, e.target.value)}
                      />
                    );
                  }}
                </Field>
              ),
            )}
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
    toast.success("İstisna talebiniz onaya gönderildi");
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="İstisna talebi"
        description="Gerekçeniz onaylayıcılara gösterilir."
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Vazgeç
            </Button>
            <Button onClick={send} disabled={busy}>
              {busy ? "Gönderiliyor…" : "Gönder"}
            </Button>
          </>
        }
      >
        <form onSubmit={own(send)} className="flex flex-col gap-4">
          {error && <Alert title="Gönderilemedi">{error}</Alert>}
          <Field label="Gerekçe">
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
