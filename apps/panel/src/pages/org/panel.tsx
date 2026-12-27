import { t } from "@motivera/ui/i18n";
import { Avatar, Button, Checkbox, ConfirmDialog, cn } from "@motivera/ui";
import { ChevronDown, ChevronRight, PencilLine, Plus, Trash2, UserRound } from "@motivera/ui/icons";
import { Building2, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  KIND,
  addUnit,
  below,
  byId,
  chainOf,
  childrenOf,
  copyUnit,
  fullName,
  headcount,
  members,
  nameOf,
  newId,
  quickBuild,
  removeUnit,
  rename,
  role,
  total,
  type Kind,
  type Person,
  type Role,
  type Unit,
  above,
  freeName,
} from "./model";
import { use, Face, AddLine, Text, Choice, PersonPick, Manager, everyone } from "./ui";

/* ---------------------------------------------------------------- one unit */

/** A person by name; clicking opens them. */
export function PersonLine({ p, children }: { p: Person; children?: ReactNode }) {
  const { showPerson } = use();
  return (
    <div className="flex items-center gap-2.5 py-1">
      <Face p={p} size={28} />
      <button
        type="button"
        onClick={() => showPerson(p.id)}
        className="min-w-0 flex-1 truncate text-left text-sm hover:underline"
      >
        {p.name}
        {p.status === "on_leave" && <span className="text-foreground-muted">, {t("izinde")}</span>}
      </button>
      {children}
    </div>
  );
}

function RoleRow({ r }: { r: Role }) {
  const { s, set, place, company, canEdit, canMove } = use();
  const [open, setOpen] = useState(false);
  const people = members(s, r.unit).filter(
    (p) => p.role === r.id && p.id !== byId(s, r.unit)?.head,
  );
  const empty = Math.max((r.headcount ?? 0) - people.length, 0);
  const patch = (x: Partial<Role>) =>
    set({ ...s, roles: s.roles.map((y) => (y.id === r.id ? { ...y, ...x } : y)) });
  const seat = (label: string, key: number) =>
    canMove && (
      <PersonPick
        key={key}
        except={byId(s, r.unit)?.head}
        label={t("{name} görevine kişi", { name: r.name })}
        onPick={(id, base) => place(id, r.unit, r.id, base)}
      >
        <button
          type="button"
          className="flex w-full items-center gap-2.5 py-1 text-left text-sm text-foreground-muted hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span className="grid size-7 place-items-center rounded-full border border-dashed border-border-strong">
            <Plus className="size-3.5" />
          </span>
          {label}
        </button>
      </PersonPick>
    );
  return (
    <li className="border-t border-border py-2">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{r.name}</span>
        <span className="text-xs text-foreground-muted tabular-nums">
          {r.headcount ? `${people.length} / ${r.headcount}` : t("{n} kişi", { n: people.length })}
        </span>
        {canEdit && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-expanded={open}
            aria-label={t("{name} görevini düzenle", { name: r.name })}
            onClick={() => setOpen(!open)}
          >
            <PencilLine />
          </Button>
        )}
      </div>
      {open && (
        <div className="mb-2 flex flex-col gap-2 text-xs font-medium">
          <label className="flex flex-col gap-1">
            {t("Görevin adı")}
            <Text
              label={t("Görevin adı")}
              value={r.name}
              onSave={(name) => name && patch({ name })}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("Kaç kişi olacak?")}
            <Text
              label={t("Kaç kişi olacak")}
              type="number"
              value={String(r.headcount ?? "")}
              onSave={(v) => patch({ headcount: Number(v) || null })}
            />
          </label>
          <label className="flex flex-col gap-1">
            {t("Nerede çalışacak?")}
            <Choice
              label={t("Lokasyon")}
              value={r.location ?? ""}
              options={[
                { value: "", label: t("Belirtilmedi") },
                ...s.locations
                  .filter((l) => l.org === company.id)
                  .map((l) => ({ value: l.id, label: l.name })),
              ]}
              onPick={(v) => patch({ location: v || null })}
            />
          </label>
          <Button
            variant="ghost"
            size="sm"
            className="self-start text-danger"
            disabled={people.length > 0}
            onClick={() =>
              set(
                { ...s, roles: s.roles.filter((y) => y.id !== r.id) },
                t("{name} silindi", { name: r.name }),
              )
            }
          >
            <Trash2 />
            {people.length ? t("Kişi varken silinemez") : t("Görevi sil")}
          </Button>
        </div>
      )}
      {people.map((p) => (
        <PersonLine key={p.id} p={p} />
      ))}
      {Array.from({ length: Math.min(empty, 3) }, (_, i) => seat(t("Açık kadro: kişi seç"), i))}
      {empty > 3 && (
        <p className="pl-9.5 text-xs text-foreground-muted">
          {t("{n} açık kadro daha", { n: empty - 3 })}
        </p>
      )}
      {!r.headcount && seat(t("Kişi ekle"), 0)}
    </li>
  );
}

/** Saved as position names, so they stay Turkish. */
const SUGGEST: Record<Kind, (name: string) => string[]> = {
  executive: () => [],
  department: (n) => [`${n} Uzmanı`, `${n} Sorumlusu`], // i18n-stored
  project: () => ["Proje Uzmanı", "Operasyon Sorumlusu"], // i18n-stored
  region: () => ["Satış Destek Uzmanı"], // i18n-stored
  team: () => ["Saha Satış Temsilcisi", "Uzman"], // i18n-stored
};

/** Who is above whom, top to bottom; the open unit or person is the last, larger step. */
export function Hierarchy({
  unitId,
  include,
  children,
}: {
  unitId: string | null;
  /** The unit itself is a step too (a person inside it is the open one). */
  include?: boolean;
  children: ReactNode;
}) {
  const { s, select, company, seesStaff } = use();
  const at = byId(s, unitId);
  const steps = at ? [...above(s, at.id)].reverse() : [];
  if (at && include) steps.push(at);
  const rail = (
    <span aria-hidden className="absolute top-full left-[1.1875rem] h-3 w-px bg-primary" />
  );
  const tip = <ChevronDown aria-hidden className="absolute -top-2.5 left-3 size-4 text-primary" />;
  return (
    <ol aria-label={t("Hiyerarşi")} className="flex flex-col gap-3">
      <li className="relative flex items-center gap-3 px-1">
        <span className="grid size-8 shrink-0 place-items-center rounded-full border border-border">
          <Building2 aria-hidden className="size-4" />
        </span>
        <span className="truncate text-sm font-medium">{company.name}</span>
        {rail}
      </li>
      {steps.map((x) => {
        const boss = s.people.find((p) => p.id === x.head);
        return (
          <li key={x.id} className="relative">
            {tip}
            <button
              type="button"
              onClick={() => select(x.id)}
              className="flex w-full items-center gap-3 rounded-md px-1 text-left hover:bg-surface-muted"
            >
              {!seesStaff ? null : boss ? (
                <Face p={boss} size={32} />
              ) : (
                <span className="size-8 shrink-0 rounded-full border border-dashed border-border-strong" />
              )}
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">
                  {x.kind === "executive" ? x.title : x.name}
                </span>
                <span
                  className={cn(
                    "block truncate text-xs text-foreground-muted",
                    !seesStaff && "hidden",
                  )}
                >
                  {boss
                    ? x.kind === "executive"
                      ? boss.name
                      : `${boss.name}, ${x.title}`
                    : t("yönetici yok")}
                </span>
              </span>
            </button>
            {rail}
          </li>
        );
      })}
      <li aria-current="true" className="relative rounded-2xl bg-surface-muted p-4">
        {tip}
        {children}
      </li>
    </ol>
  );
}

export function Panel({ u }: { u: Unit }) {
  const { s, set, move, place, select, company, canEdit, canMove, seesStaff } = use();
  const [more, setMore] = useState(false);
  const [editHead, setEditHead] = useState(false);
  const [closing, setClosing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const roles = s.roles.filter((r) => r.unit === u.id);
  const loose = members(s, u.id).filter((p) => p.id !== u.head && !p.role);
  const projects = s.units.filter((x) => x.org === company.id && x.kind === "project");
  const teams = childrenOf(s, u.id);
  const first = members(s, u.id).find((p) => p.id !== u.head);
  const path = first ? chainOf(s, first).slice(0, 3) : [];
  const head = s.people.find((p) => p.id === u.head);
  const count = total(s, [u.id, ...below(s, u.id)]);
  const patch = (x: Partial<Unit>) =>
    set({ ...s, units: s.units.map((y) => (y.id === u.id ? { ...y, ...x } : y)) });
  const q = "text-sm font-semibold";
  const served = u.serves === "all" ? projects.map((p) => p.id) : (u.serves ?? []);
  return (
    <>
      <Hierarchy unitId={u.id}>
        <p className="mb-1 text-xs font-medium text-primary">
          {u.kind === "executive" ? t("Üst yönetim") : KIND[u.kind].label}
        </p>
        {u.kind === "executive" || !canEdit ? (
          <h2 className="font-heading text-lg font-semibold">{u.name}</h2>
        ) : (
          <Text
            key={u.id}
            label={t("Adı")}
            value={u.name}
            focus={u.name.startsWith(KIND[u.kind].blank)}
            className="font-heading text-lg font-semibold"
            onSave={(name) => name && set(rename(s, u.id, name))}
          />
        )}
        {u.kind !== "executive" && seesStaff && (
          <p className="mt-1 text-sm text-foreground-muted">
            {teams.length > 0
              ? t("Toplam {n} kişi", { n: count.filled })
              : t("{n} kişi", { n: count.filled })}
            {count.open > 0 && `, ${t("{n} açık kadro", { n: count.open })}`}
          </p>
        )}
        <div className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
          <h3 className="sr-only">{t("Kim yönetiyor?")}</h3>
          {head && (
            <div className="flex items-center gap-3">
              <Face p={head} size={44} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{head.name}</span>
                {u.title !== u.name && (
                  <span className="block truncate text-sm text-foreground-muted">{u.title}</span>
                )}
              </span>
              {canEdit && canMove && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-expanded={editHead}
                  onClick={() => setEditHead(!editHead)}
                >
                  <PencilLine />
                  {t("Değiştir")}
                </Button>
              )}
            </div>
          )}
          {canEdit && canMove && (!head || editHead) && <Manager u={u} />}
        </div>
      </Hierarchy>

      <section>
        {path.length > 0 && (
          <div>
            <p className="mb-1 text-xs text-foreground-muted">
              {t("Buradaki bir talebin onay yolu")}
            </p>
            <ol className="flex flex-wrap items-center gap-1">
              {path.map((step, i) => (
                <li key={step.who.id} className="flex items-center gap-1 text-xs">
                  {i > 0 && <ChevronRight aria-hidden className="size-3.5 text-foreground-muted" />}
                  <Face p={step.who} size={22} />
                  {step.who.name.split(" ")[0]}
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>

      {seesStaff && (u.kind !== "executive" || members(s, u.id).some((p) => p.id !== u.head)) && (
        <section>
          <h3 className={cn(q, "mb-2")}>{t("Görevler ve kişiler")}</h3>
          <ul>
            {roles.map((r) => (
              <RoleRow key={r.id} r={r} />
            ))}
          </ul>
          {loose.length > 0 && (
            <div className="border-t border-border py-2">
              <p className="text-sm font-semibold text-warning">{t("Görevi seçilmemiş")}</p>
              {loose.map((p) => (
                <PersonLine key={p.id} p={p}>
                  {canMove && roles.length > 0 && (
                    <Choice
                      label={t("{name} görevi", { name: p.name })}
                      className="w-36"
                      value=""
                      options={roles.map((r) => ({ value: r.id, label: r.name }))}
                      onPick={(v) => place(p.id, u.id, v)}
                    />
                  )}
                </PersonLine>
              ))}
            </div>
          )}
          {(canEdit || canMove) && (
            <div className="flex flex-col gap-2 border-t border-border pt-2">
              {canEdit && (
                <>
                  <AddLine
                    hint={t("Görev ekle, Enter")}
                    onAdd={(name) =>
                      set(
                        { ...s, roles: [...s.roles, role(newId(), u.id, name, null)] },
                        t("{name} eklendi", { name }),
                      )
                    }
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {SUGGEST[u.kind](u.name)
                      .filter((n) => !roles.some((r) => r.name === n))
                      .map((n) => (
                        <Button
                          key={n}
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            set(
                              { ...s, roles: [...s.roles, role(newId(), u.id, n, null)] },
                              t("{name} eklendi", { name: n }),
                            )
                          }
                        >
                          <Plus />
                          {n}
                        </Button>
                      ))}
                  </div>
                </>
              )}
              {canMove && (
                <PersonPick
                  label={t("{name} içine kişi", { name: u.name })}
                  onPick={(id, base) => place(id, u.id, null, base)}
                >
                  <Button variant="secondary" size="sm" className="self-start">
                    <UserRound />
                    {t("Kişi ekle")}
                  </Button>
                </PersonPick>
              )}
            </div>
          )}
        </section>
      )}

      {u.kind !== "executive" && u.kind !== "team" && (canEdit || teams.length > 0) && (
        <section className="flex flex-col gap-2">
          <h3 className={q}>
            {teams.some((x) => x.kind !== "team") ? t("Altındaki birimler") : t("Ekipler")}
          </h3>
          {teams.length > 0 && (
            <ul>
              {teams.map((x) => (
                <li key={x.id} className="border-t border-border">
                  <button
                    type="button"
                    onClick={() => select(x.id)}
                    className="flex w-full items-center gap-2 py-2 text-left text-sm"
                  >
                    <span className="flex-1">{x.name}</span>
                    <span className="text-xs text-foreground-muted">
                      {x.head ? nameOf(s, x.head) : seesStaff && t("lider yok")}
                    </span>
                    <ChevronRight className="size-4 text-foreground-muted" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {canEdit && u.kind === "project" && (
            <>
              <AddLine
                hint={t("Bölge adı, Enter")}
                onAdd={(n) =>
                  set(
                    addUnit(s, company.id, "region", n, u.id)[0],
                    t("{name} bölgesi eklendi", { name: n }),
                  )
                }
              />
              <AddLine
                hint={t("Hızlı kur: Marmara 3, Ege 2")}
                onAdd={(line) =>
                  set(
                    quickBuild(s, company.id, u.id, line),
                    t("Bölgeler ve ekipler kuruldu; liderleri seçin"),
                  )
                }
              />
            </>
          )}
          {canEdit && u.kind !== "project" && (
            <AddLine
              hint={t("Ekip adı, Enter")}
              onAdd={(n) =>
                set(
                  addUnit(s, company.id, "team", n, u.id)[0],
                  t("{name} ekibi eklendi", { name: n }),
                )
              }
            />
          )}
        </section>
      )}

      {canEdit &&
        u.kind === "department" &&
        projects.length > 0 &&
        !teams.some((x) => x.kind === "project") && (
          <section className="flex flex-col gap-2">
            <h3 className={q}>{t("Hangi projelere bakıyor?")}</h3>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={u.serves === "all"}
                onCheckedChange={(v) => patch({ serves: v ? "all" : [] })}
              />
              {t("Tümüne, yeni açılanlar dahil")}
            </label>
            {projects.map((p) => (
              <div key={p.id} className="flex items-center gap-2 text-sm">
                <label className="flex min-w-0 flex-1 items-center gap-2">
                  <Checkbox
                    checked={served.includes(p.id)}
                    onCheckedChange={(v) =>
                      patch({ serves: v ? [...served, p.id] : served.filter((x) => x !== p.id) })
                    }
                  />
                  <span className="truncate">{p.name}</span>
                </label>
                {served.includes(p.id) && (
                  <Choice
                    label={t("{name} sorumlusu", { name: p.name })}
                    className="w-36"
                    value={u.contacts?.[p.id] ?? ""}
                    options={[
                      { value: "", label: t("Sorumlu yok") },
                      ...members(s, u.id).map((m) => ({ value: m.id, label: m.name })),
                    ]}
                    onPick={(v) => patch({ contacts: { ...u.contacts, [p.id]: v } })}
                  />
                )}
              </div>
            ))}
            <p className="text-xs text-foreground-muted">
              {t("Destek bağı onay yolunu değiştirmez; talebi herkesin kendi yöneticisi onaylar.")}
            </p>
          </section>
        )}

      {canEdit && u.kind === "project" && (
        <section className="flex flex-wrap gap-2 border-t border-border pt-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const copy = freeName(s, company.id, u.parent, `${u.name} kopyası` /* i18n-stored */);
              const next = copyUnit(s, u.id, u.parent, copy);
              set(next, t("Yapı kopyalandı; kadrolar boş, adını değiştirin"));
              select(next.units[s.units.length]!.id, next);
            }}
          >
            <Copy />
            {t("Yapıyı yeni projeye kopyala")}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setClosing(true)}>
            {t("Projeyi kapat")}
          </Button>
        </section>
      )}

      {canEdit && (
        <section className="border-t border-border pt-2">
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore(!more)}
            className="flex w-full items-center gap-1.5 py-1 text-sm font-semibold"
          >
            {more ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            {t("Ad, yer ve bütçe")}
          </button>
          {more && (
            <div className="mt-2 flex flex-col gap-3 text-xs font-medium">
              <label className="flex flex-col gap-1">
                {t("Yöneticinin çalıştığı yer")}
                <Choice
                  label={t("Yöneticinin çalıştığı yer")}
                  value={head?.location ?? ""}
                  options={[
                    { value: "", label: t("Belirtilmedi") },
                    ...s.locations
                      .filter((l) => l.org === company.id)
                      .map((l) => ({ value: l.id, label: l.name })),
                  ]}
                  onPick={(v) =>
                    set({
                      ...s,
                      people: s.people.map((x) =>
                        x.id === u.head ? { ...x, location: v || null } : x,
                      ),
                    })
                  }
                />
              </label>
              <label className="flex flex-col gap-1">
                {t("Kime bağlı?")}
                <Choice
                  label={t("Kime bağlı")}
                  value={u.parent ?? ""}
                  options={[
                    { value: "", label: t("Doğrudan {name}", { name: company.name }) },
                    ...s.units
                      .filter(
                        (x) =>
                          x.org === company.id && x.id !== u.id && !below(s, u.id).includes(x.id),
                      )
                      .map((x) => ({ value: x.id, label: fullName(s, x) })),
                  ]}
                  onPick={(v) => move(u.id, v || null)}
                />
              </label>
              {u.kind !== "executive" && (
                <label className="flex flex-col gap-1">
                  {t("Aylık masraf bütçesi (TL)")}
                  <Text
                    label={t("Bütçe")}
                    type="number"
                    value={String(u.budget ?? "")}
                    onSave={(v) => patch({ budget: Number(v) || undefined })}
                  />
                </label>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="self-start text-danger"
                onClick={() => setRemoving(true)}
              >
                <Trash2 />
                {t("Sil")}
              </Button>
            </div>
          )}
        </section>
      )}

      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={t("{name} silinsin mi?", { name: u.name })}
        points={[
          t("İçindeki kişiler ve alt birimler bir üst birime geçer."),
          t("Görevleri kaldırılır. Bu birimi hedefleyen duyuru ve evraklardan da çıkar."),
          t("Geri al birimi ve kişileri geri getirir; duyuru ve evrak hedefleri geri gelmez."),
        ]}
        confirmLabel={t("Sil")}
        onConfirm={() => (
          select(u.parent),
          set(removeUnit(s, u.id), t("{name} silindi", { name: u.name }))
        )}
      />
      <ConfirmDialog
        open={closing}
        onOpenChange={setClosing}
        title={t("{name} projesi kapatılsın mı?", { name: u.name })}
        points={[
          t("{n} kişi {name} altına alınır, oradan yeni yerlerine taşırsınız.", {
            n: headcount(s, u.id),
            name: byId(s, u.parent)?.name ?? company.name,
          }),
          t("Projenin ekipleri ve görevleri kaldırılır; duyuru ve evrak hedeflerinden de çıkar."),
          t("Geri al birimleri ve kişileri geri getirir; duyuru ve evrak hedefleri geri gelmez."),
        ]}
        confirmLabel={t("Kapat")}
        onConfirm={() => {
          const gone = [u.id, ...below(s, u.id)];
          select(u.parent);
          set(
            {
              ...s,
              units: s.units
                .filter((x) => !gone.includes(x.id))
                .map((x) =>
                  Array.isArray(x.serves)
                    ? { ...x, serves: x.serves.filter((p) => !gone.includes(p)) }
                    : x,
                ),
              roles: s.roles.filter((r) => !gone.includes(r.unit)),
              people: s.people.map((p) =>
                p.unit && gone.includes(p.unit) ? { ...p, unit: u.parent, role: null } : p,
              ),
            },
            t("{name} kapatıldı", { name: u.name }),
          );
        }}
      />
    </>
  );
}

export function PersonPanel({ id }: { id: string }) {
  const { s, set, select, openCard, canMove } = use();
  const p = s.people.find((x) => x.id === id);
  if (!p) return null;
  const at = byId(s, p.unit);
  const manages = s.units.filter((u) => u.head === p.id);
  const chain = chainOf(s, p);
  return (
    <>
      <Hierarchy unitId={p.unit} include={at?.head !== p.id}>
        <div className="flex items-center gap-3">
          <Avatar name={p.name} id={p.id} size={48} />
          <div>
            <h2 className="font-heading text-lg font-semibold">{p.name}</h2>
            <p className="text-sm text-foreground-muted">
              {manages
                .map((u) => (u.kind === "executive" ? u.title : `${u.title}, ${fullName(s, u)}`))
                .join("; ") ||
                [s.roles.find((r) => r.id === p.role)?.name, at && fullName(s, at)]
                  .filter(Boolean)
                  .join(", ") ||
                t("Henüz bir yeri yok")}
              {p.status === "on_leave" && `, ${t("izinde")}`}
            </p>
          </div>
        </div>
      </Hierarchy>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={() => openCard(p.id)}>
          <UserRound />
          {t("Personel kartı")}
        </Button>
        {at && (
          <Button variant="ghost" size="sm" onClick={() => select(at.id)}>
            {t("Birimini aç")}
          </Button>
        )}
        {canMove && at?.parent && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              set(
                {
                  ...s,
                  units: s.units.map((u) => (u.head === p.id ? { ...u, head: null } : u)),
                  people: s.people.map((x) =>
                    x.id === p.id ? { ...x, unit: at?.parent ?? p.unit, role: null } : x,
                  ),
                },
                t("{name} üst birime alındı", { name: p.name }),
              )
            }
          >
            {t("Üst birime al")}
          </Button>
        )}
      </div>
      <section>
        <h3 className="mb-2 text-sm font-semibold">{t("Talep açarsa kime gider?")}</h3>
        <ol>
          {chain.map((step, i) => (
            <li key={step.who.id} className="relative flex items-center gap-3 pb-4">
              {i < chain.length - 1 && (
                <span
                  aria-hidden
                  className="absolute top-8 bottom-0 left-4 w-px bg-border-strong"
                />
              )}
              <Face p={step.who} size={32} />
              <span className="text-sm">
                <span className="block text-xs text-foreground-muted">
                  {i === 0 ? t("Yönetici onayı") : t("Üst yönetici")}
                </span>
                <span className="block font-medium">{step.who.name}</span>
                {step.note && (
                  <span className="block text-xs text-foreground-muted">{step.note}</span>
                )}
              </span>
            </li>
          ))}
        </ol>
        {!chain.length && (
          <p className="text-sm text-foreground-muted">{t("Üstünde yönetici yok.")}</p>
        )}
      </section>
      {canMove && (
        <label className="flex flex-col gap-1 text-xs font-medium">
          {t("Farklı yöneticisi mi var?")}
          <Choice
            label={t("Farklı yönetici")}
            value={p.direct ?? ""}
            options={[
              { value: "", label: t("Hayır, birimin yöneticisi") },
              ...everyone(s).filter((o) => o.value !== p.id),
            ]}
            onPick={(v) =>
              set({
                ...s,
                people: s.people.map((x) => (x.id === p.id ? { ...x, direct: v || undefined } : x)),
              })
            }
          />
        </label>
      )}
    </>
  );
}
