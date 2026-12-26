import { t } from "@motivera/ui/i18n";
import type { PermissionKey } from "@motivera/shared";
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@motivera/ui";
import { ShieldCheck } from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { type PanelState, mayGrant, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

export interface Role {
  id: string;
  name: string;
  description: string;
  permissionCount: number;
  /** False when the role holds a permission the viewer lacks: they cannot grant or revoke it (doc §5). */
  grantable: boolean;
  /** Holds panel.access: the holder may sign in to the web panel (doc §6). */
  panelAccess: boolean;
}

/** Where a role applies (doc §5): the whole tenant, one unit, or everyone below the holder's card. */
export type ScopeType = "tenant" | "organization" | "location" | "department" | "team" | "own_team";
export interface Scope {
  type: ScopeType;
  id: string | null;
}
/** Units a role can be scoped to, by kind. */
export type ScopeUnits = Record<
  "organization" | "location" | "department" | "team",
  { id: string; name: string }[]
>;

const TENANT: Scope = { type: "tenant", id: null };
const UNIT_LABELS = {
  organization: t("Organizasyonlar"),
  location: t("Lokasyonlar"),
  department: t("Departmanlar"),
  team: t("Ekipler"),
} as const;
const scopeValue = (s: Scope) => (s.id ? `${s.type}:${s.id}` : s.type);
const parseScope = (v: string): Scope => {
  const [type, id] = v.split(":");
  return { type: type as ScopeType, id: id ?? null };
};

/** "Ege Depo" for a unit, or the scope's own name. */
export function scopeLabel(s: Scope, units: ScopeUnits) {
  if (s.type === "tenant") return t("Tüm firma");
  if (s.type === "own_team") return t("Kendi ekibi");
  return units[s.type].find((u) => u.id === s.id)?.name ?? t("Silinmiş birim");
}

/** Roles of the card's account in this tenant (members.view). */
export interface CardRoles {
  /** Firma Sahibi: every permission, panel always, no role needed. */
  isOwner: boolean;
  assigned: string[];
  /** One scope per assigned role. shortcut: the DB allows several per role; the card edits the first. */
  scopes: Record<string, Scope>;
  units: ScopeUnits;
  options: Role[];
}

/** Roles visible to the viewer, each marked whether the viewer may grant it. */
export async function loadRoles(panel: PanelState): Promise<Role[]> {
  const { tenantId } = panel;
  const [{ data: roles }, { data: grants }] = await Promise.all([
    supabase.from("roles").select("id, name, description").eq("tenant_id", tenantId).order("name"),
    supabase.from("role_permissions").select("role_id, permission_key").eq("tenant_id", tenantId),
  ]);
  return (roles ?? []).map((r) => {
    const keys = (grants ?? []).filter((g) => g.role_id === r.id).map((g) => g.permission_key);
    return {
      id: r.id,
      name: r.name,
      description: r.description ?? "",
      permissionCount: keys.length,
      grantable: keys.every((k) => mayGrant(panel, k as PermissionKey)),
      panelAccess: keys.includes("panel.access"),
    };
  });
}

/** The card account's roles; undefined without members.view or without an account. */
export async function loadCardRoles(
  panel: PanelState,
  userId: string | null,
): Promise<CardRoles | undefined> {
  if (!userId || !panel.permissions.has("members.view")) return undefined;
  const unit = (table: string) =>
    supabase.from(table).select("id, name").eq("tenant_id", panel.tenantId).order("name");
  const [assigned, tenant, options, orgs, locations, departments, teams] = await Promise.all([
    supabase
      .from("role_assignments")
      .select("role_id, scope_type, scope_id")
      .eq("tenant_id", panel.tenantId)
      .eq("user_id", userId),
    supabase.from("tenants").select("owner_user_id").eq("id", panel.tenantId).single(),
    loadRoles(panel),
    unit("organizations"),
    unit("locations"),
    unit("departments"),
    unit("teams"),
  ]);
  if (assigned.error) throw assigned.error;
  const scopes: Record<string, Scope> = {};
  for (const a of assigned.data ?? [])
    scopes[a.role_id as string] ??= {
      type: a.scope_type as ScopeType,
      id: a.scope_id as string | null,
    };
  return {
    isOwner: tenant.data?.owner_user_id === userId,
    assigned: Object.keys(scopes),
    scopes,
    // A single organization is the tenant itself (doc §4): no point offering it as a scope.
    units: {
      organization: (orgs.data?.length ?? 0) > 1 ? (orgs.data ?? []) : [],
      location: locations.data ?? [],
      department: departments.data ?? [],
      team: teams.data ?? [],
    },
    options,
  };
}

export function RoleChoices({
  roles,
  selected,
  onToggle,
  extra,
}: {
  roles: Role[];
  selected: Set<string>;
  onToggle: (id: string) => void;
  /** Rendered under a selected role, outside its label (e.g. the scope picker). */
  extra?: (role: Role) => React.ReactNode;
}) {
  if (roles.length === 0)
    return <p className="text-sm text-foreground-muted">{t("Atayabileceğiniz bir rol yok.")}</p>;
  return (
    <fieldset className="flex flex-col">
      <legend className="mb-2 text-sm font-medium">{t("Roller")}</legend>
      <div className="flex flex-col overflow-hidden rounded-card border border-border">
        {roles.map((r) => (
          <div key={r.id} className="border-b border-border last:border-0">
            <label
              className={
                "flex cursor-pointer items-start gap-3 px-3.5 py-3 " +
                "transition-colors duration-(--duration-micro) hover:bg-surface " +
                "has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[[data-state=checked]]:bg-accent-soft/50"
              }
            >
              <Checkbox
                className="mt-0.5"
                checked={selected.has(r.id)}
                disabled={!r.grantable}
                onCheckedChange={() => onToggle(r.id)}
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center justify-between gap-3 text-sm font-medium">
                  {r.name}
                  <span className="font-mono text-[0.6875rem] font-normal text-foreground-muted">
                    {t("{count} yetki", { count: r.permissionCount })}
                  </span>
                </span>
                {(r.description || !r.grantable) && (
                  <span className="text-[0.8125rem] text-foreground-muted">
                    {r.grantable
                      ? r.description
                      : t("Bu rol sizin yetkinizden geniş; atayamazsınız.")}
                  </span>
                )}
              </span>
            </label>
            {extra && selected.has(r.id) && extra(r)}
          </div>
        ))}
      </div>
    </fieldset>
  );
}

export function toggle(set: Set<string>, id: string) {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

/** "Rolleri düzenle" on the card: members.edit and the grant rule decide (RLS). */
export function CardRolesDialog({
  open,
  onClose,
  userId: memberId,
  name,
  roles,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  name: string;
  roles: CardRoles;
}) {
  const { tenantId, userId, refresh } = usePanel();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [scopes, setScopes] = useState<Record<string, Scope>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelected(new Set(roles.assigned));
    setScopes(roles.scopes);
    setAlert(null);
  }, [open, roles.assigned, roles.scopes]);

  async function save() {
    const before = new Set(roles.assigned);
    const scopeOf = (id: string) => scopes[id] ?? TENANT;
    // A changed scope is a revoke plus a grant of the same role.
    const rescoped = [...selected].filter(
      (id) => before.has(id) && scopeValue(scopeOf(id)) !== scopeValue(roles.scopes[id] ?? TENANT),
    );
    const added = [...selected].filter((id) => !before.has(id)).concat(rescoped);
    const removed = [...before].filter((id) => !selected.has(id)).concat(rescoped);
    setBusy(true);
    const del = removed.length
      ? await supabase
          .from("role_assignments")
          .delete()
          .eq("tenant_id", tenantId)
          .eq("user_id", memberId)
          .in("role_id", removed)
      : null;
    const ins =
      !del?.error && added.length
        ? await supabase.from("role_assignments").insert(
            added.map((role_id) => ({
              tenant_id: tenantId,
              user_id: memberId,
              role_id,
              scope_type: scopeOf(role_id).type,
              scope_id: scopeOf(role_id).id,
              created_by: userId,
            })),
          )
        : null;
    setBusy(false);
    if (del?.error || ins?.error)
      return setAlert(t("Roller kaydedilemedi. Yetkinizi kontrol edip tekrar deneyin."));
    onClose();
    refresh();
    toast.success(t("Roller güncellendi"), { description: name });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={ShieldCheck}
        title={t("Rolleri düzenle")}
        description={t(
          '{name} · Panele giriş, rollerden birinde "Firma paneline giriş" yetkisi olmasına bağlıdır.',
          {
            name,
          },
        )}
        className="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button disabled={busy} onClick={save}>
              {busy ? t("Kaydediliyor…") : t("Kaydet")}
            </Button>
          </>
        }
      >
        {alert && <Alert>{alert}</Alert>}
        <RoleChoices
          roles={roles.options}
          selected={selected}
          onToggle={(id) => setSelected((s) => toggle(s, id))}
          extra={(r) =>
            r.grantable && (
              <ScopePicker
                units={roles.units}
                value={scopes[r.id] ?? TENANT}
                onChange={(v) => setScopes((s) => ({ ...s, [r.id]: v }))}
                label={t("{name} kapsamı", { name: r.name })}
              />
            )
          }
        />
        <p className="text-[0.8125rem] text-foreground-muted">
          {t(
            'Kapsam yalnızca personel kartı yetkilerini daraltır. Roller, ayarlar, abonelik ve organizasyon yapısı yetkileri yalnızca "Tüm firma" kapsamında geçerlidir.',
          )}
        </p>
      </DialogContent>
    </Dialog>
  );
}

function ScopePicker({
  units,
  value,
  onChange,
  label,
}: {
  units: ScopeUnits;
  value: Scope;
  onChange: (s: Scope) => void;
  label: string;
}) {
  return (
    <div className="flex items-center gap-3 px-3.5 pb-3 pl-10">
      <span className="text-[0.8125rem] text-foreground-muted">{t("Kapsam")}</span>
      <Select value={scopeValue(value)} onValueChange={(v) => onChange(parseScope(v))}>
        <SelectTrigger aria-label={label} className="h-8 max-w-64 text-[0.8125rem]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="tenant">{t("Tüm firma")}</SelectItem>
          <SelectItem value="own_team">{t("Kendi ekibi (bağlı çalışanlar)")}</SelectItem>
          {(Object.keys(UNIT_LABELS) as (keyof typeof UNIT_LABELS)[]).map(
            (k) =>
              units[k].length > 0 && (
                <SelectGroup key={k}>
                  <div className="px-2 pt-2 pb-1 text-[0.6875rem] font-medium tracking-wide text-foreground-muted uppercase">
                    {UNIT_LABELS[k]}
                  </div>
                  {units[k].map((u) => (
                    <SelectItem key={u.id} value={`${k}:${u.id}`}>
                      {u.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ),
          )}
        </SelectContent>
      </Select>
    </div>
  );
}
