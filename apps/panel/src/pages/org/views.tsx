import { t } from "@motivera/ui/i18n";
import { ConfirmDialog, Avatar, AvatarStack, Button, IconTile, cn } from "@motivera/ui";
import { MapPin, PencilLine, Trash2 } from "@motivera/ui/icons";
import { useState } from "react";
import {
  byId,
  chainOf,
  fullName,
  managerOf,
  nameOf,
  newId,
  supports,
  total,
  type Person,
  type State,
  below,
  staff,
  above,
} from "./model";
import { use, AddLine, Text, chip } from "./ui";

/* ---------------------------------------------------------------- staffing and locations */

export function Staffing() {
  const { s, set, company, select, canEdit, seesStaff } = use();
  const [scope, setScope] = useState("");
  const projects = s.units.filter((u) => u.org === company.id && u.kind === "project");
  const within = scope ? [scope, ...below(s, scope)] : null;
  const rows = s.units
    .filter(
      (u) => u.org === company.id && u.kind !== "executive" && (!within || within.includes(u.id)),
    )
    .map((u) => ({ u, ...staff(s, u) }));
  const max = Math.max(1, ...rows.map((r) => Math.max(r.plan, r.filled)));
  const sum = total(
    s,
    rows.map((r) => r.u.id),
  );
  const teams = new Map<string, number>();
  for (const p of s.people.filter((x) => rows.some((r) => r.u.id === x.unit))) {
    const boss = managerOf(s, p);
    if (boss) teams.set(boss.id, (teams.get(boss.id) ?? 0) + 1);
  }
  const helpers = scope ? s.units.filter((u) => supports(u, scope)) : [];
  if (!seesStaff)
    return (
      <p className="text-sm text-foreground-muted">
        {t("Kadroyu görmek için personel görüntüleme yetkisi gerekir.")}
      </p>
    );
  return (
    <div>
      {projects.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {[{ id: "", name: t("Tüm şirket") }, ...projects].map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={scope === p.id}
              className={chip(scope === p.id)}
              onClick={() => setScope(p.id)}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-3 gap-4 border-y border-border py-4">
        {(
          [
            [t("Planlanan kadro"), sum.plan],
            [t("Çalışan"), sum.filled],
            [t("Açık kadro"), sum.open],
          ] as const
        ).map(([l, v]) => (
          <p key={l} className="text-[0.8125rem] text-foreground-muted">
            {l}
            <span className="block font-heading text-2xl font-semibold text-foreground tabular-nums">
              {v}
            </span>
          </p>
        ))}
      </div>
      {helpers.length > 0 && (
        <p className="py-2 text-sm text-foreground-muted">
          {t("Ayrıca destek veren: {names}. Sayılara eklenmez.", {
            names: helpers.map((u) => u.name).join(", "),
          })}
        </p>
      )}
      <ul>
        {rows.map((r) => (
          <li key={r.u.id} className="border-b border-border">
            <button
              type="button"
              onClick={() => select(r.u.id)}
              className="grid w-full grid-cols-[minmax(0,1fr)_5rem] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(0,18rem)_minmax(0,1fr)_5rem] py-2.5 text-left text-sm hover:bg-surface-muted"
            >
              <span className="leading-tight break-words">{fullName(s, r.u)}</span>
              <span className="relative h-2.5 rounded-full bg-surface-muted max-sm:order-last max-sm:col-span-2">
                <span
                  className="absolute inset-y-0 left-0 rounded-full border border-dashed border-border-strong"
                  style={{ width: `${(r.plan / max) * 100}%` }}
                />
                <span
                  className={cn(
                    "absolute inset-y-0 left-0 rounded-full",
                    r.filled > r.plan && r.plan ? "bg-warning" : "bg-primary",
                  )}
                  style={{ width: `${(r.filled / max) * 100}%` }}
                />
              </span>
              <span className="text-right text-xs text-foreground-muted tabular-nums">
                {t("{filled} / {plan} kişi", { filled: r.filled, plan: r.plan })}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <h2 className="mt-6 mb-1 font-heading text-base font-semibold">
        {t("Yönetici başına ekip")}
      </h2>
      {canEdit && (
        <label className="mb-2 flex items-center gap-2 text-sm text-foreground-muted">
          {t("Uyarı sınırı")}
          <Text
            label={t("Yönetici başına en fazla kişi")}
            type="number"
            className="w-20"
            value={String(s.limit ?? 8)}
            onSave={(v) => set({ ...s, limit: Number(v) || undefined })}
          />
          {t("doğrudan bağlı kişi")}
        </label>
      )}
      <ul>
        {[...teams]
          .sort((a, b) => b[1] - a[1])
          .map(([id, n]) => (
            <li key={id} className="flex items-center gap-3 border-b border-border py-2 text-sm">
              <Avatar name={nameOf(s, id)} id={id} size={26} />
              <span className="flex-1">{nameOf(s, id)}</span>
              <span
                className={cn(
                  "tabular-nums",
                  n > (s.limit ?? 8) ? "font-semibold text-warning" : "text-foreground-muted",
                )}
              >
                {n > (s.limit ?? 8) && `${t("Ekip büyük, bölmeyi düşünün:")} `}
                {t("{n} kişi", { n })}
              </span>
            </li>
          ))}
      </ul>
    </div>
  );
}

export function Locations() {
  const { s, set, company, seesStaff, canEdit } = use();
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  return (
    <div>
      <ul>
        {s.locations
          .filter((l) => l.org === company.id)
          .map((l) => {
            const roles = s.roles.filter((r) => r.location === l.id);
            const people = s.people.filter(
              (p) => roles.some((r) => r.id === p.role) || p.location === l.id,
            );
            return (
              <li
                key={l.id}
                className="flex flex-wrap items-center gap-4 border-t border-border py-4"
              >
                <IconTile icon={MapPin} size="md" />
                <span className="min-w-40 flex-1">
                  <span className="block font-semibold">{l.name}</span>
                  {seesStaff && (
                    <span className="block text-sm text-foreground-muted">
                      {t("{n} kişi", { n: people.length })}
                    </span>
                  )}
                </span>
                <AvatarStack people={people} max={6} size={26} />
                {canEdit && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-expanded={editing === l.id}
                    aria-label={t("{name} düzenle", { name: l.name })}
                    onClick={() => setEditing(editing === l.id ? null : l.id)}
                  >
                    <PencilLine />
                  </Button>
                )}
                {editing === l.id && (
                  <div className="flex w-full max-w-sm items-center gap-2">
                    <Text
                      label={t("Lokasyonun adı")}
                      value={l.name}
                      focus
                      className="flex-1"
                      onSave={(name) =>
                        name &&
                        set({
                          ...s,
                          locations: s.locations.map((x) => (x.id === l.id ? { ...x, name } : x)),
                        })
                      }
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-danger"
                      disabled={people.length > 0 || roles.length > 0}
                      onClick={() => setRemoving(l)}
                    >
                      <Trash2 />
                      {t("Sil")}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
      </ul>
      {canEdit && (
        <AddLine
          hint={t("Lokasyon ekle, Enter")}
          className="max-w-sm border-t border-border pt-3"
          onAdd={(name) =>
            set({ ...s, locations: [...s.locations, { id: newId(), org: company.id, name }] })
          }
        />
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={t("{name} silinsin mi?", { name: removing?.name ?? "" })}
        points={[t("Bu lokasyonu hedefleyen evraklardan da çıkar; geri al bu hedefi getirmez.")]}
        confirmLabel={t("Sil")}
        onConfirm={() =>
          removing &&
          set(
            { ...s, locations: s.locations.filter((x) => x.id !== removing.id) },
            t("{name} silindi", { name: removing.name }),
          )
        }
      />
    </div>
  );
}

/** What the draft would change for people, before anything is applied. */
export function DraftBar({
  base,
  apply,
  cancel,
}: {
  base: State;
  apply: () => void;
  cancel: () => void;
}) {
  const { s, company } = use();
  const project = (x: State, unit: string | null) =>
    [byId(x, unit), ...above(x, unit)].find((u) => u?.kind === "project")?.id;
  const path = (x: State, p: Person) =>
    chainOf(x, p)
      .map((c) => c.who.id)
      .join();
  const both = s.people.flatMap((p) => {
    const old = base.people.find((x) => x.id === p.id);
    return old ? [{ p, old }] : [];
  });
  const moved = both
    .filter(({ p, old }) => old.unit !== p.unit || project(base, old.unit) !== project(s, p.unit))
    .map((x) => x.p);
  const approver = both.filter(({ p, old }) => path(base, old) !== path(s, p)).map((x) => x.p);
  const open = (x: State) =>
    total(
      x,
      x.units.filter((u) => u.org === company.id).map((u) => u.id),
    ).open;
  const diff = open(s) - open(base);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card border border-dashed border-primary bg-primary/5 px-4 py-3 text-sm">
      <span className="font-semibold text-primary">{t("Taslak")}</span>
      <span className="flex items-center gap-1.5">
        {t("{n} kişi taşınıyor", { n: moved.length })}
        <AvatarStack people={moved} max={4} size={20} />
      </span>
      <span className="flex items-center gap-1.5">
        {t("{n} kişinin onay yolu değişiyor", { n: approver.length })}
        <AvatarStack people={approver} max={4} size={20} />
      </span>
      <span>
        {t("Açık kadro: {n}", { n: open(s) })}
        {diff !== 0 && ` (${diff > 0 ? "+" : ""}${diff})`}
      </span>
      <span className="ml-auto flex gap-2">
        <Button variant="ghost" size="sm" onClick={cancel}>
          {t("Vazgeç")}
        </Button>
        <Button size="sm" onClick={apply}>
          {t("Uygula")}
        </Button>
      </span>
    </div>
  );
}
