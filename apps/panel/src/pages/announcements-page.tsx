import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  cn,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  toast,
} from "@motivera/ui";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { AnnouncementCover } from "./announcement-cover";
import { AnnouncementIcon } from "./announcement-icon";
import { AnnouncementPreview } from "./announcement-preview";
import { RichEditor, RichText } from "./rich-editor";
import {
  type Audience,
  AUDIENCE_LABEL,
  MANUAL_KINDS,
  KIND_LABEL,
  type Kind,
  STATUS_LABEL,
  asKind,
  defaultAck,
  draftProblem,
  readSummary,
} from "./announcements";
import { CelebrationSettings } from "./celebration-settings";
import { own } from "./payroll-section";

interface Mine {
  id: string;
  title: string;
  published_at: string;
  require_ack: boolean;
  kind: string;
  read_at: string | null;
  acked_at: string | null;
}
interface Opened extends Mine {
  body: string;
}
interface Managed {
  id: string;
  title: string;
  status: string;
  audience: Audience;
  kind: string;
  require_ack: boolean;
  created_at: string;
  published_at: string | null;
  recipients: number;
  read: number;
  acked: number;
  publish_at: string | null;
  last_reminded_at: string | null;
}
interface Row {
  employee_id: string;
  full_name: string;
  read_at: string | null;
  acked_at: string | null;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

/** Announcements: everyone reads theirs; people with announcements.manage also write, publish and see who read. */
export function AnnouncementsPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("announcements.manage");
  const [mine, setMine] = useState<Mine[]>();
  const [managed, setManaged] = useState<Managed[]>([]);
  const [opened, setOpened] = useState<Opened>();
  const [editing, setEditing] = useState<{ id?: string } | null>(null);
  const [report, setReport] = useState<Managed>();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [scheduling, setScheduling] = useState<Managed | null>(null);
  const [remindId, setRemindId] = useState<string | null>(null);

  const load = useCallback(() => {
    supabase
      .rpc("my_announcements", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setMine((data as Mine[] | null) ?? []));
    if (manage)
      supabase
        .rpc("list_announcements", { p_tenant_id: panel.tenantId })
        .then(({ data }) => setManaged((data as Managed[] | null) ?? []));
  }, [panel.tenantId, manage]);
  useEffect(load, [load]);

  async function open(a: Mine) {
    const { data, error } = await supabase.rpc("open_announcement", { p_id: a.id });
    const row = (data as Opened[] | null)?.[0];
    if (error || !row) return toast.error("Duyuru açılamadı");
    setOpened(row);
    load();
  }

  async function act(
    fn: "publish_announcement" | "archive_announcement" | "unschedule_announcement",
    id: string,
    ok: string,
  ) {
    const { error } = await supabase.rpc(fn, { p_id: id });
    if (error) return toast.error(error.message);
    toast.success(ok);
    load();
  }

  return (
    <Page
      title="Duyurular"
      description="Firmanızın size ilettiği duyurular."
      actions={
        manage && (
          <Button onClick={() => setEditing({})}>
            <Plus className="size-4" />
            Yeni duyuru
          </Button>
        )
      }
    >
      {manage && <CelebrationSettings tenantId={panel.tenantId} />}
      {mine === undefined ? (
        <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      ) : mine.length === 0 ? (
        <EmptyState title="Henüz duyuru yok" />
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-background">
          {mine.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => void open(a)}
                className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
              >
                <AnnouncementCover kind={a.kind} className="w-28 shrink-0 rounded-md sm:w-36" />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-xs font-medium text-foreground-muted">
                    {KIND_LABEL[asKind(a.kind)]}
                  </span>
                  <span className={a.read_at ? "text-sm" : "text-sm font-semibold"}>{a.title}</span>
                  <span className="text-xs text-foreground-muted">
                    {dateFmt.format(new Date(a.published_at))}
                  </span>
                </span>
                {a.require_ack && !a.acked_at ? (
                  <Badge>Onayınız bekleniyor</Badge>
                ) : !a.read_at ? (
                  <Badge>Yeni</Badge>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}

      {manage && (
        <section className="flex flex-col gap-3">
          <h2 className="font-heading text-base font-semibold">Yönetim</h2>
          {managed.length === 0 ? (
            <p className="text-sm text-foreground-muted">Henüz duyuru hazırlamadınız.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-background">
              {managed.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <AnnouncementCover kind={a.kind} className="w-20 shrink-0 rounded-md" />
                    <span className="flex min-w-0 flex-col">
                      <span className="text-sm font-medium">{a.title}</span>
                      <span className="text-xs text-foreground-muted">
                        {KIND_LABEL[asKind(a.kind)]} · {STATUS_LABEL[a.status]} ·{" "}
                        {AUDIENCE_LABEL[a.audience]}
                        {a.require_ack ? " · okundu onayı ister" : ""}
                        {a.publish_at ? ` · ${dateFmt.format(new Date(a.publish_at))}` : ""}
                        {readSummary(a) ? ` · ${readSummary(a)}` : ""}
                      </span>
                    </span>
                  </span>
                  <span className="flex gap-2">
                    {a.status === "draft" && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setEditing({ id: a.id })}
                        >
                          Düzenle
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setScheduling(a)}>
                          Zamanla
                        </Button>
                        <Button size="sm" onClick={() => setConfirmId(a.id)}>
                          Yayınla
                        </Button>
                      </>
                    )}
                    {a.status === "scheduled" && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          void act(
                            "unschedule_announcement",
                            a.id,
                            "Zamanlama kaldırıldı, duyuru taslakta",
                          )
                        }
                      >
                        Zamanlamayı kaldır
                      </Button>
                    )}
                    {a.status === "published" && (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => setReport(a)}>
                          Kim okudu
                        </Button>
                        {a.read < a.recipients || (a.require_ack && a.acked < a.recipients) ? (
                          <Button size="sm" variant="secondary" onClick={() => setRemindId(a.id)}>
                            Hatırlat
                          </Button>
                        ) : null}
                      </>
                    )}
                    {a.status !== "archived" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          void act(
                            "archive_announcement",
                            a.id,
                            a.status === "published" ? "Duyuru arşivlendi" : "Taslak silindi",
                          )
                        }
                      >
                        {a.status === "published" ? "Arşivle" : "Sil"}
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {scheduling && (
        <ScheduleDialog
          a={scheduling}
          onClose={(done) => {
            setScheduling(null);
            if (done) load();
          }}
        />
      )}
      <ConfirmDialog
        open={remindId !== null}
        onOpenChange={(o) => !o && setRemindId(null)}
        title="Hatırlatma gönderilsin mi?"
        description="Duyuruyu henüz okumayanlara (okundu onayı isteniyorsa onaylamayanlara) bildirim gider."
        points={["Aynı duyuru için günde en fazla bir kez gönderilebilir."]}
        confirmLabel="Hatırlat"
        tone="primary"
        onConfirm={async () => {
          const id = remindId;
          setRemindId(null);
          if (!id) return;
          const { data, error } = await supabase.rpc("remind_announcement", { p_id: id });
          if (error) return toast.error(error.message);
          toast.success(`${data as number} kişiye hatırlatma gitti`);
          load();
        }}
      />
      {opened && (
        <ReadDialog
          a={opened}
          onClose={() => setOpened(undefined)}
          onAck={async () => {
            const { error } = await supabase.rpc("ack_announcement", { p_id: opened.id });
            if (error) return toast.error("Onaylanamadı");
            toast.success("Okudum olarak işaretlendi");
            setOpened(undefined);
            load();
          }}
        />
      )}
      {editing && (
        <EditDialog
          id={editing.id}
          onClose={(saved, publishId) => {
            setEditing(null);
            if (saved) load();
            if (publishId) setConfirmId(publishId);
          }}
        />
      )}
      {report && <ReportDialog a={report} onClose={() => setReport(undefined)} />}
      <ConfirmDialog
        open={confirmId !== null}
        onOpenChange={(o) => !o && setConfirmId(null)}
        tone="primary"
        title="Duyuru yayınlansın mı?"
        points={[
          "Seçilen kitledeki herkese bildirim gider.",
          "Yayınlandıktan sonra metin değiştirilemez, yalnızca arşivlenebilir.",
          "Alıcı listesi bu andaki çalışanlarla sabitlenir.",
        ]}
        confirmLabel="Yayınla"
        busy={publishing}
        onConfirm={() => {
          const target = confirmId;
          if (!target) return;
          setPublishing(true);
          void act("publish_announcement", target, "Duyuru yayınlandı").finally(() => {
            setPublishing(false);
            setConfirmId(null);
          });
        }}
      />
    </Page>
  );
}

function ReadDialog({ a, onClose, onAck }: { a: Opened; onClose: () => void; onAck: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={a.title}
        description={dateFmt.format(new Date(a.published_at))}
        footer={
          a.require_ack && !a.acked_at ? (
            <Button onClick={onAck}>Okudum, anladım</Button>
          ) : (
            <Button variant="ghost" onClick={onClose}>
              Kapat
            </Button>
          )
        }
      >
        <AnnouncementCover kind={a.kind} className="rounded-card" />
        <p className="flex items-center gap-1.5 text-xs font-medium text-foreground-muted">
          <AnnouncementIcon kind={a.kind} className="size-5" />
          {KIND_LABEL[asKind(a.kind)]}
        </p>
        <RichText markdown={a.body} />
        {a.acked_at && (
          <p className="text-xs text-foreground-muted">
            {dateFmt.format(new Date(a.acked_at))} tarihinde onayladınız.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ReportDialog({ a, onClose }: { a: Managed; onClose: () => void }) {
  const [rows, setRows] = useState<Row[] | null>();
  useEffect(() => {
    supabase
      .rpc("announcement_report", { p_id: a.id })
      .then(({ data, error }) => setRows(error ? null : (data as Row[])));
  }, [a.id]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={a.title} description={readSummary(a) || "Henüz alıcı yok"}>
        {rows === undefined && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
        {rows === null && <Alert title="Rapor yüklenemedi">Daha sonra tekrar deneyin.</Alert>}
        {rows && (
          <ul className="flex max-h-96 flex-col divide-y divide-border overflow-y-auto text-sm">
            {rows.map((r) => (
              <li key={r.employee_id} className="flex items-center justify-between gap-3 py-2">
                <span>{r.full_name}</span>
                <span className="text-xs text-foreground-muted">
                  {r.acked_at
                    ? `Onayladı · ${dateFmt.format(new Date(r.acked_at))}`
                    : r.read_at
                      ? `Okudu · ${dateFmt.format(new Date(r.read_at))}`
                      : "Henüz okumadı"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({
  id,
  onClose,
}: {
  id?: string;
  onClose: (saved: boolean, publishId?: string) => void;
}) {
  const panel = usePanel();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<Audience>("all");
  const [ack, setAck] = useState(false);
  const [kind, setKind] = useState<Kind>("general");
  const [departments, setDepartments] = useState<string[]>([]);
  const [employees, setEmployees] = useState<string[]>([]);
  const [depts, setDepts] = useState<{ id: string; name: string }[]>([]);
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase
      .from("departments")
      .select("id, name")
      .eq("tenant_id", panel.tenantId)
      .order("name")
      .then(({ data }) => setDepts((data as { id: string; name: string }[] | null) ?? []));
    supabase
      .from("employees")
      .select("id, first_name, last_name")
      .eq("tenant_id", panel.tenantId)
      .neq("status", "left")
      .order("first_name")
      .then(({ data }) =>
        setPeople(
          ((data as { id: string; first_name: string; last_name: string }[] | null) ?? []).map(
            (e) => ({ id: e.id, name: `${e.first_name} ${e.last_name}` }),
          ),
        ),
      );
    if (!id) return;
    supabase
      .from("announcements")
      .select("title, body, audience, require_ack, kind")
      .eq("id", id)
      .single()
      .then(({ data }) => {
        if (!data) return;
        setTitle(data.title as string);
        setBody(data.body as string);
        setAudience(data.audience as Audience);
        setAck(data.require_ack as boolean);
        setKind(asKind(data.kind));
      });
    supabase
      .from("announcement_targets")
      .select("department_id, employee_id")
      .eq("announcement_id", id)
      .then(({ data }) => {
        const t =
          (data as { department_id: string | null; employee_id: string | null }[] | null) ?? [];
        setDepartments(t.flatMap((x) => (x.department_id ? [x.department_id] : [])));
        setEmployees(t.flatMap((x) => (x.employee_id ? [x.employee_id] : [])));
      });
  }, [id, panel.tenantId]);

  const problem = draftProblem({ title, body, audience, departments, employees });
  async function save(thenPublish: boolean) {
    if (problem) return toast.error(problem);
    setBusy(true);
    const { data, error } = await supabase.rpc("save_announcement", {
      p_tenant_id: panel.tenantId,
      p_id: id ?? null,
      p_title: title.trim(),
      p_body: body.trim(),
      p_audience: audience,
      p_departments: audience === "departments" ? departments : null,
      p_employees: audience === "employees" ? employees : null,
      p_require_ack: ack,
      p_kind: kind,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    if (thenPublish) return onClose(true, data as string);
    toast.success("Taslak kaydedildi", { description: "Listeden yayınlayabilirsiniz." });
    onClose(true);
  }
  const toggle = (list: string[], set: (v: string[]) => void, x: string) =>
    set(list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  const shown = people.filter((p) =>
    p.name.toLocaleLowerCase("tr").includes(filter.toLocaleLowerCase("tr")),
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        className="max-w-5xl"
        title={id ? "Duyuruyu düzenle" : "Yeni duyuru"}
        description="Yayınlandıktan sonra metin değiştirilemez."
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              Vazgeç
            </Button>
            <Button variant="secondary" onClick={() => void save(false)} disabled={busy}>
              Taslak olarak kaydet
            </Button>
            <Button onClick={() => void save(true)} disabled={busy || problem !== null}>
              Kaydet ve yayınla
            </Button>
          </>
        }
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <form
            noValidate
            onSubmit={own(() => void save(false))}
            className="flex min-w-0 flex-col gap-5"
          >
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">Duyuru türü</legend>
              <div
                role="radiogroup"
                aria-label="Duyuru türü"
                className="grid grid-cols-2 gap-2 sm:grid-cols-5"
              >
                {MANUAL_KINDS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={kind === k}
                    onClick={() => {
                      setKind(k);
                      if (!id) setAck(defaultAck(k));
                    }}
                    className={cn(
                      "flex flex-col items-center gap-1.5 rounded-card border px-1.5 py-2.5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                      kind === k
                        ? "border-primary bg-primary/5 ring-1 ring-primary"
                        : "border-border hover:bg-surface",
                    )}
                  >
                    <AnnouncementIcon kind={k} className="size-9" />
                    <span className="text-[11.5px] leading-tight">{KIND_LABEL[k]}</span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-foreground-muted">
                Kapak görseli türe göre otomatik seçilir.
              </p>
            </fieldset>
            <Field label="Başlık">
              {(p) => (
                <Input
                  {...p}
                  maxLength={150}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              )}
            </Field>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Metin</span>
              <RichEditor
                value={body}
                onChange={setBody}
                placeholder="Duyuru metnini yazın. Başlık, liste ve bağlantı ekleyebilirsiniz."
              />
            </div>
            <Field label="Kime">
              {(p) => (
                <Select value={audience} onValueChange={(v) => setAudience(v as Audience)}>
                  <SelectTrigger id={p.id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(AUDIENCE_LABEL) as Audience[]).map((k) => (
                      <SelectItem key={k} value={k}>
                        {AUDIENCE_LABEL[k]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            {audience === "departments" && (
              <div className="flex flex-col gap-1.5">
                {depts.map((d) => (
                  <label key={d.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={departments.includes(d.id)}
                      onChange={() => toggle(departments, setDepartments, d.id)}
                    />
                    {d.name}
                  </label>
                ))}
              </div>
            )}
            {audience === "employees" && (
              <div className="flex flex-col gap-2">
                <Input
                  placeholder="Kişi ara"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
                <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto">
                  {shown.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={employees.includes(p.id)}
                        onChange={() => toggle(employees, setEmployees, p.id)}
                      />
                      {p.name}
                    </label>
                  ))}
                </div>
                <span className="text-xs text-foreground-muted">
                  {employees.length} kişi seçili
                </span>
              </div>
            )}
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>Okundu onayı iste (alıcı "Okudum, anladım" der)</span>
              <Switch checked={ack} onCheckedChange={setAck} />
            </label>
          </form>

          <AnnouncementPreview kind={kind} title={title} body={body} ack={ack} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Local date-time picker: the person picks a time in their own time zone; the server checks it is in the future. */
function ScheduleDialog({ a, onClose }: { a: Managed; onClose: (done: boolean) => void }) {
  const soon = new Date(Date.now() + 3600_000);
  soon.setMinutes(0, 0, 0);
  const [at, setAt] = useState(
    new Date(soon.getTime() - soon.getTimezoneOffset() * 60_000).toISOString().slice(0, 16),
  );
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc("schedule_announcement", {
      p_id: a.id,
      p_at: new Date(at).toISOString(),
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Duyuru zamanlandı");
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        title="Yayın zamanı"
        description={`"${a.title}" seçtiğiniz zamanda otomatik yayınlanır. Zamanlanan duyuru değiştirilemez; değiştirmek için zamanlamayı kaldırın.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              Vazgeç
            </Button>
            <Button onClick={() => void save()} disabled={busy || !at}>
              Zamanla
            </Button>
          </>
        }
      >
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Tarih ve saat
          <Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
        </label>
      </DialogContent>
    </Dialog>
  );
}
