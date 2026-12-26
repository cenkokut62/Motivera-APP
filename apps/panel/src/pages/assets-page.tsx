import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Badge,
  Block,
  Button,
  ConfirmDialog,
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
  toast,
  IconTile,
  Row,
  Rows,
} from "@motivera/ui";
import { ClipboardList, Plus, Archive, Send, Undo2, Upload } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { Narrowed } from "./narrowed";
import { MODULE_ICONS } from "../lib/module-icons";
import { logoUrl } from "../lib/tenant";
import { usePanel } from "../lib/panel";
import { useAskedRecord } from "../lib/asked-record";
import { supabase } from "../lib/supabase";
import { waitingChanged } from "../lib/waiting";
import {
  type Handover,
  handoverImage,
  type LabelSize,
  labelSizeProblem,
  printHandover,
  printLabels,
  RECORD_LOCALE,
} from "./assets-print";
import { ImportDialog } from "./assets-import-dialog";
import { ItemDialog } from "./assets-item-dialog";
import { docPath } from "./documents";
import { own } from "./payroll-section";

interface Mine {
  assignment_id: string;
  asset_id: string;
  tag: string;
  name: string;
  category: string | null;
  serial_no: string | null;
  assigned_at: string;
  confirmed_at: string | null;
  note: string | null;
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
}
const STATUS: Record<Item["status"], string> = {
  in_stock: t("Depoda"),
  assigned: t("Zimmetli"),
  retired: t("Kullanım dışı"),
};
const POPUP_BLOCKED = t("Yazdırma penceresi açılamadı, açılır pencerelere izin verin");
const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });

/** Zimmet: everyone sees and confirms their own items; people with assets.manage manage items and handovers. */
export function AssetsPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("assets.manage");
  const [mine, setMine] = useState<Mine[]>();
  const [items, setItems] = useState<Item[]>([]);
  const [editing, setEditing] = useState<Partial<Item> | null>(null);
  const [importing, setImporting] = useState(false);
  const [labels, setLabels] = useState(false);
  const [saving, setSaving] = useState<string>();
  const [assigning, setAssigning] = useState<Item | null>(null);
  const [returning, setReturning] = useState<Item | null>(null);
  const [retiring, setRetiring] = useState<Item | null>(null);
  // From the start page: ?goster=onaysiz (receipt not confirmed) or ayrilanda (still with people who left).
  const view = useSearchParams()[0].get("goster");
  const [leavers, setLeavers] = useState<Set<string>>();
  useEffect(() => {
    if (view !== "ayrilanda" || !manage) return;
    void supabase
      .rpc("asset_leavers", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setLeavers(new Set((data as string[] | null) ?? [])));
  }, [panel.tenantId, view, manage]);
  const shown =
    view === "onaysiz"
      ? items.filter((a) => a.status === "assigned" && !a.confirmed_at)
      : view === "ayrilanda"
        ? items.filter((a) => leavers?.has(a.id))
        : items;

  const load = useCallback(() => {
    supabase
      .rpc("my_assets", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setMine((data as Mine[] | null) ?? []));
    if (manage)
      supabase
        .rpc("list_assets", { p_tenant_id: panel.tenantId })
        .then(({ data }) => setItems((data as Item[] | null) ?? []));
  }, [panel.tenantId, manage]);
  useEffect(load, [load]);
  useAskedRecord(mine && (() => false));

  async function confirm(m: Mine) {
    const { error } = await supabase.rpc("confirm_asset", { p_assignment_id: m.assignment_id });
    if (error) return toast.error(t("Teslim onayı kaydedilemedi"));
    toast.success(t("Teslim aldığınız kaydedildi"));
    waitingChanged();
    load();
  }

  /** The open handover of an item, with the note written when it was given; null after an error toast. */
  async function handover(a: Item): Promise<Handover | null> {
    const { data, error } = await supabase.rpc("employee_assets", { p_employee_id: a.holder_id });
    const row = (data as Mine[] | null)?.find((r) => r.assignment_id === a.assignment_id);
    if (error || !row) {
      toast.error(t("Tutanak hazırlanamadı. Sayfayı yenileyip tekrar deneyin."));
      return null;
    }
    return { ...row, firm: panel.tenantName, person: a.holder_name ?? "" };
  }

  async function print(a: Item) {
    const h = await handover(a);
    if (!h) return;
    const { data } = await supabase
      .from("tenant_profiles")
      .select("logo_path")
      .eq("tenant_id", panel.tenantId)
      .maybeSingle();
    if (!printHandover({ ...h, logo: await logoUrl(data?.logo_path) })) toast.error(POPUP_BLOCKED);
  }

  async function saveRecord(a: Item) {
    const h = await handover(a);
    if (!h?.confirmed_at || !a.holder_id) return;
    const doc = {
      tenant_id: panel.tenantId,
      employee_id: a.holder_id,
      kind: "Zimmet tutanağı", // i18n-stored
      title: `${h.tag} · ${h.name} · ${new Date(h.assigned_at).toLocaleDateString(RECORD_LOCALE)}`,
    };
    const { data: same } = await supabase
      .from("employee_documents")
      .select("id")
      .match(doc)
      .limit(1);
    if (same?.length) return toast.info(t("Bu tutanak kişinin belgelerinde zaten var"));
    const image = await handoverImage({ ...h, confirmed_at: h.confirmed_at });
    if (!image) return toast.error(t("Tutanak hazırlanamadı. Tekrar deneyin."));
    const path = docPath(panel.tenantId, a.holder_id, image.type);
    const files = supabase.storage.from("documents");
    const up = await files.upload(path, image, { contentType: image.type });
    if (up.error) return toast.error(t("Tutanak yüklenemedi. Tekrar deneyin."));
    const { error } = await supabase
      .from("employee_documents")
      .insert({ ...doc, file_path: path, mime_type: image.type, size_bytes: image.size });
    if (error) {
      await files.remove([path]);
      return toast.error(t("Tutanak kaydedilemedi. Tekrar deneyin."));
    }
    toast.success(t("Tutanak {person} adlı kişinin belgelerine kaydedildi", { person: h.person }));
  }

  const unconfirmed = mine?.filter((m) => !m.confirmed_at).length ?? 0;

  return (
    <Page
      title={t("Zimmet")}
      description={t("Üzerinize zimmetli eşyalar ve firmanın zimmet kalemleri.")}
      actions={
        manage && (
          <span className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setImporting(true)}>
              <Upload />
              {t("Toplu ekle")}
            </Button>
            <Button
              variant="secondary"
              disabled={items.every((a) => a.status === "retired")}
              onClick={() => setLabels(true)}
            >
              {t("Etiketleri yazdır")}
            </Button>
            <Button onClick={() => setEditing({})}>
              <Plus className="size-4" />
              {t("Yeni kalem")}
            </Button>
          </span>
        )
      }
    >
      {/* A narrowed list was asked for: it comes first, without my own things above it. */}
      {!(manage && view) && (
        <Block
          title={t("Zimmetlerim")}
          icon={MODULE_ICONS.zimmet}
          note={
            unconfirmed > 0
              ? t("{count} eşya teslim onayınızı bekliyor", { count: unconfirmed })
              : undefined
          }
        >
          {mine === undefined ? (
            <p className="p-3 text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
          ) : mine.length === 0 ? (
            <EmptyState
              illustration="assets"
              title={t("Üzerinize zimmetli eşya yok")}
              description={t(
                "Size bir eşya verildiğinde burada görünür, teslim aldığınızı buradan onaylarsınız.",
              )}
            />
          ) : (
            <Rows>
              {mine.map((m) => (
                <Row
                  key={m.assignment_id}
                  data-record={m.asset_id}
                  lead={
                    <IconTile
                      icon={MODULE_ICONS.zimmet}
                      tone={m.confirmed_at ? "success" : "neutral"}
                    />
                  }
                  title={m.name}
                  detail={`${m.tag}${m.serial_no ? ` · ${t("seri no {serial}", { serial: m.serial_no })}` : ""} · ${t("{date} tarihinde verildi", { date: dateFmt.format(new Date(m.assigned_at)) })}`}
                >
                  {m.confirmed_at ? (
                    <Badge tone="success">{t("Teslim aldınız")}</Badge>
                  ) : (
                    <Button size="sm" onClick={() => void confirm(m)}>
                      {t("Teslim aldım")}
                    </Button>
                  )}
                </Row>
              ))}
            </Rows>
          )}
        </Block>
      )}

      {manage && (
        <Block
          title={t("Zimmet kalemleri")}
          icon={ClipboardList}
          note={t("Firmanın eşyaları ve kimde oldukları")}
        >
          {view && items.length > 0 && <Narrowed count={shown.length} />}
          {items.length === 0 ? (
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
            <Rows>
              {shown.map((a) => (
                <Row
                  key={a.id}
                  data-record={a.id}
                  lead={<IconTile icon={MODULE_ICONS.zimmet} />}
                  title={a.name}
                  detail={[
                    a.tag,
                    a.holder_name,
                    a.status === "assigned" && !a.confirmed_at && t("teslim onayı bekleniyor"),
                    a.category,
                    a.serial_no && t("seri no {serial}", { serial: a.serial_no }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                >
                  <Badge tone={a.status === "in_stock" ? "success" : "neutral"}>
                    {STATUS[a.status]}
                  </Badge>
                  {a.status === "in_stock" && (
                    <>
                      <Button size="sm" onClick={() => setAssigning(a)}>
                        {t("Ver")}
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setEditing(a)}>
                        {t("Düzenle")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRetiring(a)}>
                        {t("Kullanım dışı")}
                      </Button>
                    </>
                  )}
                  {a.status === "assigned" && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => void print(a)}>
                        {t("Tutanağı yazdır")}
                      </Button>
                      {a.confirmed_at && panel.permissions.has("employees.documents.edit") && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={saving !== undefined}
                          onClick={() => {
                            setSaving(a.id);
                            void saveRecord(a).finally(() => setSaving(undefined));
                          }}
                        >
                          {saving === a.id ? t("Kaydediliyor…") : t("Belgelere kaydet")}
                        </Button>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => setReturning(a)}>
                        {t("İade al")}
                      </Button>
                    </>
                  )}
                </Row>
              ))}
            </Rows>
          )}
        </Block>
      )}

      {editing && (
        <ItemDialog
          item={editing}
          items={items}
          onClose={(saved) => {
            setEditing(null);
            if (saved) load();
          }}
        />
      )}
      {importing && (
        <ImportDialog
          items={items}
          onClose={(done) => {
            setImporting(false);
            if (done) load();
          }}
        />
      )}
      {labels && (
        <LabelsDialog
          items={items.filter((a) => a.status !== "retired")}
          onClose={() => setLabels(false)}
        />
      )}
      {assigning && (
        <AssignDialog
          item={assigning}
          onClose={(done) => {
            setAssigning(null);
            if (done) load();
          }}
        />
      )}
      {returning && (
        <ReturnDialog
          item={returning}
          onClose={(done) => {
            setReturning(null);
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

/** Label size, remembered in this browser per firm: it belongs to the printer next to it. */
function LabelsDialog({ items, onClose }: { items: Item[]; onClose: () => void }) {
  const panel = usePanel();
  const key = `motivera:labels:${panel.tenantId}`;
  const [size, setSize] = useState<{ printer: string; width: string; height: string }>(() => {
    const start = { printer: "a4", width: "50", height: "30" };
    try {
      return { ...start, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
    } catch {
      return start;
    }
  });
  const [error, setError] = useState<string>();

  async function print() {
    const chosen: LabelSize =
      size.printer === "a4" ? "a4" : { width: Number(size.width), height: Number(size.height) };
    const problem = labelSizeProblem(chosen);
    if (problem) return setError(problem);
    try {
      localStorage.setItem(key, JSON.stringify(size));
    } catch {
      // Storage is off: the size is asked again next time.
    }
    if (await printLabels(panel.tenantName, items, chosen)) onClose();
    else toast.error(POPUP_BLOCKED);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={MODULE_ICONS.zimmet}
        title={t("Etiketleri yazdır")}
        description={t("Kullanım dışı olmayan {count} kalemin etiketi hazırlanır.", {
          count: items.length,
        })}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={() => void print()}>{t("Yazdır")}</Button>
          </>
        }
      >
        <form className="flex flex-col gap-4" onSubmit={own(print)}>
          <Field label={t("Kağıt")}>
            {(p) => (
              <Select
                value={size.printer}
                onValueChange={(printer) => setSize({ ...size, printer })}
              >
                <SelectTrigger {...p}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="a4">{t("A4 kağıt, 2 sütun")}</SelectItem>
                  <SelectItem value="label">{t("Etiket yazıcısı")}</SelectItem>
                </SelectContent>
              </Select>
            )}
          </Field>
          {size.printer === "label" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                {(["width", "height"] as const).map((k) => (
                  <Field key={k} label={k === "width" ? t("En (mm)") : t("Boy (mm)")}>
                    {(p) => (
                      <Input
                        {...p}
                        type="number"
                        inputMode="numeric"
                        value={size[k]}
                        onChange={(e) => {
                          setSize({ ...size, [k]: e.target.value });
                          setError(undefined);
                        }}
                      />
                    )}
                  </Field>
                ))}
              </div>
              {error && (
                <p role="alert" className="text-sm text-danger">
                  {error}
                </p>
              )}
              <p className="text-sm text-foreground-muted">
                {t(
                  "Her etiket ayrı sayfaya basılır. Yazdırma penceresinde aynı kağıt boyutunu seçin. Ölçü bu tarayıcıda hatırlanır.",
                )}
              </p>
            </>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AssignDialog({ item, onClose }: { item: Item; onClose: (done: boolean) => void }) {
  const panel = usePanel();
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [who, setWho] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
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
  }, [panel.tenantId]);

  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc("assign_asset", {
      p_asset_id: item.id,
      p_employee_id: who,
      p_note: note,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("Zimmet verildi, kişiye bildirim gitti"));
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={Send}
        title={t("Zimmet ver")}
        description={t("{name} ({tag}) kime verilsin? Kişi teslim aldığını uygulamadan onaylar.", {
          name: item.name,
          tag: item.tag,
        })}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={() => void save()} disabled={busy || !who}>
              {t("Zimmetle")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label={t("Kişi")}>
            {(p) => (
              <Select value={who} onValueChange={setWho}>
                <SelectTrigger id={p.id}>
                  <SelectValue placeholder={t("Kişi seçin")} />
                </SelectTrigger>
                <SelectContent>
                  {people.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label={t("Not (isteğe bağlı)")}>
            {(p) => (
              <Input
                {...p}
                value={note}
                maxLength={300}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReturnDialog({ item, onClose }: { item: Item; onClose: (done: boolean) => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!item.assignment_id) return;
    setBusy(true);
    const { error } = await supabase.rpc("return_asset", {
      p_assignment_id: item.assignment_id,
      p_note: note,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("İade alındı, kalem depoya döndü"));
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={Undo2}
        title={t("İade al")}
        description={t("{name} ({tag}) {holder_name} üzerinden depoya alınır.", {
          name: item.name,
          tag: item.tag,
          holder_name: item.holder_name ?? "",
        })}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {t("İade al")}
            </Button>
          </>
        }
      >
        <Field label={t("Durum notu (isteğe bağlı)")}>
          {(p) => (
            <Input
              {...p}
              value={note}
              maxLength={300}
              placeholder={t("Çizik var, şarj aleti eksik…")}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}
