import { Alert, Button, Checkbox, Dialog, DialogContent, toast } from "@motivera/ui";
import { useEffect, useState } from "react";
import { type PanelState, usePanel } from "../lib/panel";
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

/** Roles of the card's account in this tenant (members.view). */
export interface CardRoles {
  /** Firma Sahibi: every permission, panel always, no role needed. */
  isOwner: boolean;
  assigned: string[];
  options: Role[];
}

/** Roles visible to the viewer, each marked whether the viewer may grant it. */
export async function loadRoles(
  tenantId: string,
  permissions: ReadonlySet<string>,
): Promise<Role[]> {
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
      grantable: keys.every((k) => permissions.has(k)),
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
  const [assigned, tenant, options] = await Promise.all([
    supabase
      .from("role_assignments")
      .select("role_id")
      .eq("tenant_id", panel.tenantId)
      .eq("user_id", userId),
    supabase.from("tenants").select("owner_user_id").eq("id", panel.tenantId).single(),
    loadRoles(panel.tenantId, panel.permissions),
  ]);
  if (assigned.error) throw assigned.error;
  return {
    isOwner: tenant.data?.owner_user_id === userId,
    assigned: (assigned.data ?? []).map((a) => a.role_id as string),
    options,
  };
}

export function RoleChoices({
  roles,
  selected,
  onToggle,
}: {
  roles: Role[];
  selected: Set<string>;
  onToggle: (id: string) => void;
}) {
  if (roles.length === 0)
    return <p className="text-sm text-foreground-muted">Atayabileceğiniz bir rol yok.</p>;
  return (
    <fieldset className="flex flex-col">
      <legend className="mb-2 text-sm font-medium">Roller</legend>
      <div className="flex flex-col overflow-hidden rounded-card border border-border">
        {roles.map((r) => (
          <label
            key={r.id}
            className={
              "flex cursor-pointer items-start gap-3 border-b border-border px-3.5 py-3 last:border-0 " +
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
                <span className="font-mono text-[11px] font-normal text-foreground-muted">
                  {r.permissionCount} yetki
                </span>
              </span>
              {(r.description || !r.grantable) && (
                <span className="text-[13px] text-foreground-muted">
                  {r.grantable ? r.description : "Bu rol sizin yetkinizden geniş; atayamazsınız."}
                </span>
              )}
            </span>
          </label>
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
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelected(new Set(roles.assigned));
    setAlert(null);
  }, [open, roles.assigned]);

  async function save() {
    const before = new Set(roles.assigned);
    const added = [...selected].filter((id) => !before.has(id));
    const removed = [...before].filter((id) => !selected.has(id));
    setBusy(true);
    const results = await Promise.all([
      added.length
        ? supabase.from("role_assignments").insert(
            added.map((role_id) => ({
              tenant_id: tenantId,
              user_id: memberId,
              role_id,
              created_by: userId,
            })),
          )
        : null,
      removed.length
        ? supabase
            .from("role_assignments")
            .delete()
            .eq("tenant_id", tenantId)
            .eq("user_id", memberId)
            .in("role_id", removed)
        : null,
    ]);
    setBusy(false);
    if (results.some((r) => r?.error))
      return setAlert("Roller kaydedilemedi. Yetkinizi kontrol edip tekrar deneyin.");
    onClose();
    refresh();
    toast.success("Roller güncellendi", { description: name });
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Rolleri düzenle"
        description={`${name} · Panele giriş, rollerden birinde "Firma paneline giriş" yetkisi olmasına bağlıdır.`}
        className="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button disabled={busy} onClick={save}>
              {busy ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          </>
        }
      >
        {alert && <Alert>{alert}</Alert>}
        <RoleChoices
          roles={roles.options}
          selected={selected}
          onToggle={(id) => setSelected((s) => toggle(s, id))}
        />
      </DialogContent>
    </Dialog>
  );
}
