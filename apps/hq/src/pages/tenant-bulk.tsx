import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@motivera/ui";
import { CalendarCheck, CircleUserRound, Mail, Megaphone, Tag } from "@motivera/ui/icons";
import { type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { useFirmTemplates } from "./firm-email-templates";
import {
  type Draft,
  NEW_TASK,
  NOBODY,
  type Staff,
  TaskFields,
  taskAssignee,
  taskReady,
} from "./tenant-care";
import { Compose } from "./tenant-mail";
import type { Tenant } from "./tenants";

type Kind = "owner" | "tag" | "task" | "mail";
/** An open window. It keeps the firms it was opened with, whatever happens to the list behind it. */
export interface Bulk {
  kind: Kind;
  firms: Tenant[];
  clear: () => void;
}

/** "Ege Lojistik, Toros Yapı ve 4 firma daha" */
const names = (firms: Pick<Tenant, "name">[]) =>
  firms.length <= 3
    ? firms.map((f) => f.name).join(", ")
    : `${firms[0]!.name}, ${firms[1]!.name} ve ${firms.length - 2} firma daha`;

/** Buttons for the chosen firms; each needs the permission it needs for one firm. */
export function BulkButtons({ firms, onOpen }: { firms: Tenant[]; onOpen: (kind: Kind) => void }) {
  const { permissions } = useHq();
  const care = permissions.has("hq.tenants.care");
  const button = (kind: Kind, icon: ReactNode, label: string) => (
    <Button size="sm" variant="secondary" onClick={() => onOpen(kind)}>
      {icon}
      {label}
    </Button>
  );
  return (
    <>
      {care && button("owner", <CircleUserRound />, "Sorumlu ata")}
      {care && button("tag", <Tag />, "Etiketle")}
      {care && button("task", <CalendarCheck />, "Görev ekle")}
      {permissions.has("hq.tenants.mail") && button("mail", <Mail />, "E-posta gönder")}
      {permissions.has("hq.announcements.manage") && (
        <Button asChild size="sm" variant="secondary">
          <Link to="/duyurular?islem=yeni" state={{ firms: firms.map((f) => f.id) }}>
            <Megaphone />
            Duyuru yaz
          </Link>
        </Button>
      )}
    </>
  );
}

/** Lives outside the table, so a reload of the list never closes it. */
export function BulkWindow({
  bulk: { kind, firms, clear },
  knownTags,
  onClose,
}: {
  bulk: Bulk;
  knownTags: string[];
  onClose: () => void;
}) {
  const props = {
    firms,
    onClose: (done: boolean) => {
      onClose();
      if (done) clear();
    },
  };
  if (kind === "owner") return <OwnerDialog {...props} />;
  if (kind === "tag") return <TagDialog {...props} knownTags={knownTags} />;
  if (kind === "task") return <TaskDialog {...props} />;
  return <MailDialog {...props} />;
}

function useStaff() {
  const [staff, setStaff] = useState<Staff>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void supabase.rpc("hq_care_staff").then(({ data, error }) => {
      setFailed(Boolean(error));
      if (!error) setStaff(data as Staff);
    });
  }, []);
  return { staff, failed };
}

/** Runs one change for all firms: it happens to every one of them or to none. */
function useBulk(firms: Tenant[], onClose: (done: boolean) => void) {
  const { refresh } = useHq();
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string>();
  async function run(fn: string, args: Record<string, unknown>, done: string, invalid?: string) {
    setBusy(true);
    setAlert(undefined);
    const { error } = await supabase.rpc(fn, { p_tenant_ids: firms.map((f) => f.id), ...args });
    setBusy(false);
    if (error)
      return setAlert(
        error.code === "42501"
          ? "Bu işlem için yetkiniz yok."
          : error.code === "22023" && invalid
            ? invalid
            : error.code
              ? "Kaydedilemedi, hiçbir firma değişmedi. Yeniden deneyin."
              : // No answer: it may have been saved, and a second try would add the tasks twice.
                "Yanıt alınamadı. Yeniden denemeden önce firmalardan birine bakın, kaydedilmiş olabilir.",
      );
    toast.success(done);
    refresh();
    onClose(true);
  }
  return { busy, alert, run };
}

function BulkDialog({
  icon,
  title,
  firms,
  save,
  busy,
  ready,
  alert,
  onSave,
  onClose,
  children,
}: {
  icon: typeof Tag;
  title: string;
  firms: Tenant[];
  save: string;
  busy: boolean;
  ready: boolean;
  alert?: string;
  onSave: () => void;
  onClose: (done: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose(false)}>
      <DialogContent
        icon={icon}
        title={title}
        description={names(firms)}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => onClose(false)}>
              Vazgeç
            </Button>
            <Button type="submit" form="bulk" disabled={busy || !ready}>
              {busy ? "Kaydediliyor…" : save}
            </Button>
          </>
        }
      >
        {alert && <Alert>{alert}</Alert>}
        <form
          id="bulk"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !busy) onSave();
          }}
        >
          {children}
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface Props {
  firms: Tenant[];
  onClose: (done: boolean) => void;
}
const NO_STAFF = "HQ ekibi yüklenemedi. Pencereyi kapatıp yeniden açın.";

function OwnerDialog({ firms, onClose }: Props) {
  const { staff, failed } = useStaff();
  const { busy, alert, run } = useBulk(firms, onClose);
  const [owner, setOwner] = useState("");
  const replaced = firms.filter((f) => f.careOwnerId && f.careOwnerId !== owner).length;
  const n = firms.length;
  return (
    <BulkDialog
      icon={CircleUserRound}
      title={`${n} firmaya sorumlu ata`}
      firms={firms}
      save={owner === NOBODY ? "Sorumluyu kaldır" : "Sorumluyu ata"}
      busy={busy}
      ready={owner !== ""}
      alert={failed ? NO_STAFF : alert}
      onClose={onClose}
      onSave={() =>
        void run(
          "hq_bulk_tenant_care",
          {
            p_set_owner: true,
            p_owner_id: owner === NOBODY ? null : owner,
            p_add_tag: null,
            p_remove_tag: null,
          },
          owner === NOBODY ? `${n} firmanın sorumlusu kaldırıldı` : `${n} firmaya sorumlu atandı`,
        )
      }
    >
      <Field
        label="HQ sorumlusu"
        hint={
          owner && replaced
            ? `${replaced} firmanın şu anki sorumlusu değişir.`
            : "Firmayla ilgilenen kişi. Firma bunu görmez."
        }
      >
        {(p) => (
          <Select value={owner} onValueChange={setOwner} disabled={!staff}>
            <SelectTrigger {...p}>
              <SelectValue placeholder="Bir kişi seçin" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NOBODY}>Kimse</SelectItem>
              {staff?.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name ?? "Adsız kullanıcı"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
    </BulkDialog>
  );
}

const low = (s: string) => s.toLocaleLowerCase("tr-TR");

function TagDialog({ firms, knownTags, onClose }: Props & { knownTags: string[] }) {
  const { busy, alert, run } = useBulk(firms, onClose);
  const [add, setAdd] = useState(true);
  const [tag, setTag] = useState("");
  const [gone, setGone] = useState("");
  const there = [...new Set(firms.flatMap((f) => f.tags))].sort((a, b) =>
    a.localeCompare(b, "tr-TR"),
  );
  const text = tag.trim();
  // The same tag of another firm keeps its spelling, so the list filter shows it once.
  const known = knownTags.find((t) => low(t) === low(text)) ?? text;
  const n = firms.length;
  return (
    <BulkDialog
      icon={Tag}
      title={`${n} firmayı etiketle`}
      firms={firms}
      save={add ? "Etiketi ekle" : "Etiketi kaldır"}
      busy={busy}
      ready={Boolean(add ? text : gone)}
      alert={alert}
      onClose={onClose}
      onSave={() =>
        void run(
          "hq_bulk_tenant_care",
          {
            p_set_owner: false,
            p_owner_id: null,
            p_add_tag: add ? known : null,
            p_remove_tag: add ? null : gone,
          },
          add ? `${n} firmaya "${known}" eklendi` : `"${gone}" etiketi kaldırıldı`,
          "Seçilen firmalardan birinde zaten 10 etiket var. Hiçbir firma değişmedi.",
        )
      }
    >
      {there.length > 0 && (
        <Field label="İşlem">
          {(p) => (
            <Select value={add ? "add" : "remove"} onValueChange={(v) => setAdd(v === "add")}>
              <SelectTrigger {...p}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="add">Etiket ekle</SelectItem>
                <SelectItem value="remove">Etiket kaldır</SelectItem>
              </SelectContent>
            </Select>
          )}
        </Field>
      )}
      {add ? (
        <Field label="Etiket" hint="Firmaların var olan etiketleri kalır.">
          {(p) => (
            <Input
              {...p}
              list="bulk-tags"
              maxLength={30}
              autoComplete="off"
              placeholder="Örn. pilot firma"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
            />
          )}
        </Field>
      ) : (
        <Field label="Kaldırılacak etiket">
          {(p) => (
            <Select value={gone} onValueChange={setGone}>
              <SelectTrigger {...p}>
                <SelectValue placeholder="Bir etiket seçin" />
              </SelectTrigger>
              <SelectContent>
                {there.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t} ({firms.filter((f) => f.tags.includes(t)).length} firma)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
      )}
      <datalist id="bulk-tags">
        {knownTags.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
    </BulkDialog>
  );
}

function TaskDialog({ firms, onClose }: Props) {
  const { userId } = useHq();
  const { staff, failed } = useStaff();
  const { busy, alert, run } = useBulk(firms, onClose);
  const [changed, setChanged] = useState<Draft>();
  const [fresh] = useState(() => NEW_TASK([{ id: userId, name: null }], userId));
  const draft = changed ?? fresh;
  // Somebody without the permission to see firms cannot take the task.
  const assignee = staff?.some((s) => s.id === draft.assignee) ? draft.assignee : NOBODY;
  const shown = { ...draft, assignee };
  return (
    <BulkDialog
      icon={CalendarCheck}
      title={`${firms.length} firmaya görev ekle`}
      firms={firms}
      save="Görevleri ekle"
      busy={busy}
      ready={Boolean(staff) && taskReady(shown)}
      alert={failed ? NO_STAFF : alert}
      onClose={onClose}
      onSave={() =>
        void run(
          "hq_bulk_tenant_task",
          {
            p_title: shown.title.trim(),
            p_due_on: shown.due,
            p_assignee_id: taskAssignee(shown),
          },
          `${firms.length} firmaya görev eklendi`,
        )
      }
    >
      <p className="text-sm text-foreground-muted">Her firma için ayrı bir görev açılır.</p>
      <TaskFields draft={shown} staff={staff ?? []} onChange={setChanged} />
    </BulkDialog>
  );
}

export function MailDialog({
  firms,
  onClose,
}: {
  firms: Pick<Tenant, "id" | "name">[];
  onClose: Props["onClose"];
}) {
  const { templates, failed } = useFirmTemplates(true);
  if (!templates)
    return (
      <Dialog open onOpenChange={(o) => !o && onClose(false)}>
        <DialogContent icon={Mail} title="Firma sahiplerine e-posta" description={names(firms)}>
          {failed ? (
            <Alert>Şablonlar yüklenemedi. Pencereyi kapatıp yeniden açın.</Alert>
          ) : (
            <p role="status" className="text-sm text-foreground-muted">
              Yükleniyor…
            </p>
          )}
        </DialogContent>
      </Dialog>
    );
  return (
    <Compose
      title={`${firms.length} firma sahibine e-posta`}
      description={`Her firmaya kendi adıyla ayrı e-posta gider: ${names(firms)}.`}
      note="Önizlemedeki ad ve firma örnektir. Kurulumu bitiren firmaya kurulum hatırlatması gitmez."
      ask={`${firms.length} firmaya e-posta gönderilsin mi?`}
      send={(key, template, text) =>
        supabase.rpc("hq_bulk_firm_mail", {
          p_key: key,
          p_tenant_ids: firms.map((f) => f.id),
          p_template_id: template,
          p_subject: text.subject,
          p_body: text.body,
        })
      }
      templates={templates}
      onClose={onClose}
    />
  );
}
