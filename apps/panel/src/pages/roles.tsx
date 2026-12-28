import { t } from "@motivera/ui/i18n";
import { type PermissionKey, fold } from "@motivera/shared";
import {
  Alert,
  AvatarStack,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Page,
  SearchSelect,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import {
  ChartColumn,
  Copy,
  LayoutDashboard,
  PencilLine,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
} from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { type PanelState, mayGrant, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import {
  Compare,
  type Editor,
  Holders,
  MenuPreview,
  Permissions,
  type RoleHolder,
  type RoleRow,
} from "./roles-detail";
import { ALL_KEYS } from "./roles-areas";
import { type ScopeType, type ScopeUnits, scopeLabel } from "./card-roles";

export type { RoleHolder, RoleRow };

const nameError = (name: string) =>
  name.trim().length === 0
    ? t("Rol adını yazın")
    : name.trim().length > 100
      ? t("En fazla 100 karakter")
      : null;

const UNITS = {
  organization: "organizations",
  location: "locations",
  department: "departments",
  team: "teams",
} as const;

/** Every row: the API stops at 1000, which a few dozen roles already pass. */
async function every<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
) {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) return rows;
  }
}

async function loadRoles(panel: PanelState) {
  const tenant = panel.tenantId;
  const showMembers = panel.permissions.has("members.view");
  const units = {} as ScopeUnits;
  const [roleRows, grants, assigned, employees] = await Promise.all([
    every<{ id: string; name: string; description: string | null }>((from, to) =>
      supabase
        .from("roles")
        .select("id, name, description")
        .eq("tenant_id", tenant)
        .order("name")
        .range(from, to),
    ),
    every<{ role_id: string; permission_key: string }>((from, to) =>
      supabase
        .from("role_permissions")
        .select("role_id, permission_key")
        .eq("tenant_id", tenant)
        .order("role_id")
        .order("permission_key")
        .range(from, to),
    ),
    !showMembers
      ? []
      : every<{ role_id: string; user_id: string; scope_type: ScopeType; scope_id: string | null }>(
          (from, to) =>
            supabase
              .from("role_assignments")
              .select("role_id, user_id, scope_type, scope_id")
              .eq("tenant_id", tenant)
              .order("id")
              .range(from, to),
        ),
    // RLS keeps cards the viewer may not see; those holders stay nameless.
    !showMembers
      ? []
      : every<{
          id: string;
          user_id: string;
          first_name: string;
          last_name: string;
          title: string | null;
        }>((from, to) =>
          supabase
            .from("employees")
            .select("id, user_id, first_name, last_name, title")
            .eq("tenant_id", tenant)
            .not("user_id", "is", null)
            .order("id")
            .range(from, to),
        ),
    ...Object.entries(UNITS).map(async ([type, table]) => {
      const { data } = await supabase.from(table).select("id, name").eq("tenant_id", tenant);
      units[type as keyof ScopeUnits] = data ?? [];
      return [];
    }),
  ]);
  const cards = new Map(employees.map((e) => [e.user_id, e]));
  const holders = new Map<string, RoleHolder>();
  for (const a of assigned) {
    const card = cards.get(a.user_id);
    const key = `${a.role_id} ${a.user_id}`;
    // One row per person and role; further scopes of the same role are joined.
    const scope = scopeLabel({ type: a.scope_type, id: a.scope_id }, units);
    const known = holders.get(key);
    if (known) known.scope = `${known.scope}, ${scope}`;
    else
      holders.set(key, {
        roleId: a.role_id,
        userId: a.user_id,
        employeeId: card?.id,
        name: card ? `${card.first_name} ${card.last_name}` : t("Personel kartı görünmüyor"),
        title: card?.title ?? "",
        scope,
      });
  }
  const people = [...holders.values()];
  const roles: RoleRow[] = roleRows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description ?? "",
    permissions: new Set(
      grants.filter((g) => g.role_id === r.id).map((g) => g.permission_key as PermissionKey),
    ),
    members: people.filter((p) => p.roleId === r.id).length,
  }));
  return { roles, people };
}

/** /:slug/roller — the tenant's own roles and the permissions in each (doc §5). */
export function RolesPage() {
  const panel = usePanel();
  const [data, setData] = useState<{ roles: RoleRow[]; people: RoleHolder[] }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadRoles(panel).then(
      (next) => {
        if (cancelled) return;
        setData(next);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows on every access change in the tenant
  }, [panel.tenantId, panel.revision]);

  return <RolesView panel={panel} roles={data?.roles} people={data?.people} failed={failed} />;
}

type Form = { mode: "create" | "edit"; role?: RoleRow; copy?: RoleRow } | null;

/** The screen itself; the dev preview page renders it with sample data. */
export function RolesView({
  panel,
  roles,
  people = [],
  failed,
}: {
  panel: PanelState;
  roles: RoleRow[] | undefined;
  people?: RoleHolder[];
  failed?: boolean;
}) {
  const [openId, setOpenId] = useState<string>();
  // A role just saved: shown once the reload brings it, the current one stays until then.
  const [savedId, setSavedId] = useState<string>();
  const [find, setFind] = useState("");
  const [form, setForm] = useState<Form>(null);
  const [deleting, setDeleting] = useState<RoleRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  const can = (k: PermissionKey) => panel.permissions.has(k);
  const role =
    roles?.find((r) => r.id === savedId) ?? roles?.find((r) => r.id === openId) ?? roles?.[0];
  const pick = (id: string) => {
    setOpenId(id);
    setSavedId(undefined);
  };
  const holdersOf = (r: RoleRow) => people.filter((p) => p.roleId === r.id);
  // Holding a permission the viewer lacks blocks deleting the role.
  const canDelete =
    !!role && can("roles.delete") && [...role.permissions].every((k) => mayGrant(panel, k));

  async function write(r: RoleRow, keys: PermissionKey[], on: boolean) {
    const { error } = on
      ? await supabase
          .from("role_permissions")
          .insert(
            keys.map((k) => ({ role_id: r.id, tenant_id: panel.tenantId, permission_key: k })),
          )
      : await supabase
          .from("role_permissions")
          .delete()
          .eq("role_id", r.id)
          .in("permission_key", keys);
    if (error) setAlert(t("Yetki değiştirilemedi. Yetkinizi kontrol edip tekrar deneyin."));
    else {
      setAlert(null);
      panel.refresh();
    }
    return !error;
  }

  const editor: Editor = {
    canEdit: can("roles.edit"),
    may: can,
    busy,
    change: async (r, keys, on, label) => {
      if (!keys.length) return;
      setBusy(true);
      const ok = await write(r, keys, on);
      setBusy(false);
      if (ok)
        toast.success(on ? t("Yetki açıldı") : t("Yetki kapatıldı"), {
          description: `${r.name}: ${label}`,
          action: { label: t("Geri al"), onClick: () => void write(r, keys, !on) },
        });
    },
  };

  const createButton = can("roles.create") && (
    <Button onClick={() => setForm({ mode: "create" })}>
      <Plus />
      {t("Rol oluştur")}
    </Button>
  );
  const shown = (roles ?? []).filter((r) => fold(r.name).includes(fold(find)));

  return (
    <Page
      title={t("Roller ve yetkiler")}
      description={t(
        "Rol, bir yetki setidir. Kimseye kendi yetkinizden geniş bir rol veremezsiniz.",
      )}
      actions={createButton}
    >
      {failed && (
        <Alert title={t("Roller yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      )}
      {!roles && !failed && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
      {roles && !role && (
        <EmptyState
          illustration="roles"
          title={t("Henüz rol yok")}
          description={t(
            "Yetkililere görev vermek için ilk rolü oluşturun; yetkilerini sonra seçersiniz.",
          )}
          action={createButton}
        />
      )}
      {roles && role && (
        <div className="grid gap-8 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-0">
          <div className="lg:hidden">
            <SearchSelect
              aria-label={t("Rol")}
              label={t("Rol ara")}
              value={role.id}
              onChange={pick}
              options={roles.map((r) => ({ value: r.id, label: r.name }))}
            />
          </div>
          <nav
            aria-label={t("Roller")}
            className="hidden self-start border-r border-border pr-5 lg:sticky lg:top-4 lg:flex lg:max-h-[calc(100dvh-6rem)] lg:flex-col lg:gap-3"
          >
            <Input
              type="search"
              aria-label={t("Rol ara")}
              placeholder={t("{count} rol içinde ara", { count: roles.length })}
              value={find}
              onChange={(e) => setFind(e.target.value)}
            />
            <ul className="flex min-h-0 flex-col gap-0.5 overflow-y-auto">
              {shown.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-current={r.id === role.id}
                    onClick={() => pick(r.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-control px-3 py-2 text-left transition-colors",
                      "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      r.id === role.id ? "bg-accent-soft" : "hover:bg-surface-muted",
                    )}
                  >
                    <span className="flex min-w-0 flex-col">
                      <span
                        className={cn(
                          "truncate text-sm font-medium",
                          r.id === role.id && "text-primary",
                        )}
                      >
                        {r.name}
                      </span>
                      <span className="text-xs text-foreground-muted tabular-nums">
                        {t("{count} yetki", { count: r.permissions.size })}
                      </span>
                    </span>
                    <AvatarStack
                      people={holdersOf(r).map((p) => ({
                        id: p.employeeId ?? p.userId,
                        name: p.name,
                      }))}
                      max={2}
                      size={22}
                    />
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <section aria-label={role.name} className="min-w-0 lg:pl-8">
            <header className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="font-heading text-2xl font-semibold">{role.name}</h2>
                <p className="mt-1 text-sm text-foreground-muted">
                  {role.description || t("Açıklama yok")}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {can("roles.edit") && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setForm({ mode: "edit", role })}
                  >
                    <PencilLine />
                    {t("Düzenle")}
                  </Button>
                )}
                {can("roles.create") && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setForm({ mode: "create", copy: role })}
                  >
                    <Copy />
                    {t("Kopyala")}
                  </Button>
                )}
                {canDelete && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-danger hover:bg-danger/[0.07] hover:text-danger"
                    onClick={() => setDeleting(role)}
                  >
                    <Trash2 />
                    {t("Rolü sil")}
                  </Button>
                )}
              </div>
            </header>

            {alert && <Alert className="mt-4">{alert}</Alert>}

            <Tabs defaultValue="perms" className="mt-6">
              <TabsList className="max-w-full overflow-x-auto">
                <TabsTrigger value="perms" icon={<ShieldCheck />}>
                  {t("Yetkiler")}
                </TabsTrigger>
                {can("members.view") && (
                  <TabsTrigger value="people" icon={<Users />}>
                    {t("Kişiler")} ({role.members})
                  </TabsTrigger>
                )}
                <TabsTrigger value="compare" icon={<ChartColumn />}>
                  {t("Karşılaştır")}
                </TabsTrigger>
                <TabsTrigger value="menu" icon={<LayoutDashboard />}>
                  {t("Menü önizlemesi")}
                </TabsTrigger>
              </TabsList>
              <TabsContent value="perms">
                <Permissions panel={panel} role={role} editor={editor} />
              </TabsContent>
              {can("members.view") && (
                <TabsContent value="people">
                  <Holders panel={panel} holders={holdersOf(role)} />
                </TabsContent>
              )}
              <TabsContent value="compare">
                <Compare key={role.id} roles={roles} current={role} editor={editor} />
              </TabsContent>
              <TabsContent value="menu">
                <MenuPreview panel={panel} role={role} />
              </TabsContent>
            </Tabs>
          </section>
        </div>
      )}

      <RoleDialog
        form={form}
        onClose={() => setForm(null)}
        onSaved={(id) => {
          setForm(null);
          setOpenId(role?.id);
          setSavedId(id);
          panel.refresh();
        }}
      />
      <DeleteRoleDialog role={deleting} onClose={() => setDeleting(null)} />
    </Page>
  );
}

function RoleDialog({
  form,
  onClose,
  onSaved,
}: {
  form: Form;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const { tenantId, permissions } = usePanel();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const edit = form?.mode === "edit";
  const copy = form?.copy;

  useEffect(() => {
    if (!form) return;
    setName(form.role?.name ?? (form.copy ? t("{name} (kopya)", { name: form.copy.name }) : ""));
    setDescription(form.role?.description ?? form.copy?.description ?? "");
    setError(null);
  }, [form]);

  async function submit() {
    const err = nameError(name);
    if (err) return setError(err);
    setBusy(true);
    const fields = { name: name.trim(), description: description.trim() || null };
    const query = edit
      ? supabase.from("roles").update(fields).eq("id", form!.role!.id)
      : supabase.from("roles").insert({ tenant_id: tenantId, ...fields });
    const { data, error: dbError } = await query.select("id").maybeSingle();
    if (dbError || !data) {
      setBusy(false);
      return setError(
        dbError?.code === "23505" ? t("Bu adla bir rol zaten var") : t("Rol kaydedilemedi."),
      );
    }
    // A copy carries only what the person creating it holds.
    const keys = ALL_KEYS.filter((k) => copy?.permissions.has(k) && permissions.has(k));
    const skipped = (copy?.permissions.size ?? 0) - keys.length;
    const { error: grantError } = keys.length
      ? await supabase
          .from("role_permissions")
          .insert(keys.map((k) => ({ role_id: data.id, tenant_id: tenantId, permission_key: k })))
      : { error: null };
    setBusy(false);
    toast.success(edit ? t("Rol kaydedildi") : t("Rol oluşturuldu"), {
      description: grantError
        ? t("Yetkiler kopyalanamadı; rol boş oluşturuldu.")
        : skipped
          ? t("Sizde olmayan {count} yetki kopyalanmadı.", { count: skipped })
          : name.trim(),
    });
    onSaved(data.id);
  }

  return (
    <Dialog open={form !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={ShieldCheck}
        title={edit ? t("Rolü düzenle") : t("Rol oluştur")}
        description={
          copy
            ? t("“{name}” rolünün yetkileriyle başlar.", { name: copy.name })
            : edit
              ? t("Rolün adını ve ne için olduğunu yazın.")
              : t("Rol yetkisiz oluşur; yetkileri bir sonraki adımda seçersiniz.")
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button form="role-form" type="submit" disabled={busy}>
              {busy ? t("Kaydediliyor…") : edit ? t("Kaydet") : t("Oluştur")}
            </Button>
          </>
        }
      >
        <form
          id="role-form"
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

function DeleteRoleDialog({ role, onClose }: { role: RoleRow | null; onClose: () => void }) {
  const { refresh, permissions } = usePanel();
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
              !permissions.has("members.view")
                ? t("Bu rolü taşıyan herkes, rolün verdiği yetkileri kaybeder.")
                : role.members > 0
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
