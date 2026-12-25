import { inviteSchema } from "@motivera/shared";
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
  Field,
  Input,
  Page,
  columnHelper,
  facetFilter,
  toast,
} from "@motivera/ui";
import { MailPlus, UserMinus, UserPlus } from "lucide-react";
import { Ellipsis, Send, ShieldCheck } from "@motivera/ui/icons";
import { useEffect, useMemo, useState } from "react";
import { type HqState, useHq } from "../lib/hq";
import { bffPost, supabase } from "../lib/supabase";

interface Role {
  id: string;
  name: string;
  description: string;
  permissionCount: number;
  /** False when the role holds a permission the viewer lacks: they cannot grant or revoke it (doc §5). */
  grantable: boolean;
}

interface Member {
  userId: string;
  name: string;
  email: string;
  activated: boolean;
  roleIds: string[];
  since: string;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** HQ roles, each marked whether the viewer may grant it. */
async function loadRoles(permissions: ReadonlySet<string>): Promise<Role[]> {
  const [{ data: roles }, { data: grants }] = await Promise.all([
    supabase.from("hq_roles").select("id, name, description").order("name"),
    supabase.from("hq_role_permissions").select("role_id, permission_key"),
  ]);
  return (roles ?? []).map((r) => {
    const keys = (grants ?? []).filter((g) => g.role_id === r.id).map((g) => g.permission_key);
    return {
      id: r.id,
      name: r.name,
      description: r.description ?? "",
      permissionCount: keys.length,
      grantable: keys.every((k) => permissions.has(k)),
    };
  });
}

async function loadMembers(hq: HqState) {
  const [memberRes, assignRes, roles] = await Promise.all([
    supabase.from("hq_staff").select("user_id, created_at"),
    supabase.from("hq_role_assignments").select("user_id, role_id"),
    loadRoles(hq.permissions),
  ]);
  if (memberRes.error) throw memberRes.error;
  const ids = (memberRes.data ?? []).map((m) => m.user_id);
  const { data: profiles, error } = await supabase
    .from("user_profiles")
    .select("user_id, email, full_name, activated")
    .in("user_id", ids);
  if (error) throw error;
  const byId = new Map((profiles ?? []).map((p) => [p.user_id, p]));
  const members: Member[] = (memberRes.data ?? []).map((m) => {
    const p = byId.get(m.user_id);
    return {
      userId: m.user_id,
      name: p?.full_name ?? p?.email ?? "Adsız kullanıcı",
      email: p?.email ?? "",
      activated: p?.activated ?? false,
      roleIds: (assignRes.data ?? []).filter((a) => a.user_id === m.user_id).map((a) => a.role_id),
      since: m.created_at,
    };
  });
  return { members, roles };
}

/** /ekip — the Motivera team with HQ access, and their HQ roles. */
export function StaffPage() {
  const hq = useHq();
  const [state, setState] = useState<{ members: Member[]; roles: Role[] } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadMembers(hq).then(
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
    // revision grows after every change
  }, [hq]);

  return (
    <MembersView hq={hq} members={state?.members} roles={state?.roles ?? []} failed={failed} />
  );
}

function MembersView({
  hq,
  members,
  roles,
  failed,
}: {
  hq: HqState;
  members: Member[] | undefined;
  roles: Role[];
  failed?: boolean;
}) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [resetting, setResetting] = useState<Member | null>(null);
  const pending = members?.filter((m) => !m.activated).length ?? 0;
  const canManage = hq.permissions.has("hq.staff.manage");

  const columns = useMemo(() => {
    const roleById = new Map(roles.map((r) => [r.id, r]));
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
                  {m.userId === hq.userId && (
                    <span className="font-normal text-foreground-muted"> · siz</span>
                  )}
                </span>
                <span className="truncate text-[0.8125rem] text-foreground-muted">{m.email}</span>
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
              {visible.map((id) => (
                <Badge key={id}>{roleById.get(id)!.name}</Badge>
              ))}
              {hidden > 0 && <Badge>+{hidden} rol</Badge>}
              {m.roleIds.length === 0 && (
                <span className="text-[0.8125rem] text-foreground-muted">Rol yok</span>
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
          <span className="text-[0.8125rem] whitespace-nowrap text-foreground-muted tabular-nums">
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
          const editable = m.roleIds.every((id) => roleById.get(id)?.grantable);
          const canEdit = canManage && editable;
          const canResend = canManage && !m.activated;
          const removable = canManage && editable && m.userId !== hq.userId;
          if (!canEdit && !canResend && !removable) return null;
          return (
            <div className="flex justify-end">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`${m.name} için işlemler`}>
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {canEdit && (
                    <DropdownMenuItem onSelect={() => setEditing(m)}>
                      <ShieldCheck />
                      Rolleri düzenle
                    </DropdownMenuItem>
                  )}
                  {canResend && (
                    <DropdownMenuItem onSelect={() => void resend(m)}>
                      <Send />
                      Daveti yeniden gönder
                    </DropdownMenuItem>
                  )}
                  {removable && m.activated && (
                    <DropdownMenuItem onSelect={() => setResetting(m)}>
                      <ShieldCheck />
                      İki adımlı doğrulamayı sıfırla
                    </DropdownMenuItem>
                  )}
                  {removable && (
                    <>
                      {(canEdit || canResend) && <DropdownMenuSeparator />}
                      <DropdownMenuItem tone="danger" onSelect={() => setRemoving(m)}>
                        <UserMinus />
                        HQ ekibinden çıkar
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
  }, [roles, hq, canManage]);

  const inviteButton = canManage && (
    <Button onClick={() => setInviteOpen(true)}>
      <UserPlus />
      Ekibe kişi ekle
    </Button>
  );

  return (
    <Page
      title="HQ ekibi"
      description={
        members
          ? `HQ'ya giriş yapabilen ${members.length} kişi${pending ? `; ${pending} davet kabul edilmeyi bekliyor` : ""}. Her girişte iki adımlı doğrulama istenir.`
          : "HQ'ya giriş yapabilen kişiler ve rolleri."
      }
      actions={inviteButton}
    >
      {failed && (
        <Alert title="HQ ekibi yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      <DataTable
        caption="HQ ekibi"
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
          title: "HQ ekibinde kimse yok",
          description:
            "Ekibe ilk kişiyi ekleyin; rolüne göre yalnızca izin verilen bölümleri görür.",
          action: inviteButton,
        }}
      />

      <InviteDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        roles={roles.filter((r) => r.grantable)}
      />
      <RolesDialog member={editing} roles={roles} onClose={() => setEditing(null)} />
      <ResetDialog member={resetting} onClose={() => setResetting(null)} />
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

type InviteAnswer = {
  status?: "invited" | "added" | "resent";
  error?: string;
  fields?: Record<string, string>;
};

async function sendInvite(body: unknown) {
  const { data } = await supabase.auth.getSession();
  return bffPost<InviteAnswer>("/v1/hq/staff/invitations", body, data.session?.access_token);
}

const INVITE_ERRORS: Record<number, string> = {
  0: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  401: "Oturumunuz sona erdi. Yeniden giriş yapın.",
  403: "Seçtiğiniz rolleri atama veya ekibe kişi ekleme yetkiniz yok.",
  409: "Bu kişi zaten HQ ekibinde.",
  429: "Kısa sürede çok fazla davet gönderildi. Biraz sonra tekrar deneyin.",
};

async function resend(m: Member) {
  const { status } = await sendInvite({ email: m.email, fullName: m.name, roleIds: [] });
  if (status === 200) toast.success("Davet yeniden gönderildi", { description: m.email });
  else toast.error(INVITE_ERRORS[status] ?? "Davet gönderilemedi, tekrar deneyin.");
}

function RoleChoices({
  roles,
  selected,
  onToggle,
}: {
  roles: Role[];
  selected: Set<string>;
  onToggle: (id: string) => void;
}) {
  if (roles.length === 0)
    return (
      <p className="text-sm text-foreground-muted">
        Atayabileceğiniz bir rol yok; kişi rolsüz eklenir.
      </p>
    );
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
                <span className="font-mono text-[0.6875rem] font-normal text-foreground-muted">
                  {r.permissionCount} yetki
                </span>
              </span>
              {(r.description || !r.grantable) && (
                <span className="text-[0.8125rem] text-foreground-muted">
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

function toggle(set: Set<string>, id: string) {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

function InviteDialog({
  open,
  onOpenChange,
  roles,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roles: Role[];
}) {
  const { refresh } = useHq();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [roleIds, setRoleIds] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFullName("");
    setEmail("");
    setRoleIds(new Set());
    setErrors({});
    setAlert(null);
  }, [open]);

  async function submit() {
    const parsed = inviteSchema.safeParse({ email, fullName, roleIds: [...roleIds] });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      return setErrors(next);
    }
    setErrors({});
    setAlert(null);
    setBusy(true);
    const { status, data } = await sendInvite(parsed.data);
    setBusy(false);
    if (status === 400 && data.fields) return setErrors(data.fields);
    if (!data.status)
      return setAlert(INVITE_ERRORS[status] ?? "Davet gönderilemedi, tekrar deneyin.");
    onOpenChange(false);
    refresh();
    if (data.status === "added")
      toast.success(`${parsed.data.fullName} HQ ekibine eklendi`, {
        description: "Zaten Motivera hesabı vardı; e-postayla bilgilendirildi.",
      });
    else
      toast.success("Davet gönderildi", {
        description: `${parsed.data.email} · Bağlantı 1 saat geçerlidir.`,
      });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        icon={UserPlus}
        title="HQ ekibine kişi ekle"
        description="Davet edilen kişi e-postadaki bağlantıyla şifresini belirler, sonra iki adımlı doğrulamayı kurar."
        className="max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Vazgeç
            </Button>
            <Button form="invite-form" type="submit" disabled={busy}>
              <MailPlus />
              {busy ? "Gönderiliyor…" : "Davet gönder"}
            </Button>
          </>
        }
      >
        <form
          id="invite-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="flex flex-col gap-4"
        >
          {alert && <Alert>{alert}</Alert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Ad soyad" error={errors.fullName}>
              {(p) => (
                <Input
                  {...p}
                  autoComplete="off"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              )}
            </Field>
            <Field label="Motivera e-postası" error={errors.email}>
              {(p) => (
                <Input
                  {...p}
                  type="email"
                  autoComplete="off"
                  placeholder="ad.soyad@motivera.app"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              )}
            </Field>
          </div>
          <RoleChoices
            roles={roles}
            selected={roleIds}
            onToggle={(id) => setRoleIds((s) => toggle(s, id))}
          />
        </form>
      </DialogContent>
    </Dialog>
  );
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
  const { userId, refresh } = useHq();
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
        ? supabase.from("hq_role_assignments").insert(
            added.map((role_id) => ({
              user_id: member.userId,
              role_id,
              created_by: userId,
            })),
          )
        : null,
      removed.length
        ? supabase
            .from("hq_role_assignments")
            .delete()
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
        icon={ShieldCheck}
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

function ResetDialog({ member, onClose }: { member: Member | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false);

  async function reset() {
    if (!member) return;
    setBusy(true);
    const { data } = await supabase.auth.getSession();
    const res = await bffPost(
      `/v1/hq/staff/${member.userId}/two-factor-reset`,
      {},
      data.session?.access_token,
    );
    setBusy(false);
    if (res.status !== 200)
      return toast.error("Sıfırlanamadı. Yetkinizi kontrol edip tekrar deneyin.");
    onClose();
    toast.success("Sıfırlandı", { description: "Bir sonraki girişte yeniden kurulur." });
  }

  return (
    <ConfirmDialog
      icon={<ShieldCheck />}
      open={member !== null}
      onOpenChange={(o) => !o && onClose()}
      title={member ? `${member.name} için iki adımlı doğrulama sıfırlansın mı?` : ""}
      points={[
        "Telefonunu kaybeden kişi içindir; önce karşınızdakinin o kişi olduğundan emin olun.",
        "Doğrulama uygulaması bağlantısı silinir.",
        "Kişi bir sonraki girişte yenisini kurar.",
      ]}
      confirmLabel="Sıfırla"
      busy={busy}
      onConfirm={reset}
    />
  );
}

function RemoveDialog({ member, onClose }: { member: Member | null; onClose: () => void }) {
  const { refresh } = useHq();
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  useEffect(() => setAlert(null), [member]);

  async function remove() {
    if (!member) return;
    setBusy(true);
    const { data, error } = await supabase
      .from("hq_staff")
      .delete()
      .eq("user_id", member.userId)
      .select("user_id");
    setBusy(false);
    // RLS hides rows the viewer may not delete, so zero rows means "not allowed".
    if (error || !data?.length)
      return setAlert("Kişi çıkarılamadı. Yetkinizi kontrol edip tekrar deneyin.");
    onClose();
    refresh();
    toast.success(`${member.name} HQ ekibinden çıkarıldı`);
  }

  return (
    <ConfirmDialog
      icon={<UserMinus />}
      open={member !== null}
      onOpenChange={(o) => !o && onClose()}
      title={member ? `${member.name} HQ ekibinden çıkarılsın mı?` : ""}
      points={[
        "Artık HQ paneline giremez.",
        "Tüm HQ rolleri kaldırılır.",
        "Hesabı silinmez; firma panellerindeki erişimi sürer.",
      ]}
      confirmLabel="Ekipten çıkar"
      busy={busy}
      onConfirm={remove}
    >
      {alert && <Alert className="mt-2">{alert}</Alert>}
    </ConfirmDialog>
  );
}
