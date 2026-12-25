import {
  Alert,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  toast,
} from "@motivera/ui";
import { Layers, PencilLine, Plus, Trash2, UserRound } from "@motivera/ui/icons";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { Choose, Chips, type Option, Segment } from "./flow-editor/controls";
import { managerOptions } from "./org-health";
import type { Named, OrgData } from "./organization";

export type Kind = "organization" | "location" | "department" | "team" | "position";
const TABLE = {
  organization: "organizations",
  location: "locations",
  department: "departments",
  team: "teams",
  position: "positions",
} as const;
export const NOUN: Record<Kind, string> = {
  organization: "Şirket",
  location: "Lokasyon",
  department: "Departman",
  team: "Ekip",
  position: "Pozisyon",
};
// What still points at a record when the database refuses to delete it (23503).
const IN_USE: Record<Kind, string> = {
  organization: "Önce bu şirketteki departmanları ve lokasyonları silin.",
  location: "Bu lokasyonda pozisyon var. Önce pozisyonların lokasyonunu değiştirin.",
  department:
    "Önce altındaki departmanları başka yere taşıyın, içindeki pozisyonları ve ekipleri silin.",
  team: "Bu ekipte pozisyon var. Önce pozisyonların ekibini değiştirin.",
  position: "Bu pozisyonda personel var. Önce personelin pozisyonunu değiştirin.",
};
const DELETE_LABEL: Record<Kind, string> = {
  organization: "Şirketi sil",
  location: "Lokasyonu sil",
  department: "Departmanı sil",
  team: "Ekibi sil",
  position: "Pozisyonu sil",
};
const NONE = "none";

export function writeError(kind: Kind, error: { code?: string; message: string }) {
  if (error.code === "23505")
    return `${kind === "department" || kind === "location" ? "Bu şirkette bu" : "Bu"} adla bir ${NOUN[kind].toLocaleLowerCase("tr-TR")} zaten var.`;
  if (error.code === "23503") return IN_USE[kind];
  if (error.code === "P0001") return error.message;
  return "Değişiklik kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.";
}

export type NameEdit = {
  /** Departments and positions are edited beside the chart. */
  kind: Exclude<Kind, "position" | "department">;
  id?: string;
  parentId?: string;
  name: string;
};
export type Removal = { kind: Kind; id: string; name: string };

const PARENT_COLUMN = {
  organization: "tenant_id",
  location: "organization_id",
  team: "department_id",
} as const;

export function NameDialog({
  edit,
  company,
  tenantId,
  onClose,
  onSaved,
}: {
  edit: NameEdit | null;
  company: string | undefined;
  tenantId: string;
  onClose: () => void;
  onSaved: (kind: NameEdit["kind"], id: string) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(edit?.name ?? "");
    setError(null);
  }, [edit]);
  if (!edit) return null;
  const noun = NOUN[edit.kind];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const value = name.trim();
    if (!value) return setError(`${noun} adını yazın`);
    if (value.length > 100) return setError("En fazla 100 karakter");
    setBusy(true);
    const table = supabase.from(TABLE[edit.kind]);
    const res = edit.id
      ? await table.update({ name: value }).eq("id", edit.id).select("id").single()
      : await table
          .insert({
            name: value,
            [PARENT_COLUMN[edit.kind]]: edit.kind === "organization" ? tenantId : edit.parentId,
          })
          .select("id")
          .single();
    setBusy(false);
    if (res.error) return setError(writeError(edit.kind, res.error));
    toast.success(edit.id ? `${noun} kaydedildi` : `${noun} eklendi`, { description: value });
    onSaved(edit.kind, res.data.id);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={edit.id ? PencilLine : Plus}
        title={edit.id ? `${noun} adını değiştir` : `${noun} ekle`}
        description={edit.kind === "organization" ? undefined : company}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" form="org-name-form" disabled={busy}>
              {busy ? "Kaydediliyor…" : edit.id ? "Kaydet" : "Ekle"}
            </Button>
          </>
        }
      >
        <form id="org-name-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label={`${noun} adı ne?`} error={error ?? undefined}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={100}
                value={name}
                placeholder={PLACEHOLDER[edit.kind]}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const PLACEHOLDER: Record<NameEdit["kind"], string> = {
  organization: "Kaya Tekstil Ankara",
  location: "İstanbul Merkez",
  team: "Kurumsal Satış",
};

/** Add a position as a few plain questions; later changes are made beside the chart. */
export function PositionDialog({
  adding,
  data,
  company,
  onClose,
  onSaved,
}: {
  adding: { departmentId: string } | null;
  data: OrgData | undefined;
  company: Named | undefined;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [teamId, setTeamId] = useState(NONE);
  const [locationId, setLocationId] = useState(NONE);
  const [parentId, setParentId] = useState(NONE);
  const [limited, setLimited] = useState(false);
  const [headcount, setHeadcount] = useState("");
  const [errors, setErrors] = useState<{ name?: string; department?: string; headcount?: string }>(
    {},
  );
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName("");
    setDepartmentId(adding?.departmentId ?? "");
    setTeamId(NONE);
    setLocationId(NONE);
    setParentId(NONE);
    setLimited(false);
    setHeadcount("");
    setErrors({});
    setAlert(null);
  }, [adding]);
  if (!adding || !data || !company) return null;

  const teams = data.teams.filter((t) => t.department_id === departmentId);
  const locations = data.locations.filter((l) => l.organization_id === company.id);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = name.trim();
    const count = limited ? Number(headcount) : null;
    const next = {
      name: value ? undefined : "Pozisyon adını yazın",
      department: departmentId ? undefined : "Departmanı seçin",
      headcount:
        count === null || (Number.isInteger(count) && count >= 1 && count <= 10000)
          ? undefined
          : "1 ile 10.000 arasında bir sayı yazın",
    };
    setErrors(next);
    if (next.name || next.department || next.headcount) return;
    setBusy(true);
    const { data: made, error: err } = await supabase
      .from("positions")
      .insert({
        department_id: departmentId,
        headcount: count,
        name: value,
        team_id: teamId === NONE ? null : teamId,
        location_id: locationId === NONE ? null : locationId,
        parent_position_id: parentId === NONE ? null : parentId,
      })
      .select("id")
      .single();
    setBusy(false);
    if (err) return setAlert(writeError("position", err));
    toast.success("Pozisyon eklendi", { description: value });
    onSaved(made.id);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={UserRound}
        title="Pozisyon ekle"
        description={company.name}
        className="sm:max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" form="org-position-form" disabled={busy}>
              {busy ? "Kaydediliyor…" : "Ekle"}
            </Button>
          </>
        }
      >
        <form id="org-position-form" onSubmit={submit} noValidate className="flex flex-col gap-5">
          {alert && <Alert>{alert}</Alert>}
          <Field
            label="Görevin adı ne?"
            hint="Kişinin değil, yaptığı işin adı. Aynı işi yapan herkes tek pozisyondadır."
            error={errors.name}
          >
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={100}
                placeholder="Örn. Saha Satış Uzmanı"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label="Hangi departmanda?" error={errors.department}>
            {(p) => (
              <Choose
                id={p.id}
                value={departmentId}
                placeholder="Departman seçin"
                options={data.departments
                  .filter((d) => d.organization_id === company.id)
                  .map((d) => [d.id, d.name])}
                onChange={(v) => {
                  setDepartmentId(v);
                  setTeamId(NONE);
                }}
              />
            )}
          </Field>
          <Field
            label="Kime bağlı?"
            hint="Bu görevdeki kişinin yöneticisi, seçtiğiniz görevdeki kişidir."
          >
            {(p) => (
              <Choose
                id={p.id}
                value={parentId}
                options={[[NONE, "Kimseye, en üstte"], ...managerOptions(data, company.id)]}
                onChange={setParentId}
              />
            )}
          </Field>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Bu görevde kaç kişi çalışacak?</p>
            <Segment
              label="Bu görevde kaç kişi çalışacak?"
              value={limited ? "count" : "any"}
              options={[
                ["any", "Sınır yok"],
                ["count", "Belirli sayıda"],
              ]}
              onChange={(v) => setLimited(v === "count")}
            />
            {limited && (
              <Field
                label="Kişi sayısı"
                hint="Eksik kalan yerler açık kadro olarak görünür."
                error={errors.headcount}
              >
                {(p) => (
                  <Input
                    {...p}
                    inputMode="numeric"
                    placeholder="Örn. 4"
                    className="max-w-32"
                    value={headcount}
                    onChange={(e) => setHeadcount(e.target.value.replace(/\D/g, ""))}
                  />
                )}
              </Field>
            )}
          </div>
          {(teams.length > 0 || locations.length > 0) && (
            <div className="grid gap-4 sm:grid-cols-2">
              {teams.length > 0 && (
                <Field label="Hangi ekipte?">
                  {(p) => (
                    <Choose
                      id={p.id}
                      value={teamId}
                      options={[[NONE, "Ekip yok"], ...teams.map((t): Option => [t.id, t.name])]}
                      onChange={setTeamId}
                    />
                  )}
                </Field>
              )}
              {locations.length > 0 && (
                <Field label="Nerede çalışacak?">
                  {(p) => (
                    <Choose
                      id={p.id}
                      value={locationId}
                      options={[
                        [NONE, "Belirtilmedi"],
                        ...locations.map((l): Option => [l.id, l.name]),
                      ]}
                      onChange={setLocationId}
                    />
                  )}
                </Field>
              )}
            </div>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

const COMMON_DEPARTMENTS = [
  "Yönetim",
  "İnsan Kaynakları",
  "Muhasebe ve Finans",
  "Satış",
  "Pazarlama",
  "Satın Alma",
  "Üretim",
  "Depo ve Lojistik",
  "Bilgi Teknolojileri",
  "Müşteri Hizmetleri",
  "Kalite",
  "İdari İşler",
];

/** Several departments at once: tick the usual ones or type your own. The first time it also opens the organization. */
export function DepartmentsDialog({
  adding,
  organization,
  existing,
  tenantId,
  tenantName,
  onClose,
  onSaved,
}: {
  /** Open with the department the new ones go under; "" for none. */
  adding: { parentId: string } | null;
  /** Missing right after signup: the dialog then asks its name first. */
  organization: Named | undefined;
  existing: Named[];
  tenantId: string;
  tenantName: string;
  onClose: () => void;
  onSaved: (ids: string[]) => void;
}) {
  const [orgName, setOrgName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [own, setOwn] = useState("");
  const [parentId, setParentId] = useState(NONE);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // The sector's list from HQ; the general one when the firm named no sector.
  const [suggested, setSuggested] = useState<readonly string[]>(COMMON_DEPARTMENTS);
  useEffect(() => {
    void supabase
      .from("tenant_profiles")
      .select("sector")
      .eq("tenant_id", tenantId)
      .then(async ({ data }) => {
        const sector = data?.[0]?.sector;
        if (!sector) return;
        const list = await supabase.from("sector_departments").select("names").eq("sector", sector);
        if (list.data?.[0]) setSuggested(list.data[0].names);
      });
  }, [tenantId]);
  /** Made by a first try whose departments failed; the second try must not make another one. */
  const madeOrg = useRef<string>(undefined);
  useEffect(() => {
    if (!adding) return;
    setParentId(adding.parentId || NONE);
    setOrgName(tenantName);
    setPicked([]);
    setOwn("");
    setError(undefined);
    madeOrg.current = undefined;
  }, [adding, tenantName]);
  if (!adding) return null;

  const same = (a: string, b: string) =>
    a.toLocaleLowerCase("tr-TR") === b.toLocaleLowerCase("tr-TR");
  const offered = suggested.filter((d) => !existing.some((e) => same(d, e.name)));

  /** The list with what is typed; false when the typed name cannot be used. */
  function withOwn(): string[] | false {
    const value = own.trim();
    if (!value) return picked;
    if (existing.some((e) => same(e.name, value))) {
      setError(`Bu şirkette “${value}” zaten var`);
      return false;
    }
    return picked.some((p) => same(p, value)) ? picked : [...picked, value];
  }
  function addOwn() {
    const next = withOwn();
    if (!next) return;
    setPicked(next);
    setOwn("");
    setError(undefined);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const names = withOwn();
    if (!names) return;
    if (!names.length) return setError("En az bir departman seçin ya da yazın");
    if (!organization && !orgName.trim()) return setError("Şirket adını yazın");
    setBusy(true);
    let id = organization?.id ?? madeOrg.current;
    if (!id) {
      const made = await supabase
        .from("organizations")
        .insert({ tenant_id: tenantId, name: orgName.trim() })
        .select("id")
        .single();
      if (made.error) {
        setBusy(false);
        return setError(writeError("organization", made.error));
      }
      id = madeOrg.current = made.data.id as string;
    }
    const { data: made, error: err } = await supabase
      .from("departments")
      .insert(
        names.map((name) => ({
          name,
          organization_id: id,
          parent_department_id: parentId === NONE ? null : parentId,
        })),
      )
      .select("id");
    setBusy(false);
    if (err) return setError(writeError("department", err));
    toast.success(names.length > 1 ? `${names.length} departman eklendi` : "Departman eklendi", {
      description: names.join(", "),
    });
    onSaved(made.map((d) => d.id as string));
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Layers}
        title={organization ? "Departman ekle" : "Yapınızı kurun"}
        description={
          organization
            ? organization.name
            : "Departmanlarınızı seçin. Pozisyonları ve kişileri sonra eklersiniz."
        }
        className="sm:max-w-xl"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" form="org-departments-form" disabled={busy}>
              {busy
                ? "Ekleniyor…"
                : picked.length > 1
                  ? `${picked.length} departmanı ekle`
                  : "Ekle"}
            </Button>
          </>
        }
      >
        <form
          id="org-departments-form"
          onSubmit={submit}
          noValidate
          className="flex flex-col gap-5"
        >
          {!organization && (
            <Field label="Şirketinizin adı ne?">
              {(p) => (
                <Input
                  {...p}
                  maxLength={100}
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                />
              )}
            </Field>
          )}
          {organization && existing.length > 0 && (
            <Field
              label="Neyin altına eklensin?"
              hint="Birden çok departman seçerseniz hepsi buraya eklenir. Sonra şemada taşıyabilirsiniz."
            >
              {(p) => (
                <Choose
                  id={p.id}
                  value={parentId}
                  options={[
                    [NONE, `Doğrudan ${organization.name}`],
                    ...existing.map((d): Option => [d.id, d.name]),
                  ]}
                  onChange={setParentId}
                />
              )}
            </Field>
          )}
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Hangi departmanlar?</p>
            <Chips
              label="Departmanlar"
              options={offered.map((d) => [d, d])}
              value={picked}
              onChange={(v) => {
                setPicked(v);
                setError(undefined);
              }}
            />
          </div>
          <Field label="Listede yok mu?" error={error}>
            {(p) => (
              <div className="flex gap-2">
                <Input
                  {...p}
                  maxLength={100}
                  placeholder="Örn. İhracat"
                  value={own}
                  onChange={(e) => {
                    setOwn(e.target.value);
                    setError(undefined);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || !own.trim()) return;
                    e.preventDefault();
                    addOwn();
                  }}
                />
                <Button type="button" variant="secondary" disabled={!own.trim()} onClick={addOwn}>
                  <Plus />
                  Listeye ekle
                </Button>
              </div>
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RemoveDialog({
  target,
  company,
  onClose,
  onRemoved,
}: {
  target: Removal | null;
  company: string | undefined;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  useEffect(() => setAlert(null), [target]);
  if (!target) return null;
  const noun = NOUN[target.kind];

  async function remove() {
    if (!target) return;
    setBusy(true);
    const { error } = await supabase.from(TABLE[target.kind]).delete().eq("id", target.id);
    setBusy(false);
    if (error) return setAlert(writeError(target.kind, error));
    toast.success(`“${target.name}” silindi`);
    onRemoved();
  }

  return (
    <ConfirmDialog
      icon={<Trash2 />}
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${noun} silinsin mi?`}
      description={
        target.kind === "organization" || !company
          ? `“${target.name}”`
          : `“${target.name}”, ${company}`
      }
      points={
        target.kind === "position"
          ? [
              "Pozisyon şemadan silinir.",
              "Ona bağlı pozisyonlar en üst pozisyon olur; yöneticilerini yeniden seçmeniz gerekir.",
              "Bu işlem geri alınamaz.",
            ]
          : [
              `${noun} yalnızca boşsa silinir. Doluysa hiçbir şey değişmez, önce ne yapacağınız burada yazar.`,
              "Bu işlem geri alınamaz.",
            ]
      }
      confirmLabel={DELETE_LABEL[target.kind]}
      busy={busy}
      onConfirm={remove}
    >
      {alert && <Alert className="mt-3">{alert}</Alert>}
    </ConfirmDialog>
  );
}
