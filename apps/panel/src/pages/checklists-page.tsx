import { t } from "@motivera/ui/i18n";
import {
  Badge,
  Button,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
  Block,
  blockBodyClass,
  IconTile,
  Row,
  Rows,
} from "@motivera/ui";
import { ArrowDown, ArrowUp, ClipboardList, Plus, X } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { waitingChanged } from "../lib/waiting";
import {
  CommentsButton,
  KIND_LABEL,
  type Kind,
  Progress,
  type Run,
  RunDialog,
  StartDialog,
  SYSTEM_LABEL,
  TaskComments,
  WHO_LABEL,
  fmtDay,
} from "./checklists-parts";

interface MyTask {
  id: string;
  title: string;
  due_on: string;
  kind: Kind;
  person_name: string;
  overdue: boolean;
  shared: boolean;
  comments: number;
}
interface RunRow extends Run {
  employee_id: string;
  full_name: string;
  openTask?: string;
}
interface Item {
  title: string;
  who: keyof typeof WHO_LABEL;
  due_days: number;
  system_check: keyof typeof SYSTEM_LABEL | null;
}

interface Template {
  kind: Kind;
  items: Item[];
  auto_start: boolean;
}

const AUTO_START: Record<Kind, { label: string; hint: string }> = {
  onboarding: {
    label: t("Yeni personel eklenince kendiliğinden başlat"),
    hint: t(
      "İşe giriş tarihi en çok 7 gün önce ya da ileride olan kişilerde başlar; Excel aktarımı da buna dahildir.",
    ),
  },
  offboarding: {
    label: t("Ayrılış girilince kendiliğinden başlat"),
    hint: t(
      "Personel kartında durum “Ayrılış sürecinde” ya da “Ayrıldı” olup ayrılış tarihi girilince başlar.",
    ),
  },
};

/** Süreçler: onboarding / offboarding lists. Everyone ticks their own tasks; HR prepares the lists and follows progress. */
export function ChecklistsPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("checklists.manage");
  const [mine, setMine] = useState<MyTask[]>();
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [templates, setTemplates] = useState<Partial<Record<Kind, Template>>>({});
  const [starting, setStarting] = useState(false);
  const [open, setOpen] = useState<RunRow | null>(null);
  const [talking, setTalking] = useState<string | null>(null);
  // A comment notification opens /surecler?gorev=<task>&liste=<run>.
  const [query, setQuery] = useSearchParams();
  const askedTask = query.get("gorev");
  const askedRun = query.get("liste");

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
      for (const t of (data as Template[] | null) ?? []) m[t.kind] = t;
      setTemplates(m);
    });
  }, [panel.tenantId, manage]);
  useEffect(load, [load]);

  useEffect(() => {
    if (!askedTask || !mine) return;
    const run = runs.find((r) => r.id === askedRun);
    if (mine.some((t) => t.id === askedTask)) setTalking(askedTask);
    else if (run) setOpen({ ...run, openTask: askedTask });
    else return;
    setQuery({}, { replace: true });
  }, [askedTask, askedRun, mine, runs, setQuery]);

  async function tick(t: MyTask) {
    const { error } = await supabase.rpc("complete_checklist_task", {
      p_task_id: t.id,
      p_done: true,
    });
    if (error) return toast.error(error.message);
    waitingChanged();
    load();
  }

  return (
    <Page
      title={t("Süreçler")}
      description={t("Yeni gelen ve ayrılan kişiler için yapılacak işleri tek listede toplar.")}
      actions={manage && <Button onClick={() => setStarting(true)}>{t("Süreç başlat")}</Button>}
    >
      {manage && (
        <ol className="grid gap-3 framed p-4 text-sm sm:grid-cols-3">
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
          ].map(([h, t], i) => (
            <li key={h} className="flex gap-3">
              <span className="flex size-6 flex-none items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                {i + 1}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{h}</span>
                <span className="text-foreground-muted">{t}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      <Tabs
        key={query.get("sekme")}
        defaultValue={manage && query.get("sekme") === "takip" ? "takip" : "gorevler"}
      >
        <TabsList>
          <TabsTrigger value="gorevler">
            {t("Görevlerim")}
            {mine?.length ? ` (${mine.length})` : ""}
          </TabsTrigger>
          {manage && <TabsTrigger value="takip">{t("Takip")}</TabsTrigger>}
          {manage && <TabsTrigger value="listeler">{t("Listeler")}</TabsTrigger>}
        </TabsList>

        <TabsContent value="gorevler">
          {mine === undefined ? (
            <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
          ) : mine.length === 0 ? (
            <p className="framed px-4 py-6 text-sm text-foreground-muted">
              {t(
                "Sizi bekleyen görev yok. Size bir görev atandığında burada ve bildirimlerde görünür.",
              )}
            </p>
          ) : (
            <Block title={t("Sizi bekleyen görevler")} icon={MODULE_ICONS.surecler}>
              <Rows>
                {mine.map((task) => (
                  <li key={task.id} className="flex flex-wrap items-start gap-3 px-2.5 py-2.5">
                    <input
                      type="checkbox"
                      className="mt-1 size-4"
                      aria-label={t("{title} tamamlandı", { title: task.title })}
                      checked={false}
                      onChange={() => void tick(task)}
                    />
                    <span className="flex min-w-0 flex-1 basis-56 flex-col">
                      <span className="text-sm font-medium">{task.title}</span>
                      <span className="text-xs text-foreground-muted">
                        {task.person_name} · {KIND_LABEL[task.kind]} ·{" "}
                        {t("son gün {day}", { day: fmtDay(task.due_on) })}
                        {task.shared ? t(" · İK ortak görevi") : ""}
                      </span>
                    </span>
                    {task.overdue && <Badge tone="danger">{t("Gecikmiş")}</Badge>}
                    <CommentsButton
                      title={task.title}
                      count={task.comments ?? 0}
                      open={talking === task.id}
                      onClick={() => setTalking(talking === task.id ? null : task.id)}
                    />
                    {talking === task.id && (
                      <TaskComments
                        taskId={task.id}
                        canWrite
                        onCount={(n) =>
                          setMine((xs) =>
                            xs?.map((x) => (x.id === task.id ? { ...x, comments: n } : x)),
                          )
                        }
                      />
                    )}
                  </li>
                ))}
              </Rows>
            </Block>
          )}
        </TabsContent>

        {manage && (
          <TabsContent value="takip">
            {runs.length === 0 ? (
              <p className="framed px-4 py-6 text-sm text-foreground-muted">
                {t("Henüz başlatılmış liste yok. Sağ üstteki “Süreç başlat” ile ilk listeyi açın.")}
              </p>
            ) : (
              <Block title={t("Başlatılan listeler")} icon={MODULE_ICONS.surecler}>
                <Rows>
                  {runs.map((r) => (
                    <Row
                      key={r.id}
                      lead={<IconTile icon={MODULE_ICONS.surecler} />}
                      title={r.full_name}
                      detail={`${KIND_LABEL[r.kind]} · ${fmtDay(r.anchor_on)}${r.status === "closed" ? t(" · kapandı") : ""}`}
                    >
                      <Progress run={r} />
                      <Button size="sm" variant="secondary" onClick={() => setOpen(r)}>
                        {t("Görevleri aç")}
                      </Button>
                    </Row>
                  ))}
                </Rows>
              </Block>
            )}
          </TabsContent>
        )}

        {manage && (
          <TabsContent value="listeler">
            <div className="flex flex-col gap-4">
              {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
                <TemplateEditor key={k} kind={k} template={templates[k]} onSaved={load} />
              ))}
            </div>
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
        <RunDialog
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

function TemplateEditor({
  kind,
  template,
  onSaved,
}: {
  kind: Kind;
  template: Template | undefined;
  onSaved: () => void;
}) {
  const panel = usePanel();
  const [items, setItems] = useState<Item[]>([]);
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!template) return;
    setItems(template.items);
    setAuto(template.auto_start);
  }, [template]);

  // Saved at once and without a reload: unsaved items below must survive.
  async function switchAuto(on: boolean) {
    setAuto(on);
    const { error } = await supabase.rpc("set_checklist_auto_start", {
      p_tenant_id: panel.tenantId,
      p_kind: kind,
      p_on: on,
    });
    if (error) {
      setAuto(!on);
      return toast.error(error.message);
    }
    toast.success(on ? t("Liste kendiliğinden başlayacak") : t("Liste yalnızca elle başlatılacak"));
  }

  const set = (i: number, patch: Partial<Item>) =>
    setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: number) =>
    setItems((xs) => {
      const j = i + d;
      if (j < 0 || j >= xs.length) return xs;
      const c = [...xs];
      [c[i], c[j]] = [c[j]!, c[i]!];
      return c;
    });

  async function save() {
    if (items.some((x) => !x.title.trim())) return toast.error(t("Boş madde var"));
    setBusy(true);
    const { error } = await supabase.rpc("save_checklist_template", {
      p_tenant_id: panel.tenantId,
      p_kind: kind,
      p_items: items,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("Liste kaydedildi. Başlamış listeler değişmez, yenileri bunu kullanır."));
    onSaved();
  }

  return (
    <Block
      title={t("{kind} listesi", { kind: KIND_LABEL[kind] })}
      icon={ClipboardList}
      bodyClassName={blockBodyClass}
      action={
        <>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setItems((xs) => [...xs, { title: "", who: "hr", due_days: 0, system_check: null }])
            }
          >
            <Plus className="size-4" />
            {t("Madde ekle")}
          </Button>
          <Button size="sm" onClick={() => void save()} disabled={busy}>
            {t("Kaydet")}
          </Button>
        </>
      }
    >
      <label className="flex items-start gap-3 rounded-card border border-border bg-background p-3 text-sm">
        <Switch
          checked={auto}
          disabled={!template}
          onCheckedChange={(on) => void switchAuto(on)}
          aria-label={AUTO_START[kind].label}
        />
        <span className="flex flex-col gap-0.5">
          <span className="font-medium">{AUTO_START[kind].label}</span>
          <span className="text-xs text-foreground-muted">{AUTO_START[kind].hint}</span>
        </span>
      </label>
      <p className="text-xs text-foreground-muted">
        {kind === "onboarding"
          ? t(
              "Gün sayısı işe başlama gününe göredir; eksi değer öncesini gösterir (−3 = 3 gün önce).",
            )
          : t(
              "Gün sayısı son çalışma gününe göredir; eksi değer öncesini gösterir (−3 = 3 gün önce).",
            )}
      </p>
      {items.length > 0 && (
        <div
          aria-hidden
          className="hidden gap-2 px-[calc(0.75rem+1px)] text-xs font-medium text-foreground-muted md:grid md:grid-cols-[minmax(0,1fr)_9rem_6rem_6.5rem]"
        >
          <span>{t("Ne yapılacak")}</span>
          <span>{t("Kim yapar")}</span>
          <span>{t("Kaç gün")}</span>
          <span />
        </div>
      )}
      <ul className="flex flex-col gap-2">
        {items.map((it, i) => (
          <li
            key={i}
            className="grid items-center gap-2 rounded-card border border-border bg-background p-3 md:grid-cols-[minmax(0,1fr)_9rem_6rem_6.5rem]"
          >
            <span className="flex min-w-0 flex-col gap-1">
              <Input
                aria-label={t("Madde")}
                value={it.title}
                maxLength={150}
                onChange={(e) => set(i, { title: e.target.value })}
              />
              {it.system_check && (
                <span className="text-xs text-foreground-muted">
                  {SYSTEM_LABEL[it.system_check]}
                </span>
              )}
            </span>
            <Select value={it.who} onValueChange={(v) => set(i, { who: v as Item["who"] })}>
              <SelectTrigger aria-label={t("Kim yapar")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(WHO_LABEL) as (keyof typeof WHO_LABEL)[]).map((w) => (
                  <SelectItem key={w} value={w}>
                    {WHO_LABEL[w]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Input
              aria-label={t("Gün")}
              type="number"
              min={-60}
              max={365}
              value={it.due_days}
              onChange={(e) => set(i, { due_days: Math.trunc(Number(e.target.value) || 0) })}
            />
            <span className="flex">
              <Button
                size="sm"
                variant="ghost"
                aria-label={t("Yukarı")}
                onClick={() => move(i, -1)}
              >
                <ArrowUp className="size-4" />
              </Button>
              <Button size="sm" variant="ghost" aria-label={t("Aşağı")} onClick={() => move(i, 1)}>
                <ArrowDown className="size-4" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={t("Maddeyi sil")}
                onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}
              >
                <X className="size-4" />
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </Block>
  );
}
