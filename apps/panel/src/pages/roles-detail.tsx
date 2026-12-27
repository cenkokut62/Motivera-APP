import { Accordion } from "@animate-ui/react/primitives/radix-ui/accordion";
import { t } from "@motivera/ui/i18n";
import { MODULE_LABELS, PERMISSIONS, type PermissionKey, fold } from "@motivera/shared";
import { Avatar, Badge, Button, Input, SearchSelect, Switch, cn } from "@motivera/ui";
import {
  Activity,
  Blocks,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileClock,
  FileText,
  Gavel,
  House,
  KeyRound,
  LayoutDashboard,
  Lock,
  Megaphone,
  MessageSquareMore,
  MessageSquareText,
  Search,
  ShieldCheck,
  X,
  Zap,
} from "@motivera/ui/icons";
import { useState } from "react";
import { Link } from "react-router";
import { MODULE_ICONS } from "../lib/module-icons";
import { visibleNav } from "../lib/nav";
import { type PanelState, closedByPackage } from "../lib/panel";

export interface RoleRow {
  id: string;
  name: string;
  description: string;
  permissions: Set<PermissionKey>;
  members: number;
}

export interface RoleHolder {
  roleId: string;
  userId: string;
  /** Undefined when the account has no card the viewer can see. */
  employeeId?: string;
  name: string;
  title: string;
  scope: string;
}

const ICONS: Record<string, typeof ShieldCheck> = {
  panel: LayoutDashboard,
  roles: ShieldCheck,
  members: KeyRound,
  settings: House,
  audit: FileClock,
  org: Blocks,
  employees: MODULE_ICONS.personel,
  checklists: MODULE_ICONS.surecler,
  surveys: MessageSquareText,
  api: ExternalLink,
  performance: Activity,
  announcements: Megaphone,
  documents: FileText,
  assets: MODULE_ICONS.zimmet,
  advances: MODULE_ICONS.avanslar,
  flows: Zap,
  policies: Gavel,
  calendars: CalendarDays,
  chat: MessageSquareMore,
};

/** Modules under the headings a firm thinks in. */
export const AREAS: [string, string[]][] = [
  [
    t("İnsan kaynakları"),
    ["employees", "org", "checklists", "calendars", "assets", "advances", "performance"],
  ],
  [t("İletişim"), ["announcements", "documents", "surveys", "chat"]],
  [t("Onay kuralları"), ["flows", "policies"]],
  [t("Yönetim"), ["panel", "roles", "members", "settings", "audit", "api"]],
];
const ALL = Object.keys(PERMISSIONS) as PermissionKey[];
const keysOf = (module: string) => ALL.filter((k) => PERMISSIONS[k].module === module);
/** Opening these shows or changes pay, health or discipline data. */
export const SENSITIVE = /^employees\.(payroll|special|discipline)\./;

export interface Editor {
  canEdit: boolean;
  /** May the viewer switch this key? Nobody hands out what they do not hold (doc §5). */
  may: (key: PermissionKey) => boolean;
  change: (role: RoleRow, keys: PermissionKey[], on: boolean, label: string) => void;
  busy: boolean;
}

export function Permissions({
  panel,
  role,
  editor,
}: {
  panel: PanelState;
  role: RoleRow;
  editor: Editor;
}) {
  const [q, setQ] = useState("");
  const [onlyOn, setOnlyOn] = useState(false);
  const [open, setOpen] = useState<string[]>([]);
  const match = (k: PermissionKey) =>
    (!onlyOn || role.permissions.has(k)) &&
    fold(`${t(PERMISSIONS[k].label)} ${t(MODULE_LABELS[PERMISSIONS[k].module]!)}`).includes(
      fold(q),
    );
  const modules = AREAS.flatMap(([, m]) => m).filter((m) => keysOf(m).some(match));
  const searching = q !== "" || onlyOn;

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-4">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted" />
          <Input
            aria-label={t("Yetki ara")}
            placeholder={t("Yetki ara")}
            className="pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={onlyOn} onCheckedChange={setOnlyOn} />
          {t("Yalnızca açık olanlar")}
        </label>
        <Button
          variant="ghost"
          size="sm"
          disabled={searching}
          onClick={() => setOpen(open.length ? [] : modules)}
        >
          {open.length ? t("Tümünü daralt") : t("Tümünü genişlet")}
        </Button>
      </div>

      {!modules.length && (
        <p className="py-10 text-center text-sm text-foreground-muted">{t("Eşleşen yetki yok.")}</p>
      )}

      <Accordion.Root
        type="multiple"
        value={searching ? modules : open}
        onValueChange={setOpen}
        className="mt-2"
      >
        {AREAS.map(([area, mods]) => {
          const shown = mods.filter((m) => modules.includes(m));
          if (!shown.length) return null;
          return (
            <div key={area} className="mt-6">
              <h3 className="mb-1 font-heading text-base font-semibold">{area}</h3>
              {shown.map((m) => {
                const keys = keysOf(m);
                const on = keys.filter((k) => role.permissions.has(k));
                const bulk = keys.filter((k) => !SENSITIVE.test(k) && editor.may(k));
                const Icon = ICONS[m] ?? ShieldCheck;
                const label = t(MODULE_LABELS[m]!);
                const allOn = bulk.length > 0 && bulk.every((k) => role.permissions.has(k));
                return (
                  <Accordion.Item key={m} value={m} className="border-t border-border">
                    <div className="flex items-center gap-4">
                      <Accordion.Header className="min-w-0 flex-1">
                        <Accordion.Trigger className="group flex w-full items-center gap-3 rounded-control py-3 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                          <ChevronDown className="size-4 shrink-0 text-foreground-muted transition-transform group-data-[state=closed]:-rotate-90" />
                          <Icon
                            className={cn(
                              "size-5 shrink-0",
                              on.length ? "text-primary" : "text-foreground-muted",
                            )}
                          />
                          <span className="truncate text-sm font-medium">{label}</span>
                          {on.some((k) => SENSITIVE.test(k)) && (
                            <span
                              role="img"
                              aria-label={t("hassas veri açık")}
                              className="text-warning"
                            >
                              <Lock className="size-3.5" />
                            </span>
                          )}
                          <span className="ml-auto flex items-center gap-3 text-xs text-foreground-muted tabular-nums">
                            <span
                              aria-hidden
                              className="hidden h-1 w-20 overflow-hidden rounded-full bg-surface-muted sm:block"
                            >
                              <span
                                className="block h-full rounded-full bg-primary transition-[width]"
                                style={{ width: `${(on.length / keys.length) * 100}%` }}
                              />
                            </span>
                            {on.length}/{keys.length}
                          </span>
                        </Accordion.Trigger>
                      </Accordion.Header>
                      <Switch
                        aria-label={t("{name}: hassas olmayan yetkilerin tümü", { name: label })}
                        checked={allOn}
                        disabled={!editor.canEdit || !bulk.length || editor.busy}
                        // Sensitive permissions are never opened in bulk, only one by one.
                        onCheckedChange={(v) =>
                          editor.change(
                            role,
                            (v ? bulk : keys.filter(editor.may)).filter(
                              (k) => role.permissions.has(k) !== v,
                            ),
                            v,
                            label,
                          )
                        }
                      />
                    </div>
                    <Accordion.Content>
                      <div className="flex flex-col pb-3 pl-7">
                        {keys.filter(match).map((k) => (
                          <label
                            key={k}
                            className="flex min-h-11 cursor-pointer items-center justify-between gap-4 text-sm has-[:disabled]:cursor-not-allowed"
                          >
                            <span
                              className={role.permissions.has(k) ? "" : "text-foreground-muted"}
                            >
                              {t(PERMISSIONS[k].label)}
                              {SENSITIVE.test(k) && (
                                <span className="ml-2 inline-flex items-center gap-1 align-middle text-xs text-warning">
                                  <Lock className="size-3" />
                                  {t("hassas veri")}
                                </span>
                              )}
                              {closedByPackage(panel, k) ? (
                                <span className="ml-1.5 text-xs">{t("(paketinizde yok)")}</span>
                              ) : (
                                editor.canEdit &&
                                !panel.permissions.has(k) && (
                                  <span className="ml-1.5 text-xs">{t("(sizde yok)")}</span>
                                )
                              )}
                            </span>
                            <Switch
                              checked={role.permissions.has(k)}
                              disabled={!editor.canEdit || !editor.may(k) || editor.busy}
                              onCheckedChange={(v) =>
                                editor.change(role, [k], v, t(PERMISSIONS[k].label))
                              }
                            />
                          </label>
                        ))}
                      </div>
                    </Accordion.Content>
                  </Accordion.Item>
                );
              })}
            </div>
          );
        })}
      </Accordion.Root>
    </div>
  );
}

export function Holders({ panel, holders }: { panel: PanelState; holders: RoleHolder[] }) {
  if (!holders.length)
    return (
      <p className="py-10 text-center text-sm text-foreground-muted">
        {t("Bu rol henüz kimseye verilmedi. Personel kartından atayabilirsiniz.")}
      </p>
    );
  const canOpen = panel.permissions.has("employees.view");
  return (
    <ul className="divide-y divide-border">
      {holders.map((h) => {
        const row = (
          <>
            <Avatar name={h.name} id={h.employeeId ?? h.userId} size={36} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium">{h.name}</span>
              <span className="truncate text-xs text-foreground-muted">{h.title}</span>
            </span>
            <Badge>{h.scope}</Badge>
          </>
        );
        const cls = "flex w-full items-center gap-3 rounded-control px-1 py-3";
        return (
          <li key={h.userId}>
            {canOpen && h.employeeId ? (
              <Link
                to={`/${panel.slug}/personel/${h.employeeId}`}
                className={cn(
                  cls,
                  "hover:bg-surface-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                )}
              >
                {row}
                <ChevronRight className="size-4 text-foreground-muted" />
              </Link>
            ) : (
              <div className={cls}>{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The left menu of a person holding only this role; same rules as the real menu. */
export function MenuPreview({ panel, role }: { panel: PanelState; role: RoleRow }) {
  if (!role.permissions.has("panel.access"))
    return (
      <p className="py-10 text-center text-sm text-foreground-muted">
        {t("“Firma paneline giriş” kapalı: bu rol web paneline giremez.")}
      </p>
    );
  const menu = visibleNav({
    permissions: role.permissions,
    features: panel.features,
    isOwner: false,
  });
  return (
    <div>
      <p className="text-sm text-foreground-muted">
        {t("Yalnızca “{name}” rolü olan bir kişinin sol menüsü:", { name: role.name })}
      </p>
      <ul className="mt-4 grid gap-x-8 sm:grid-cols-2">
        {menu.map((n) => (
          <li
            key={n.to}
            className="flex items-center gap-3 border-t border-border py-3 text-sm [&_svg]:size-4 [&_svg]:text-primary"
          >
            {n.icon}
            {n.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A firm may have dozens of roles: at most four stand side by side. */
export function Compare({
  roles,
  current,
  editor,
}: {
  roles: RoleRow[];
  current: RoleRow;
  editor: Editor;
}) {
  const [others, setOthers] = useState(() =>
    roles
      .filter((r) => r.id !== current.id)
      .slice(0, 2)
      .map((r) => r.id),
  );
  const [diffOnly, setDiffOnly] = useState(true);
  const [open, setOpen] = useState<string[]>(["employees"]);
  const cols = [current.id, ...others.filter((id) => id !== current.id)]
    .map((id) => roles.find((r) => r.id === id))
    .filter((r): r is RoleRow => !!r)
    .slice(0, 4);
  const differs = (k: PermissionKey) => {
    const n = cols.filter((r) => r.permissions.has(k)).length;
    return cols.length < 2 || (n > 0 && n < cols.length);
  };
  const grid = { gridTemplateColumns: `minmax(12rem,1fr) repeat(${cols.length},5.5rem)` };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        {cols.slice(1).map((r) => (
          <Button
            key={r.id}
            variant="secondary"
            size="sm"
            aria-label={t("{name} rolünü karşılaştırmadan çıkar", { name: r.name })}
            onClick={() => setOthers(others.filter((id) => id !== r.id))}
          >
            {r.name}
            <X />
          </Button>
        ))}
        {cols.length < 4 && (
          <div className="w-52">
            <SearchSelect
              aria-label={t("Karşılaştırmaya rol ekle")}
              label={t("Rol ara")}
              placeholder={t("Rol ekle")}
              value=""
              onChange={(id) => setOthers([...cols.slice(1).map((r) => r.id), id])}
              options={roles
                .filter((r) => !cols.includes(r))
                .map((r) => ({ value: r.id, label: r.name }))}
            />
          </div>
        )}
        <label className="ml-auto flex items-center gap-2 text-sm">
          <Switch checked={diffOnly} onCheckedChange={setDiffOnly} />
          {t("Yalnızca farklı olanlar")}
        </label>
      </div>
      <div className="mt-4 overflow-x-auto">
        <div className="min-w-fit text-sm">
          <div style={grid} className="grid border-b border-border py-2 font-medium">
            <span>{t("Yetki")}</span>
            {cols.map((r) => (
              <span key={r.id} title={r.name} className="truncate text-center">
                {r.name}
              </span>
            ))}
          </div>
          <Accordion.Root type="multiple" value={open} onValueChange={setOpen}>
            {AREAS.flatMap(([, mods]) => mods).map((m) => {
              const keys = keysOf(m).filter((k) => !diffOnly || differs(k));
              if (!keys.length) return null;
              return (
                <Accordion.Item key={m} value={m} className="border-b border-border">
                  <Accordion.Header>
                    <Accordion.Trigger
                      style={grid}
                      className="group grid w-full items-center rounded-control py-3 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <span className="flex items-center gap-2 font-medium">
                        <ChevronDown className="size-4 text-foreground-muted transition-transform group-data-[state=closed]:-rotate-90" />
                        {t(MODULE_LABELS[m]!)}
                      </span>
                      {cols.map((r) => (
                        <span
                          key={r.id}
                          className="text-center text-xs text-foreground-muted tabular-nums"
                        >
                          {keysOf(m).filter((k) => r.permissions.has(k)).length}/{keysOf(m).length}
                        </span>
                      ))}
                    </Accordion.Trigger>
                  </Accordion.Header>
                  <Accordion.Content>
                    {keys.map((k) => (
                      <div
                        key={k}
                        style={grid}
                        className="grid items-center py-2 hover:bg-surface-muted"
                      >
                        <span className="pl-6">{t(PERMISSIONS[k].label)}</span>
                        {cols.map((r) => (
                          <span key={r.id} className="flex justify-center">
                            <Switch
                              aria-label={`${r.name}: ${t(PERMISSIONS[k].label)}`}
                              checked={r.permissions.has(k)}
                              disabled={!editor.canEdit || !editor.may(k) || editor.busy}
                              onCheckedChange={(v) =>
                                editor.change(r, [k], v, t(PERMISSIONS[k].label))
                              }
                            />
                          </span>
                        ))}
                      </div>
                    ))}
                  </Accordion.Content>
                </Accordion.Item>
              );
            })}
          </Accordion.Root>
        </div>
      </div>
    </div>
  );
}
