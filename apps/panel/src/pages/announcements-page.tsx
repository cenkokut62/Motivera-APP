import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Alert,
  Badge,
  Block,
  Button,
  ConfirmDialog,
  cn,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Page,
  Switch,
  toast,
  Rows,
} from "@motivera/ui";
import {
  Megaphone,
  Plus,
  Settings,
  BellRing,
  CalendarClock,
  ChartColumn,
} from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { useAskedRecord } from "../lib/asked-record";
import { supabase } from "../lib/supabase";
import { AnnouncementCover } from "./announcement-cover";
import { ANNOUNCEMENT_TYPES, AnnouncementFile, attachAnnouncementFile } from "./announcement-file";
import { AnnouncementIcon } from "./announcement-icon";
import { PollBox, PollEditor } from "./announcement-poll";
import { AnnouncementPreview } from "./announcement-preview";
import { type Audience, AUDIENCES } from "./audience";
import { AudiencePicker } from "./audience-picker";
import { RichEditor, RichText } from "./rich-editor";
import {
  MANUAL_KINDS,
  KIND_LABEL,
  type Kind,
  type PollDraft,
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
  auto_remind: boolean;
}
interface Row {
  employee_id: string;
  full_name: string;
  read_at: string | null;
  acked_at: string | null;
  /** Was not in the audience when it was published. */
  late: boolean;
}

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long", timeStyle: "short" });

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
    if (error || !row) return toast.error(t("Duyuru açılamadı"));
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

  // Sent to the person: opens it. Only managed: its row.
  useAskedRecord(
    mine &&
      ((id) => {
        const asked = mine.find((a) => a.id === id);
        if (asked) void open(asked);
        return asked !== undefined;
      }),
  );

  const unread = mine?.filter((a) => !a.read_at).length ?? 0;

  return (
    <Page
      title={t("Duyurular")}
      description={t("Firmanızın size ilettiği duyurular.")}
      actions={
        manage && (
          <Button onClick={() => setEditing({})}>
            <Plus className="size-4" />
            {t("Yeni duyuru")}
          </Button>
        )
      }
    >
      {manage && <CelebrationSettings tenantId={panel.tenantId} />}
      {mine === undefined ? (
        <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
      ) : mine.length === 0 ? (
        <EmptyState title={t("Henüz duyuru yok")} />
      ) : (
        <Block
          title={t("Size gönderilenler")}
          icon={Megaphone}
          note={unread > 0 ? t("{count} yeni duyuru", { count: unread }) : undefined}
        >
          <Rows>
            {mine.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => void open(a)}
                  className="flex w-full items-center gap-4 rounded-control p-2.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                >
                  <AnnouncementCover kind={a.kind} className="w-28 shrink-0 rounded-md sm:w-36" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-xs font-medium text-foreground-muted">
                      {KIND_LABEL[asKind(a.kind)]}
                    </span>
                    <span className={a.read_at ? "text-sm" : "text-sm font-semibold"}>
                      {a.title}
                    </span>
                    <span className="text-xs text-foreground-muted">
                      {dateFmt.format(new Date(a.published_at))}
                    </span>
                  </span>
                  {a.require_ack && !a.acked_at ? (
                    <Badge>{t("Onayınız bekleniyor")}</Badge>
                  ) : !a.read_at ? (
                    <Badge>{t("Yeni")}</Badge>
                  ) : null}
                </button>
              </li>
            ))}
          </Rows>
        </Block>
      )}

      {manage && (
        <Block
          title={t("Duyuru yönetimi")}
          icon={Settings}
          note={t("Taslaklar, zamanlananlar ve kimin okuduğu")}
        >
          {managed.length === 0 ? (
            <p className="p-3 text-sm text-foreground-muted">{t("Henüz duyuru hazırlamadınız.")}</p>
          ) : (
            <Rows>
              {managed.map((a) => (
                <li
                  key={a.id}
                  data-record={a.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-2.5 py-2.5"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <AnnouncementCover kind={a.kind} className="w-20 shrink-0 rounded-md" />
                    <span className="flex min-w-0 flex-col">
                      <span className="text-sm font-medium">{a.title}</span>
                      <span className="text-xs text-foreground-muted">
                        {KIND_LABEL[asKind(a.kind)]} · {STATUS_LABEL[a.status]} ·{" "}
                        {AUDIENCES[a.audience].label}
                        {a.require_ack ? t(" · okundu onayı ister") : ""}
                        {a.auto_remind ? t(" · otomatik hatırlatır") : ""}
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
                          {t("Düzenle")}
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setScheduling(a)}>
                          {t("Zamanla")}
                        </Button>
                        <Button size="sm" onClick={() => setConfirmId(a.id)}>
                          {t("Yayınla")}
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
                            t("Zamanlama kaldırıldı, duyuru taslakta"),
                          )
                        }
                      >
                        {t("Zamanlamayı kaldır")}
                      </Button>
                    )}
                    {a.status === "published" && (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => setReport(a)}>
                          {t("Kim okudu")}
                        </Button>
                        {a.read < a.recipients || (a.require_ack && a.acked < a.recipients) ? (
                          <Button size="sm" variant="secondary" onClick={() => setRemindId(a.id)}>
                            {t("Hatırlat")}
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
                            a.status === "published" ? t("Duyuru arşivlendi") : t("Taslak silindi"),
                          )
                        }
                      >
                        {a.status === "published" ? t("Arşivle") : t("Sil")}
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </Rows>
          )}
        </Block>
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
        icon={<BellRing />}
        open={remindId !== null}
        onOpenChange={(o) => !o && setRemindId(null)}
        title={t("Hatırlatma gönderilsin mi?")}
        description={t(
          "Duyuruyu henüz okumayanlara (okundu onayı isteniyorsa onaylamayanlara) bildirim gider.",
        )}
        points={[t("Aynı duyuru için günde en fazla bir kez gönderilebilir.")]}
        confirmLabel={t("Hatırlat")}
        tone="primary"
        onConfirm={async () => {
          const id = remindId;
          setRemindId(null);
          if (!id) return;
          const { data, error } = await supabase.rpc("remind_announcement", { p_id: id });
          if (error) return toast.error(error.message);
          toast.success(t("{count} kişiye hatırlatma gitti", { count: data as number }));
          load();
        }}
      />
      {opened && (
        <ReadDialog
          a={opened}
          onClose={() => setOpened(undefined)}
          onAck={async () => {
            const { error } = await supabase.rpc("ack_announcement", { p_id: opened.id });
            if (error) return toast.error(t("Onaylanamadı"));
            toast.success(t("Okudum olarak işaretlendi"));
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
        illustration="publish"
        open={confirmId !== null}
        onOpenChange={(o) => !o && setConfirmId(null)}
        tone="primary"
        title={t("Duyuru yayınlansın mı?")}
        points={[
          t("Seçilen kitledeki herkese bildirim gider."),
          t("Yayınlandıktan sonra metin değiştirilemez, yalnızca arşivlenebilir."),
          t(
            "Bildirim yalnızca bugünkü çalışanlara gider; kitleye sonradan katılanlar duyuruyu listelerinde görür.",
          ),
        ]}
        confirmLabel={t("Yayınla")}
        busy={publishing}
        onConfirm={() => {
          const target = confirmId;
          if (!target) return;
          setPublishing(true);
          void act("publish_announcement", target, t("Duyuru yayınlandı")).finally(() => {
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
        icon={Megaphone}
        title={a.title}
        description={dateFmt.format(new Date(a.published_at))}
        footer={
          a.require_ack && !a.acked_at ? (
            <Button onClick={onAck}>{t("Okudum, anladım")}</Button>
          ) : (
            <Button variant="ghost" onClick={onClose}>
              {t("Kapat", undefined, "close")}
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
        <AnnouncementFile id={a.id} />
        <PollBox id={a.id} />
        {a.acked_at && (
          <p className="text-xs text-foreground-muted">
            {t("{date} tarihinde onayladınız.", { date: dateFmt.format(new Date(a.acked_at)) })}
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
      <DialogContent
        icon={ChartColumn}
        title={a.title}
        description={readSummary(a) || t("Henüz alıcı yok")}
      >
        <PollBox id={a.id} report />
        {rows === undefined && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
        {rows === null && (
          <Alert title={t("Rapor yüklenemedi")}>{t("Daha sonra tekrar deneyin.")}</Alert>
        )}
        {rows && (
          <div className="flex max-h-96 flex-col gap-5 overflow-y-auto">
            <Readers rows={rows.filter((r) => !r.late)} />
            {rows.some((r) => r.late) && (
              <section aria-labelledby="late" className="flex flex-col gap-1">
                <h3 id="late" className="text-sm font-semibold">
                  {t("Sonradan katıldı")}
                </h3>
                <p className="text-xs text-foreground-muted">
                  {t(
                    "Yayından sonra kitleye girenler. Bildirim almazlar, okunma oranına katılmazlar.",
                  )}
                </p>
                <Readers rows={rows.filter((r) => r.late)} />
              </section>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Readers({ rows }: { rows: Row[] }) {
  return (
    <ul className="flex flex-col divide-y divide-border text-sm">
      {rows.map((r) => (
        <li key={r.employee_id} className="flex items-center justify-between gap-3 py-2">
          <span>{r.full_name}</span>
          <span className="text-xs text-foreground-muted">
            {r.acked_at
              ? t("Onayladı · {date}", { date: dateFmt.format(new Date(r.acked_at)) })
              : r.read_at
                ? t("Okudu · {date}", { date: dateFmt.format(new Date(r.read_at)) })
                : t("Henüz okumadı")}
          </span>
        </li>
      ))}
    </ul>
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
  const [file, setFile] = useState<File>();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<Audience>("all");
  const [ack, setAck] = useState(false);
  const [kind, setKind] = useState<Kind>("general");
  const [targets, setTargets] = useState<string[]>([]);
  const [remind, setRemind] = useState(false);
  const [poll, setPoll] = useState<PollDraft | null | undefined>(id ? undefined : null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    supabase
      .from("announcements")
      .select("title, body, audience, require_ack, kind, auto_remind")
      .eq("id", id)
      .single()
      .then(({ data }) => {
        if (!data) return;
        setTitle(data.title as string);
        setBody(data.body as string);
        setAudience(data.audience as Audience);
        setAck(data.require_ack as boolean);
        setKind(asKind(data.kind));
        setRemind(data.auto_remind as boolean);
      });
    supabase
      .from("announcement_targets")
      .select("department_id, location_id, employee_id")
      .eq("announcement_id", id)
      .then(({ data }) => {
        const rows = (data as Record<string, string | null>[] | null) ?? [];
        setTargets(rows.flatMap((t) => t.department_id ?? t.location_id ?? t.employee_id ?? []));
      });
    supabase
      .from("announcement_polls")
      .select("question, options, multiple, anonymous")
      .eq("announcement_id", id)
      .maybeSingle()
      .then(({ data, error }) => !error && setPoll(data as PollDraft | null));
  }, [id]);

  const problem = draftProblem({ title, body, audience, targets, poll });
  async function save(thenPublish: boolean) {
    if (problem) return toast.error(problem);
    setBusy(true);
    const { data, error } = await supabase.rpc("save_announcement", {
      p_tenant_id: panel.tenantId,
      p_id: id ?? null,
      p_title: title.trim(),
      p_body: body.trim(),
      p_audience: audience,
      p_departments: audience === "departments" ? targets : null,
      p_locations: audience === "locations" ? targets : null,
      p_employees: audience === "employees" ? targets : null,
      p_require_ack: ack,
      p_kind: kind,
      p_auto_remind: remind,
      p_poll: poll === undefined ? null : (poll ?? {}),
    });
    if (error) {
      setBusy(false);
      return toast.error(error.message);
    }
    const attached = !file || (await attachAnnouncementFile(panel.tenantId, data as string, file));
    setBusy(false);
    // The draft is saved; publishing without the file would be a surprise.
    if (!attached) {
      toast.error(t("Dosya eklenemedi. Taslağı açıp yeniden deneyin."));
      return onClose(true);
    }
    if (thenPublish) return onClose(true, data as string);
    toast.success(t("Taslak kaydedildi"), { description: t("Listeden yayınlayabilirsiniz.") });
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={Megaphone}
        className="max-w-5xl"
        // A stray click beside the editor must not throw the text away.
        onInteractOutside={(e) => e.preventDefault()}
        title={id ? t("Duyuruyu düzenle") : t("Yeni duyuru")}
        description={t("Yayınlandıktan sonra metin değiştirilemez.")}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              {t("Vazgeç")}
            </Button>
            <Button variant="secondary" onClick={() => void save(false)} disabled={busy}>
              {t("Taslak olarak kaydet")}
            </Button>
            <Button onClick={() => void save(true)} disabled={busy || problem !== null}>
              {t("Kaydet ve yayınla")}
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
              <legend className="mb-1 text-sm font-medium">{t("Duyuru türü")}</legend>
              <div
                role="radiogroup"
                aria-label={t("Duyuru türü")}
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
                    <span className="text-[0.71875rem] leading-tight">{KIND_LABEL[k]}</span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-foreground-muted">
                {t("Kapak görseli türe göre otomatik seçilir.")}
              </p>
            </fieldset>
            <Field label={t("Başlık")}>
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
              <span className="text-sm font-medium">{t("Metin")}</span>
              <RichEditor
                value={body}
                onChange={setBody}
                placeholder={t("Duyuru metnini yazın. Başlık, liste ve bağlantı ekleyebilirsiniz.")}
              />
            </div>
            <AudiencePicker
              audience={audience}
              targets={targets}
              onChange={(a, t) => {
                setAudience(a);
                setTargets(t);
              }}
            />
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>{t('Okundu onayı iste (alıcı "Okudum, anladım" der)')}</span>
              <Switch checked={ack} onCheckedChange={setAck} />
            </label>
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                {t("Okumayana otomatik hatırlat")}
                <span className="block text-xs text-foreground-muted">
                  {t("Yayından 3 gün sonra, sonra haftada bir; en çok 3 kez.")}
                </span>
              </span>
              <Switch checked={remind} onCheckedChange={setRemind} />
            </label>
            <Field
              label={t("Ek dosya (isteğe bağlı)")}
              hint={t(
                "PDF, görsel, Word ya da Excel; en çok 10 MB. Yeni dosya eskisinin yerine geçer.",
              )}
            >
              {(p) => (
                <Input
                  {...p}
                  type="file"
                  accept={Object.keys(ANNOUNCEMENT_TYPES)
                    .map((e) => `.${e}`)
                    .join(",")}
                  onChange={(e) => {
                    const picked = e.target.files?.[0];
                    if (picked && picked.size > 10 * 1024 * 1024) {
                      toast.error(t("Dosya 10 MB'dan büyük olamaz"));
                      e.target.value = "";
                      return setFile(undefined);
                    }
                    setFile(picked);
                  }}
                />
              )}
            </Field>
            {id && <AnnouncementFile id={id} />}
            <PollEditor poll={poll} onChange={setPoll} />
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
    toast.success(t("Duyuru zamanlandı"));
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={CalendarClock}
        title={t("Yayın zamanı")}
        description={t(
          '"{title}" seçtiğiniz zamanda otomatik yayınlanır. Zamanlanan duyuru değiştirilemez; değiştirmek için zamanlamayı kaldırın.',
          { title: a.title },
        )}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={() => void save()} disabled={busy || !at}>
              {t("Zamanla")}
            </Button>
          </>
        }
      >
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t("Tarih ve saat")}
          <Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
        </label>
      </DialogContent>
    </Dialog>
  );
}
