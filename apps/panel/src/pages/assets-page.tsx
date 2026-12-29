import { t } from "@motivera/ui/i18n";
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
  toast,
} from "@motivera/ui";
import { Archive, Plus, Search, Undo2, Upload, Users } from "@motivera/ui/icons";
import { Boxes, Download, Printer, UserCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useAskedRecord } from "../lib/asked-record";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { waitingChanged } from "../lib/waiting";
import {
  AssignDialog,
  ItemTile,
  LabelsDialog,
  ReturnDialog,
  categoryIcon,
  dayText,
} from "./assets-dialogs";
import { ImportDialog } from "./assets-import-dialog";
import { ItemDialog } from "./assets-item-dialog";
import { type HandoverItem, handoverPdf } from "./assets-pdf";
import { ImportantSwitch } from "./important";
import { RECORD_LOCALE } from "./pdf-frame";
import { docPath } from "./documents";
import { Pager } from "./pager";
import { saveFile } from "./request-view";

interface Mine extends HandoverItem {
  assignment_id: string;
  asset_id: string;
  category: string | null;
}
export interface Item {
  id: string;
  tag: string;
  name: string;
  category: string | null;
  serial_no: string | null;
  note: string | null;
  status: "in_stock" | "assigned" | "retired";
  assignment_id: string | null;
  holder_id: string | null;
  holder_name: string | null;
  assigned_at: string | null;
  confirmed_at: string | null;
  holder_unit: string | null;
  holder_status: string | null;
  holder_leave_on: string | null;
  warranty_until: string | null;
}
interface Past {
  assignment_id: string;
  employee_id: string;
  holder_name: string;
  assigned_at: string;
  confirmed_at: string | null;
  returned_at: string | null;
  return_note: string | null;
  return_condition: "ok" | "damaged" | "missing" | null;
}

const PAGE = 10;
const leaving = (a: Item) => a.holder_status === "leaving" || a.holder_status === "left";
const FILTERS = {
  all: [t("Bütün kalemler"), () => true],
  stock: [t("Depoda"), (a: Item) => a.status === "in_stock"],
  held: [t("Zimmetli"), (a: Item) => a.status === "assigned"],
  waiting: [t("Onay bekleyen"), (a: Item) => a.status === "assigned" && !a.confirmed_at],
  leaving: [t("Ayrılanlarda"), leaving],
  retired: [t("Kullanım dışı"), (a: Item) => a.status === "retired"],
} satisfies Record<string, [string, (a: Item) => boolean]>;
type Filter = keyof typeof FILTERS;
const ASKED: Record<string, Filter> = { onaysiz: "waiting", ayrilanda: "leaving" };

const lower = (s: string) => s.toLocaleLowerCase("tr");
const today = () => new Date().toLocaleDateString("sv");
/** Within 30 days, or already over. */
const warrantySoon = (day: string | null) =>
  !!day && new Date(day).getTime() - Date.now() < 30 * 86_400_000;

/** Every item: read in ranges, so a large firm's figures and pages are not cut short. */
async function listAssets(tenantId: string): Promise<Item[] | null> {
  const rows: Item[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .rpc("list_assets", { p_tenant_id: tenantId })
      .range(from, from + 999);
    if (error) return null;
    const page = (data as Item[] | null) ?? [];
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

/** Zimmet: everyone sees and confirms their own items; people with assets.manage manage items and handovers. */
export function AssetsPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("assets.manage");
  const asked = useSearchParams()[0].get("goster");
  const [mine, setMine] = useState<Mine[]>();
  const [items, setItems] = useState<Item[]>();
  const [tab, setTab] = useState<string>();
  const [filter, setFilter] = useState<Filter>(ASKED[asked ?? ""] ?? "all");
  const [category, setCategory] = useState("all");
  const [q, setQ] = useState("");
  const [person, setPerson] = useState("");
  const [page, setPage] = useState(0);
  const [peoplePage, setPeoplePage] = useState(0);
  const [open, setOpen] = useState<string>();
  const [editing, setEditing] = useState<Partial<Item> | null>(null);
  const [importing, setImporting] = useState(false);
  const [labels, setLabels] = useState(false);
  const [assigning, setAssigning] = useState<string[]>();
  const [returning, setReturning] = useState<string[]>();
  const [retiring, setRetiring] = useState<Item | null>(null);

  const load = useCallback(() => {
    void supabase.rpc("my_assets", { p_tenant_id: panel.tenantId }).then(({ data }) => {
      setMine((data as Mine[] | null) ?? []);
    });
    if (manage)
      void listAssets(panel.tenantId).then((rows) => {
        if (rows) setItems(rows);
        else toast.error(t("Zimmet listesi okunamadı. Sayfayı yenileyin."));
      });
  }, [panel.tenantId, manage]);
  useEffect(load, [load]);
  // A record asked for by search may be on any page: it opens in the side panel.
  useAskedRecord(
    manage
      ? items && ((id) => (items.some((a) => a.id === id) ? (setOpen(id), true) : false))
      : mine && (() => false),
  );

  async function confirm(m: Mine) {
    const { error } = await supabase.rpc("confirm_asset", { p_assignment_id: m.assignment_id });
    if (error) return toast.error(t("Teslim onayı kaydedilemedi"));
    toast.success(t("Teslim aldığınız kaydedildi"));
    // Confirming the last one must not move the person to another tab.
    setTab("benim");
    waitingChanged();
    load();
  }

  const unconfirmed = mine?.filter((m) => !m.confirmed_at).length ?? 0;
  const own = <MyItems mine={mine} onConfirm={(m) => void confirm(m)} unconfirmed={unconfirmed} />;
  if (!manage)
    return (
      <Page title={t("Zimmet")} description={t("Üzerinize zimmetli eşyalar.")}>
        {own}
      </Page>
    );

  const all = items ?? [];
  const wanted = lower(q.trim());
  const shown = all.filter(
    (a) =>
      FILTERS[filter][1](a) &&
      (category === "all" || a.category === category) &&
      lower(`${a.name} ${a.tag} ${a.serial_no ?? ""} ${a.holder_name ?? ""}`).includes(wanted),
  );
  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const at = Math.min(page, pages - 1);

  const byHolder = new Map<string, Item[]>();
  for (const a of all)
    if (a.holder_id) byHolder.set(a.holder_id, [...(byHolder.get(a.holder_id) ?? []), a]);
  const holders = [...byHolder.values()]
    .filter((held) => lower(held[0]!.holder_name ?? "").includes(lower(person.trim())))
    .sort(
      (a, b) =>
        Number(leaving(b[0]!)) - Number(leaving(a[0]!)) ||
        (a[0]!.holder_name ?? "").localeCompare(b[0]!.holder_name ?? "", "tr"),
    );
  const peoplePages = Math.max(1, Math.ceil(holders.length / PAGE));
  const peopleAt = Math.min(peoplePage, peoplePages - 1);

  const item = all.find((a) => a.id === open);
  const categories = [...new Set(all.flatMap((a) => a.category ?? []))].sort((a, b) =>
    a.localeCompare(b, "tr"),
  );
  const count = (f: Filter) => all.filter(FILTERS[f][1]).length;
  const figures: [Filter, string, string, boolean?][] = [
    ["held", t("Zimmetli"), t("Çalışanlarda duran eşya")],
    ["stock", t("Depoda"), t("Verilmeye hazır")],
    ["waiting", t("Teslim onayı bekleyen"), t("Kişi henüz onaylamadı")],
    ["leaving", t("Ayrılanlarda kalan"), t("Ayrılan ya da ayrılacak kişilerde"), true],
  ];
  const narrow = (f: Filter) => {
    setFilter(f);
    setPage(0);
    setTab("kalemler");
  };
  const current = tab ?? (!asked && unconfirmed > 0 ? "benim" : "kalemler");

  /** The open handovers of one person, with the notes written when they were given. */
  async function record(held: Item[]): Promise<HandoverItem[] | null> {
    const { data, error } = await supabase.rpc("employee_assets", {
      p_employee_id: held[0]!.holder_id,
    });
    const ids = new Set(held.map((a) => a.assignment_id));
    const rows = ((data as Mine[] | null) ?? []).filter((r) => ids.has(r.assignment_id));
    if (error || rows.length !== held.length) {
      toast.error(t("Tutanak hazırlanamadı. Sayfayı yenileyip tekrar deneyin."));
      return null;
    }
    return rows;
  }

  async function download(held: Item[]) {
    const rows = await record(held);
    if (!rows) return;
    const name = held[0]!.holder_name ?? "";
    try {
      const blob = await handoverPdf(panel.tenantId, panel.tenantName, name, rows, "sign");
      saveFile(blob, `Zimmet tutanağı ${name}.pdf`); // i18n-stored
    } catch {
      toast.error(t("PDF hazırlanamadı"));
    }
  }

  /** Keeps the record of a confirmed handover with the person's documents. */
  async function keep(a: Item) {
    const rows = await record([a]);
    const row = rows?.[0];
    if (!row?.confirmed_at || !a.holder_id) return;
    const doc = {
      tenant_id: panel.tenantId,
      employee_id: a.holder_id,
      kind: "Zimmet tutanağı", // i18n-stored
      title: `${row.tag} · ${row.name} · ${new Date(row.assigned_at).toLocaleDateString(RECORD_LOCALE)}`,
    };
    const { data: same } = await supabase
      .from("employee_documents")
      .select("id")
      .match(doc)
      .limit(1);
    if (same?.length) return toast.info(t("Bu tutanak kişinin belgelerinde zaten var"));
    const name = a.holder_name ?? "";
    let file: Blob;
    try {
      file = await handoverPdf(panel.tenantId, panel.tenantName, name, [row], "record");
    } catch {
      return toast.error(t("Tutanak hazırlanamadı. Tekrar deneyin."));
    }
    const type = "application/pdf";
    const path = docPath(panel.tenantId, a.holder_id, type);
    const files = supabase.storage.from("documents");
    const up = await files.upload(path, file, { contentType: type });
    if (up.error) return toast.error(t("Tutanak yüklenemedi. Tekrar deneyin."));
    const { error } = await supabase
      .from("employee_documents")
      .insert({ ...doc, file_path: path, mime_type: type, size_bytes: file.size });
    if (error) {
      await files.remove([path]);
      return toast.error(t("Tutanak kaydedilemedi. Tekrar deneyin."));
    }
    toast.success(t("Tutanak {person} adlı kişinin belgelerine kaydedildi", { person: name }));
  }

  const card = (id: string) =>
    panel.permissions.has("employees.view")
      ? `/${panel.slug}/personel/${id}?sekme=zimmet`
      : undefined;

  return (
    <Page
      title={t("Zimmet")}
      description={t("Firmanın eşyaları, kimde oldukları ve geçmişleri.")}
      actions={
        <span className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setImporting(true)}>
            <Upload />
            {t("Toplu ekle")}
          </Button>
          <Button
            variant="secondary"
            disabled={all.every((a) => a.status === "retired")}
            onClick={() => setLabels(true)}
          >
            <Printer />
            {t("Etiketleri yazdır")}
          </Button>
          <Button variant="secondary" onClick={() => setEditing({})}>
            <Plus />
            {t("Yeni kalem")}
          </Button>
          <Button disabled={count("stock") === 0} onClick={() => setAssigning([])}>
            <UserCheck />
            {t("Zimmet ver")}
          </Button>
        </span>
      }
    >
      {all.length > 0 && (
        <div className="grid grid-cols-2 gap-4 border-t border-border pt-5 sm:grid-cols-4 sm:gap-0 sm:divide-x sm:divide-border">
          {figures.map(([key, label, note, danger]) => (
            <button
              key={key}
              type="button"
              onClick={() => narrow(key)}
              className="flex flex-col gap-1 text-left sm:px-6 sm:first:pl-0"
            >
              <span className="text-sm text-foreground-muted">{label}</span>
              <span
                className={cn(
                  "font-heading text-2xl font-semibold tabular-nums",
                  danger && count(key) > 0 && "text-danger",
                )}
              >
                {count(key)}
              </span>
              <span className="text-xs text-foreground-muted">{note}</span>
            </button>
          ))}
        </div>
      )}

      <Tabs value={current} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="kalemler">
            <Boxes className="size-4" />
            {t("Kalemler")}
          </TabsTrigger>
          <TabsTrigger value="kisiler">
            <Users className="size-4" />
            {t("Kişiler")}
          </TabsTrigger>
          <TabsTrigger value="benim">
            <UserCheck className="size-4" />
            {t("Zimmetlerim")}
            {unconfirmed > 0 && ` (${unconfirmed})`}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="kalemler" className="flex flex-col gap-4">
          {items === undefined ? (
            <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
          ) : items.length === 0 ? (
            <EmptyState
              illustration="import"
              title={t("Henüz kalem eklenmedi")}
              description={t(
                "Bilgisayar, telefon, araç gibi eşyaları tek tek ekleyin ya da hazır listenizi yükleyin.",
              )}
              action={
                <span className="flex flex-wrap justify-center gap-2">
                  <Button variant="secondary" onClick={() => setImporting(true)}>
                    <Upload />
                    {t("Toplu ekle")}
                  </Button>
                  <Button onClick={() => setEditing({})}>
                    <Plus />
                    {t("Yeni kalem")}
                  </Button>
                </span>
              }
            />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <label className="relative min-w-56 flex-1">
                  <span className="sr-only">{t("Kalem ara")}</span>
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted" />
                  <Input
                    className="pl-9"
                    placeholder={t("Ad, numara, seri no ya da kişi ara")}
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value);
                      setPage(0);
                    }}
                  />
                </label>
                <Select
                  value={category}
                  onValueChange={(v) => {
                    setCategory(v);
                    setPage(0);
                  }}
                >
                  <SelectTrigger className="w-44" aria-label={t("Kategori")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tüm kategoriler")}</SelectItem>
                    {categories.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={filter} onValueChange={(v) => narrow(v as Filter)}>
                  <SelectTrigger className="w-44" aria-label={t("Durum")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(FILTERS).map(([key, [label]]) => (
                      <SelectItem key={key} value={key}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {shown.length === 0 ? (
                <EmptyState illustration="assets" title={t("Bu süzgeçle kalem yok")} />
              ) : (
                <ul className="divide-y divide-border border-t border-border">
                  {shown.slice(at * PAGE, (at + 1) * PAGE).map((a) => (
                    <li key={a.id} className="flex items-center gap-4 hover:bg-card">
                      <button
                        type="button"
                        onClick={() => setOpen(a.id)}
                        className="grid min-w-0 flex-1 items-center gap-x-6 gap-y-2 py-3 text-left lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_13rem]"
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <ItemTile category={a.category} />
                          <span className="min-w-0">
                            <b className="block truncate text-sm font-medium">{a.name}</b>
                            <span className="block truncate text-xs text-foreground-muted">
                              {a.tag}
                              {a.serial_no &&
                                ` · ${t("seri no {serial}", { serial: a.serial_no })}`}
                            </span>
                          </span>
                        </span>
                        <span className="flex min-w-0 items-center gap-2">
                          {a.holder_id ? (
                            <>
                              <Avatar name={a.holder_name ?? ""} id={a.holder_id} size={28} />
                              <span className="min-w-0">
                                <span className="block truncate text-sm">{a.holder_name}</span>
                                <span className="block text-xs text-foreground-muted">
                                  {t("{date} tarihinde verildi", {
                                    date: dayText(a.assigned_at!),
                                  })}
                                </span>
                              </span>
                            </>
                          ) : (
                            <span className="text-sm text-foreground-muted">
                              {FILTERS[a.status === "retired" ? "retired" : "stock"][0]}
                            </span>
                          )}
                        </span>
                        <span className="flex flex-wrap gap-1">
                          {leaving(a) && <Badge tone="danger">{t("Ayrılıyor")}</Badge>}
                          {a.status === "assigned" && !a.confirmed_at && (
                            <Badge tone="warning">{t("Onay bekliyor")}</Badge>
                          )}
                          {a.status !== "retired" && warrantySoon(a.warranty_until) && (
                            <Badge tone="warning">
                              {a.warranty_until! < today()
                                ? t("Garanti bitti")
                                : t("Garanti bitiyor")}
                            </Badge>
                          )}
                        </span>
                      </button>
                      {a.status === "retired" ? (
                        <span className="w-24" />
                      ) : (
                        <Button
                          size="sm"
                          variant="secondary"
                          className="w-24"
                          onClick={() =>
                            a.holder_id ? setReturning([a.id]) : setAssigning([a.id])
                          }
                        >
                          {a.holder_id ? t("İade al") : t("Ver")}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <Pager page={at} pages={pages} onPage={setPage} />
            </>
          )}
        </TabsContent>

        <TabsContent value="kisiler" className="flex flex-col gap-4">
          <label className="relative">
            <span className="sr-only">{t("Kişi ara")}</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted" />
            <Input
              className="pl-9"
              placeholder={t("Kişi ara")}
              value={person}
              onChange={(e) => {
                setPerson(e.target.value);
                setPeoplePage(0);
              }}
            />
          </label>
          {holders.length === 0 ? (
            <EmptyState
              illustration="assets"
              title={person ? t("Bu adla zimmetli kişi yok") : t("Kimsede zimmetli eşya yok")}
            />
          ) : (
            <ul className="divide-y divide-border border-t border-border">
              {holders.slice(peopleAt * PAGE, (peopleAt + 1) * PAGE).map((held) => {
                const p = held[0]!;
                const href = card(p.holder_id!);
                const who = (
                  <>
                    <Avatar name={p.holder_name ?? ""} id={p.holder_id!} size={40} />
                    <span className="min-w-0">
                      <b className="block truncate text-sm font-medium">{p.holder_name}</b>
                      <span
                        className={cn(
                          "text-xs",
                          leaving(p) ? "text-danger" : "text-foreground-muted",
                        )}
                      >
                        {p.holder_leave_on
                          ? t("Son iş günü {date}", { date: dayText(p.holder_leave_on) })
                          : p.holder_unit}
                      </span>
                    </span>
                  </>
                );
                return (
                  <li
                    key={p.holder_id}
                    className="grid items-center gap-x-6 gap-y-3 py-4 lg:grid-cols-[16rem_minmax(0,1fr)_auto]"
                  >
                    {href ? (
                      <Link to={href} className="flex items-center gap-3 hover:underline">
                        {who}
                      </Link>
                    ) : (
                      <span className="flex items-center gap-3">{who}</span>
                    )}
                    <span className="flex flex-wrap gap-2">
                      {held.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => setOpen(a.id)}
                          className="flex items-center gap-2 rounded-full border border-border py-1 pr-3 pl-1 text-sm hover:bg-card"
                        >
                          <ItemTile category={a.category} small />
                          {a.name}
                        </button>
                      ))}
                    </span>
                    <span className="flex gap-2">
                      <Button size="sm" variant="ghost" onClick={() => void download(held)}>
                        <Download />
                        {t("Tutanak")}
                      </Button>
                      <Button
                        size="sm"
                        variant={leaving(p) ? "primary" : "secondary"}
                        onClick={() => setReturning(held.map((a) => a.id))}
                      >
                        <Undo2 />
                        {held.length > 1 ? t("Hepsini iade al") : t("İade al")}
                      </Button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <Pager page={peopleAt} pages={peoplePages} onPage={setPeoplePage} />
        </TabsContent>

        <TabsContent value="benim">{own}</TabsContent>
      </Tabs>

      <Sheet
        open={!!item}
        onOpenChange={(o) => !o && setOpen(undefined)}
        icon={categoryIcon(item?.category ?? null)}
        title={item?.name ?? ""}
        description={[item?.tag, item?.category].filter(Boolean).join(" · ")}
        footer={
          item && item.status !== "retired" ? (
            <div className="flex w-full flex-wrap justify-between gap-2">
              <span className="flex gap-2">
                <Button variant="secondary" onClick={() => setEditing(item)}>
                  {t("Düzenle")}
                </Button>
                {item.status === "in_stock" && (
                  <Button variant="ghost" onClick={() => setRetiring(item)}>
                    {t("Kullanım dışı")}
                  </Button>
                )}
              </span>
              <Button
                onClick={() => {
                  setOpen(undefined);
                  if (item.holder_id) setReturning([item.id]);
                  else setAssigning([item.id]);
                }}
              >
                {item.holder_id ? t("İade al") : t("Zimmet ver")}
              </Button>
            </div>
          ) : undefined
        }
      >
        {item && (
          <ItemDetail
            key={item.id}
            item={item}
            href={card}
            onDownload={() => download([item])}
            onKeep={
              item.confirmed_at && panel.permissions.has("employees.documents.edit")
                ? () => keep(item)
                : undefined
            }
          />
        )}
      </Sheet>

      {editing && (
        <ItemDialog
          item={editing}
          items={all}
          onClose={(saved) => {
            setEditing(null);
            if (saved) load();
          }}
        />
      )}
      {importing && (
        <ImportDialog
          items={all}
          onClose={(done) => {
            setImporting(false);
            if (done) load();
          }}
        />
      )}
      {labels && (
        <LabelsDialog
          items={all.filter((a) => a.status !== "retired")}
          onClose={() => setLabels(false)}
        />
      )}
      {assigning && (
        <AssignDialog
          items={all}
          start={assigning}
          onClose={(done) => {
            setAssigning(undefined);
            if (done) load();
          }}
        />
      )}
      {returning && (
        <ReturnDialog
          items={all.filter((a) => returning.includes(a.id) && a.assignment_id)}
          onClose={(done) => {
            setReturning(undefined);
            if (done) load();
          }}
        />
      )}
      <ConfirmDialog
        icon={<Archive />}
        open={retiring !== null}
        onOpenChange={(o) => !o && setRetiring(null)}
        title={t("Kalem kullanım dışı bırakılsın mı?")}
        description={
          retiring
            ? t("{name} ({tag}) artık zimmetlenemez.", { name: retiring.name, tag: retiring.tag })
            : ""
        }
        points={[t("Kayıt ve geçmiş zimmetler silinmez."), t("Bu işlem geri alınamaz.")]}
        confirmLabel={t("Kullanım dışı bırak")}
        tone="danger"
        onConfirm={async () => {
          const a = retiring;
          setRetiring(null);
          if (!a) return;
          const { error } = await supabase.rpc("retire_asset", { p_asset_id: a.id });
          if (error) return toast.error(error.message);
          toast.success(t("Kalem kullanım dışı bırakıldı"));
          load();
        }}
      />
    </Page>
  );
}

function MyItems({
  mine,
  unconfirmed,
  onConfirm,
}: {
  mine: Mine[] | undefined;
  unconfirmed: number;
  onConfirm: (m: Mine) => void;
}) {
  if (mine === undefined)
    return <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>;
  if (mine.length === 0)
    return (
      <EmptyState
        illustration="assets"
        title={t("Üzerinize zimmetli eşya yok")}
        description={t(
          "Size bir eşya verildiğinde burada görünür, teslim aldığınızı buradan onaylarsınız.",
        )}
      />
    );
  return (
    <div className="flex flex-col gap-3">
      {unconfirmed > 0 && (
        <p className="text-sm text-foreground-muted">
          {t("{count} eşya teslim onayınızı bekliyor", { count: unconfirmed })}
        </p>
      )}
      <ul className="divide-y divide-border border-y border-border">
        {mine.map((m) => (
          <li
            key={m.assignment_id}
            data-record={m.asset_id}
            className="flex items-center gap-3 py-4"
          >
            <ItemTile category={m.category} />
            <span className="min-w-0 flex-1">
              <b className="block truncate text-sm font-medium">{m.name}</b>
              <span className="text-xs text-foreground-muted">
                {m.tag}
                {m.serial_no && ` · ${t("seri no {serial}", { serial: m.serial_no })}`}
                {` · ${t("{date} tarihinde verildi", { date: dayText(m.assigned_at) })}`}
              </span>
            </span>
            {m.confirmed_at ? (
              <Badge tone="success">{t("Teslim aldınız")}</Badge>
            ) : (
              <Button size="sm" onClick={() => onConfirm(m)}>
                {t("Teslim aldım")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

const CONDITION = { damaged: t("hasarlı"), missing: t("eksik parça"), ok: t("sağlam") };

/** The side panel of one item: who has it, its details and everyone who had it. */
function ItemDetail({
  item,
  href,
  onDownload,
  onKeep,
}: {
  item: Item;
  href: (employeeId: string) => string | undefined;
  onDownload: () => Promise<unknown>;
  onKeep: (() => Promise<unknown>) | undefined;
}) {
  const [past, setPast] = useState<Past[] | null>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void supabase.rpc("asset_history", { p_asset_id: item.id }).then(({ data, error }) => {
      if (!cancelled) setPast(error ? null : ((data as Past[] | null) ?? []));
    });
    return () => {
      cancelled = true;
    };
  }, [item.id, item.status, item.confirmed_at]);
  const panel = usePanel();
  const run = (task: () => Promise<unknown>) => () => {
    setBusy(true);
    void task().finally(() => setBusy(false));
  };
  const card = item.holder_id ? href(item.holder_id) : undefined;

  return (
    <div className="flex flex-col gap-6">
      {item.holder_id ? (
        <div className="flex flex-col gap-3 border-b border-border pb-5">
          <div className="flex items-center gap-3">
            <Avatar name={item.holder_name ?? ""} id={item.holder_id} size={40} />
            <span className="min-w-0 flex-1">
              {card ? (
                <Link to={card} className="block text-sm font-medium hover:underline">
                  {item.holder_name}
                </Link>
              ) : (
                <b className="block text-sm font-medium">{item.holder_name}</b>
              )}
              <span className="text-xs text-foreground-muted">
                {[
                  item.holder_unit,
                  item.confirmed_at ? t("teslim onaylandı") : t("teslim onayı bekleniyor"),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={busy} onClick={run(onDownload)}>
              <Download />
              {t("Tutanağı indir")}
            </Button>
            {onKeep && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={run(onKeep)}>
                {t("Belgelere kaydet")}
              </Button>
            )}
          </div>
          {item.assignment_id && (
            <ImportantSwitch
              module="assets"
              recordId={item.assignment_id}
              disabled={!panel.permissions.has("assets.manage")}
            />
          )}
        </div>
      ) : (
        <p className="border-b border-border pb-5 text-sm text-foreground-muted">
          {item.status === "retired"
            ? t("Kullanım dışı: yeniden zimmetlenemez.")
            : t("Depoda, verilmeye hazır.")}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-4 text-sm">
        <div>
          <dt className="text-foreground-muted">{t("Seri no")}</dt>
          <dd>{item.serial_no ?? t("Yok")}</dd>
        </div>
        <div>
          <dt className="text-foreground-muted">{t("Garanti bitişi")}</dt>
          <dd className={cn(warrantySoon(item.warranty_until) && "text-danger")}>
            {item.warranty_until ? dayText(item.warranty_until) : t("Girilmedi")}
          </dd>
        </div>
        {item.note && (
          <div className="col-span-2">
            <dt className="text-foreground-muted">{t("Not")}</dt>
            <dd className="break-words">{item.note}</dd>
          </div>
        )}
      </dl>
      <div>
        <h3 className="mb-3 text-sm font-medium">{t("Geçmiş")}</h3>
        {past === undefined ? (
          <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
        ) : past === null ? (
          <p className="text-sm text-danger">{t("Geçmiş okunamadı.")}</p>
        ) : past.length === 0 ? (
          <p className="text-sm text-foreground-muted">{t("Henüz kimseye verilmedi.")}</p>
        ) : (
          <ol className="ml-3 border-l border-border">
            {past.map((h) => (
              <li key={h.assignment_id} className="relative pb-5 pl-6">
                <span className="absolute top-0 -left-3">
                  <Avatar name={h.holder_name} id={h.employee_id} size={24} />
                </span>
                <span className="block text-sm">{h.holder_name}</span>
                <span className="block text-xs text-foreground-muted">
                  {dayText(h.assigned_at)}
                  {" – "}
                  {h.returned_at ? dayText(h.returned_at) : t("devam ediyor")}
                </span>
                {(h.return_condition || h.return_note) && (
                  <span
                    className={cn(
                      "block text-xs",
                      h.return_condition && h.return_condition !== "ok"
                        ? "text-danger"
                        : "text-foreground-muted",
                    )}
                  >
                    {[h.return_condition && CONDITION[h.return_condition], h.return_note]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
