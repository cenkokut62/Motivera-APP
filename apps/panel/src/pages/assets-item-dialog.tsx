import { t } from "@motivera/ui/i18n";
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  Field,
  Illustration,
  Input,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import { Tag } from "@motivera/ui/icons";
import { Hash, Package, ScanBarcode } from "lucide-react";
import QRCode from "qrcode";
import { type ReactNode, useMemo, useState } from "react";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { ASSET_MAX, nextTag, tagKey } from "./assets-import";
import type { Item } from "./assets-page";
import { own } from "./payroll-section";

const FIRST_CATEGORIES = ["Bilgisayar", "Telefon", "Araç", "Ekipman", "Anahtar"]; // i18n-stored

/** The firm's most used categories, or common ones while it has none. */
function categoriesOf(items: Item[]) {
  const count = new Map<string, number>();
  for (const a of items) if (a.category) count.set(a.category, (count.get(a.category) ?? 0) + 1);
  const used = [...count].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  return used.length ? used.slice(0, 6) : FIRST_CATEGORIES;
}

/** New item or a correction: the form, and beside it the label that will be printed. */
export function ItemDialog({
  item,
  items,
  onClose,
}: {
  item: Partial<Item>;
  items: Item[];
  onClose: (saved: boolean) => void;
}) {
  const panel = usePanel();
  const [suggested] = useState(() => (item.id ? "" : nextTag(items.map((a) => a.tag))));
  const [tag, setTag] = useState(item.tag ?? suggested);
  const [name, setName] = useState(item.name ?? "");
  const [category, setCategory] = useState(item.category ?? "");
  const [serial, setSerial] = useState(item.serial_no ?? "");
  const [note, setNote] = useState(item.note ?? "");
  const [warranty, setWarranty] = useState(item.warranty_until ?? "");
  const [errors, setErrors] = useState<{ tag?: string; name?: string }>({});
  const [alert, setAlert] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    if (busy) return;
    const same = items.some((a) => a.id !== item.id && tagKey(a.tag) === tagKey(tag));
    const wrong = {
      tag: !tag.trim()
        ? t("Zimmet numarası yazın")
        : same
          ? t("Bu numara başka bir kalemde kayıtlı")
          : undefined,
      name: name.trim() ? undefined : t("Eşyanın adını yazın"),
    };
    setErrors(wrong);
    setAlert(undefined);
    if (wrong.tag || wrong.name) return;
    setBusy(true);
    const { error } = await supabase.rpc("save_asset", {
      p_tenant_id: panel.tenantId,
      p_id: item.id ?? null,
      p_tag: tag,
      p_name: name,
      p_category: category,
      p_serial_no: serial,
      p_note: note,
      p_warranty_until: warranty || null,
    });
    setBusy(false);
    if (error?.code === "23505") return setErrors({ tag: error.message });
    if (error)
      return setAlert(
        error.code === "22023" ? error.message : t("Kalem kaydedilemedi. Tekrar deneyin."),
      );
    toast.success(item.id ? t("Kalem güncellendi") : t("{name} eklendi", { name: name.trim() }));
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose(false)}>
      <DialogContent
        icon={MODULE_ICONS.zimmet}
        title={item.id ? t("Kalemi düzenle") : t("Yeni zimmet kalemi")}
        description={
          item.id
            ? t("Değişiklik, kalemin geçmiş zimmetlerini etkilemez.")
            : t("Eşyayı kaydedin, sonra listeden bir kişiye verin.")
        }
        aside={
          <>
            {!item.id && <Illustration name="assets" className="w-full" />}
            <LabelPreview tag={tag.trim()} name={name.trim()} firm={panel.tenantName} />
          </>
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)} disabled={busy}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {busy ? t("Kaydediliyor…") : item.id ? t("Değişikliği kaydet") : t("Kalemi ekle")}
            </Button>
          </>
        }
      >
        <form className="flex flex-col gap-5" onSubmit={own(save)} noValidate>
          {alert && <Alert>{alert}</Alert>}
          <Field label={t("Eşyanın adı")} error={errors.name}>
            {(p) => (
              <WithIcon icon={<Package />}>
                <Input
                  {...p}
                  autoFocus
                  className="pl-9"
                  value={name}
                  maxLength={ASSET_MAX.name}
                  placeholder={t("Lenovo ThinkPad E14")}
                  onChange={(e) => {
                    setName(e.target.value);
                    setErrors((x) => ({ ...x, name: undefined }));
                  }}
                />
              </WithIcon>
            )}
          </Field>
          <Field label={t("Kategori (isteğe bağlı)")}>
            {(p) => (
              <div className="flex flex-col gap-2.5">
                <WithIcon icon={<Tag />}>
                  <Input
                    {...p}
                    className="pl-9"
                    value={category}
                    maxLength={ASSET_MAX.category}
                    placeholder={t("Seçin ya da yazın")}
                    onChange={(e) => setCategory(e.target.value)}
                  />
                </WithIcon>
                <div
                  className="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label={t("Hazır kategoriler")}
                >
                  {categoriesOf(items).map((c) => {
                    const on = category === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setCategory(on ? "" : c)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-[0.8125rem] transition-colors",
                          on
                            ? "border-primary bg-accent-soft font-medium text-on-accent-soft"
                            : "border-border text-foreground-muted hover:bg-surface-muted hover:text-foreground",
                        )}
                      >
                        {c}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              label={t("Zimmet numarası")}
              error={errors.tag}
              hint={
                suggested && tag === suggested
                  ? t("Sıradaki numara, değiştirebilirsiniz.")
                  : t("Etikette ve tutanakta yazar.")
              }
            >
              {(p) => (
                <WithIcon icon={<Hash />}>
                  <Input
                    {...p}
                    className="pl-9"
                    value={tag}
                    maxLength={ASSET_MAX.tag}
                    placeholder={t("ZMT-001")}
                    onChange={(e) => {
                      setTag(e.target.value);
                      setErrors((x) => ({ ...x, tag: undefined }));
                    }}
                  />
                </WithIcon>
              )}
            </Field>
            <Field label={t("Seri numarası (isteğe bağlı)")} hint={t("Üreticinin verdiği numara.")}>
              {(p) => (
                <WithIcon icon={<ScanBarcode />}>
                  <Input
                    {...p}
                    className="pl-9"
                    value={serial}
                    maxLength={ASSET_MAX.serial_no}
                    onChange={(e) => setSerial(e.target.value)}
                  />
                </WithIcon>
              )}
            </Field>
          </div>
          <Field label={t("Garanti bitişi (isteğe bağlı)")}>
            {(p) => (
              <Input
                {...p}
                type="date"
                value={warranty}
                onChange={(e) => setWarranty(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("Not (isteğe bağlı)")}>
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                className="min-h-16"
                value={note}
                maxLength={ASSET_MAX.note}
                placeholder={t("Çantası ve şarj aletiyle birlikte")}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function WithIcon({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="relative block">
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-foreground-muted [&_svg]:size-4 [&_svg]:stroke-[1.75]"
      >
        {icon}
      </span>
      {children}
    </span>
  );
}

/** The printed label, filled in while typing. */
function LabelPreview({ tag, name, firm }: { tag: string; name: string; firm: string }) {
  const qr = useMemo(() => {
    if (!tag) return null;
    const { data, size } = QRCode.create(tag).modules;
    let d = "";
    data.forEach((on, i) => {
      if (on) d += `M${i % size} ${Math.floor(i / size)}h1v1h-1z`;
    });
    return { d, size };
  }, [tag]);
  return (
    <figure aria-hidden className="flex flex-col gap-2.5">
      <div className="flex items-center gap-3.5 rounded-card border border-border bg-background p-3.5 shadow-(--shadow-pop)">
        {qr ? (
          <svg
            viewBox={`0 0 ${qr.size} ${qr.size}`}
            shapeRendering="crispEdges"
            className="size-18 shrink-0"
          >
            <path d={qr.d} className="fill-foreground" />
          </svg>
        ) : (
          <span className="grid size-18 shrink-0 place-items-center rounded-control border border-dashed border-border-strong/50 text-foreground-muted">
            <Hash className="size-5" />
          </span>
        )}
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-semibold tabular-nums">{tag || t("Numara")}</span>
          <span
            className={cn(
              "line-clamp-2 text-[0.8125rem] leading-snug break-words",
              !name && "text-foreground-muted",
            )}
          >
            {name || t("Eşyanın adı")}
          </span>
          <span className="mt-0.5 truncate text-xs text-foreground-muted">{firm}</span>
        </span>
      </div>
      <figcaption className="text-center text-xs text-foreground-muted">
        {t("Yazdırılacak etiket")}
      </figcaption>
    </figure>
  );
}
