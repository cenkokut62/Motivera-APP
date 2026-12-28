import { t } from "@motivera/ui/i18n";
import {
  Avatar,
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SearchList,
  cn,
  MoneyInput,
} from "@motivera/ui";
import { Plus, Check, ChevronDown, UserRound, X } from "@motivera/ui/icons";
import { createContext, useContext, useState, type ReactNode } from "react";
import {
  appoint,
  byId,
  nameOf,
  rename,
  type Company,
  type Person,
  type State,
  type Unit,
} from "./model";

/* ---------------------------------------------------------------- shared pieces */

interface Ctxt {
  s: State;
  set: (next: State, message?: string) => void;
  company: Company;
  selected: string | null;
  select: (id: string | null, at?: State) => void;
  showPerson: (id: string) => void;
  move: (id: string, parent: string | null) => void;
  place: (person: string, at: string, role: string | null, base?: State) => void;
  marks: Map<string, number>;
  showRoles: boolean;
  location: string;
  isFolded: (u: Unit) => boolean;
  fold: (u: Unit) => void;
  scope: string;
  shown: (u: Unit) => boolean;
  canEdit: boolean;
  /** Moving people is its own permission (employees.edit). */
  canMove: boolean;
  seesStaff: boolean;
  addStaff: () => void;
  openCard: (person: string) => void;
  openImport: () => void;
}
export const Ctx = createContext<Ctxt>(null!);
export const use = () => useContext(Ctx);
export const everyone = (s: State) => s.people.map((p) => ({ value: p.id, label: p.name }));

export function Face({ p, size = 26 }: { p: Person; size?: number }) {
  const { showPerson, canMove } = use();
  return (
    <button
      type="button"
      draggable={canMove}
      onDragStart={(e) => (e.stopPropagation(), e.dataTransfer.setData("person", p.id))}
      onClick={(e) => (e.stopPropagation(), showPerson(p.id))}
      aria-label={t("{name} kartını aç", { name: p.name })}
      title={p.name}
      className="rounded-full ring-2 ring-surface focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Avatar name={p.name} id={p.id} size={size} />
    </button>
  );
}

export function AddLine({
  hint,
  onAdd,
  className,
}: {
  hint: string;
  onAdd: (v: string) => void;
  className?: string;
}) {
  const [v, setV] = useState("");
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (v.trim()) onAdd(v.trim());
        setV("");
      }}
    >
      <Input
        aria-label={hint}
        placeholder={hint}
        value={v}
        onChange={(e) => setV(e.target.value)}
        className="h-9"
      />
    </form>
  );
}

/** Saves on Enter or on leaving, so one change is one undo step. */
export function Text({
  label,
  value,
  onSave,
  type,
  focus,
  className,
}: {
  label: string;
  value: string;
  onSave: (v: string) => void;
  type?: string;
  focus?: boolean;
  className?: string;
}) {
  return (
    <Input
      key={value}
      type={type}
      aria-label={label}
      defaultValue={value}
      autoFocus={focus}
      onFocus={(e) => focus && e.target.select()}
      className={cn("h-9", className)}
      onBlur={(e) => e.target.value !== value && onSave(e.target.value.trim())}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}

/** A lira amount saved when the box is left, like `Text`. */
export function Money({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string;
  onSave: (v: string) => void;
}) {
  const [v, setV] = useState(value);
  return (
    <MoneyInput
      key={value}
      aria-label={label}
      value={v}
      onChange={setV}
      className="h-9"
      onBlur={() => v !== value && onSave(v)}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}

export function Choice({
  label,
  value,
  options,
  onPick,
  className,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onPick: (v: string) => void;
  className?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="secondary"
          size="sm"
          aria-label={label}
          className={cn("min-w-0 justify-between", className)}
        >
          <span className="truncate">
            {options.find((o) => o.value === value)?.label ?? t("Seçin")}
          </span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="z-[60] max-h-72 overflow-y-auto">
        {options.map((o) => (
          <DropdownMenuItem key={o.value} onSelect={() => onPick(o.value)}>
            <span className="flex-1">{o.label}</span>
            {o.value === value && <Check />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Pick a person; a name that isn't listed can be added on the spot. */
export function PersonPick({
  label,
  value,
  onPick,
  children,
  except,
}: {
  label: string;
  value?: string | null;
  onPick: (id: string, s: State) => void;
  children: ReactNode;
  except?: string | null;
}) {
  const { s, addStaff } = use();
  const [on, setOn] = useState(false);
  return (
    <Popover open={on} onOpenChange={setOn}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="z-[60] flex w-72 flex-col gap-2 p-3">
        <SearchList
          label={label}
          placeholder={t("Ad yazın")}
          options={everyone(s).filter((o) => o.value !== except)}
          value={value ?? ""}
          onPick={(v) => (setOn(false), onPick(v, s))}
        />
        <Button variant="ghost" size="sm" className="self-start" onClick={addStaff}>
          <Plus />
          {t("Listede yok: yeni personel ekle")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/** Title and person on one row: this is the whole "who manages it" question. */
export function Manager({ u }: { u: Unit }) {
  const { s, set } = use();
  const [pending, setPending] = useState<{ id: string; base: State } | null>(null);
  const head = s.people.find((p) => p.id === u.head);
  const give = (id: string, base: State) =>
    set(appoint(base, u.id, id), `${u.title}: ${nameOf(base, id)}`);
  const from = byId(
    pending?.base ?? s,
    pending?.base.people.find((p) => p.id === pending.id)?.unit ?? null,
  );
  return (
    <div className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
      <Text
        label={t("{name} yöneticisinin unvanı", { name: u.name })}
        value={u.title}
        onSave={(title) =>
          title &&
          set(
            u.kind === "executive"
              ? rename(s, u.id, title)
              : { ...s, units: s.units.map((x) => (x.id === u.id ? { ...x, title } : x)) },
          )
        }
      />
      <PersonPick
        label={u.title}
        value={u.head}
        onPick={(id, base) => {
          const p = base.people.find((x) => x.id === id)!;
          const manages = base.units.some((x) => x.id !== u.id && x.head === id);
          if (p.unit && p.unit !== u.id && !manages) setPending({ id, base });
          else give(id, base);
        }}
      >
        <Button variant="secondary" size="sm" className="h-9 min-w-0 justify-start">
          {head ? <Avatar name={head.name} id={head.id} size={22} /> : <UserRound />}
          <span className="truncate">{head?.name ?? t("Kişi seç")}</span>
        </Button>
      </PersonPick>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("{name} yöneticisini kaldır", { name: u.name })}
        disabled={!head}
        onClick={() =>
          set(
            { ...s, units: s.units.map((x) => (x.id === u.id ? { ...x, head: null } : x)) },
            t("Yönetici kaldırıldı"),
          )
        }
      >
        <X />
      </Button>
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => !o && setPending(null)}
        title={
          pending
            ? t("{name}, {title} olsun mu?", {
                name: nameOf(pending.base, pending.id),
                title: u.title,
              })
            : ""
        }
        points={[
          t("Şu anki yerinden ({name}) çıkar.", { name: from?.name ?? "" }),
          t("{name} birimine geçer ve burayı yönetir.", { name: u.name }),
        ]}
        confirmLabel={t("Onayla")}
        onConfirm={() => (pending && give(pending.id, pending.base), setPending(null))}
      />
    </div>
  );
}

export const chip = (on: boolean) =>
  cn(
    "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring",
    on
      ? "border-primary bg-primary/10 font-medium text-primary"
      : "border-border hover:border-border-strong",
  );
