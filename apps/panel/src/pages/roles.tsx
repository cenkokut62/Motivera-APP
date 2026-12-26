import { t } from "@motivera/ui/i18n";
import { MODULE_LABELS, PERMISSIONS, type PermissionKey } from "@motivera/shared";
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  Dialog,
  DialogContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  Input,
  Page,
  Sheet,
  Switch,
  Textarea,
  columnHelper,
  facetFilter,
  toast,
} from "@motivera/ui";
import { Ellipsis, PencilLine, Plus, ShieldCheck, Trash2 } from "@motivera/ui/icons";
import { useEffect, useMemo, useState } from "react";
import { type PanelState, closedByPackage, mayGrant, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

export interface RoleRow {
  id: string;
  name: string;
  description: string;
  permissions: Set<PermissionKey>;
  members: number;
}

const ALL_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];
const MODULES = Object.keys(MODULE_LABELS).map(
  (module) => [module, ALL_KEYS.filter((k) => PERMISSIONS[k].module === module)] as const,
);
const MODULE_OPTIONS = MODULES.map(([m]) => ({ value: m, label: t(MODULE_LABELS[m] ?? m) }));

const nameError = (name: string) =>
  name.trim().length === 0
    ? t("Rol adını yazın")
    : name.trim().length > 100
      ? t("En fazla 100 karakter")
      : null;

async function loadRoles(tenantId: string): Promise<RoleRow[]> {
  const [roleRes, grantRes, assignRes] = await Promise.all([
    supabase.from("roles").select("id, name, description").eq("tenant_id", tenantId).order("name"),
    supabase.from("role_permissions").select("role_id, permission_key").eq("tenant_id", tenantId),
    supabase.from("role_assignments").select("role_id").eq("tenant_id", tenantId),
  ]);
  if (roleRes.error || grantRes.error) throw roleRes.error ?? grantRes.error;
  return (roleRes.data ?? []).map((r) => ({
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
}

/** /:slug/roller — the tenant's own roles and the permissions in each (doc §5). */
export function RolesPage() {
  const panel = usePanel();
  const [roles, setRoles] = useState<RoleRow[] | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadRoles(panel.tenantId).then(
      (list) => {
        if (cancelled) return;
        setRoles(list);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows on every access change in the tenant
  }, [panel.tenantId, panel.revision]);

  return <RolesView panel={panel} roles={roles} failed={failed} />;
}

/** The roles list itself; the dev preview page renders it with sample data. */
export function RolesView({
  panel,
  roles,
  failed,
}: {
  panel: PanelState;
  roles: RoleRow[] | undefined;
  failed?: boolean;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<RoleRow | null>(null);
  const showMembers = panel.permissions.has("members.view");
  const canCreate = panel.permissions.has("roles.create");
  // Holding a permission the viewer lacks blocks deleting the role and changing that permission.
  const grantable = (r: RoleRow) => [...r.permissions].every((k) => mayGrant(panel, k));
  const canDelete = (r: RoleRow) => panel.permissions.has("roles.delete") && grantable(r);

  const columns = useMemo(() => {
    const h = columnHelper<RoleRow>();
    return [
      h.accessor("name", {
        header: t("Rol"),
        enableHiding: false,
        sortFn: "text",
        cell: ({ row }) => {
          const r = row.original;
          return (
            <button
              type="button"
              onClick={() => setOpenId(r.id)}
              className="group flex min-w-64 items-center gap-3 rounded-[10px] text-left"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-primary">
                <ShieldCheck className="size-[1.125rem]" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-foreground group-hover:text-primary">
                  {r.name}
                </span>
                <span className="line-clamp-1 max-w-md text-[0.8125rem] text-foreground-muted">
                  {r.description || t("Açıklama yok")}
                </span>
              </span>
            </button>
          );
        },
      }),
      h.accessor(
        (r) => MODULES.filter(([, keys]) => keys.some((k) => r.permissions.has(k))).map(([m]) => m),
        {
          id: "modules",
          header: t("Kapsam"),
          enableSorting: false,
          filterFn: facetFilter,
          cell: ({ getValue }) => {
            const mods = getValue();
            if (mods.length === 0)
              return (
                <span className="text-[0.8125rem] text-foreground-muted">{t("Yetki yok")}</span>
              );
            return (
              <div className="flex max-w-72 flex-wrap gap-1.5">
                {mods.slice(0, 3).map((m) => (
                  <Badge key={m}>{t(MODULE_LABELS[m] ?? m)}</Badge>
                ))}
                {mods.length > 3 && <Badge>+{mods.length - 3}</Badge>}
              </div>
            );
          },
        },
      ),
      h.accessor((r) => r.permissions.size, {
        id: "permissions",
        header: t("Yetki"),
        sortFn: "alphanumeric",
        sortDescFirst: true,
        cell: ({ getValue }) => {
          const n = getValue();
          return (
            <div className="flex min-w-28 items-center gap-2.5">
              <span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-muted">
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{ width: `${(n / ALL_KEYS.length) * 100}%` }}
                />
              </span>
              <span className="text-[0.8125rem] text-foreground-muted tabular-nums">
                {n}/{ALL_KEYS.length}
              </span>
            </div>
          );
        },
      }),
      ...(showMembers
        ? [
            h.accessor("members", {
              header: t("Kişi"),
              sortFn: "alphanumeric",
              sortDescFirst: true,
              cell: ({ getValue }) => (
                <span className="text-[0.8125rem] text-foreground-muted tabular-nums">
                  {t("{count} kişi", { count: getValue<number>() })}
                </span>
              ),
            }),
          ]
        : []),
      h.display({
        id: "actions",
        header: () => <span className="sr-only">{t("İşlemler")}</span>,
        enableHiding: false,
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="flex justify-end">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("{name} için işlemler", { name: r.name })}
                  >
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => setOpenId(r.id)}>
                    <PencilLine />
                    {panel.permissions.has("roles.edit") ? t("Düzenle") : t("Görüntüle")}
                  </DropdownMenuItem>
                  {canDelete(r) && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem tone="danger" onSelect={() => setDeleting(r)}>
                        <Trash2 />
                        {t("Rolü sil")}
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      }),
    ];
    // canDelete reads panel only
  }, [panel, showMembers]);

  const open = roles?.find((r) => r.id === openId) ?? null;

  return (
    <Page
      title={t("Roller ve yetkiler")}
      description={t(
        "Rol, bir yetki setidir. Kimseye kendi yetkinizden geniş bir rol veremezsiniz.",
      )}
      actions={
        canCreate && (
          <Button onClick={() => setCreating(true)}>
            <Plus />
            {t("Rol oluştur")}
          </Button>
        )
      }
    >
      {failed && (
        <Alert title={t("Roller yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      )}
      <DataTable
        caption={t("Roller")}
        data={roles ?? NO_ROLES}
        loading={!roles && !failed}
        columns={columns}
        getRowId={(r) => r.id}
        initialSort={{ id: "name" }}
        search={SEARCH}
        filters={[{ column: "modules", title: t("Kapsam"), options: MODULE_OPTIONS }]}
        empty={{
          illustration: "roles",
          title: t("Henüz rol yok"),
          description: t(
            "Yetkililere görev vermek için ilk rolü oluşturun; yetkilerini sonra seçersiniz.",
          ),
          action: canCreate && (
            <Button variant="secondary" onClick={() => setCreating(true)}>
              <Plus />
              {t("İlk rolü oluştur")}
            </Button>
          ),
        }}
      />

      <RoleSheet
        role={open}
        canDelete={open ? canDelete(open) : false}
        onClose={() => setOpenId(null)}
        onDelete={(r) => setDeleting(r)}
      />
      <CreateRoleDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => {
          setCreating(false);
          setOpenId(id);
          panel.refresh();
        }}
      />
      <DeleteRoleDialog
        role={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => setOpenId(null)}
      />
    </Page>
  );
}

const NO_ROLES: RoleRow[] = [];
const SEARCH = { placeholder: t("Rol ara"), text: (r: RoleRow) => `${r.name} ${r.description}` };

function RoleSheet({
  role,
  canDelete,
  onClose,
  onDelete,
}: {
  role: RoleRow | null;
  canDelete: boolean;
  onClose: () => void;
  onDelete: (r: RoleRow) => void;
}) {
  const panel = usePanel();
  const canEdit = panel.permissions.has("roles.edit");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Reset the form when another role opens; permission changes on the same role keep typed text.
  const roleId = role?.id;
  useEffect(() => {
    if (!role) return;
    setName(role.name);
    setDescription(role.description);
    setError(null);
    setAlert(null);
  }, [roleId]);

  if (!role) return null;
  const dirty = name.trim() !== role.name || description.trim() !== role.description;

  async function save() {
    if (!role) return;
    const err = nameError(name);
    setError(err);
    if (err) return;
    setBusyKey("details");
    const { error: dbError } = await supabase
      .from("roles")
      .update({ name: name.trim(), description: description.trim() || null })
      .eq("id", role.id);
    setBusyKey(null);
    if (dbError?.code === "23505") return setError(t("Bu adla bir rol zaten var"));
    if (dbError) return setAlert(t("Rol kaydedilemedi. Yetkinizi kontrol edip tekrar deneyin."));
    panel.refresh();
    toast.success(t("Rol kaydedildi"), { description: name.trim() });
  }

  async function toggle(key: PermissionKey, on: boolean) {
    if (!role) return;
    setBusyKey(key);
    const { error: dbError } = on
      ? await supabase
          .from("role_permissions")
          .insert({ role_id: role.id, tenant_id: panel.tenantId, permission_key: key })
      : await supabase
          .from("role_permissions")
          .delete()
          .eq("role_id", role.id)
          .eq("permission_key", key);
    setBusyKey(null);
    // Success needs no message: the switch follows the reloaded role.
    if (!dbError) return panel.refresh();
    setAlert(t("Yetki değiştirilemedi. Yetkinizi kontrol edip tekrar deneyin."));
  }

  return (
    <Sheet
      icon={ShieldCheck}
      open
      onOpenChange={(o) => !o && onClose()}
      title={role.name}
      description={`${t("{count} yetki", { count: role.permissions.size })}${panel.permissions.has("members.view") ? t(" · {count} kişide", { count: role.members }) : ""}`}
      footer={
        (canEdit || canDelete) && (
          <>
            {canDelete ? (
              <Button
                variant="ghost"
                className="text-danger hover:bg-danger/[0.07] hover:text-danger"
                onClick={() => onDelete(role)}
              >
                <Trash2 />
                {t("Rolü sil")}
              </Button>
            ) : (
              <span />
            )}
            {canEdit && (
              <Button disabled={!dirty || busyKey === "details"} onClick={save}>
                {busyKey === "details" ? t("Kaydediliyor…") : t("Değişiklikleri kaydet")}
              </Button>
            )}
          </>
        )
      }
    >
      {alert && <Alert>{alert}</Alert>}
      <div className="flex flex-col gap-4">
        <Field label={t("Rol adı")} error={error ?? undefined}>
          {(p) => (
            <Input
              {...p}
              value={name}
              disabled={!canEdit}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        <Field
          label={t("Açıklama", undefined, "description")}
          hint={t("Rolün ne için olduğunu bir cümleyle yazın.")}
        >
          {(p) => (
            <Textarea
              {...p}
              rows={2}
              maxLength={500}
              value={description}
              disabled={!canEdit}
              onChange={(e) => setDescription(e.target.value)}
            />
          )}
        </Field>
      </div>

      <div className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h3 className="font-heading text-base font-semibold">{t("Yetkiler")}</h3>
          <p className="text-xs text-foreground-muted">{t("Değişiklik anında kaydedilir.")}</p>
        </div>
        {MODULES.map(([module, keys]) => {
          const on = keys.filter((k) => role.permissions.has(k)).length;
          return (
            <fieldset key={module} className="overflow-hidden rounded-card ring-1 ring-border/80">
              <legend className="sr-only">{t(MODULE_LABELS[module] ?? module)}</legend>
              <div aria-hidden className="flex items-center justify-between bg-surface px-4 py-2.5">
                <span className="text-sm font-semibold">{t(MODULE_LABELS[module] ?? module)}</span>
                <span className="text-xs text-foreground-muted tabular-nums">
                  {on}/{keys.length}
                </span>
              </div>
              {keys.map((key) => {
                const held = panel.permissions.has(key);
                return (
                  <label
                    key={key}
                    className="flex min-h-12 cursor-pointer items-center justify-between gap-4 border-t border-border/70 px-4 py-2 text-sm has-[:disabled]:cursor-not-allowed"
                  >
                    <span className={held ? "" : "text-foreground-muted"}>
                      {t(PERMISSIONS[key].label)}
                      {closedByPackage(panel, key) ? (
                        <span className="ml-1.5 text-xs">{t("(paketinizde yok)")}</span>
                      ) : (
                        canEdit &&
                        !held && <span className="ml-1.5 text-xs">{t("(sizde yok)")}</span>
                      )}
                    </span>
                    <Switch
                      checked={role.permissions.has(key)}
                      disabled={!canEdit || !held || busyKey === key}
                      onCheckedChange={(v) => toggle(key, v)}
                    />
                  </label>
                );
              })}
            </fieldset>
          );
        })}
      </div>
    </Sheet>
  );
}

function CreateRoleDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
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

  async function submit() {
    const err = nameError(name);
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
        dbError.code === "23505" ? t("Bu adla bir rol zaten var") : t("Rol oluşturulamadı"),
      );
    toast.success(t("Rol oluşturuldu"), { description: t("Şimdi yetkilerini seçin.") });
    onCreated(data.id);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        icon={ShieldCheck}
        title={t("Rol oluştur")}
        description={t("Rol yetkisiz oluşur; yetkileri bir sonraki adımda seçersiniz.")}
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              {t("Vazgeç")}
            </Button>
            <Button form="create-role" type="submit" disabled={busy}>
              {busy ? t("Oluşturuluyor…") : t("Oluştur")}
            </Button>
          </>
        }
      >
        <form
          id="create-role"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="flex flex-col gap-4"
        >
          <Field label={t("Rol adı")} error={error ?? undefined}>
            {(p) => (
              <Input
                {...p}
                placeholder={t("Örn. Bölge müdürü")}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("Açıklama (isteğe bağlı)", undefined, "task")}>
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                maxLength={500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteRoleDialog({
  role,
  onClose,
  onDeleted,
}: {
  role: RoleRow | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const { refresh } = usePanel();
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setAlert(null), [role]);

  async function remove() {
    if (!role) return;
    setBusy(true);
    const { data, error } = await supabase.from("roles").delete().eq("id", role.id).select("id");
    setBusy(false);
    // RLS hides rows the viewer may not delete, so zero rows means "not allowed".
    if (error || !data?.length)
      return setAlert(t("Rol silinemedi. Yetkinizi kontrol edip tekrar deneyin."));
    onClose();
    onDeleted();
    refresh();
    toast.success(t("“{name}” rolü silindi", { name: role.name }));
  }

  return (
    <ConfirmDialog
      icon={<Trash2 />}
      open={role !== null}
      onOpenChange={(o) => !o && onClose()}
      title={role ? t("“{name}” rolü silinsin mi?", { name: role.name }) : ""}
      points={
        role
          ? [
              role.members > 0
                ? t(
                    "Rol {count} kişiden kaldırılır; bu kişiler rolün verdiği yetkileri kaybeder.",
                    { count: role.members },
                  )
                : t("Rol henüz kimseye verilmemiş."),
              t("Bu işlem geri alınamaz."),
            ]
          : undefined
      }
      confirmLabel={t("Rolü sil")}
      busy={busy}
      onConfirm={remove}
    >
      {alert && <Alert className="mt-2">{alert}</Alert>}
    </ConfirmDialog>
  );
}
