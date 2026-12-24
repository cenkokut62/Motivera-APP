import { type SupportTicket, listTime, supportDuration } from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  EmptyState,
  Fact,
  Facts,
  Field,
  IconTile,
  Input,
  OverviewSkeleton,
  Row,
  Rows,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  blockBodyClass,
  cn,
  toast,
  usePolled,
} from "@motivera/ui";
import {
  BellRing,
  CalendarCheck,
  Clock,
  Headphones,
  MessageSquareText,
  Pencil,
  Tag,
  Trash2,
  X,
} from "@motivera/ui/icons";
import { SupportStatusBadge } from "@motivera/ui/support";
import { Pin, PinOff, Star } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { Link } from "react-router";
import { useAddressAction, useFirmRevision, useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";
import { DAY, type Tenant, localDay } from "./tenants";

interface Note {
  id: string;
  body: string;
  pinned: boolean;
  author_id: string | null;
  author: string | null;
  created_at: string;
  edited_at: string | null;
}
interface Task {
  id: string;
  title: string;
  /** yyyy-mm-dd */
  due_on: string;
  assignee_id: string | null;
  assignee: string | null;
  done_at: string | null;
  done_by: string | null;
}
export type Staff = { id: string; name: string | null }[];
interface Care {
  staff: Staff;
  known_tags: string[];
  notes: Note[];
  tasks: Task[];
  /** null: no permission for support tickets. */
  support: {
    total: number;
    open: number;
    rating: number | null;
    /** Median seconds to the first answer. */
    answer: number | null;
    tickets: Pick<
      SupportTicket,
      "id" | "number" | "subject" | "status" | "rating" | "last_message_at"
    >[];
  } | null;
}

const dateTimeFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });
const dayFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long" });
const today = () => localDay(new Date().toISOString());
export const NOBODY = "none";
const OLD_USER = "Eski kullanıcı";

/** "Bugün", "3 gün gecikti", "12 Ocak". */
function due(day: string) {
  const late = Math.round((Date.parse(today()) - Date.parse(day)) / DAY);
  if (late > 0) return `${late} gün gecikti`;
  return late === 0 ? "Bugün" : dayFmt.format(new Date(`${day}T12:00:00`));
}

function useCare(tenantId: string) {
  const revision = useFirmRevision();
  const [care, setCare] = useState<Care>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("hq_tenant_care", { p_tenant_id: tenantId }).then(({ data, error }) => {
      if (cancelled) return;
      setFailed(Boolean(error));
      if (!error) setCare(data as Care);
    });
    return () => {
      cancelled = true;
    };
  }, [tenantId, revision]);
  return { care, failed };
}

/** Runs one change; the page reloads itself after it. True when it was saved. */
function useSave(tenantId: string) {
  const { refresh } = useHq();
  const [busy, setBusy] = useState(false);
  async function save(fn: string, args: Record<string, unknown>) {
    setBusy(true);
    const { error } = await supabase.rpc(fn, { p_tenant_id: tenantId, ...args });
    setBusy(false);
    if (error) {
      toast.error(
        error.code === "42501"
          ? "Bu işlem için yetkiniz yok."
          : "Kaydedilemedi. Sayfayı yenileyip tekrar deneyin.",
      );
      return false;
    }
    refresh();
    return true;
  }
  return { busy, save };
}

const Failed = () => (
  <Alert title="Bilgiler yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
);

/** ?bolum=takip — who looks after the firm, notes and tasks. The firm sees none of it. */
export function TenantCare({ tenant }: { tenant: Tenant }) {
  const canWrite = useHq().permissions.has("hq.tenants.care");
  const { care, failed } = useCare(tenant.id);
  if (!care) return failed ? <Failed /> : <OverviewSkeleton />;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
      <Notes tenantId={tenant.id} notes={care.notes} canWrite={canWrite} />
      <div className="flex min-w-0 flex-col gap-4 max-lg:order-first">
        <OwnerAndTags tenant={tenant} care={care} canWrite={canWrite} />
        <Tasks tenant={tenant} care={care} canWrite={canWrite} />
      </div>
    </div>
  );
}

function OwnerAndTags({
  tenant,
  care,
  canWrite,
}: {
  tenant: Tenant;
  care: Care;
  canWrite: boolean;
}) {
  const { busy, save } = useSave(tenant.id);
  const [tag, setTag] = useState("");
  const set = (ownerId: string | null, tags: string[]) =>
    save("hq_set_tenant_care", { p_owner_id: ownerId, p_tags: tags });

  async function add(e: FormEvent) {
    e.preventDefault();
    const text = tag.trim();
    if (!text) return;
    // The same tag of another firm keeps its spelling, so the list filter shows it once.
    const low = text.toLocaleLowerCase("tr-TR");
    const known = care.known_tags.find((t) => t.toLocaleLowerCase("tr-TR") === low);
    if (await set(tenant.careOwnerId, [...tenant.tags, known ?? text])) setTag("");
  }

  return (
    <Block title="Sorumlu ve etiketler" icon={Tag} bodyClassName={blockBodyClass}>
      <Field label="HQ sorumlusu" hint="Firmayla ilgilenen kişi. Firma bunu görmez.">
        {(p) => (
          <Select
            value={tenant.careOwnerId ?? NOBODY}
            disabled={!canWrite || busy}
            onValueChange={(v) => void set(v === NOBODY ? null : v, tenant.tags)}
          >
            <SelectTrigger {...p}>
              <SelectValue>{tenant.careOwner ?? "Kimse"}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NOBODY}>Kimse</SelectItem>
              {care.staff.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name ?? "Adsız kullanıcı"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
      <div className="flex flex-col gap-2">
        {tenant.tags.length > 0 ? (
          <ul aria-label="Etiketler" className="flex flex-wrap gap-1.5">
            {tenant.tags.map((t) => (
              <li
                key={t}
                className="flex min-h-8 items-center gap-1 rounded-full border border-border bg-surface-muted pr-1 pl-3 text-[0.8125rem] font-medium"
              >
                {t}
                {canWrite ? (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`${t} etiketini kaldır`}
                    onClick={() =>
                      void set(
                        tenant.careOwnerId,
                        tenant.tags.filter((x) => x !== t),
                      )
                    }
                    className="grid size-6 place-items-center rounded-full text-foreground-muted hover:bg-border hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <X className="size-3.5" />
                  </button>
                ) : (
                  <span className="w-2" />
                )}
              </li>
            ))}
          </ul>
        ) : (
          !canWrite && <p className="text-sm text-foreground-muted">Etiket yok.</p>
        )}
        {canWrite && tenant.tags.length < 10 && (
          <form onSubmit={(e) => void add(e)}>
            <Field label="Etiket ekle">
              {(p) => (
                <div className="flex gap-2">
                  <Input
                    {...p}
                    list="tenant-tags"
                    maxLength={30}
                    autoComplete="off"
                    placeholder="Örn. pilot firma"
                    value={tag}
                    onChange={(e) => setTag(e.target.value)}
                  />
                  <Button type="submit" variant="secondary" disabled={busy || !tag.trim()}>
                    Ekle
                  </Button>
                </div>
              )}
            </Field>
            <datalist id="tenant-tags">
              {care.known_tags
                .filter((t) => !tenant.tags.includes(t))
                .map((t) => (
                  <option key={t} value={t} />
                ))}
            </datalist>
          </form>
        )}
      </div>
    </Block>
  );
}

function Notes({
  tenantId,
  notes,
  canWrite,
}: {
  tenantId: string;
  notes: Note[];
  canWrite: boolean;
}) {
  const hq = useHq();
  const { busy, save } = useSave(tenantId);
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<Note | null>(null);
  const [removing, setRemoving] = useState<Note | null>(null);
  const put = (n: { id: string | null; body: string; pinned: boolean }) =>
    save("hq_save_tenant_note", { p_id: n.id, p_body: n.body.trim(), p_pinned: n.pinned });

  async function add(e: FormEvent) {
    e.preventDefault();
    if (body.trim() && (await put({ id: null, body, pinned: false }))) setBody("");
  }

  return (
    <Block
      title="Ekip içi notlar"
      note="Yalnızca HQ ekibi görür, firma görmez."
      icon={MessageSquareText}
      bodyClassName={blockBodyClass}
    >
      {canWrite && (
        <form onSubmit={(e) => void add(e)} className="flex flex-col items-end gap-3">
          <div className="w-full">
            <Field label="Yeni not" hint="Kimlik, sağlık ya da maaş bilgisi yazmayın.">
              {(p) => (
                <Textarea
                  {...p}
                  rows={3}
                  maxLength={2000}
                  placeholder="Örn. 40 kişilik ikinci şubeyi ocakta ekleyecekler"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Button type="submit" size="sm" disabled={busy || !body.trim()}>
            Notu kaydet
          </Button>
        </form>
      )}
      {notes.length === 0 ? (
        <EmptyState
          illustration="inbox"
          title="Henüz not yok"
          description="Görüşmelerde öğrendiklerinizi yazın, ekipten herkes aynı bilgiyle devam etsin."
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {notes.map((n) => {
            const mine = n.author_id === hq.userId;
            return (
              <li
                key={n.id}
                className={cn(
                  "flex flex-col gap-2 rounded-control border border-border p-3.5",
                  n.pinned && "border-border-strong bg-surface-muted",
                )}
              >
                <p className="text-sm whitespace-pre-line [overflow-wrap:anywhere]">{n.body}</p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="min-w-0 flex-1 basis-48 text-[0.8125rem] text-foreground-muted">
                    {n.pinned && <span className="font-medium text-foreground">Sabitlendi, </span>}
                    {n.author ?? OLD_USER},{" "}
                    <time dateTime={n.created_at}>
                      {dateTimeFmt.format(new Date(n.created_at))}
                    </time>
                    {n.edited_at && " (düzenlendi)"}
                  </p>
                  {canWrite && (
                    <span className="flex">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        disabled={busy}
                        aria-label={n.pinned ? "Sabitlemeyi kaldır" : "Notu üste sabitle"}
                        onClick={() => void put({ ...n, pinned: !n.pinned })}
                      >
                        {n.pinned ? <PinOff /> : <Pin />}
                      </Button>
                      {mine && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Notu düzenle"
                          onClick={() => setEditing(n)}
                        >
                          <Pencil />
                        </Button>
                      )}
                      {(mine || hq.permissions.has("hq.tenants.manage")) && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Notu sil"
                          onClick={() => setRemoving(n)}
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && !busy && setEditing(null)}>
        {editing && (
          <DialogContent
            icon={Pencil}
            title="Notu düzenle"
            footer={
              <>
                <DialogClose asChild>
                  <Button variant="secondary">Vazgeç</Button>
                </DialogClose>
                <Button
                  disabled={busy || !editing.body.trim()}
                  onClick={() => void put(editing).then((ok) => ok && setEditing(null))}
                >
                  {busy ? "Kaydediliyor…" : "Kaydet"}
                </Button>
              </>
            }
          >
            <Field label="Not">
              {(p) => (
                <Textarea
                  {...p}
                  rows={5}
                  maxLength={2000}
                  value={editing.body}
                  onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                />
              )}
            </Field>
          </DialogContent>
        )}
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && !busy && setRemoving(null)}
        title="Not silinsin mi?"
        description="Not geri getirilemez."
        confirmLabel="Notu sil"
        busy={busy}
        onConfirm={() =>
          void save("hq_delete_tenant_note", { p_id: removing?.id }).then(
            (ok) => ok && setRemoving(null),
          )
        }
      />
    </Block>
  );
}

export const NEW_TASK = (staff: Staff, userId: string): Draft => ({
  id: null,
  title: "",
  due: localDay(new Date(Date.now() + DAY).toISOString()),
  assignee: staff.some((s) => s.id === userId) ? userId : NOBODY,
});
export const taskReady = (d: Draft) => d.title.trim().length >= 3 && d.due !== "";
export const taskAssignee = (d: Draft) => (d.assignee === NOBODY ? null : d.assignee);

export type Draft = { id: string | null; title: string; due: string; assignee: string };

function Tasks({ tenant, care, canWrite }: { tenant: Tenant; care: Care; canWrite: boolean }) {
  const hq = useHq();
  const { busy, save } = useSave(tenant.id);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<Task | null>(null);
  const finish = (t: Task) =>
    save("hq_finish_tenant_task", { p_id: t.id, p_done: t.done_at === null });
  const valid = draft && taskReady(draft);
  const add = () => setDraft(NEW_TASK(care.staff, hq.userId));
  useAddressAction("gorev", () => canWrite && add());

  async function submit() {
    if (!draft || !valid) return;
    const ok = await save("hq_save_tenant_task", {
      p_id: draft.id,
      p_title: draft.title.trim(),
      p_due_on: draft.due,
      p_assignee_id: taskAssignee(draft),
    });
    if (ok) setDraft(null);
  }

  return (
    <Block
      title="Takip görevleri"
      icon={CalendarCheck}
      action={
        canWrite && (
          <Button size="sm" variant="secondary" onClick={add}>
            Görev ekle
          </Button>
        )
      }
    >
      {care.tasks.length === 0 ? (
        <p className="p-2.5 text-sm text-foreground-muted">
          Görev yok. Aranacak ya da hatırlanacak bir iş varsa tarih ve kişiyle ekleyin.
        </p>
      ) : (
        <Rows>
          {care.tasks.map((t) => {
            const done = t.done_at !== null;
            return (
              <li key={t.id} className="flex items-start gap-3 px-2.5 py-2.5 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={done}
                  disabled={!canWrite || busy}
                  aria-label={`${t.title}: ${done ? "yapıldı" : "yapılmadı"}`}
                  onCheckedChange={() => void finish(t)}
                />
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block [overflow-wrap:anywhere]",
                      done ? "text-foreground-muted line-through" : "font-medium",
                    )}
                  >
                    {t.title}
                  </span>
                  <span className="block text-[0.8125rem] text-foreground-muted">
                    {done ? (
                      `${t.done_by ?? OLD_USER} tamamladı, ${dayFmt.format(new Date(t.done_at!))}`
                    ) : (
                      <>
                        <span className={cn(t.due_on < today() && "font-medium text-danger")}>
                          {due(t.due_on)}
                        </span>
                        , {t.assignee ?? "kimseye verilmedi"}
                      </>
                    )}
                  </span>
                </span>
                {canWrite && (
                  <span className="flex">
                    {!done && (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${t.title}: düzenle`}
                        onClick={() =>
                          setDraft({
                            id: t.id,
                            title: t.title,
                            due: t.due_on,
                            assignee: t.assignee_id ?? NOBODY,
                          })
                        }
                      >
                        <Pencil />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${t.title}: sil`}
                      onClick={() => setRemoving(t)}
                    >
                      <Trash2 />
                    </Button>
                  </span>
                )}
              </li>
            );
          })}
        </Rows>
      )}
      <Dialog open={draft !== null} onOpenChange={(o) => !o && !busy && setDraft(null)}>
        {draft && (
          <DialogContent
            icon={CalendarCheck}
            title={draft.id ? "Görevi düzenle" : "Takip görevi ekle"}
            description="Günü yaklaşınca görevi üstlenen kişinin Genel bakış sayfasında görünür."
            footer={
              <>
                <DialogClose asChild>
                  <Button variant="secondary">Vazgeç</Button>
                </DialogClose>
                <Button disabled={busy || !valid} onClick={() => void submit()}>
                  {busy ? "Kaydediliyor…" : "Kaydet"}
                </Button>
              </>
            }
          >
            <TaskFields draft={draft} staff={care.staff} onChange={setDraft} />
          </DialogContent>
        )}
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && !busy && setRemoving(null)}
        title="Görev silinsin mi?"
        description={removing?.title}
        confirmLabel="Görevi sil"
        busy={busy}
        onConfirm={() =>
          void save("hq_delete_tenant_task", { p_id: removing?.id }).then(
            (ok) => ok && setRemoving(null),
          )
        }
      />
    </Block>
  );
}

export function TaskFields({
  draft,
  staff,
  onChange,
}: {
  draft: Draft;
  staff: Staff;
  onChange: (next: Draft) => void;
}) {
  return (
    <>
      <Field label="Yapılacak iş">
        {(p) => (
          <Input
            {...p}
            maxLength={200}
            placeholder="Örn. fiyat teklifi için ara"
            value={draft.title}
            onChange={(e) => onChange({ ...draft, title: e.target.value })}
          />
        )}
      </Field>
      <Field label="Tarih">
        {(p) => (
          <Input
            {...p}
            type="date"
            value={draft.due}
            onChange={(e) => onChange({ ...draft, due: e.target.value })}
          />
        )}
      </Field>
      <Field label="Kim yapacak">
        {(p) => (
          <Select value={draft.assignee} onValueChange={(v) => onChange({ ...draft, assignee: v })}>
            <SelectTrigger {...p}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NOBODY}>Kimse</SelectItem>
              {staff.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name ?? "Adsız kullanıcı"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
    </>
  );
}

/** The firm's support tickets in short; the thread itself opens in /destek. */
export function TenantTickets({ tenantId }: { tenantId: string }) {
  const { care, failed } = useCare(tenantId);
  if (!care) return failed ? <Failed /> : <OverviewSkeleton />;
  const s = care.support;
  if (!s) return null;
  return (
    <>
      <Facts label="Destek özeti">
        <Fact
          icon={Headphones}
          label="Destek kaydı"
          value={String(s.total)}
          note="Bugüne kadar açılan"
        />
        <Fact
          icon={BellRing}
          tone={s.open ? "warning" : "neutral"}
          label="Devam eden"
          value={String(s.open)}
          note={s.open ? "Henüz çözülmedi" : "Açık kayıt yok"}
        />
        <Fact
          icon={Clock}
          label="İlk yanıt"
          value={s.answer === null ? "Yok" : supportDuration(s.answer)}
          note="Kayıtların ortanca süresi"
        />
        <Fact
          icon={Star}
          label="Değerlendirme"
          value={s.rating === null ? "Yok" : `${s.rating.toLocaleString("tr-TR")} / 5`}
          note="Firmanın verdiği puanların ortalaması"
        />
      </Facts>
      <Block
        title="Destek kayıtları"
        note={s.total > s.tickets.length ? `Son ${s.tickets.length} kayıt` : undefined}
        icon={Headphones}
      >
        {s.tickets.length === 0 ? (
          <EmptyState
            illustration="inbox"
            title="Destek kaydı yok"
            description="Firma henüz destek kaydı açmadı."
          />
        ) : (
          <Rows>
            {s.tickets.map((t) => (
              <Row
                key={t.id}
                title={
                  <Link to={`/destek/${t.id}`} className={linkClass}>
                    {t.subject}
                  </Link>
                }
                detail={`#${t.number}, son mesaj ${listTime(t.last_message_at)}${t.rating ? `, puan ${t.rating}/5` : ""}`}
              >
                <SupportStatusBadge status={t.status} hq />
              </Row>
            ))}
          </Rows>
        )}
      </Block>
    </>
  );
}

const loadMine = () => supabase.rpc("hq_my_tenant_tasks");

/** Genel bakış: the person's own tasks of this week; nothing when there are none. */
export function MyTasks() {
  const { data } =
    usePolled<
      { id: string; tenant_id: string; tenant_name: string; title: string; due_on: string }[]
    >(loadMine);
  if (!data?.length) return null;
  return (
    <Block title="Takip görevlerim" note="Geciken ve bu haftaki işler." icon={CalendarCheck}>
      <Rows>
        {data.map((t) => {
          const late = t.due_on < today();
          return (
            <Row
              key={t.id}
              lead={
                <IconTile
                  icon={CalendarCheck}
                  tone={late ? "danger" : t.due_on === today() ? "warning" : "neutral"}
                  size="md"
                />
              }
              title={t.title}
              detail={t.tenant_name}
            >
              <Badge tone={late ? "danger" : "neutral"}>{due(t.due_on)}</Badge>
              <Button asChild size="sm" variant="secondary">
                <Link
                  to={`/firmalar/${t.tenant_id}?bolum=takip`}
                  aria-label={`${t.tenant_name}: aç`}
                >
                  Aç
                </Link>
              </Button>
            </Row>
          );
        })}
      </Rows>
    </Block>
  );
}
