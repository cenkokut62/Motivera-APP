import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Avatar,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  Field,
  Illustration,
  Input,
  SearchSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  toast,
} from "@motivera/ui";
import { Undo2 } from "@motivera/ui/icons";
import {
  Car,
  IdCard,
  KeyRound,
  Laptop,
  Monitor,
  Package,
  Smartphone,
  UserCheck,
} from "lucide-react";
import { useEffect, useState } from "react";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { waitingChanged } from "../lib/waiting";
import type { Item } from "./assets-page";
import { type LabelSize, labelSizeProblem, printLabels } from "./assets-print";
import { own } from "./payroll-section";

export const POPUP_BLOCKED = t("Yazdırma penceresi açılamadı, açılır pencerelere izin verin");
export const dayText = (iso: string) =>
  new Date(iso).toLocaleDateString(dateLocale(), {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/** The categories the item form suggests, plus two firms often type. */
const ICONS = {
  Bilgisayar: Laptop, // i18n-stored
  Telefon: Smartphone, // i18n-stored
  Araç: Car, // i18n-stored
  Anahtar: KeyRound, // i18n-stored
  Ekran: Monitor, // i18n-stored
  Kart: IdCard, // i18n-stored
};
export const categoryIcon = (category: string | null) =>
  ICONS[category as keyof typeof ICONS] ?? Package;

export function ItemTile({ category, small }: { category: string | null; small?: boolean }) {
  const Icon = categoryIcon(category);
  return (
    <span
      aria-hidden
      className={cn(
        "flex flex-none items-center justify-center rounded-full border border-border bg-card text-foreground-muted",
        small ? "size-7" : "size-10",
      )}
    >
      <Icon className="size-4" />
    </span>
  );
}

export function AssignDialog({
  items,
  start,
  onClose,
}: {
  items: Item[];
  /** Items ticked when the dialog opens. */
  start: string[];
  onClose: (done: boolean) => void;
}) {
  const panel = usePanel();
  const [people, setPeople] = useState<{ value: string; label: string; detail?: string }[]>();
  const [who, setWho] = useState("");
  const [ids, setIds] = useState(start);
  const [q, setQ] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const wanted = q.trim().toLocaleLowerCase("tr");
  const stock = items.filter(
    (a) => a.status === "in_stock" && `${a.name} ${a.tag}`.toLocaleLowerCase("tr").includes(wanted),
  );

  useEffect(() => {
    supabase
      .from("employees")
      .select("id, first_name, last_name, employee_no")
      .eq("tenant_id", panel.tenantId)
      .neq("status", "left")
      .order("first_name")
      .then(({ data }) =>
        setPeople(
          (
            (data as
              | { id: string; first_name: string; last_name: string; employee_no: string | null }[]
              | null) ?? []
          ).map((e) => ({
            value: e.id,
            label: `${e.first_name} ${e.last_name}`,
            ...(e.employee_no && { detail: e.employee_no }),
          })),
        ),
      );
  }, [panel.tenantId]);

  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc("assign_assets", {
      p_asset_ids: ids,
      p_employee_id: who,
      p_note: note,
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("Zimmet verildi, kişiye bildirim gitti"));
    waitingChanged();
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose(false)}>
      <DialogContent
        icon={UserCheck}
        title={t("Zimmet ver")}
        description={t(
          "Birden çok eşyayı tek seferde verin. Kişi teslim aldığını uygulamadan onaylar.",
        )}
        aside={<Illustration name="assets" className="w-full" />}
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)} disabled={busy}>
              {t("Vazgeç")}
            </Button>
            <Button onClick={() => void save()} disabled={busy || !who || ids.length === 0}>
              {ids.length > 1 ? t("{count} eşyayı zimmetle", { count: ids.length }) : t("Zimmetle")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label={t("Kişi")}>
            {(p) => (
              <SearchSelect
                id={p.id}
                label={t("Kişi")}
                searchPlaceholder={t("Kişi ara")}
                placeholder={t("Kişi seçin")}
                loading={people === undefined}
                value={who}
                onChange={setWho}
                options={people ?? []}
              />
            )}
          </Field>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">{t("Depodaki eşyalar")}</legend>
            <Input
              aria-label={t("Eşya ara")}
              placeholder={t("Eşya ara")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {stock.length === 0 ? (
              <p className="py-2 text-sm text-foreground-muted">{t("Depoda uygun eşya yok")}</p>
            ) : (
              <ul className="max-h-52 divide-y divide-border overflow-y-auto">
                {stock.map((a) => (
                  <li key={a.id}>
                    <label className="flex cursor-pointer items-center gap-3 py-2 text-sm">
                      <Checkbox
                        checked={ids.includes(a.id)}
                        onCheckedChange={(v) =>
                          setIds(v === true ? [...ids, a.id] : ids.filter((x) => x !== a.id))
                        }
                      />
                      <ItemTile category={a.category} small />
                      <span className="min-w-0 flex-1 truncate">{a.name}</span>
                      <span className="text-xs text-foreground-muted tabular-nums">{a.tag}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          <Field label={t("Not (isteğe bağlı)")}>
            {(p) => (
              <Input
                {...p}
                value={note}
                maxLength={300}
                placeholder={t("Çantası ve şarj aletiyle birlikte")}
                onChange={(e) => setNote(e.target.value)}
              />
            )}
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const CONDITIONS = [
  ["ok", t("Sağlam")],
  ["damaged", t("Hasarlı")],
  ["missing", t("Eksik parça")],
] as const;
type Condition = (typeof CONDITIONS)[number][0];

/** Items of one person coming back: each is ticked, and marked with the state it came back in. */
export function ReturnDialog({
  items,
  onClose,
}: {
  items: Item[];
  onClose: (done: boolean) => void;
}) {
  const [state, setState] = useState<
    Record<string, { off?: boolean; condition?: Condition; note?: string }>
  >({});
  const [busy, setBusy] = useState(false);
  const set = (id: string, next: (typeof state)[string]) =>
    setState((s) => ({ ...s, [id]: { ...s[id], ...next } }));
  const chosen = items.filter((a) => !state[a.id]?.off);
  const condition = (a: Item): Condition => state[a.id]?.condition ?? "ok";
  const bad = chosen.filter((a) => condition(a) !== "ok");
  const missingNote = bad.some((a) => !state[a.id]?.note?.trim());
  const first = items[0]!;
  const name = first.holder_name ?? "";

  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc("return_assets", {
      p_items: chosen.map((a) => ({
        id: a.assignment_id,
        condition: condition(a),
        // A note typed and then hidden by choosing "ok" is not kept.
        note: condition(a) === "ok" ? "" : (state[a.id]?.note ?? ""),
      })),
    });
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(t("İade alındı, eşyalar depoya döndü"));
    waitingChanged();
    onClose(true);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose(false)}>
      <DialogContent
        icon={Undo2}
        title={t("İade al")}
        description={t("{name}: gelen eşyaları işaretleyin. Durumu eşyanın geçmişine yazılır.", {
          name,
        })}
        aside={
          <div className="flex w-full flex-col items-center gap-4 text-center">
            <Avatar name={name} id={first.holder_id!} size={72} />
            <span>
              <b className="block font-heading text-base font-semibold">{name}</b>
              <span className="text-sm text-foreground-muted">
                {first.holder_leave_on
                  ? t("Son iş günü {date}", { date: dayText(first.holder_leave_on) })
                  : first.holder_unit}
              </span>
            </span>
            <dl className="grid w-full grid-cols-2 divide-x divide-border border-y border-border py-3">
              <div>
                <dt className="text-xs text-foreground-muted">{t("Geri gelen")}</dt>
                <dd className="font-heading text-2xl font-semibold tabular-nums">
                  {chosen.length}/{items.length}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-foreground-muted">{t("Sorunlu")}</dt>
                <dd
                  className={cn(
                    "font-heading text-2xl font-semibold tabular-nums",
                    bad.length > 0 && "text-danger",
                  )}
                >
                  {bad.length}
                </dd>
              </div>
            </dl>
          </div>
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => onClose(false)} disabled={busy}>
              {t("Vazgeç")}
            </Button>
            <Button
              onClick={() => void save()}
              disabled={busy || chosen.length === 0 || missingNote}
            >
              {chosen.length > 1
                ? t("{count} eşyayı iade al", { count: chosen.length })
                : t("İade al")}
            </Button>
          </>
        }
      >
        <ul className="flex flex-col divide-y divide-border border-y border-border">
          {items.map((a) => {
            const on = !state[a.id]?.off;
            const now = condition(a);
            return (
              <li key={a.id} className="flex flex-col gap-3 py-4">
                <label className="flex cursor-pointer items-center gap-3">
                  <Checkbox checked={on} onCheckedChange={(v) => set(a.id, { off: v !== true })} />
                  <ItemTile category={a.category} />
                  <span className={cn("min-w-0 flex-1", !on && "opacity-50")}>
                    <b className="block truncate text-sm font-medium">{a.name}</b>
                    <span className="block text-xs text-foreground-muted">
                      {a.tag}
                      {a.assigned_at &&
                        ` · ${t("{date} tarihinde verildi", { date: dayText(a.assigned_at) })}`}
                    </span>
                  </span>
                </label>
                {on && (
                  <div
                    role="radiogroup"
                    aria-label={t("{name}: iade durumu", { name: a.name })}
                    className="ml-7 grid grid-cols-3 gap-1 rounded-control bg-surface-muted p-1"
                  >
                    {CONDITIONS.map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={now === value}
                        onClick={() => set(a.id, { condition: value })}
                        className={cn(
                          "rounded-control px-2 py-1.5 text-[0.8125rem] text-foreground-muted transition-colors",
                          now === value && "bg-background font-medium text-foreground shadow-sm",
                          now === value && value !== "ok" && "text-danger",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {on && now !== "ok" && (
                  <Input
                    className="ml-7 w-auto"
                    aria-label={t("{name}: ne olduğunu yazın", { name: a.name })}
                    placeholder={t("Ne olduğunu yazın (zorunlu)")}
                    maxLength={300}
                    value={state[a.id]?.note ?? ""}
                    onChange={(e) => set(a.id, { note: e.target.value })}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

/** Label size, remembered in this browser per firm: it belongs to the printer next to it. */
export function LabelsDialog({ items, onClose }: { items: Item[]; onClose: () => void }) {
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
