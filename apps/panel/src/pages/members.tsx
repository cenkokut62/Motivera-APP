import {
  Alert,
  Avatar,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  Dialog,
  DialogContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Page,
  columnHelper,
  facetFilter,
  toast,
} from "@motivera/ui";
import { IdCard, MoreHorizontal, ShieldCheck, UserMinus, UserPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { type PanelState, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

export interface Role {
  id: string;
  name: string;
  description: string;
  permissionCount: number;
  /** False when the role holds a permission the viewer lacks: they cannot grant or revoke it (doc §5). */
  grantable: boolean;
  /** Holds panel.access: an invite needs at least one such role. */
  panelAccess: boolean;
}

export interface Member {
  userId: string;
  name: string;
  email: string;
  activated: boolean;
  isOwner: boolean;
  roleIds: string[];
  since: string;
  /** Personnel card, when the viewer may see cards. */
  cardId?: string;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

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

async function loadMembers(panel: PanelState) {
  const t = panel.tenantId;
  const [memberRes, assignRes, tenantRes, roles] = await Promise.all([
    supabase.from("tenant_members").select("user_id, created_at").eq("tenant_id", t),
    supabase.from("role_assignments").select("user_id, role_id").eq("tenant_id", t),
    supabase.from("tenants").select("owner_user_id").eq("id", t).single(),
    loadRoles(t, panel.permissions),
  ]);
  if (memberRes.error) throw memberRes.error;
  const ids = (memberRes.data ?? []).map((m) => m.user_id);
  const [{ data: profiles, error }, { data: cards }] = await Promise.all([
    supabase
      .from("user_profiles")
      .select("user_id, email, full_name, activated")
      .in("user_id", ids),
    supabase.from("employees").select("id, user_id").eq("tenant_id", t).in("user_id", ids),
  ]);
  if (error) throw error;
  const byId = new Map((profiles ?? []).map((p) => [p.user_id, p]));
  const owner = tenantRes.data?.owner_user_id;
  const members: Member[] = (memberRes.data ?? []).map((m) => {
    const p = byId.get(m.user_id);
    return {
      userId: m.user_id,
      name: p?.full_name ?? p?.email ?? "Adsız kullanıcı",
      email: p?.email ?? "",
      activated: p?.activated ?? false,
      isOwner: m.user_id === owner,
      roleIds: (assignRes.data ?? []).filter((a) => a.user_id === m.user_id).map((a) => a.role_id),
      since: m.created_at,
      cardId: cards?.find((c) => c.user_id === m.user_id)?.id,
    };
  });
  return { members, roles };
}

/** /:slug/yetkililer — who can sign in to this tenant's panel, with their roles. */
export function MembersPage() {
  const panel = usePanel();
  const [state, setState] = useState<{ members: Member[]; roles: Role[] } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadMembers(panel).then(
      (s) => {
        if (cancelled) return;
        setState(s);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows on every access change in the tenant
  }, [panel]);

  return (
    <MembersView
      panel={panel}
      members={state?.members}
      roles={state?.roles ?? []}
      failed={failed}
    />
  );
}

/** The members list itself; the dev preview page renders it with sample data. */
export function MembersView({
  panel,
  members,
  roles,
  failed,
}: {
  panel: PanelState;
  members: Member[] | undefined;
  roles: Role[];
  failed?: boolean;
}) {
  const navigate = useNavigate();
  const [editing, setEditing] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const pending = members?.filter((m) => !m.activated).length ?? 0;
  const canInvite = panel.permissions.has("members.invite");

  const columns = useMemo(() => {
    const roleById = new Map(roles.map((r) => [r.id, r]));
    const can = (k: Parameters<typeof panel.permissions.has>[0]) => panel.permissions.has(k);
    const h = columnHelper<Member>();
    return [
      h.accessor("name", {
        header: "Kişi",
        enableHiding: false,
        sortFn: "text",
        cell: ({ row }) => {
          const m = row.original;
          return (
            <div className="flex min-w-56 items-center gap-3">
              <Avatar name={m.name} id={m.userId} size={34} />
              <div className="flex min-w-0 flex-col">
                <span className="truncate font-medium text-foreground">
                  {m.name}
                  {m.userId === panel.userId && (
                    <span className="font-normal text-foreground-muted"> · siz</span>
                  )}
                </span>
                <span className="truncate text-[13px] text-foreground-muted">{m.email}</span>
              </div>
            </div>
          );
        },
      }),
      h.accessor((m) => m.roleIds, {
        id: "roles",
        header: "Roller",
        enableSorting: false,
        filterFn: facetFilter,
        cell: ({ row }) => {
          const m = row.original;
          const visible = m.roleIds.filter((id) => roleById.has(id));
          const hidden = m.roleIds.length - visible.length;
          return (
            <div className="flex max-w-80 flex-wrap gap-1.5">
              {m.isOwner && <Badge tone="accent">Firma sahibi</Badge>}
              {visible.map((id) => (
                <Badge key={id}>{roleById.get(id)!.name}</Badge>
              ))}
              {hidden > 0 && <Badge>+{hidden} rol</Badge>}
              {!m.isOwner && m.roleIds.length === 0 && (
                <span className="text-[13px] text-foreground-muted">Rol yok</span>
              )}
            </div>
          );
        },
      }),
      h.accessor((m) => (m.activated ? "active" : "pending"), {
        id: "status",
        header: "Durum",
        filterFn: facetFilter,
        cell: ({ getValue }) =>
          getValue() === "active" ? (
            <Badge tone="success" dot>
              Aktif
            </Badge>
          ) : (
            <Badge tone="warning" dot>
              Davet bekliyor
            </Badge>
          ),
      }),
      h.accessor("since", {
        header: "Eklenme",
        sortFn: "datetime",
        sortDescFirst: true,
        cell: ({ getValue }) => (
          <span className="text-[13px] whitespace-nowrap text-foreground-muted tabular-nums">
            {dateFmt.format(new Date(getValue()))}
          </span>
        ),
      }),
      h.display({
        id: "actions",
        header: () => <span className="sr-only">İşlemler</span>,
        enableHiding: false,
        cell: ({ row }) => {
          const m = row.original;
          const editable = !m.isOwner && m.roleIds.every((id) => roleById.get(id)?.grantable);
          const canEdit = can("members.edit") && editable;
          const cardUrl = m.cardId && `/${panel.slug}/personel/${m.cardId}`;
          const removable = can("members.remove") && editable && m.userId !== panel.userId;
          if (!canEdit && !cardUrl && !removable) return null;
          return (
            <div className="flex justify-end">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`${m.name} için işlemler`}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {canEdit && (
                    <DropdownMenuItem onSelect={() => setEditing(m)}>
                      <ShieldCheck />
                      Rolleri düzenle
                    </DropdownMenuItem>
                  )}
                  {cardUrl && (
                    <DropdownMenuItem onSelect={() => void navigate(cardUrl)}>
                      <IdCard />
                      {m.activated ? "Personel kartı" : "Personel kartı · daveti yenile"}
                    </DropdownMenuItem>
                  )}
                  {removable && (
                    <>
                      {(canEdit || cardUrl) && <DropdownMenuSeparator />}
                      <DropdownMenuItem tone="danger" onSelect={() => setRemoving(m)}>
                        <UserMinus />
                        Firmadan çıkar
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
  }, [roles, panel, navigate]);

  // Panel access starts from the personnel card (doc §6).
  const inviteButton = canInvite && (
    <Button asChild>
      <Link to={`/${panel.slug}/personel`}>
        <UserPlus />
        Personelden yetkili ekle
      </Link>
    </Button>
  );

  return (
    <Page
      title="Yetkililer"
      description={
        members
          ? `Panele giriş yapabilen ${members.length} kişi${pending ? `; ${pending} davet kabul edilmeyi bekliyor` : ""}. Kim neyi görür, rolüne bağlıdır. Yeni yetkiliyi personel kartından ekleyin.`
          : "Panele giriş yapabilen kişiler ve rolleri."
      }
      actions={inviteButton}
    >
      {failed && (
        <Alert title="Yetkililer yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      <DataTable
        caption="Yetkililer"
        data={members ?? NO_MEMBERS}
        loading={!members && !failed}
        columns={columns}
        getRowId={(m) => m.userId}
        initialSort={{ id: "name" }}
        search={SEARCH}
        filters={[
          {
            column: "roles",
            title: "Rol",
            options: roles.map((r) => ({ value: r.id, label: r.name })),
          },
          { column: "status", title: "Durum", options: STATUS_OPTIONS },
        ]}
        empty={{
          illustration: "people",
          title: "Henüz yetkili yok",
          description:
            "Personel kartında “Panel erişimi ver” ile ilk kişiyi davet edin; rolüne göre yalnızca izin verilen bölümleri görür.",
          action: inviteButton,
        }}
      />

      <RolesDialog member={editing} roles={roles} onClose={() => setEditing(null)} />
      <RemoveDialog member={removing} onClose={() => setRemoving(null)} />
    </Page>
  );
}

const NO_MEMBERS: Member[] = [];
const SEARCH = { placeholder: "Ad veya e-posta ara", text: (m: Member) => `${m.name} ${m.email}` };
const STATUS_OPTIONS = [
  { value: "active", label: "Aktif" },
  { value: "pending", label: "Davet bekliyor" },
];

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

function RolesDialog({
  member,
  roles,
  onClose,
}: {
  member: Member | null;
  roles: Role[];
  onClose: () => void;
}) {
  const { tenantId, userId, refresh } = usePanel();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!member) return;
    setSelected(new Set(member.roleIds));
    setAlert(null);
  }, [member]);

  async function save() {
    if (!member) return;
    const before = new Set(member.roleIds);
    const added = [...selected].filter((id) => !before.has(id));
    const removed = [...before].filter((id) => !selected.has(id));
    setBusy(true);
    const results = await Promise.all([
      added.length
        ? supabase.from("role_assignments").insert(
            added.map((role_id) => ({
              tenant_id: tenantId,
              user_id: member.userId,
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
            .eq("user_id", member.userId)
            .in("role_id", removed)
        : null,
    ]);
    setBusy(false);
    if (results.some((r) => r?.error))
      return setAlert("Roller kaydedilemedi. Yetkinizi kontrol edip tekrar deneyin.");
    onClose();
    refresh();
    toast.success("Roller güncellendi", { description: member.name });
  }

  return (
    <Dialog open={member !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="Rolleri düzenle"
        description={member ? `${member.name} · ${member.email}` : undefined}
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
          roles={roles}
          selected={selected}
          onToggle={(id) => setSelected((s) => toggle(s, id))}
        />
      </DialogContent>
    </Dialog>
  );
}

function RemoveDialog({ member, onClose }: { member: Member | null; onClose: () => void }) {
  const { tenantId, tenantName, refresh } = usePanel();
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  useEffect(() => setAlert(null), [member]);

  async function remove() {
    if (!member) return;
    setBusy(true);
    const { data, error } = await supabase
      .from("tenant_members")
      .delete()
      .eq("tenant_id", tenantId)
      .eq("user_id", member.userId)
      .select("user_id");
    setBusy(false);
    // RLS hides rows the viewer may not delete, so zero rows means "not allowed".
    if (error || !data?.length)
      return setAlert("Kişi çıkarılamadı. Yetkinizi kontrol edip tekrar deneyin.");
    onClose();
    refresh();
    toast.success(`${member.name} firmadan çıkarıldı`);
  }

  return (
    <ConfirmDialog
      open={member !== null}
      onOpenChange={(o) => !o && onClose()}
      title="Firmadan çıkar"
      description={
        member && (
          <>
            <strong className="font-semibold text-foreground">{member.name}</strong> artık{" "}
            {tenantName} paneline giremez ve tüm rolleri kaldırılır. Hesabı silinmez; başka
            firmalardaki erişimi sürer.
          </>
        )
      }
      confirmLabel="Firmadan çıkar"
      busy={busy}
      onConfirm={remove}
    >
      {alert && <Alert className="mt-2">{alert}</Alert>}
    </ConfirmDialog>
  );
}
