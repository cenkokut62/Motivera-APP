import {
  Badge,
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
} from "@motivera/ui";
import { Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { printHandover, printLabels } from "./assets-print";
import { own } from "./payroll-section";

interface Mine {
  assignment_id: string;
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
  holder_name: string | null;
  assigned_at: string | null;
  confirmed_at: string | null;
}
const STATUS: Record<Item["status"], string> = {
  in_stock: "Depoda",
  assigned: "Zimmetli",
  retired: "Kullanım dışı",
};
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });

/** Zimmet: everyone sees and confirms their own items; people with assets.manage manage items and handovers. */
export function AssetsPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("assets.manage");
  const [mine, setMine] = useState<Mine[]>();
  const [items, setItems] = useState<Item[]>([]);
  const [editing, setEditing] = useState<Partial<Item> | null>(null);
  const [importing, setImporting] = useState(false);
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

  async function confirm(m: Mine) {
    const { error } = await supabase.rpc("confirm_asset", { p_assignment_id: m.assignment_id });
    if (error) return toast.error("Teslim onayı kaydedilemedi");
    toast.success("Teslim aldığınız kaydedildi");
    load();
  }

  return (
    <Page
      title="Zimmet"
      description="Üzerinize zimmetli eşyalar ve firmanın zimmet kalemleri."
      actions={
        manage && (
          <span className="flex gap-2">
            <Button variant="secondary" onClick={() => setImporting(true)}>
              Toplu ekle
            </Button>
            <Button
              variant="secondary"
              onClick={() =>
                void printLabels(
                  panel.tenantName,
                  items.filter((a) => a.status !== "retired"),
                ).then(
                  (ok) =>
                    ok ||
                    toast.error("Yazdırma penceresi açılamadı, açılır pencerelere izin verin"),
                )
              }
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
      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-base font-semibold">Zimmetlerim</h2>
        {mine === undefined ? (
          <p className="text-sm text-foreground-muted">Yükleniyor…</p>
        ) : mine.length === 0 ? (
          <EmptyState title="Üzerinize zimmetli eşya yok" />
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-background">
            {mine.map((m) => (
              <li key={m.assignment_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium">{m.name}</span>
                  <span className="text-xs text-foreground-muted">
                    {m.tag}
                    {m.serial_no ? ` · seri no ${m.serial_no}` : ""} ·{" "}
                    {dateFmt.format(new Date(m.assigned_at))} tarihinde verildi
                  </span>
                </span>
                {m.confirmed_at ? (
                  <Badge>Teslim aldınız</Badge>
                ) : (
                  <Button size="sm" onClick={() => void confirm(m)}>
                    Teslim aldım
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {manage && (
        <section className="flex flex-col gap-3">
          <h2 className="font-heading text-base font-semibold">Zimmet kalemleri</h2>
          {items.length === 0 ? (
            <p className="text-sm text-foreground-muted">Henüz kalem eklenmedi.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-background">
              {items.map((a) => (
                <li
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-medium">
                      {a.name} <span className="text-foreground-muted">· {a.tag}</span>
                    </span>
                    <span className="text-xs text-foreground-muted">
                      {STATUS[a.status]}
                      {a.holder_name ? ` · ${a.holder_name}` : ""}
                      {a.status === "assigned" && !a.confirmed_at
                        ? " · teslim onayı bekleniyor"
                        : ""}
                      {a.category ? ` · ${a.category}` : ""}
                      {a.serial_no ? ` · seri no ${a.serial_no}` : ""}
                    </span>
                  </span>
                  <span className="flex gap-2">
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
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            printHandover({
                              firm: panel.tenantName,
                              person: a.holder_name ?? "",
                              tag: a.tag,
                              name: a.name,
                              serial_no: a.serial_no,
                              assigned_at: a.assigned_at ?? new Date().toISOString(),
                              confirmed_at: a.confirmed_at,
                              note: null,
                            })
                          }
                        >
                          Tutanak
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setReturning(a)}>
                          İade al
                        </Button>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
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
