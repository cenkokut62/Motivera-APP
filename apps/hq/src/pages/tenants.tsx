import { SlidersHorizontal, EyeOff, House, ShieldCheck } from "@motivera/ui/icons";
import { EMPLOYEE_RANGES, SECTORS } from "@motivera/shared";
import {
  Alert,
  Badge,
  cn,
  type BadgeTone,
  Button,
  ConfirmDialog,
  DataTable,
  Field,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  Textarea,
  columnHelper,
  facetFilter,
  toast,
  Block,
  blockBodyClass,
} from "@motivera/ui";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { type HqState, useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { linkClass } from "../lib/ui";

type Status = "trial" | "active" | "locked" | "anonymization_ready" | "anonymized";

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  status: Status;
  trialEndsAt: string | null;
  createdAt: string;
  ownerName: string;
  ownerEmail: string;
  members: number;
  /** Panel setup checklist (PR U3): steps done, of total; hidden by the owner. */
  setupDone: number;
  setupTotal: number;
  setupHidden: boolean;
  emailDomain: string | null;
  personalEmail: boolean;
  employeeRange: string | null;
  sector: string | null;
}

interface LifecycleEvent {
  id: number;
  /** owner: HQ moved the ownership, the status did not change. */
  event: "status" | "owner";
  from: Status;
  to: Status;
  trialEndsAt: string | null;
  reason: string;
  actor: string;
  at: string;
}

export const STATUS: Record<Status, { label: string; tone: BadgeTone }> = {
  trial: { label: "Deneme", tone: "accent" },
  active: { label: "Aktif", tone: "success" },
  locked: { label: "Kilitli", tone: "danger" },
  anonymization_ready: { label: "Anonimleştirmeye hazır", tone: "warning" },
  anonymized: { label: "Anonimleştirildi", tone: "neutral" },
};

export const PANEL_HOST = "panel.motivera.app";
const DAY = 86_400_000;
const dateFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const dateTimeFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });

/** "9 gün kaldı" / "Süresi doldu"; whole days, rounded up. */
function trialLeft(endsAt: string | null) {
  if (!endsAt) return null;
  const days = Math.ceil((new Date(endsAt).getTime() - Date.now()) / DAY);
  return days > 0 ? `${days} gün kaldı` : "Süresi doldu";
}

/** Every tenant, or the one with this id. */
export async function loadTenants(id?: string): Promise<Tenant[]> {
  const list = supabase
    .from("tenants")
    .select("id, name, slug, status, trial_ends_at, created_at, owner_user_id");
  const [tenants, signups, members, setup, companies] = await Promise.all([
    id ? list.eq("id", id) : list,
    // Phone stays out: the list needs only the domain flag (doc §14.4).
    supabase
      .from("tenant_signups")
      .select("tenant_id, email_domain, is_personal_email, employee_range, sector"),
    supabase.from("tenant_members").select("tenant_id"),
    supabase.rpc("hq_setup_progress"),
    // The firm keeps its sector current in the profile; the signup answer is the fallback.
    supabase.from("tenant_profiles").select("tenant_id, sector"),
  ]);
  if (tenants.error) throw tenants.error;
  const ownerIds = [
    ...new Set((tenants.data ?? []).flatMap((t) => t.owner_user_id ?? [])),
  ] as string[];
  const { data: profiles, error } = ownerIds.length
    ? await supabase
        .from("user_profiles")
        .select("user_id, email, full_name")
        .in("user_id", ownerIds)
    : { data: [], error: null };
  if (error) throw error;
  const profileById = new Map((profiles ?? []).map((p) => [p.user_id, p]));
  const signupById = new Map((signups.data ?? []).map((s) => [s.tenant_id, s]));
  const sectorById = new Map((companies.data ?? []).map((c) => [c.tenant_id, c.sector]));
  type Setup = { tenant_id: string; done: number; total: number; hidden_at: string | null };
  const setupById = new Map(((setup.data ?? []) as Setup[]).map((s) => [s.tenant_id, s]));
  const memberCount = new Map<string, number>();
  for (const m of members.data ?? [])
    memberCount.set(m.tenant_id, (memberCount.get(m.tenant_id) ?? 0) + 1);
  return (tenants.data ?? []).map((t) => {
    const owner = profileById.get(t.owner_user_id);
    const signup = signupById.get(t.id);
    return {
      id: t.id,
      name: t.name,
      slug: t.slug,
      status: t.status as Status,
      trialEndsAt: t.trial_ends_at,
      createdAt: t.created_at,
      ownerName:
        t.status === "anonymized" ? "Silindi" : (owner?.full_name ?? owner?.email ?? "Bilinmiyor"),
      ownerEmail: owner?.email ?? "",
      members: memberCount.get(t.id) ?? 0,
      setupDone: setupById.get(t.id)?.done ?? 0,
      setupTotal: setupById.get(t.id)?.total ?? 6,
      setupHidden: Boolean(setupById.get(t.id)?.hidden_at),
      emailDomain: signup?.email_domain ?? null,
      personalEmail: signup?.is_personal_email ?? false,
      employeeRange: signup?.employee_range ?? null,
      sector: sectorById.get(t.id) ?? signup?.sector ?? null,
    };
  });
}

/** /firmalar — every tenant with its lifecycle status; HQ changes the status from the side panel. */
export function TenantsPage() {
  const hq = useHq();
  const [tenants, setTenants] = useState<Tenant[] | undefined>();
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadTenants().then(
      (t) => {
        if (cancelled) return;
        setTenants(t);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows after every change
  }, [hq]);

  const columns = useMemo(() => {
    const h = columnHelper<Tenant>();
    return [
      h.accessor("name", {
        header: "Firma",
        enableHiding: false,
        sortFn: "text",
        cell: ({ row }) => {
          const t = row.original;
          return (
            <button
              type="button"
              onClick={() => setOpenId(t.id)}
              className="flex min-w-56 flex-col rounded-[6px] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <span className="truncate font-medium text-foreground hover:underline">{t.name}</span>
              <span className="truncate text-[0.8125rem] text-foreground-muted">
                {PANEL_HOST}/{t.slug}
              </span>
            </button>
          );
        },
      }),
      h.accessor("status", {
        header: "Durum",
        filterFn: facetFilter,
        cell: ({ row }) => <StatusCell tenant={row.original} />,
      }),
      h.accessor("ownerName", {
        header: "Firma sahibi",
        sortFn: "text",
        cell: ({ row }) => {
          const t = row.original;
          return (
            <div className="flex min-w-48 flex-col">
              <span className="truncate text-foreground">{t.ownerName}</span>
              <span className="flex items-center gap-1.5 truncate text-[0.8125rem] text-foreground-muted">
                {t.ownerEmail}
                {t.personalEmail && <Badge tone="warning">Kişisel e-posta</Badge>}
              </span>
            </div>
          );
        },
      }),
      h.accessor("setupDone", {
        header: "Kurulum",
        cell: ({ row }) => {
          const t = row.original;
          return (
            <span
              className="flex items-center gap-2 whitespace-nowrap"
              title={t.setupHidden ? "Firma sahibi kurulum listesini gizledi" : undefined}
            >
              <span aria-hidden className="flex gap-0.5">
                {Array.from({ length: t.setupTotal }, (_, i) => (
                  <span
                    key={i}
                    className={cn(
                      "h-1.5 w-3 rounded-full",
                      i < t.setupDone ? "bg-primary" : "bg-border",
                    )}
                  />
                ))}
              </span>
              <span className="text-[0.8125rem] text-foreground-muted tabular-nums">
                {t.setupDone}/{t.setupTotal}
                {t.setupHidden && " · gizli"}
              </span>
            </span>
          );
        },
      }),
      h.accessor("members", {
        header: "Yetkili",
        cell: ({ getValue }) => <span className="tabular-nums">{getValue()}</span>,
      }),
      h.accessor("createdAt", {
        header: "Kayıt",
        sortFn: "datetime",
        sortDescFirst: true,
        cell: ({ getValue }) => (
          <span className="text-[0.8125rem] whitespace-nowrap text-foreground-muted tabular-nums">
            {dateFmt.format(new Date(getValue()))}
          </span>
        ),
      }),
    ];
  }, []);

  const open = tenants?.find((t) => t.id === openId) ?? null;
  const counts = tenants && {
    trial: tenants.filter((t) => t.status === "trial").length,
    locked: tenants.filter((t) => t.status === "locked").length,
  };

  return (
    <Page
      title="Firmalar"
      description={
        tenants && counts
          ? `${tenants.length} firma; ${counts.trial} denemede, ${counts.locked} kilitli.`
          : "Kayıtlı firmalar ve abonelik durumları."
      }
    >
      {failed && (
        <Alert title="Firmalar yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      <DataTable
        caption="Firmalar"
        data={tenants ?? NO_TENANTS}
        loading={!tenants && !failed}
        columns={columns}
        getRowId={(t) => t.id}
        initialSort={{ id: "createdAt", desc: true }}
        search={SEARCH}
        filters={[{ column: "status", title: "Durum", options: STATUS_OPTIONS }]}
        empty={{
          illustration: "people",
          title: "Henüz firma yok",
          description: "Tanıtım sitesinden kayıt olan firmalar burada listelenir.",
        }}
      />
      <TenantSheet hq={hq} tenant={open} onClose={() => setOpenId(null)} />
    </Page>
  );
}

const NO_TENANTS: Tenant[] = [];
const SEARCH = {
  placeholder: "Firma, adres veya e-posta ara",
  text: (t: Tenant) => `${t.name} ${t.slug} ${t.ownerName} ${t.ownerEmail}`,
};
const STATUS_OPTIONS = Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }));

function StatusCell({ tenant }: { tenant: Tenant }) {
  const s = STATUS[tenant.status];
  const left = tenant.status === "trial" ? trialLeft(tenant.trialEndsAt) : null;
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge tone={s.tone} dot>
        {s.label}
      </Badge>
      {left && <span className="text-[0.75rem] text-foreground-muted tabular-nums">{left}</span>}
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[0.8125rem] text-foreground-muted">{label}</dt>
      <dd className="text-sm text-foreground">{children}</dd>
    </div>
  );
}

function TenantSheet({
  hq,
  tenant,
  onClose,
}: {
  hq: HqState;
  tenant: Tenant | null;
  onClose: () => void;
}) {
  const [events, setEvents] = useState<LifecycleEvent[] | null>(null);
  const tenantId = tenant?.id;

  useEffect(() => {
    if (!tenantId) return;
    let cancelled = false;
    setEvents(null);
    void (async () => {
      const { data } = await supabase
        .from("tenant_lifecycle_events")
        .select(
          "id, event, from_status, to_status, trial_ends_at, reason, actor_user_id, created_at",
        )
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false });
      const actorIds = [...new Set((data ?? []).map((e) => e.actor_user_id).filter(Boolean))];
      const { data: actors } = actorIds.length
        ? await supabase
            .from("user_profiles")
            .select("user_id, email, full_name")
            .in("user_id", actorIds)
        : { data: [] };
      const byId = new Map((actors ?? []).map((a) => [a.user_id, a.full_name ?? a.email]));
      if (cancelled) return;
      setEvents(
        (data ?? []).map((e) => ({
          id: e.id,
          event: e.event,
          from: e.from_status,
          to: e.to_status,
          trialEndsAt: e.trial_ends_at,
          reason: e.reason,
          actor: byId.get(e.actor_user_id) ?? "Silinmiş kullanıcı",
          at: e.created_at,
        })),
      );
    })();
    return () => {
      cancelled = true;
    };
    // reload history after every change (revision)
  }, [tenantId, hq.revision]);

  return (
    <Sheet
      icon={House}
      open={tenant !== null}
      onOpenChange={(o) => !o && onClose()}
      title={tenant?.name ?? ""}
      description={tenant ? `${PANEL_HOST}/${tenant.slug}` : undefined}
    >
      {tenant && (
        <>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4">
            <Detail label="Durum">
              <StatusCell tenant={tenant} />
            </Detail>
            <Detail label="Deneme bitişi">
              {tenant.trialEndsAt ? dateFmt.format(new Date(tenant.trialEndsAt)) : "—"}
            </Detail>
            <Detail label="Firma sahibi">
              {tenant.ownerName}
              <span className="block text-[0.8125rem] text-foreground-muted">
                {tenant.ownerEmail}
              </span>
            </Detail>
            <Detail label="E-posta alan adı">
              {tenant.emailDomain ?? "—"}
              {tenant.personalEmail && (
                <span className="block text-[0.8125rem] text-warning">
                  Kişisel e-posta ile kayıt
                </span>
              )}
            </Detail>
            <Detail label="Sektör">
              {tenant.sector
                ? (SECTORS[tenant.sector as keyof typeof SECTORS] ?? tenant.sector)
                : "—"}
            </Detail>
            <Detail label="Çalışan sayısı">
              {tenant.employeeRange
                ? (EMPLOYEE_RANGES[tenant.employeeRange as keyof typeof EMPLOYEE_RANGES] ??
                  tenant.employeeRange)
                : "—"}
            </Detail>
            <Detail label="Panel yetkilisi">{tenant.members} kişi</Detail>
            <Detail label="Kayıt">{dateFmt.format(new Date(tenant.createdAt))}</Detail>
          </dl>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <Link to={`/firmalar/${tenant.id}`} className={linkClass}>
              Firma profilini aç
            </Link>
            <Link to={`/firmalar/${tenant.id}/denetim`} className={linkClass}>
              Denetim kayıtlarını aç
            </Link>
          </div>

          {hq.permissions.has("hq.tenants.manage") && tenant.status !== "anonymized" && (
            <StatusForm tenant={tenant} />
          )}
          {hq.permissions.has("hq.tenants.transfer") && tenant.status !== "anonymized" && (
            <OwnerSection tenant={tenant} />
          )}
          {hq.permissions.has("hq.tenants.manage") && tenant.status === "anonymization_ready" && (
            <AnonymizeSection tenant={tenant} />
          )}

          <section className="flex flex-col gap-3">
            <h3 className="font-heading text-sm font-semibold">Durum geçmişi</h3>
            {events === null ? (
              <p className="text-sm text-foreground-muted">Yükleniyor…</p>
            ) : events.length === 0 ? (
              <p className="text-sm text-foreground-muted">
                Kayıttan bu yana durum elle değiştirilmedi.
              </p>
            ) : (
              <ol className="flex flex-col gap-3">
                {events.map((e) => (
                  <li key={e.id} className="rounded-card border border-border/70 px-4 py-3">
                    <p className="text-sm font-medium">
                      {e.event === "owner"
                        ? "Firma sahibi değişti"
                        : `${STATUS[e.from].label} → ${STATUS[e.to].label}`}
                      {e.trialEndsAt && (
                        <span className="font-normal text-foreground-muted">
                          {" "}
                          · {dateFmt.format(new Date(e.trialEndsAt))} tarihine kadar
                        </span>
                      )}
                    </p>
                    <p className="mt-1 text-sm text-foreground">{e.reason}</p>
                    <p className="mt-1 text-[0.8125rem] text-foreground-muted">
                      {e.actor} · {dateTimeFmt.format(new Date(e.at))}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      )}
    </Sheet>
  );
}

interface Candidate {
  employee_id: string;
  full_name: string;
  email: string;
}

/** Moves the firm to another employee when its owner cannot be reached (doc §5). */
function OwnerSection({ tenant }: { tenant: Tenant }) {
  const { refresh } = useHq();
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<Candidate[]>();
  const [employeeId, setEmployeeId] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ employee?: string; reason?: string }>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function show() {
    setEmployeeId("");
    setReason("");
    setErrors({});
    setAlert(null);
    setPeople(undefined);
    setOpen(true);
    const { data, error } = await supabase.rpc("hq_owner_candidates", { p_tenant_id: tenant.id });
    if (error) return setAlert("Çalışanlar yüklenemedi. Pencereyi kapatıp tekrar açın.");
    setPeople(data as Candidate[]);
  }

  async function submit() {
    const next = {
      employee: employeeId ? undefined : "Yeni sahibi seçin",
      reason: reason.trim().length < 3 ? "Gerekçe yazın (en az 3 karakter)" : undefined,
    };
    setErrors(next);
    if (next.employee || next.reason) return;
    setBusy(true);
    const { error } = await supabase.rpc("hq_transfer_owner", {
      p_tenant_id: tenant.id,
      p_employee_id: employeeId,
      p_reason: reason.trim(),
    });
    setBusy(false);
    if (error)
      return setAlert(
        error.code === "P0001"
          ? error.message
          : error.code === "42501"
            ? "Bu işlem için yetkiniz yok."
            : "Sahiplik devredilemedi. Tekrar deneyin.",
      );
    setOpen(false);
    refresh();
    toast.success("Firma sahibi değişti");
  }

  return (
    <Block
      title="Firma sahipliği"
      icon={ShieldCheck}
      note="Sahibe ulaşılamıyorsa kullanın. Normalde sahip, panelindeki Firma profili sayfasından kendisi devreder."
      bodyClassName={blockBodyClass}
    >
      <div className="flex justify-end">
        <Button variant="secondary" onClick={() => void show()}>
          Sahipliği devret
        </Button>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={(o) => !busy && setOpen(o)}
        title={`${tenant.name} firmasının sahibi değiştirilsin mi?`}
        points={[
          "Değişiklik hemen olur, yeni sahibin onayı beklenmez.",
          "“Firma Sahibi” rolü yeni sahibe geçer. Eski sahibin kartı ve diğer rolleri kalır.",
          "İkisine de e-posta gider. Gerekçe firmanın geçmişinde kalır.",
        ]}
        acknowledge="Talebin firmadan geldiğini doğruladım"
        confirmLabel="Sahipliği devret"
        busy={busy}
        onConfirm={() => void submit()}
      >
        <div className="flex flex-col gap-4">
          {alert && <Alert>{alert}</Alert>}
          <Field
            label="Yeni sahip"
            error={errors.employee}
            hint={
              people?.length === 0
                ? "Uygun kimse yok. Yeni sahibin aktif kartı ve e-postalı hesabı olmalı."
                : "Aktif kartı ve e-postalı hesabı olan çalışanlar listelenir."
            }
          >
            {(p) => (
              <Select value={employeeId} onValueChange={setEmployeeId} disabled={!people?.length}>
                <SelectTrigger {...p}>
                  <SelectValue placeholder="Bir çalışan seçin" />
                </SelectTrigger>
                <SelectContent>
                  {people?.map((c) => (
                    <SelectItem key={c.employee_id} value={c.employee_id}>
                      {c.full_name} ({c.email})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label="Gerekçe" error={errors.reason} hint="Geçmişte kalır. Kişi adı yazmayın.">
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                maxLength={500}
                placeholder="Örn. sahip işten ayrıldı, talep imzalı yazıyla geldi"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
        </div>
      </ConfirmDialog>
    </Block>
  );
}

const ANONYMIZE_ERRORS: Record<string, string> = {
  "42501": "Bu işlem için yetkiniz yok.",
  "22023": "Firmanın durumu veya adı değişmiş. Sayfayı yenileyip tekrar deneyin.",
  "55000": "Firmanın Polar aboneliği sürüyor. Önce aboneliği Polar'da sonlandırın.",
};

/** Deletes the firm's data for good (doc §14.3); offered only after 30 locked days. */
function AnonymizeSection({ tenant }: { tenant: Tenant }) {
  const { refresh } = useHq();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ name?: string; reason?: string }>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function show() {
    setName("");
    setReason("");
    setErrors({});
    setAlert(null);
    setOpen(true);
  }

  async function submit() {
    const next = {
      name: name.trim() === tenant.name.trim() ? undefined : "Firma adını aynen yazın",
      reason: reason.trim().length < 3 ? "Gerekçe yazın (en az 3 karakter)" : undefined,
    };
    setErrors(next);
    if (next.name || next.reason) return;
    setBusy(true);
    const { error } = await supabase.rpc("hq_anonymize_tenant", {
      p_tenant_id: tenant.id,
      p_confirm_name: name.trim(),
      p_reason: reason.trim(),
    });
    setBusy(false);
    if (error)
      return setAlert(
        ANONYMIZE_ERRORS[error.code] ?? "Firma anonimleştirilemedi, hiçbir veri silinmedi.",
      );
    setOpen(false);
    refresh();
    toast.success("Firma anonimleştirildi");
  }

  return (
    <section className="flex flex-col gap-4 rounded-card border border-danger/30 px-4 py-4">
      <div>
        <h3 className="font-heading text-sm font-semibold">Firmayı anonimleştir</h3>
        <p className="text-[0.8125rem] text-foreground-muted">
          30 günlük kilitli dönem doldu. Firmanın verisi kalıcı olarak silinir.
        </p>
      </div>
      <div className="flex justify-end">
        <Button variant="danger" onClick={show}>
          Anonimleştir…
        </Button>
      </div>
      <ConfirmDialog
        icon={<EyeOff />}
        open={open}
        onOpenChange={(o) => !busy && setOpen(o)}
        title={`${tenant.name} anonimleştirilsin mi?`}
        description="Bu işlem geri alınamaz."
        points={[
          "Personel, talepler, izinler, duyurular, evraklar ve kayıt bilgileri silinir.",
          "Başka firması olmayan kişilerin giriş hesapları silinir.",
          "Yüklenen dosyalar bir sonraki saatlik çalışmada silinir.",
          "Durum geçmişi ve ödeme bağlantısı kalır; firma adı ve adresi de kaldırılır.",
        ]}
        acknowledge="Firmanın istediği veri kopyası teslim edildi veya kopya istenmedi"
        confirmLabel="Kalıcı olarak anonimleştir"
        busy={busy}
        onConfirm={submit}
      >
        <div className="flex flex-col gap-4">
          {alert && <Alert>{alert}</Alert>}
          <Field
            label="Firma adı"
            error={errors.name}
            hint={`Onaylamak için "${tenant.name}" yazın.`}
          >
            {(p) => (
              <Input
                {...p}
                autoComplete="off"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field
            label="Gerekçe"
            error={errors.reason}
            hint="Geçmişte kalır. Kişi veya firma adı yazmayın."
          >
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                maxLength={500}
                placeholder="Örn. 30 günlük süre doldu, ödeme gelmedi"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
        </div>
      </ConfirmDialog>
    </section>
  );
}

type Action = "trial" | "active" | "locked";
const ACTIONS: Record<Action, string> = {
  trial: "Deneme süresini uzat",
  active: "Aktifleştir (havale ile ödeme)",
  locked: "Kilitle",
};

/** yyyy-mm-dd for <input type="date">, in local time. */
function isoDay(d: Date) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function StatusForm({ tenant }: { tenant: Tenant }) {
  const { refresh } = useHq();
  // Unlock = extend the trial or activate; the current status is never offered again (except trial).
  const choices = (Object.keys(ACTIONS) as Action[]).filter(
    (a) => a === "trial" || a !== tenant.status,
  );
  const [action, setAction] = useState<Action | "">("");
  const [until, setUntil] = useState(() => isoDay(new Date(Date.now() + 7 * DAY)));
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ until?: string; reason?: string }>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setAction("");
    setReason("");
    setErrors({});
    setAlert(null);
  }, [tenant.id, tenant.status]);

  async function submit() {
    if (!action) return;
    // End of the chosen day, local time.
    const ends = action === "trial" ? new Date(`${until}T23:59:59`) : null;
    const next = {
      until:
        ends && !(ends.getTime() > Date.now()) ? "Bugünden sonraki bir tarih seçin" : undefined,
      reason: reason.trim().length < 3 ? "Gerekçe yazın (en az 3 karakter)" : undefined,
    };
    setErrors(next);
    if (next.until || next.reason) return;
    setBusy(true);
    const { error } = await supabase.rpc("hq_set_tenant_status", {
      p_tenant_id: tenant.id,
      p_status: action,
      p_reason: reason.trim(),
      p_trial_ends_at: ends?.toISOString() ?? null,
    });
    setBusy(false);
    if (error)
      return setAlert(
        error.code === "42501"
          ? "Bu işlem için yetkiniz yok."
          : "Durum değiştirilemedi. Sayfayı yenileyip tekrar deneyin.",
      );
    refresh();
    toast.success(`${tenant.name}: ${STATUS[action].label}`);
  }

  return (
    <Block
      title="Durumu değiştir"
      icon={SlidersHorizontal}
      note="Değişiklik firmanın açık oturumlarına hemen uygulanır ve geçmişe gerekçesiyle yazılır."
      bodyClassName={blockBodyClass}
    >
      {alert && <Alert>{alert}</Alert>}
      <Field label="İşlem">
        {(p) => (
          <Select value={action} onValueChange={(v) => setAction(v as Action)}>
            <SelectTrigger {...p}>
              <SelectValue placeholder="Bir işlem seçin" />
            </SelectTrigger>
            <SelectContent>
              {choices.map((a) => (
                <SelectItem key={a} value={a}>
                  {ACTIONS[a]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
      {action === "trial" && (
        <Field label="Deneme bitişi" error={errors.until} hint="Seçilen günün sonunda biter.">
          {(p) => (
            <Input
              {...p}
              type="date"
              min={isoDay(new Date())}
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
          )}
        </Field>
      )}
      {action && (
        <>
          <Field label="Gerekçe" error={errors.reason}>
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                maxLength={500}
                placeholder={
                  action === "active"
                    ? "Örn. 12 Aralık tarihli havale alındı, dekont no 4821"
                    : action === "locked"
                      ? "Örn. iki ödeme hatırlatmasına yanıt yok"
                      : "Örn. satın alma onayı bekleniyor, bir hafta ek süre"
                }
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
          <div className="flex justify-end">
            <Button
              variant={action === "locked" ? "danger" : "primary"}
              disabled={busy}
              onClick={submit}
            >
              {busy ? "Kaydediliyor…" : ACTIONS[action]}
            </Button>
          </div>
        </>
      )}
    </Block>
  );
}
