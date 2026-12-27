import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Avatar,
  AvatarStack,
  Button,
  Input,
  SearchSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  cn,
  toast,
} from "@motivera/ui";
import { ArrowDown, ArrowUp, Plus, X } from "@motivera/ui/icons";
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { KIND_LABEL, type Kind, SYSTEM_LABEL, WHO_LABEL, type Who } from "./checklists-parts";

export interface Item {
  title: string;
  who: Who;
  owner_id: string | null;
  due_days: number;
  system_check: keyof typeof SYSTEM_LABEL | null;
}
export interface Template {
  kind: Kind;
  items: Item[];
  auto_start: boolean;
}
/** Unsaved edits per list, so switching lists or tabs does not lose them. */
export type Drafts = Partial<Record<Kind, Item[]>>;

interface Owner {
  who: Who;
  owner_id: string | null;
  name: string | null;
  people: { id: string; name: string }[];
  unit?: string | null;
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

const key = (who: Who, id: string | null) => (id ? `${who}:${id}` : who);

function ownerLabel(o: Owner): { label: string; detail?: string } {
  const name = o.name ?? "";
  switch (o.who) {
    case "head":
      return { label: t("{name} yöneticisi", { name }), detail: t("Birim yöneticisi") };
    case "unit":
      return { label: t("{name} birimi", { name }), detail: t("Biri tamamlar") };
    case "position":
      return { label: name, detail: [t("Pozisyon"), o.unit].filter(Boolean).join(" · ") };
    case "employee":
      return { label: name, detail: t("Kişi") };
    case "hr":
      return { label: WHO_LABEL.hr, detail: t("Yetkiye göre") };
    case "manager":
      return { label: WHO_LABEL.manager, detail: t("Şemadan") };
    default:
      return { label: WHO_LABEL[o.who] };
  }
}

const dayMonth = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "long" });

export function TemplateTab({
  templates,
  drafts,
  setDrafts,
  onSaved,
}: {
  templates: Partial<Record<Kind, Template>>;
  drafts: Drafts;
  setDrafts: Dispatch<SetStateAction<Drafts>>;
  onSaved: () => void;
}) {
  const panel = usePanel();
  const [kind, setKind] = useState<Kind>("onboarding");
  const [owners, setOwners] = useState<Owner[]>();
  const [auto, setAuto] = useState<Partial<Record<Kind, boolean>>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase
      .rpc("checklist_owner_options", { p_tenant_id: panel.tenantId })
      .then(({ data, error }) => {
        if (error) return toast.error(t("Görev sahipleri yüklenemedi. Sayfayı yenileyin."));
        setOwners(data as Owner[]);
      });
  }, [panel.tenantId]);

  const template = templates[kind];
  const items = drafts[kind] ?? template?.items ?? [];
  const autoOn = auto[kind] ?? template?.auto_start ?? false;
  const holders = owners?.find((o) => o.who === "hr")?.people ?? [];
  // The organisation has no row for "manager" and "the person": they depend on who the list is for.
  const all: Owner[] = [
    { who: "manager", owner_id: null, name: null, people: [] },
    { who: "person", owner_id: null, name: null, people: [] },
    ...(owners ?? []),
  ];
  const options = all.map((o) => ({
    value: key(o.who, o.owner_id),
    ...ownerLabel(o),
    icon:
      o.who === "employee" && o.name ? <Avatar name={o.name} id={o.owner_id!} size={20} /> : null,
  }));
  const find = (it: Item) => all.find((o) => o.who === it.who && o.owner_id === it.owner_id);
  const gone = (it: Item) => !!owners && !find(it);

  const edit = (next: Item[]) => setDrafts((d) => ({ ...d, [kind]: next }));
  const set = (i: number, patch: Partial<Item>) =>
    edit(items.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j]!, next[i]!];
    edit(next);
  };

  // Saved at once and without a reload: unsaved items below must survive.
  async function switchAuto(on: boolean) {
    const k = kind;
    setAuto((a) => ({ ...a, [k]: on }));
    const { error } = await supabase.rpc("set_checklist_auto_start", {
      p_tenant_id: panel.tenantId,
      p_kind: k,
      p_on: on,
    });
    if (error) {
      setAuto((a) => ({ ...a, [k]: !on }));
      return toast.error(error.message);
    }
    toast.success(on ? t("Liste kendiliğinden başlayacak") : t("Liste yalnızca elle başlatılacak"));
  }

  async function save() {
    if (items.some((x) => !x.title.trim())) return toast.error(t("Boş madde var"));
    if (items.some(gone)) return toast.error(t("Sahibi silinmiş madde var; yeniden seçin."));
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

  const anchor = new Date();
  anchor.setDate(anchor.getDate() + 14);
  const dayDate = (offset: number) => {
    const d = new Date(anchor);
    d.setDate(d.getDate() + offset);
    return dayMonth.format(d);
  };
  const days = [...new Set(items.map((i) => i.due_days))].sort((a, b) => a - b);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
          <SelectTrigger aria-label={t("Liste")} className="w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <SelectItem key={k} value={k}>
                {t("{kind} listesi", { kind: KIND_LABEL[k] })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex w-full items-center gap-2 text-sm sm:w-auto sm:flex-1">
          <Switch
            checked={autoOn}
            disabled={!template}
            onCheckedChange={(on) => void switchAuto(on)}
            aria-label={AUTO_START[kind].label}
          />
          {AUTO_START[kind].label}
        </label>
        <Button
          variant="secondary"
          disabled={!template}
          onClick={() =>
            edit([
              ...items,
              { title: "", who: "manager", owner_id: null, due_days: 0, system_check: null },
            ])
          }
        >
          <Plus />
          {t("Madde ekle")}
        </Button>
        <Button onClick={() => void save()} disabled={busy || !template || !owners}>
          {t("Kaydet")}
        </Button>
      </div>
      <p className="text-xs text-foreground-muted">{AUTO_START[kind].hint}</p>

      {days.length > 0 && (
        <div className="border-t border-border pt-4">
          <p className="mb-4 text-sm text-foreground-muted">
            {kind === "onboarding"
              ? t("Örnek: {date} günü işe başlayan biri için", { date: dayDate(0) })
              : t("Örnek: son çalışma günü {date} olan biri için", { date: dayDate(0) })}
          </p>
          <ol className="flex overflow-x-auto pt-2 pb-2 [scrollbar-width:thin]">
            {days.map((d) => (
              <li
                key={d}
                className="flex min-w-36 flex-1 flex-col gap-2 border-t-2 border-border pt-3 pr-4"
              >
                <span
                  aria-hidden
                  className={cn(
                    "-mt-[1.2rem] size-2.5 rounded-full",
                    d === 0 ? "bg-primary" : "bg-border-strong",
                  )}
                />
                <span className="text-xs text-foreground-muted">
                  {d === 0
                    ? kind === "onboarding"
                      ? t("İlk gün")
                      : t("Son gün")
                    : d < 0
                      ? t("{count} gün önce", { count: -d })
                      : t("{count} gün sonra", { count: d })}
                </span>
                <b className="text-sm">{dayDate(d)}</b>
                {items.map((it, i) => {
                  if (it.due_days !== d) return null;
                  const o = find(it);
                  return (
                    <span key={i} className="text-sm">
                      {it.title || t("Yeni madde")}
                      <span className="block text-xs text-foreground-muted">
                        {o && ownerLabel(o).label}
                      </span>
                    </span>
                  );
                })}
              </li>
            ))}
          </ol>
        </div>
      )}

      <ul className="divide-y divide-border border-t border-border">
        {items.map((it, i) => {
          const people = find(it)?.people ?? [];
          const names = people.map((p) => p.name).join(", ");
          return (
            <li
              key={i}
              className="grid items-center gap-2 py-2.5 md:grid-cols-[minmax(0,1fr)_17rem_6rem_auto] md:items-start"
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
              <SearchSelect
                label={t("Kim yapar")}
                aria-label={t("Kim yapar")}
                searchPlaceholder={t("Birim, pozisyon ya da kişi ara")}
                placeholder={owners ? t("Yeniden seçin") : t("Yükleniyor…")}
                loading={!owners}
                value={gone(it) ? "" : key(it.who, it.owner_id)}
                onChange={(v) => {
                  const [who, id] = v.split(":");
                  set(i, { who: who as Who, owner_id: id ?? null });
                }}
                options={options}
              />
              <Input
                aria-label={t("Gün")}
                type="number"
                min={-60}
                max={365}
                value={it.due_days}
                onChange={(e) => set(i, { due_days: Math.trunc(Number(e.target.value) || 0) })}
              />
              <span className="flex justify-end">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("Yukarı")}
                  onClick={() => move(i, -1)}
                >
                  <ArrowUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("Aşağı")}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("Maddeyi sil")}
                  onClick={() => edit(items.filter((_, j) => j !== i))}
                >
                  <X />
                </Button>
              </span>
              <span className="flex flex-wrap items-center gap-2 text-xs md:col-span-4">
                {gone(it) ? (
                  <span className="text-danger">
                    {t("Bu görev sahibi artık yok; yeniden seçin.")}
                  </span>
                ) : it.who === "manager" ? (
                  <span className="text-foreground-muted">
                    {t("Kişinin şemadaki yöneticisine gider.")}
                  </span>
                ) : it.who === "person" ? (
                  <span className="text-foreground-muted">
                    {t("Listesi başlatılan kişiye gider.")}
                  </span>
                ) : !owners ? null : people.length ? (
                  <>
                    <AvatarStack size={20} people={people} />
                    <span className="text-foreground-muted">{t("Bugün: {names}", { names })}</span>
                  </>
                ) : (
                  <span className="text-danger">
                    {t(
                      "Burada şu an kimse yok; görev süreci yönetme yetkisi olanlara düşer ({names}).",
                      { names: holders.map((p) => p.name).join(", ") || "-" },
                    )}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
