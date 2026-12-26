import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Input,
  Page,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
} from "@motivera/ui";
import { t } from "@motivera/ui/i18n";
import { BellRing, CalendarClock, Plus, Settings, TriangleAlert } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useAskedRecord } from "../lib/asked-record";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { CelebrationDialog, CelebrationStrip } from "./announcement-celebrations";
import { Editor, type Saved, type Start } from "./announcement-editor";
import { Inbox, type Mine } from "./announcement-inbox";
import { Manage, type ManageActions, type Managed } from "./announcement-manage";

/** Announcements: everyone reads theirs; people with announcements.manage also write, publish and see who read. */
export function AnnouncementsPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("announcements.manage");
  const compose = (useLocation().state as { compose?: Start } | null)?.compose;
  const navigate = useNavigate();
  // Taken once: a reload after publishing must not open the same text again.
  useEffect(() => {
    if (compose) void navigate(".", { replace: true, state: null });
  }, [compose, navigate]);
  const [mine, setMine] = useState<Mine[]>();
  const [managed, setManaged] = useState<Managed[]>();
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState("inbox");
  const [picked, setPicked] = useState<string>();
  const [asked, setAsked] = useState<{ id: string; at: number }>();
  const [editing, setEditing] = useState<{ id?: string; copyOf?: string; start?: Start } | null>(
    // Another page can hand over a title and a text to start from (survey results).
    compose && manage ? { start: compose } : null,
  );
  const [settings, setSettings] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [scheduling, setScheduling] = useState<{ id: string; title: string } | null>(null);
  const [remindId, setRemindId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Managed | null>(null);

  const load = useCallback(() => {
    supabase
      .rpc("my_announcements", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setMine((data as Mine[] | null) ?? []));
    if (manage)
      supabase.rpc("list_announcements", { p_tenant_id: panel.tenantId }).then(({ data }) => {
        setManaged((data as Managed[] | null) ?? []);
        setVersion((v) => v + 1);
      });
  }, [panel.tenantId, manage]);
  useEffect(load, [load]);
  const reloadMine = useCallback(() => {
    supabase
      .rpc("my_announcements", { p_tenant_id: panel.tenantId })
      .then(({ data }) => data && setMine(data as Mine[]));
  }, [panel.tenantId]);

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

  // Sent to the person: opens it. Only managed: its row under management.
  useAskedRecord(
    mine && (!manage || managed)
      ? (id) => {
          setEditing(null);
          if (mine.some((a) => a.id === id)) {
            setTab("inbox");
            setAsked({ id, at: Date.now() });
            return true;
          }
          if (managed?.some((a) => a.id === id)) {
            setTab("manage");
            setPicked(id);
            return true;
          }
          return false;
        }
      : undefined,
  );

  const actions: ManageActions = {
    edit: (id) => setEditing({ id }),
    copy: (id) => setEditing({ copyOf: id }),
    publish: (a) => setConfirm(a.id),
    schedule: (a) => setScheduling(a),
    unschedule: (id) =>
      void act("unschedule_announcement", id, t("Zamanlama kaldırıldı, duyuru taslakta")),
    remove: (a) => setRemoving(a),
    remind: (id) => setRemindId(id),
    pin: async (id, pinned) => {
      const { error } = await supabase.rpc("pin_announcement", { p_id: id, p_pinned: pinned });
      if (error) return toast.error(error.message);
      load();
    },
  };

  function closeEditor(saved?: Saved) {
    setEditing(null);
    load();
    if (!saved) return;
    setTab("manage");
    setPicked(saved.id);
    if (saved.then === "publish") setConfirm(saved.id);
    if (saved.then === "schedule") setScheduling(saved);
  }

  const unread = mine?.filter((a) => !a.read_at).length ?? 0;

  return (
    <Page
      title={editing ? (editing.id ? t("Duyuruyu düzenle") : t("Yeni duyuru")) : t("Duyurular")}
      description={
        editing
          ? t("Yayınlandıktan sonra metin değiştirilemez.")
          : t("Firmanızın size ilettiği duyurular.")
      }
      actions={
        manage &&
        !editing && (
          <>
            <Button variant="ghost" onClick={() => setSettings(true)}>
              <Settings className="size-4" />
              {t("Kutlama ayarları")}
            </Button>
            <Button onClick={() => setEditing({})}>
              <Plus className="size-4" />
              {t("Yeni duyuru")}
            </Button>
          </>
        )
      }
    >
      {editing ? (
        <Editor
          key={editing.id ?? editing.copyOf ?? "new"}
          id={editing.id}
          copyOf={editing.copyOf}
          start={editing.start}
          onClose={closeEditor}
        />
      ) : (
        <>
          <CelebrationStrip tenantId={panel.tenantId} />
          {manage && (
            <Tabs className="self-start" value={tab} onValueChange={setTab}>
              <TabsList>
                <TabsTrigger value="inbox">
                  {unread ? t("Bana gelen ({count})", { count: unread }) : t("Bana gelen")}
                </TabsTrigger>
                <TabsTrigger value="manage">{t("Yayın yönetimi")}</TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          {mine === undefined || (tab === "manage" && !managed) ? (
            <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
          ) : tab === "manage" && manage ? (
            <Manage
              all={managed!}
              picked={picked}
              onPick={setPicked}
              actions={actions}
              version={version}
            />
          ) : (
            <Inbox mine={mine} asked={asked} onChanged={reloadMine} />
          )}
        </>
      )}

      {settings && (
        <CelebrationDialog tenantId={panel.tenantId} onClose={() => setSettings(false)} />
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
      <ConfirmDialog
        icon={<TriangleAlert />}
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={
          removing?.status === "draft" ? t("Taslak silinsin mi?") : t("Duyuru arşivlensin mi?")
        }
        description={
          removing?.status === "draft"
            ? t("Taslak ve ekleri silinir, geri alınamaz.")
            : t("Alıcılar duyuruyu artık göremez.")
        }
        confirmLabel={removing?.status === "draft" ? t("Sil") : t("Arşivle")}
        tone="danger"
        onConfirm={() => {
          const a = removing;
          setRemoving(null);
          if (!a) return;
          void act(
            "archive_announcement",
            a.id,
            a.status === "draft" ? t("Taslak silindi") : t("Duyuru arşivlendi"),
          );
        }}
      />
      <ConfirmDialog
        illustration="publish"
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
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
          const target = confirm;
          if (!target) return;
          setPublishing(true);
          void act("publish_announcement", target, t("Duyuru yayınlandı")).finally(() => {
            setPublishing(false);
            setConfirm(null);
          });
        }}
      />
    </Page>
  );
}

/** Local date-time picker: the person picks a time in their own time zone; the server checks it is in the future. */
function ScheduleDialog({
  a,
  onClose,
}: {
  a: { id: string; title: string };
  onClose: (done: boolean) => void;
}) {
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
