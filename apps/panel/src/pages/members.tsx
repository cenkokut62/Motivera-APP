import { inviteSchema } from "@motivera/shared";
import { useEffect, useMemo, useState } from "react";
import { Dialog } from "../lib/dialog";
import { usePanel } from "../lib/panel";
import { bffPost, supabase } from "../lib/supabase";
import {
  Badge,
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
  /** False when a role holds a permission the viewer lacks: they cannot grant or revoke it (doc §5). */
  grantable: boolean;
}

interface Member {
  userId: string;
  name: string;
  email: string;
  activated: boolean;
  isOwner: boolean;
  roleIds: string[];
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });

/** Roles visible to the viewer, each marked whether the viewer may grant it. */
async function loadRoles(tenantId: string, permissions: ReadonlySet<string>): Promise<Role[]> {
  const [{ data: roles }, { data: grants }] = await Promise.all([
    supabase.from("roles").select("id, name").eq("tenant_id", tenantId).order("name"),
    supabase.from("role_permissions").select("role_id, permission_key").eq("tenant_id", tenantId),
  ]);
  const blocked = new Set(
    (grants ?? []).filter((g) => !permissions.has(g.permission_key)).map((g) => g.role_id),
  );
  return (roles ?? []).map((r) => ({ id: r.id, name: r.name, grantable: !blocked.has(r.id) }));
}

/** /:slug/yetkililer — who can sign in to this tenant's panel, with their roles. */
export function MembersPage() {
  const panel = usePanel();
  const [members, setMembers] = useState<(Member & { since: string })[] | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const [failed, setFailed] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const can = (key: Parameters<typeof panel.permissions.has>[0]) => panel.permissions.has(key);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const t = panel.tenantId;
      const [memberRes, assignRes, tenantRes, roleList] = await Promise.all([
        supabase.from("tenant_members").select("user_id, created_at").eq("tenant_id", t),
        supabase.from("role_assignments").select("user_id, role_id").eq("tenant_id", t),
        supabase.from("tenants").select("owner_user_id").eq("id", t).single(),
        loadRoles(t, panel.permissions),
      ]);
      const ids = (memberRes.data ?? []).map((m) => m.user_id);
      const { data: profiles, error } = await supabase
        .from("user_profiles")
        .select("user_id, email, full_name, activated")
        .in("user_id", ids);
      if (cancelled) return;
      if (memberRes.error || error) return setFailed(true);
      const byId = new Map((profiles ?? []).map((p) => [p.user_id, p]));
      const owner = tenantRes.data?.owner_user_id;
      const list = (memberRes.data ?? []).map((m) => {
        const p = byId.get(m.user_id);
        return {
          userId: m.user_id,
          name: p?.full_name ?? p?.email ?? "Adsız kullanıcı",
          email: p?.email ?? "",
          activated: p?.activated ?? false,
          isOwner: m.user_id === owner,
          roleIds: (assignRes.data ?? [])
            .filter((a) => a.user_id === m.user_id)
            .map((a) => a.role_id),
          since: m.created_at,
        };
      });
      list.sort(
        (a, b) => Number(b.isOwner) - Number(a.isOwner) || a.name.localeCompare(b.name, "tr"),
      );
      setRoles(roleList);
      setMembers(list);
      setFailed(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [panel.tenantId, panel.permissions, panel.revision]);

  const roleById = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);
  const canManage = (m: Member) => m.roleIds.every((id) => roleById.get(id)?.grantable);

  const pending = members?.filter((m) => !m.activated).length ?? 0;

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader
        title="Yetkililer"
        summary={
          members &&
          `${members.length} kişi panele girebilir${pending ? `, ${pending} davet bekliyor` : ""}.`
        }
        action={
          can("members.invite") && (
            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              className={compactPrimaryButtonClass}
            >
              Yetkili davet et
            </button>
          )
        }
      />
      {notice && <FormAlert tone="success">{notice}</FormAlert>}
      {failed && <FormAlert>Yetkililer yüklenemedi. Sayfayı yenileyin.</FormAlert>}

      {members && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead className="sticky top-0 bg-background">
              <tr className="border-b border-border text-xs text-foreground-muted">
                <th scope="col" className="py-2.5 pr-4 font-medium">
                  Kişi
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium">
                  Roller
                </th>
                <th scope="col" className="py-2.5 pr-4 font-medium">
                  Durum
                </th>
                <th scope="col" className="py-2.5 font-medium">
                  <span className="sr-only">İşlemler</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => {
                const hidden = m.roleIds.filter((id) => !roleById.has(id)).length;
                return (
                  <tr key={m.userId} className="border-b border-border hover:bg-surface-muted">
                    <td className="py-3 pr-4 align-top">
                      <div className="font-medium text-foreground">
                        {m.name}
                        {m.userId === panel.userId && (
                          <span className="font-normal text-foreground-muted"> (siz)</span>
                        )}
                      </div>
                      <div className="text-foreground-muted">{m.email}</div>
                    </td>
                    <td className="py-3 pr-4 align-top">
                      <div className="flex flex-wrap gap-1.5">
                        {m.isOwner && <Badge tone="accent">Firma sahibi</Badge>}
                        {m.roleIds
                          .filter((id) => roleById.has(id))
                          .map((id) => (
                            <Badge key={id}>{roleById.get(id)!.name}</Badge>
                          ))}
                        {hidden > 0 && <Badge>+{hidden} rol</Badge>}
                        {!m.isOwner && m.roleIds.length === 0 && (
                          <span className="text-foreground-muted">Rol yok</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 pr-4 align-top whitespace-nowrap">
                      {m.activated ? (
                        <span className="text-foreground">
                          Aktif
                          <span className="block text-xs text-foreground-muted">
                            {dateFmt.format(new Date(m.since))} tarihinden beri
                          </span>
                        </span>
                      ) : (
                        <Badge tone="warning">Davet bekliyor</Badge>
                      )}
                    </td>
                    <td className="py-3 align-top">
                      <div className="flex justify-end gap-2">
                        {!m.activated && can("members.invite") && (
                          <ResendButton member={m} onDone={setNotice} />
                        )}
                        {can("members.edit") && !m.isOwner && canManage(m) && (
                          <button
                            type="button"
                            onClick={() => setEditing(m)}
                            className={secondaryButtonClass}
                            aria-label={`${m.name} rollerini düzenle`}
                          >
                            Roller
                          </button>
                        )}
                        {can("members.remove") &&
                          !m.isOwner &&
                          m.userId !== panel.userId &&
                          canManage(m) && (
                            <button
                              type="button"
                              onClick={() => setRemoving(m)}
                              className={secondaryButtonClass}
                              aria-label={`${m.name} kişisini firmadan çıkar`}
                            >
                              Çıkar
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <InviteDialog
        open={inviteOpen}
        roles={roles.filter((r) => r.grantable)}
        onClose={() => setInviteOpen(false)}
        onDone={(message) => {
          setInviteOpen(false);
          setNotice(message);
          panel.refresh();
        }}
      />
      <RolesDialog
        member={editing}
        roles={roles}
        onClose={() => setEditing(null)}
        onDone={(message) => {
          setEditing(null);
          setNotice(message);
          panel.refresh();
        }}
      />
      <RemoveDialog
        member={removing}
        onClose={() => setRemoving(null)}
        onDone={(message) => {
          setRemoving(null);
          setNotice(message);
          panel.refresh();
        }}
      />
    </div>
  );
}

type InviteAnswer = {
  status?: "invited" | "added" | "resent";
  error?: string;
  fields?: Record<string, string>;
};

async function sendInvite(slug: string, body: unknown) {
  const { data } = await supabase.auth.getSession();
  return bffPost<InviteAnswer>(
    `/v1/tenants/${encodeURIComponent(slug)}/invitations`,
    body,
    data.session?.access_token,
  );
}

const INVITE_ERRORS: Record<number, string> = {
  0: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  401: "Oturumunuz sona erdi. Yeniden giriş yapın.",
  403: "Seçtiğiniz rolleri atama veya davet etme yetkiniz yok.",
  409: "Bu kişi zaten firmanızda yetkili.",
  429: "Kısa sürede çok fazla davet gönderildi. Biraz sonra tekrar deneyin.",
};

function ResendButton({ member, onDone }: { member: Member; onDone: (m: string) => void }) {
  const { slug } = usePanel();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className={secondaryButtonClass}
      aria-label={`${member.name} davetini yeniden gönder`}
      onClick={async () => {
        setBusy(true);
        const { status } = await sendInvite(slug, {
          email: member.email,
          fullName: member.name,
          roleIds: [],
        });
        setBusy(false);
        onDone(
          status === 200
            ? `${member.email} adresine davet yeniden gönderildi.`
            : (INVITE_ERRORS[status] ?? "Davet gönderilemedi, tekrar deneyin."),
        );
      }}
    >
      {busy ? "Gönderiliyor…" : "Yeniden gönder"}
    </button>
  );
}

function RoleChecklist({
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
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1.5 text-sm font-medium">Roller</legend>
      {roles.map((r) => (
        <label
          key={r.id}
          className={`flex min-h-9 items-center gap-2.5 text-sm ${r.grantable ? "" : "text-foreground-muted"}`}
        >
          <input
            type="checkbox"
            checked={selected.has(r.id)}
            disabled={!r.grantable}
            onChange={() => onToggle(r.id)}
            className="size-4 accent-primary"
          />
          {r.name}
          {!r.grantable && <span className="text-xs">(sizin yetkinizden geniş)</span>}
        </label>
      ))}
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
  roles,
  onClose,
  onDone,
}: {
  open: boolean;
  roles: Role[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { slug } = usePanel();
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

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = inviteSchema.safeParse({ email, fullName, roleIds: [...roleIds] });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ??= issue.message;
      return setErrors(next);
    }
    setErrors({});
    setBusy(true);
    const { status, data } = await sendInvite(slug, parsed.data);
    setBusy(false);
    if (status === 400 && data.fields) return setErrors(data.fields);
    if (data.status === "invited")
      return onDone(
        `${parsed.data.email} adresine davet gönderildi. Bağlantı 1 saat geçerlidir; süresi dolarsa listeden yeniden gönderebilirsiniz.`,
      );
    if (data.status === "added")
      return onDone(
        `${parsed.data.fullName} zaten Motivera kullanıyordu; firmanıza eklendi ve bilgilendirildi.`,
      );
    if (data.status === "resent")
      return onDone(`${parsed.data.email} adresine davet yeniden gönderildi.`);
    setAlert(INVITE_ERRORS[status] ?? "Davet gönderilemedi, tekrar deneyin.");
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Yetkili davet et"
      description="Davet edilen kişi e-postadaki bağlantıyla şifresini belirler ve panele girer."
    >
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        {alert && <FormAlert>{alert}</FormAlert>}
        <Field label="Ad soyad" error={errors.fullName}>
          {(p) => (
            <input
              {...p}
              autoComplete="off"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className={inputClass}
            />
          )}
        </Field>
        <Field label="İş e-postası" error={errors.email}>
          {(p) => (
            <input
              {...p}
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
            />
          )}
        </Field>
        <RoleChecklist
          roles={roles}
          selected={roleIds}
          onToggle={(id) => setRoleIds((s) => toggle(s, id))}
        />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Vazgeç
          </button>
          <button type="submit" disabled={busy} className={compactPrimaryButtonClass}>
            {busy ? "Gönderiliyor…" : "Davet gönder"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function RolesDialog({
  member,
  roles,
  onClose,
  onDone,
}: {
  member: Member | null;
  roles: Role[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { tenantId, userId } = usePanel();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSelected(new Set(member?.roleIds ?? []));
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
    onDone(`${member.name} kişisinin rolleri güncellendi.`);
  }

  return (
    <Dialog
      open={member !== null}
      onClose={onClose}
      title="Rolleri düzenle"
      description={member && `${member.name} · ${member.email}`}
    >
      {alert && <FormAlert>{alert}</FormAlert>}
      <RoleChecklist
        roles={roles}
        selected={selected}
        onToggle={(id) => setSelected((s) => toggle(s, id))}
      />
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={secondaryButtonClass}>
          Vazgeç
        </button>
        <button type="button" disabled={busy} onClick={save} className={compactPrimaryButtonClass}>
          {busy ? "Kaydediliyor…" : "Kaydet"}
        </button>
      </div>
    </Dialog>
  );
}

function RemoveDialog({
  member,
  onClose,
  onDone,
}: {
  member: Member | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { tenantId, tenantName } = usePanel();
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
    if (error || !data?.length)
      return setAlert("Kişi çıkarılamadı. Yetkinizi kontrol edip tekrar deneyin.");
    onDone(`${member.name} firmadan çıkarıldı.`);
  }

  return (
    <Dialog
      open={member !== null}
      onClose={onClose}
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
    >
      {alert && <FormAlert>{alert}</FormAlert>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className={secondaryButtonClass}>
          Vazgeç
        </button>
        <button type="button" disabled={busy} onClick={remove} className={dangerButtonClass}>
          {busy ? "Çıkarılıyor…" : "Firmadan çıkar"}
        </button>
      </div>
    </Dialog>
  );
}
