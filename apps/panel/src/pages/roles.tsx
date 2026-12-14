import { MODULE_LABELS, PERMISSIONS, type PermissionKey } from "@motivera/shared";
import { useEffect, useState } from "react";
import { Dialog } from "../lib/dialog";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import {
  Field,
  FormAlert,
  PageHeader,
  compactPrimaryButtonClass,
  dangerButtonClass,
  inputClass,
  secondaryButtonClass,
} from "../lib/ui";

interface Role {
  id: string;
  name: string;
  description: string;
  permissions: Set<PermissionKey>;
  members: number;
}

const MODULES = Object.keys(MODULE_LABELS).map(
  (module) =>
    [
      module,
      (Object.keys(PERMISSIONS) as PermissionKey[]).filter((k) => PERMISSIONS[k].module === module),
    ] as const,
);

const nameSchemaError = (name: string) =>
  name.trim().length === 0
    ? "Rol adını yazın"
    : name.trim().length > 100
      ? "En fazla 100 karakter"
      : null;

/** /:slug/roller — the tenant's own roles and the permissions in each (doc §5). */
export function RolesPage() {
  const panel = usePanel();
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const t = panel.tenantId;
      const [roleRes, grantRes, assignRes] = await Promise.all([
        supabase.from("roles").select("id, name, description").eq("tenant_id", t).order("name"),
        supabase.from("role_permissions").select("role_id, permission_key").eq("tenant_id", t),
        supabase.from("role_assignments").select("role_id").eq("tenant_id", t),
      ]);
      if (cancelled) return;
      if (roleRes.error || grantRes.error) return setFailed(true);
      const list = (roleRes.data ?? []).map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description ?? "",
        permissions: new Set(
          (grantRes.data ?? [])
            .filter((g) => g.role_id === r.id)
            .map((g) => g.permission_key as PermissionKey),
        ),
        members: (assignRes.data ?? []).filter((a) => a.role_id === r.id).length,
      }));
      setRoles(list);
      setFailed(false);
      setSelectedId((id) => (id && list.some((r) => r.id === id) ? id : (list[0]?.id ?? null)));
    })();
    return () => {
      cancelled = true;
    };
  }, [panel.tenantId, panel.revision]);

  const selected = roles?.find((r) => r.id === selectedId) ?? null;

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader
        title="Roller"
        summary="Rol, bir yetki setidir. Kimseye kendi yetkinizden geniş bir rol veremezsiniz."
        action={
          panel.permissions.has("roles.create") && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className={compactPrimaryButtonClass}
            >
              Rol oluştur
            </button>
          )
        }
      />
      {failed && <FormAlert>Roller yüklenemedi. Sayfayı yenileyin.</FormAlert>}

      {roles && roles.length === 0 && (
        <p className="text-base text-foreground-muted">
          Henüz rol yok. Yetkililere görev vermek için ilk rolü oluşturun.
        </p>
      )}

      {roles && roles.length > 0 && (
        <div className="grid gap-6 md:grid-cols-[240px_1fr]">
          <ul aria-label="Roller" className="flex flex-col gap-0.5">
            {roles.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  aria-current={r.id === selectedId}
                  onClick={() => setSelectedId(r.id)}
                  className="flex w-full items-baseline justify-between gap-3 rounded-control px-2.5 py-2 text-left text-sm hover:bg-surface-muted aria-[current=true]:bg-accent-soft aria-[current=true]:text-on-accent-soft"
                >
                  <span className="truncate font-medium">{r.name}</span>
                  {panel.permissions.has("members.view") && (
                    <span className="shrink-0 font-mono text-xs tabular-nums opacity-80">
                      {r.members} kişi
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {selected && <RoleEditor key={selected.id} role={selected} />}
        </div>
      )}

      <CreateRoleDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(id) => {
          setCreating(false);
          setSelectedId(id);
          panel.refresh();
        }}
      />
    </div>
  );
}

function RoleEditor({ role }: { role: Role }) {
  const panel = usePanel();
  const canEdit = panel.permissions.has("roles.edit");
  // Holding a permission the viewer lacks blocks deleting the role and changing that permission.
  const grantable = [...role.permissions].every((k) => panel.permissions.has(k));
  const canDelete = panel.permissions.has("roles.delete") && grantable;
  const [name, setName] = useState(role.name);
  const [description, setDescription] = useState(role.description);
  const [nameError, setNameError] = useState<string | null>(null);
  const [alert, setAlert] = useState<{ tone: "danger" | "success"; text: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const dirty = name.trim() !== role.name || description.trim() !== role.description;

  async function saveDetails(event: React.FormEvent) {
    event.preventDefault();
    const err = nameSchemaError(name);
    setNameError(err);
    if (err) return;
    setBusyKey("details");
    const { error } = await supabase
      .from("roles")
      .update({ name: name.trim(), description: description.trim() || null })
      .eq("id", role.id);
    setBusyKey(null);
    if (error?.code === "23505") return setNameError("Bu adla bir rol zaten var");
    if (!error) panel.refresh();
    setAlert(
      error
        ? { tone: "danger", text: "Rol kaydedilemedi." }
        : { tone: "success", text: "Rol kaydedildi." },
    );
  }

  async function togglePermission(key: PermissionKey, on: boolean) {
    setBusyKey(key);
    const { error } = on
      ? await supabase
          .from("role_permissions")
          .insert({ role_id: role.id, tenant_id: panel.tenantId, permission_key: key })
      : await supabase
          .from("role_permissions")
          .delete()
          .eq("role_id", role.id)
          .eq("permission_key", key);
    setBusyKey(null);
    // Success needs no message: the checkbox follows the reloaded role.
    if (!error) return panel.refresh();
    setAlert({
      tone: "danger",
      text: "Yetki değiştirilemedi. Yetkinizi kontrol edip tekrar deneyin.",
    });
  }

  return (
    <section aria-labelledby="role-editor-title" className="flex min-w-0 flex-col gap-6">
      <form
        noValidate
        onSubmit={saveDetails}
        className="flex flex-col gap-4 rounded-card border border-border p-4 md:p-5"
      >
        <h2 id="role-editor-title" className="sr-only">
          {role.name}
        </h2>
        {alert && <FormAlert tone={alert.tone}>{alert.text}</FormAlert>}
        <Field label="Rol adı" error={nameError ?? undefined}>
          {(p) => (
            <input
              {...p}
              value={name}
              disabled={!canEdit}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          )}
        </Field>
        <Field label="Açıklama">
          {(p) => (
            <textarea
              {...p}
              rows={2}
              maxLength={500}
              value={description}
              disabled={!canEdit}
              onChange={(e) => setDescription(e.target.value)}
              className={`${inputClass} h-auto py-2`}
            />
          )}
        </Field>
        {(canEdit || canDelete) && (
          <div className="flex flex-wrap justify-between gap-2">
            {canDelete ? (
              <button
                type="button"
                onClick={() => setDeleting(true)}
                className={secondaryButtonClass}
              >
                Rolü sil
              </button>
            ) : (
              <span />
            )}
            {canEdit && (
              <button
                type="submit"
                disabled={!dirty || busyKey === "details"}
                className={compactPrimaryButtonClass}
              >
                {busyKey === "details" ? "Kaydediliyor…" : "Kaydet"}
              </button>
            )}
          </div>
        )}
      </form>

      <div className="flex flex-col gap-5">
        <h3 className="text-sm font-semibold">Yetkiler</h3>
        {MODULES.map(([module, keys]) => (
          <fieldset key={module} className="flex flex-col gap-1 border-t border-border pt-3">
            <legend className="float-left mb-1 w-full text-xs font-medium text-foreground-muted">
              {MODULE_LABELS[module] ?? module}
            </legend>
            {keys.map((key) => {
              const held = panel.permissions.has(key);
              return (
                <label
                  key={key}
                  className={`flex min-h-9 items-center gap-2.5 text-sm ${held ? "" : "text-foreground-muted"}`}
                >
                  <input
                    type="checkbox"
                    checked={role.permissions.has(key)}
                    disabled={!canEdit || !held || busyKey === key}
                    onChange={(e) => togglePermission(key, e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  {PERMISSIONS[key].label}
                  {canEdit && !held && <span className="text-xs">(sizde yok)</span>}
                </label>
              );
            })}
          </fieldset>
        ))}
      </div>

      <DeleteRoleDialog role={deleting ? role : null} onClose={() => setDeleting(false)} />
    </section>
  );
}

function CreateRoleDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { tenantId } = usePanel();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setDescription("");
    setError(null);
  }, [open]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const err = nameSchemaError(name);
    if (err) return setError(err);
    setBusy(true);
    const { data, error: dbError } = await supabase
      .from("roles")
      .insert({ tenant_id: tenantId, name: name.trim(), description: description.trim() || null })
      .select("id")
      .single();
    setBusy(false);
    if (dbError)
      return setError(
        dbError.code === "23505" ? "Bu adla bir rol zaten var" : "Rol oluşturulamadı",
      );
    onCreated(data.id);
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Rol oluştur"
      description="Rol yetkisiz oluşur; yetkileri sonra seçersiniz."
    >
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <Field label="Rol adı" error={error ?? undefined}>
          {(p) => (
            <input
              {...p}
              placeholder="Örn. Bölge Müdürü"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
            />
          )}
        </Field>
        <Field label="Açıklama (isteğe bağlı)">
          {(p) => (
            <textarea
              {...p}
              rows={2}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={`${inputClass} h-auto py-2`}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Vazgeç
          </button>
          <button type="submit" disabled={busy} className={compactPrimaryButtonClass}>
            {busy ? "Oluşturuluyor…" : "Oluştur"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function DeleteRoleDialog({ role, onClose }: { role: Role | null; onClose: () => void }) {
  const { refresh } = usePanel();
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setAlert(null), [role]);

  async function remove() {
    if (!role) return;
    setBusy(true);
    const { data, error } = await supabase.from("roles").delete().eq("id", role.id).select("id");
    setBusy(false);
    if (error || !data?.length)
      return setAlert("Rol silinemedi. Yetkinizi kontrol edip tekrar deneyin.");
    onClose();
    refresh();
  }

  return (
    <Dialog
      open={role !== null}
      onClose={onClose}
      title="Rolü sil"
      description={
        role &&
        (role.members > 0
          ? `“${role.name}” rolü ${role.members} kişiden kaldırılacak. Bu işlem geri alınamaz.`
          : `“${role.name}” rolü silinecek. Bu işlem geri alınamaz.`)
      }
    >
      {alert && <FormAlert>{alert}</FormAlert>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={secondaryButtonClass}>
          Vazgeç
        </button>
        <button type="button" disabled={busy} onClick={remove} className={dangerButtonClass}>
          {busy ? "Siliniyor…" : "Rolü sil"}
        </button>
      </div>
    </Dialog>
  );
}
