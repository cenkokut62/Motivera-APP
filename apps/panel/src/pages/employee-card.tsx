import {
  Alert,
  Avatar,
  Badge,
  Button,
  Field,
  Input,
  Page,
  PhoneInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  toast,
} from "@motivera/ui";
import { ArrowLeft, Camera, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { type PanelState, usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import {
  type CardData,
  type Ctx,
  EMPLOYEE_KEYS,
  type Form,
  type Key,
  NONE,
  PERSONAL_KEYS,
  SECTIONS,
  STATUS,
  type Spec,
  UUID,
  fullName,
  isPersonal,
  positionOf,
  toForm,
  validate,
} from "./employee-form";
import { avatarUrls } from "./employees";
import { loadOrg } from "./organization";

function saveError(error: { code?: string; message: string }) {
  if (error.code === "23505")
    return error.message.includes("phone")
      ? "Bu cep telefonu başka bir personelde kayıtlı."
      : "Bu sicil numarası başka bir personelde kayıtlı.";
  if (error.code === "23503") return "Seçilen lokasyon pozisyonun organizasyonunda değil.";
  if (error.code === "P0001" || error.code === "23502") return error.message;
  if (error.code === "42501") return "Bu işlem için yetkiniz yok.";
  return "Kaydedilemedi. Bilgileri kontrol edip tekrar deneyin.";
}

/** Square 256 px photo, encoded in the browser (no image transforms on the free plan). */
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  canvas
    .getContext("2d")!
    .drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
  // Browsers that cannot encode WebP (Safari) return PNG; the path follows the real type.
  return new Promise((ok, fail) =>
    canvas.toBlob((b) => (b ? ok(b) : fail(new Error("encode"))), "image/webp", 0.85),
  );
}

async function saveAvatar(
  tenantId: string,
  employeeId: string,
  blob: Blob | null,
  old: string | null,
) {
  let path: string | null = null;
  if (blob) {
    path = `${tenantId}/${employeeId}.${blob.type === "image/webp" ? "webp" : "png"}`;
    const up = await supabase.storage
      .from("avatars")
      .upload(path, blob, { upsert: true, contentType: blob.type });
    if (up.error) throw up.error;
  }
  const { error } = await supabase
    .from("employees")
    .update({ avatar_path: path })
    .eq("id", employeeId);
  if (error) throw error;
  if (old && old !== path) await supabase.storage.from("avatars").remove([old]);
}

async function loadCard(panel: PanelState, id: string | undefined): Promise<CardData | null> {
  const t = panel.tenantId;
  const [org, people] = await Promise.all([
    loadOrg(t, false),
    supabase
      .from("employees")
      .select("id, first_name, last_name, status")
      .eq("tenant_id", t)
      .order("first_name"),
  ]);
  if (people.error) throw people.error;
  const base = { personal: null, people: people.data ?? [], manager: null, org };
  if (!id) return { ...base, employee: null };
  if (!UUID.test(id)) return null;
  const [employee, personal, manager] = await Promise.all([
    supabase.from("employees").select("*").eq("id", id).maybeSingle(),
    panel.permissions.has("employees.personal.view")
      ? supabase.from("employee_personal").select("*").eq("employee_id", id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase
      .from("employee_managers")
      .select("manager_employee_id, source")
      .eq("employee_id", id)
      .maybeSingle(),
  ]);
  const failed = [employee, personal, manager].find((r) => r.error);
  if (failed) throw failed.error;
  if (!employee.data) return null;
  const path = employee.data.avatar_path as string | null;
  const urls = await avatarUrls(path ? [path] : []);
  return {
    ...base,
    employee: employee.data,
    personal: personal.data,
    manager: manager.data,
    avatarUrl: path ? urls.get(path) : undefined,
  };
}

/** /:slug/personel/:employeeId and /:slug/personel/yeni — the personnel card (doc §6). */
export function EmployeeCardPage() {
  const panel = usePanel();
  const { employeeId } = useParams();
  const [data, setData] = useState<CardData | null | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadCard(panel, employeeId).then(
      (d) => {
        if (cancelled) return;
        setData(d);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows on every personnel or structure change in the tenant
  }, [panel, employeeId]);

  return <EmployeeCardView panel={panel} data={data} failed={failed} />;
}

/** The card itself; the dev preview renders it with sample data. */
export function EmployeeCardView({
  panel,
  data,
  failed,
}: {
  panel: PanelState;
  /** undefined while loading, null when the employee is not there (or not visible). */
  data: CardData | null | undefined;
  failed?: boolean;
}) {
  const navigate = useNavigate();
  const listUrl = `/${panel.slug}/personel`;
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setForm(data ? toForm(data) : null);
    setErrors({});
    setAlert(null);
  }, [data]);

  const back = (
    <Button variant="ghost" asChild>
      <Link to={listUrl}>
        <ArrowLeft />
        Personel listesi
      </Link>
    </Button>
  );
  if (failed)
    return (
      <Page title="Personel kartı" actions={back} width="narrow">
        <Alert title="Personel kartı yüklenemedi">
          Bağlantınızı kontrol edip sayfayı yenileyin.
        </Alert>
      </Page>
    );
  if (data === null)
    return (
      <Page title="Personel bulunamadı" actions={back} width="narrow">
        <Alert tone="info">Bu kayıt yok ya da görme yetkiniz yok.</Alert>
      </Page>
    );
  if (!data || !form)
    return (
      <Page title="Personel kartı" actions={back} width="narrow">
        <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      </Page>
    );

  const can = (k: Parameters<typeof panel.permissions.has>[0]) => panel.permissions.has(k);
  const employee = data.employee;
  const isNew = !employee;
  const ctx: Ctx = { form, data, isNew };
  if (isNew && !can("employees.create"))
    return (
      <Page title="Personel ekle" actions={back} width="narrow">
        <Alert tone="info">Personel eklemek için yetkiniz yok.</Alert>
      </Page>
    );
  const visible = (k: Key) => {
    const spec = SECTIONS.flatMap((s) => s.fields).find((x) => x.key === k);
    if (spec?.show && !spec.show(ctx)) return false;
    return !isPersonal(k) || isNew || can("employees.personal.view");
  };
  const editable = (k: Key) =>
    isNew ? true : isPersonal(k) ? can("employees.personal.edit") : can("employees.edit");
  const canSave = isNew || can("employees.edit") || can("employees.personal.edit");
  const name = isNew ? "Yeni personel" : fullName(form);
  const position = positionOf(ctx);
  const department = data.org.departments.find((d) => d.id === position?.department_id);
  const status = STATUS[form.status];
  const ambiguous = !isNew && data.manager?.source === "ambiguous" && !form.manager_employee_id;

  function set(k: Key, v: string) {
    setForm((f) => {
      if (!f) return f;
      const next = { ...f, [k]: v };
      // A new position may be in another organization: its own location no longer fits.
      if (k === "position_id") next.location_id = "";
      return next;
    });
    setErrors((e) => ({ ...e, [k]: undefined }));
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    let blob: Blob;
    try {
      blob = await shrink(file);
    } catch {
      return toast.error("Bu dosya açılamadı", { description: "JPEG, PNG veya WebP seçin." });
    }
    if (isNew) return setPhoto({ blob, url: URL.createObjectURL(blob) });
    try {
      await saveAvatar(panel.tenantId, employee.id, blob, employee.avatar_path);
      toast.success("Fotoğraf güncellendi");
      panel.refresh();
    } catch {
      toast.error("Fotoğraf yüklenemedi", { description: "Tekrar deneyin." });
    }
  }

  async function removePhoto() {
    if (isNew) return setPhoto(null);
    try {
      await saveAvatar(panel.tenantId, employee.id, null, employee.avatar_path);
      toast.success("Fotoğraf kaldırıldı");
      panel.refresh();
    } catch {
      toast.error("Fotoğraf kaldırılamadı", { description: "Tekrar deneyin." });
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    const found = validate(form, visible, isNew);
    setErrors(found);
    if (Object.keys(found).length) {
      // The first wrong field may be far below; take the user there.
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
      return setAlert("İşaretli alanları kontrol edin.");
    }
    const initial = toForm(data!);
    const value = (k: Key) => {
      const v = form[k].trim();
      return v === "" ? null : k === "children_count" ? Number(v) : v;
    };
    const pick = (keys: readonly Key[]) =>
      Object.fromEntries(
        keys
          .filter((k) => visible(k) && (isNew || form[k] !== initial[k]))
          .map((k) => [k, value(k)]),
      );
    setBusy(true);
    setAlert(null);
    if (isNew) {
      const { data: id, error } = await supabase.rpc("create_employee", {
        p_employee: pick(EMPLOYEE_KEYS),
        p_personal: pick(PERSONAL_KEYS),
      });
      if (error) {
        setBusy(false);
        return setAlert(saveError(error));
      }
      if (photo)
        await saveAvatar(panel.tenantId, id as string, photo.blob, null).catch(() =>
          toast.error("Fotoğraf yüklenemedi", { description: "Kartta tekrar deneyin." }),
        );
      setBusy(false);
      toast.success("Personel eklendi", { description: name });
      panel.refresh();
      return navigate(`${listUrl}/${id as string}`, { replace: true });
    }
    const work = can("employees.edit") ? pick(EMPLOYEE_KEYS) : {};
    const personal = can("employees.personal.edit") ? pick(PERSONAL_KEYS) : {};
    for (const [table, fields, key] of [
      ["employees", work, "id"],
      ["employee_personal", personal, "employee_id"],
    ] as const) {
      if (Object.keys(fields).length === 0) continue;
      const { error } = await supabase.from(table).update(fields).eq(key, employee.id);
      if (error) {
        setBusy(false);
        return setAlert(saveError(error));
      }
    }
    setBusy(false);
    toast.success("Personel kartı kaydedildi", { description: name });
    panel.refresh();
  }

  const avatarSrc = photo?.url ?? (isNew ? undefined : data.avatarUrl);
  const hasPhoto = Boolean(photo || employee?.avatar_path);
  const canPhoto = isNew || can("employees.edit");

  return (
    <Page
      title={name}
      width="narrow"
      description={
        position ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            {position.name}
            {department && ` · ${department.name}`}
            {status && !isNew && (
              <Badge tone={status.tone} dot>
                {status.label}
              </Badge>
            )}
          </span>
        ) : (
          "Zorunlu alanlar: ad, soyad, sicil no, pozisyon, işe giriş tarihi, sözleşme tipi ve cep telefonu."
        )
      }
      actions={back}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-6">
        {alert && <Alert>{alert}</Alert>}
        <div className="flex items-center gap-4">
          <Avatar name={isNew ? "?" : name} id={employee?.id ?? "new"} size={72} src={avatarSrc} />
          {canPhoto && (
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => {
                  void pickPhoto(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => fileRef.current?.click()}
              >
                <Camera />
                {hasPhoto ? "Fotoğrafı değiştir" : "Fotoğraf yükle"}
              </Button>
              {hasPhoto && (
                <Button type="button" variant="ghost" size="sm" onClick={() => void removePhoto()}>
                  <Trash2 />
                  Kaldır
                </Button>
              )}
            </div>
          )}
        </div>

        {SECTIONS.map((section) => {
          const fields = section.fields.filter((x) => visible(x.key));
          if (fields.length === 0) return null;
          return (
            <section
              key={section.title}
              aria-labelledby={`sec-${section.title}`}
              className="rounded-card border border-border bg-background p-5 sm:p-6"
            >
              <h2
                id={`sec-${section.title}`}
                className="mb-4 font-heading text-base font-semibold tracking-[-0.01em]"
              >
                {section.title}
              </h2>
              {section.title === "Organizasyon" && ambiguous && (
                <Alert tone="info" title="Yönetici belirsiz" className="mb-4">
                  Bağlı olduğu pozisyonda kimse yok ya da birden çok kişi var. Doğrudan yönetici
                  seçin.
                </Alert>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                {fields.map((x) => (
                  <Field
                    key={x.key}
                    label={x.required ? x.label : `${x.label} (isteğe bağlı)`}
                    hint={x.hint}
                    error={errors[x.key]}
                    className={cn(x.wide && "sm:col-span-2")}
                  >
                    {(p) => renderControl(x, p, ctx, set, !editable(x.key))}
                  </Field>
                ))}
              </div>
            </section>
          );
        })}

        {canSave && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" asChild>
              <Link to={listUrl}>Vazgeç</Link>
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Kaydediliyor…" : isNew ? "Personeli ekle" : "Kaydet"}
            </Button>
          </div>
        )}
      </form>
    </Page>
  );
}

function renderControl(
  x: Spec,
  p: { id: string; "aria-invalid": boolean; "aria-describedby"?: string },
  c: Ctx,
  set: (k: Key, v: string) => void,
  disabled: boolean,
) {
  const value = c.form[x.key];
  if (x.kind === "phone")
    return <PhoneInput {...p} disabled={disabled} value={value} onChange={(v) => set(x.key, v)} />;
  if (x.kind === "select") {
    const options = x.options?.(c) ?? [];
    return (
      <Select
        value={value || NONE}
        onValueChange={(v) => set(x.key, v === NONE ? "" : v)}
        disabled={disabled}
      >
        <SelectTrigger {...p}>
          <SelectValue placeholder="Seçin" />
        </SelectTrigger>
        <SelectContent>
          {x.none ? (
            <SelectItem value={NONE}>{x.none(c)}</SelectItem>
          ) : (
            !value && (
              <SelectItem value={NONE} disabled>
                Seçin
              </SelectItem>
            )
          )}
          {options.map(([v, label]) => (
            <SelectItem key={v} value={v}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  return (
    <Input
      {...p}
      disabled={disabled}
      type={x.kind === "date" ? "date" : x.kind === "email" ? "email" : "text"}
      inputMode={x.kind === "number" || x.key === "leave_reason" ? "numeric" : undefined}
      maxLength={x.max}
      value={value}
      onChange={(e) => {
        const v = e.target.value;
        set(
          x.key,
          x.kind === "number" || x.key === "leave_reason"
            ? v.replace(/\D/g, "")
            : x.key === "nationality"
              ? v.toUpperCase()
              : v,
        );
      }}
    />
  );
}
