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
import { ClipboardList, Plus, Archive, Layers, Send, Undo2 } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { MODULE_ICONS } from "../lib/module-icons";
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
} from "./assets-print";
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
interface Item {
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
  in_stock: "Depoda",
  assigned: "Zimmetli",
  retired: "Kullanım dışı",
};
const POPUP_BLOCKED = "Yazdırma penceresi açılamadı, açılır pencerelere izin verin";
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });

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
    if (error) return toast.error("Teslim onayı kaydedilemedi");
    toast.success("Teslim aldığınız kaydedildi");
    waitingChanged();
    load();
  }

  /** The open handover of an item, with the note written when it was given; null after an error toast. */
  async function handover(a: Item): Promise<Handover | null> {
    const { data, error } = await supabase.rpc("employee_assets", { p_employee_id: a.holder_id });
    const row = (data as Mine[] | null)?.find((r) => r.assignment_id === a.assignment_id);
    if (error || !row) {
      toast.error("Tutanak hazırlanamadı. Sayfayı yenileyip tekrar deneyin.");
      return null;
    }
    return { ...row, firm: panel.tenantName, person: a.holder_name ?? "" };
  }

  async function print(a: Item) {
    const h = await handover(a);
    if (h && !printHandover(h)) toast.error(POPUP_BLOCKED);
  }

  async function saveRecord(a: Item) {
    const h = await handover(a);
    if (!h?.confirmed_at || !a.holder_id) return;
    const doc = {
      tenant_id: panel.tenantId,
      employee_id: a.holder_id,
      kind: "Zimmet tutanağı",
      title: `${h.tag} · ${h.name} · ${new Date(h.assigned_at).toLocaleDateString("tr-TR")}`,
    };
    const { data: same } = await supabase
      .from("employee_documents")
      .select("id")
      .match(doc)
      .limit(1);
    if (same?.length) return toast.info("Bu tutanak kişinin belgelerinde zaten var");
    const image = await handoverImage({ ...h, confirmed_at: h.confirmed_at });
    if (!image) return toast.error("Tutanak hazırlanamadı. Tekrar deneyin.");
    const path = docPath(panel.tenantId, a.holder_id, image.type);
    const files = supabase.storage.from("documents");
    const up = await files.upload(path, image, { contentType: image.type });
    if (up.error) return toast.error("Tutanak yüklenemedi. Tekrar deneyin.");
    const { error } = await supabase
      .from("employee_documents")
      .insert({ ...doc, file_path: path, mime_type: image.type, size_bytes: image.size });
    if (error) {
      await files.remove([path]);
      return toast.error("Tutanak kaydedilemedi. Tekrar deneyin.");
    }
    toast.success(`Tutanak ${h.person} adlı kişinin belgelerine kaydedildi`);
  }

  const unconfirmed = mine?.filter((m) => !m.confirmed_at).length ?? 0;

  return (
    <Page
      title="Zimmet"
      description="Üzerinize zimmetli eşyalar ve firmanın zimmet kalemleri."
      actions={
        manage && (
          <span className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setImporting(true)}>
              Toplu ekle
            </Button>
            <Button
              variant="secondary"
              disabled={items.every((a) => a.status === "retired")}
              onClick={() => setLabels(true)}
            >
              Etiketleri yazdır
            </Button>
            <Button onClick={() => setEditing({})}>
              <Plus className="size-4" />
              Yeni kalem
            </Button>
          </span>
        )
      }
    >
      <Block
        title="Zimmetlerim"
        icon={MODULE_ICONS.zimmet}
        note={unconfirmed > 0 ? `${unconfirmed} eşya teslim onayınızı bekliyor` : undefined}
      >
        {mine === undefined ? (
          <p className="p-3 text-sm text-foreground-muted">Yükleniyor…</p>
        ) : mine.length === 0 ? (
          <EmptyState title="Üzerinize zimmetli eşya yok" />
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
                detail={`${m.tag}${m.serial_no ? ` · seri no ${m.serial_no}` : ""} · ${dateFmt.format(new Date(m.assigned_at))} tarihinde verildi`}
              >
                {m.confirmed_at ? (
                  <Badge tone="success">Teslim aldınız</Badge>
                ) : (
                  <Button size="sm" onClick={() => void confirm(m)}>
                    Teslim aldım
                  </Button>
                )}
              </Row>
            ))}
          </Rows>
        )}
      </Block>

      {manage && (
        <Block
          title="Zimmet kalemleri"
          icon={ClipboardList}
          note="Firmanın eşyaları ve kimde oldukları"
        >
          {items.length === 0 ? (
            <p className="p-3 text-sm text-foreground-muted">Henüz kalem eklenmedi.</p>
          ) : (
            <Rows>
              {items.map((a) => (
                <Row
                  key={a.id}
                  data-record={a.id}
                  lead={<IconTile icon={MODULE_ICONS.zimmet} />}
                  title={a.name}
                  detail={[
                    a.tag,
                    a.holder_name,
                    a.status === "assigned" && !a.confirmed_at && "teslim onayı bekleniyor",
                    a.category,
                    a.serial_no && `seri no ${a.serial_no}`,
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
                        Ver
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setEditing(a)}>
                        Düzenle
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRetiring(a)}>
                        Kullanım dışı
                      </Button>
                    </>
                  )}
                  {a.status === "assigned" && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => void print(a)}>
                        Tutanağı yazdır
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
                          {saving === a.id ? "Kaydediliyor…" : "Belgelere kaydet"}
                        </Button>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => setReturning(a)}>
                        İade al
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
          categories={[...new Set(items.map((a) => a.category).filter((c): c is string => !!c))]}
          onClose={(saved) => {
            setEditing(null);
            if (saved) load();
          }}
        />
      )}
      {importing && (
        <ImportDialog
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
        title="Kalem kullanım dışı bırakılsın mı?"
        description={retiring ? `${retiring.name} (${retiring.tag}) artık zimmetlenemez.` : ""}
        points={["Kayıt ve geçmiş zimmetler silinmez.", "Bu işlem geri alınamaz."]}
        confirmLabel="Kullanım dışı bırak"
        tone="danger"
        onConfirm={async () => {
          const a = retiring;
          setRetiring(null);
          if (!a) return;
          const { error } = await supabase.rpc("retire_asset", { p_asset_id: a.id });
          if (error) return toast.error(error.message);
          toast.success("Kalem kullanım dışı bırakıldı");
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
        title="Etiketleri yazdır"
        description={`Kullanım dışı olmayan ${items.length} kalemin etiketi hazırlanır.`}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Vazgeç
            </Button>
            <Button onClick={() => void print()}>Yazdır</Button>
          </>
        }
      >
        <form className="flex flex-col gap-4" onSubmit={own(print)}>
          <Field label="Kağıt">
            {(p) => (
              <Select
                value={size.printer}
                onValueChange={(printer) => setSize({ ...size, printer })}
              >
                <SelectTrigger {...p}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="a4">A4 kağıt, 2 sütun</SelectItem>
                  <SelectItem value="label">Etiket yazıcısı</SelectItem>
                </SelectContent>
              </Select>
            )}
          </Field>
          {size.printer === "label" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                {(["width", "height"] as const).map((k) => (
                  <Field key={k} label={k === "width" ? "En (mm)" : "Boy (mm)"}>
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
                Her etiket ayrı sayfaya basılır. Yazdırma penceresinde aynı kağıt boyutunu seçin.
                Ölçü bu tarayıcıda hatırlanır.
              </p>
            </>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ItemDialog({
  item,
  categories,
  onClose,
}: {
  item: Partial<Item>;
  categories: string[];
  onClose: (saved: boolean) => void;
}) {
  const panel = usePanel();
  const [tag, setTag] = useState(item.tag ?? "");
  const [name, setName] = useState(item.name ?? "");
  const [category, setCategory] = useState(item.category ?? "");
  const [serial, setSerial] = useState(item.serial_no ?? "");
  const [note, setNote] = useState(item.note ?? "");
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!tag.trim() || !name.trim()) return toast.error("Zimmet numarası ve ad gerekli");
    setBusy(true);
    const { error } = await supabase.rpc("save_asset", {
      p_tenant_id: panel.tenantId,
      p_id: item.id ?? null,
      p_tag: tag,
      p_name: name,
      p_category: category,
      p_serial_no: serial,
      p_note: note,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success("Kalem kaydedildi");
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={MODULE_ICONS.zimmet}
        title={item.id ? "Kalemi düzenle" : "Yeni zimmet kalemi"}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              Vazgeç
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              Kaydet
            </Button>
          </>
        }
      >
        <form className="flex flex-col gap-3" onSubmit={own(save)}>
          <Field label="Zimmet numarası">
            {(p) => (
              <Input {...p} value={tag} maxLength={40} onChange={(e) => setTag(e.target.value)} />
            )}
          </Field>
          <Field label="Ad">
            {(p) => (
              <Input
                {...p}
                value={name}
                maxLength={150}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label="Kategori (isteğe bağlı)">
            {(p) => (
              <>
                <Input
                  {...p}
                  value={category}
                  maxLength={60}
                  list="asset-categories"
                  placeholder="Bilgisayar, telefon, araç…"
                  onChange={(e) => setCategory(e.target.value)}
                />
                <datalist id="asset-categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="Seri numarası (isteğe bağlı)">
            {(p) => (
              <Input
                {...p}
                value={serial}
                maxLength={80}
                onChange={(e) => setSerial(e.target.value)}
              />
            )}
          </Field>
          <Field label="Not (isteğe bağlı)">
            {(p) => (
              <Input
                {...p}
                value={note}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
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
    toast.success("Zimmet verildi, kişiye bildirim gitti");
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={Send}
        title="Zimmet ver"
        description={`${item.name} (${item.tag}) kime verilsin? Kişi teslim aldığını uygulamadan onaylar.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              Vazgeç
            </Button>
            <Button onClick={() => void save()} disabled={busy || !who}>
              Zimmetle
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="Kişi">
            {(p) => (
              <Select value={who} onValueChange={setWho}>
                <SelectTrigger id={p.id}>
                  <SelectValue placeholder="Kişi seçin" />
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
          <Field label="Not (isteğe bağlı)">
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
    toast.success("İade alındı, kalem depoya döndü");
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={Undo2}
        title="İade al"
        description={`${item.name} (${item.tag}) ${item.holder_name ?? ""} üzerinden depoya alınır.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              Vazgeç
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              İade al
            </Button>
          </>
        }
      >
        <Field label="Durum notu (isteğe bağlı)">
          {(p) => (
            <Input
              {...p}
              value={note}
              maxLength={300}
              placeholder="Çizik var, şarj aleti eksik…"
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}

/** One item per line: zimmet no; ad; kategori; seri no (the last two optional). Pasted from a spreadsheet works too (tab). */
function ImportDialog({ onClose }: { onClose: (done: boolean) => void }) {
  const panel = usePanel();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  async function run() {
    const lines = text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    if (lines.length > 200) return toast.error("Tek seferde en çok 200 satır eklenir");
    setBusy(true);
    const rows = lines.map((line) => {
      const [tag = "", name = "", category = "", serial_no = ""] = line
        .split(/[;\t]/)
        .map((x) => x.trim());
      return { tag, name, category, serial_no };
    });
    setBusy(true);
    const { data, error } = await supabase.rpc("import_assets", {
      p_tenant_id: panel.tenantId,
      p_rows: rows,
    });
    setBusy(false);
    if (error) return setErrors([error.message]);
    toast.success(`${data as number} kalem eklendi`);
    onClose(true);
  }

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 200_000) return toast.error("Dosya çok büyük");
    setText(await file.text());
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        icon={Layers}
        title="Toplu kalem ekle"
        description="Her satıra bir kalem: zimmet numarası; ad; kategori; seri no. Kategori ve seri no boş bırakılabilir. Tablodan kopyalayıp yapıştırabilir ya da CSV dosyası seçebilirsiniz. Bir satır hatalıysa hiçbiri eklenmez."
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)}>
              Kapat
            </Button>
            <Button onClick={() => void run()} disabled={busy || !text.trim()}>
              Ekle
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <input
            type="file"
            accept=".csv,.txt,text/csv,text/plain"
            aria-label="CSV dosyası seç"
            className="text-sm"
            onChange={(e) => void readFile(e.target.files?.[0])}
          />
          <textarea
            aria-label="Kalem listesi"
            className="min-h-40 w-full rounded-md border border-border bg-background p-2 font-mono text-sm"
            placeholder={
              "Z-0101; Dizüstü bilgisayar; Bilgisayar; SN12345\nZ-0102; İş telefonu; Telefon;"
            }
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {errors.length > 0 && (
            <ul className="text-sm text-danger">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
