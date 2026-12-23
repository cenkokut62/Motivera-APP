import {
  Alert,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@motivera/ui";
import { Layers, PencilLine, Plus, Trash2, UserRound } from "@motivera/ui/icons";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { Choose, Chips, type Option, Segment } from "./flow-editor/controls";
import { managerLabel, positionsBelow } from "./org-health";
import type { Named, OrgData, OrgPerson, Position } from "./organization";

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
  department: "Önce bu departmandaki pozisyonları ve ekipleri silin.",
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
    return `Bu adla bir ${NOUN[kind].toLocaleLowerCase("tr-TR")} zaten var.`;
  if (error.code === "23503") return IN_USE[kind];
  if (error.code === "P0001") return error.message;
  return "Değişiklik kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.";
}

export type NameEdit = {
  kind: Exclude<Kind, "position">;
  id?: string;
  parentId?: string;
  name: string;
  /** Department only: the head, edited next to the name. */
  managerId?: string | null;
};
export type Removal = { kind: Kind; id: string; name: string };

const PARENT_COLUMN = {
  organization: "tenant_id",
  location: "organization_id",
  department: "organization_id",
  team: "department_id",
} as const;

export function NameDialog({
  edit,
  people,
  tenantId,
  onClose,
  onSaved,
}: {
  edit: NameEdit | null;
  people: OrgPerson[];
  tenantId: string;
  onClose: () => void;
  onSaved: (kind: NameEdit["kind"], id: string) => void;
}) {
  const hasExpense = usePanel().features.has("expense");
  const [name, setName] = useState("");
  const [manager, setManager] = useState("");
  /** Monthly expense budget as typed; undefined until read, and then it is not shown or written. */
  const [budget, setBudget] = useState<string>();
  const [savedBudget, setSavedBudget] = useState("");
  const [budgetError, setBudgetError] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(edit?.name ?? "");
    setManager(edit?.managerId ?? "");
    setError(null);
    setBudget(undefined);
    if (edit?.kind !== "department" || !edit.id || !hasExpense) return;
    let live = true;
    supabase
      .from("department_budgets")
      .select("amount")
      .eq("department_id", edit.id)
      .maybeSingle()
      .then(({ data, error: e }) => {
        if (!live || e) return;
        setSavedBudget(data ? String(data.amount) : "");
        setBudget(data ? String(data.amount) : "");
      });
    return () => {
      live = false;
    };
  }, [edit, hasExpense]);
  if (!edit) return null;
  const noun = NOUN[edit.kind];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const value = name.trim();
    if (!value) return setError(`${noun} adını yazın`);
    if (value.length > 100) return setError("En fazla 100 karakter");
    const amount = Number(budget || 0);
    if (budget && !(amount > 0 && amount < 1e12))
      return setBudgetError("0'dan büyük bir tutar yazın ya da boş bırakın");
    setBusy(true);
    const table = supabase.from(TABLE[edit.kind]);
    const res = edit.id
      ? await table
          .update(
            // The head is only written when the select was shown (people loaded).
            edit.kind === "department" && people.length > 0
              ? { name: value, manager_employee_id: manager || null }
              : { name: value },
          )
          .eq("id", edit.id)
          .select("id")
          .single()
      : await table
          .insert({
            name: value,
            [PARENT_COLUMN[edit.kind]]: edit.kind === "organization" ? tenantId : edit.parentId,
          })
          .select("id")
          .single();
    if (!res.error && budget !== undefined && budget !== savedBudget) {
      const budgets = supabase.from("department_budgets");
      const { error: e } = budget
        ? await budgets.upsert(
            { tenant_id: tenantId, department_id: res.data.id, amount },
            { onConflict: "department_id,tenant_id" },
          )
        : await budgets.delete().eq("department_id", res.data.id);
      if (e) {
        setBusy(false);
        return setBudgetError("Bütçe kaydedilemedi. Tekrar deneyin.");
      }
    }
    setBusy(false);
    if (res.error) return setError(writeError(edit.kind, res.error));
    toast.success(edit.id ? `${noun} kaydedildi` : `${noun} eklendi`, { description: value });
    onSaved(edit.kind, res.data.id);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={edit.id ? PencilLine : Plus}
        title={
          !edit.id
            ? `${noun} ekle`
            : edit.kind === "department"
              ? "Departmanı düzenle"
              : `${noun} adını değiştir`
        }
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
          {edit.kind === "department" && edit.id && people.length > 0 && (
            <Field
              label="Müdürü kim?"
              hint="Akışta onayı departman müdürü veriyorsa talep bu kişiye gider."
            >
              {(p) => (
                <Select
                  value={manager || "none"}
                  onValueChange={(v) => setManager(v === "none" ? "" : v)}
                >
                  <SelectTrigger id={p.id}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Henüz yok</SelectItem>
                    {people.map((x) => (
                      <SelectItem key={x.id} value={x.id}>
                        {x.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          )}
          {budget !== undefined && (
            <Field
              label="Aylık masraf bütçesi (TL)"
              hint="O ay açılan bekleyen ve onaylanan masraf talepleri bu tutarı aşarsa departman müdürü de onaylar. Boşsa sınır yoktur."
              error={budgetError}
            >
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  value={budget}
                  onChange={(e) => {
                    setBudget(e.target.value);
                    setBudgetError(undefined);
                  }}
                />
              )}
            </Field>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

const PLACEHOLDER: Record<NameEdit["kind"], string> = {
  organization: "Kaya Tekstil Ankara",
  location: "İstanbul Merkez",
  department: "Satış",
  team: "Kurumsal Satış",
};

/** Add or edit a position as four plain questions. */
export function PositionDialog({
  edit,
  data,
  organizationId,
  onClose,
  onSaved,
}: {
  edit: Partial<Position> | null;
  data: OrgData | undefined;
  organizationId: string | undefined;
  onClose: () => void;
  onSaved: () => void;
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
    setName(edit?.name ?? "");
    setDepartmentId(edit?.department_id ?? "");
    setTeamId(edit?.team_id ?? NONE);
    setLocationId(edit?.location_id ?? NONE);
    setParentId(edit?.parent_position_id ?? NONE);
    setLimited(Boolean(edit?.headcount));
    setHeadcount(edit?.headcount ? String(edit.headcount) : "");
    setErrors({});
    setAlert(null);
  }, [edit]);
  if (!edit || !data) return null;

  const teams = data.teams.filter((t) => t.department_id === departmentId);
  const locations = data.locations.filter((l) => l.organization_id === organizationId);
  // Someone below this position cannot be its manager.
  const below = edit.id ? positionsBelow(data.positions, edit.id) : new Set<string>();
  const parents = data.positions.filter((p) => p.id !== edit.id && !below.has(p.id));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!edit) return;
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
    const fields = {
      headcount: count,
      name: value,
      team_id: teamId === NONE ? null : teamId,
      location_id: locationId === NONE ? null : locationId,
      parent_position_id: parentId === NONE ? null : parentId,
    };
    const { error: err } = edit.id
      ? await supabase.from("positions").update(fields).eq("id", edit.id)
      : await supabase.from("positions").insert({ ...fields, department_id: departmentId });
    setBusy(false);
    if (err) return setAlert(writeError("position", err));
    toast.success(edit.id ? "Pozisyon kaydedildi" : "Pozisyon eklendi", { description: value });
    onSaved();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={edit.id ? PencilLine : UserRound}
        title={edit.id ? "Pozisyonu düzenle" : "Pozisyon ekle"}
        description={
          edit.department_id
            ? data.departments.find((d) => d.id === edit.department_id)?.name
            : undefined
        }
        className="sm:max-w-lg"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" form="org-position-form" disabled={busy}>
              {busy ? "Kaydediliyor…" : edit.id ? "Kaydet" : "Ekle"}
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
          {!edit.department_id && (
            <Field label="Hangi departmanda?" error={errors.department}>
              {(p) => (
                <Choose
                  id={p.id}
                  value={departmentId}
                  placeholder="Departman seçin"
                  options={data.departments
                    .filter((d) => d.organization_id === organizationId)
                    .map((d) => [d.id, d.name])}
                  onChange={(v) => {
                    setDepartmentId(v);
                    setTeamId(NONE);
                  }}
                />
              )}
            </Field>
          )}
          <Field
            label="Kime bağlı?"
            hint="Bu görevdeki kişinin yöneticisi, seçtiğiniz görevdeki kişidir."
          >
            {(p) => (
              <Choose
                id={p.id}
                value={parentId}
                options={[
                  [NONE, "Kimseye, en üstte"],
                  ...parents.map((x): Option => [x.id, managerLabel(data, x)]),
                ]}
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
  open,
  organization,
  existing,
  tenantId,
  tenantName,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** Missing right after signup: the dialog then asks its name first. */
  organization: Named | undefined;
  existing: string[];
  tenantId: string;
  tenantName: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [orgName, setOrgName] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [own, setOwn] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  /** Made by a first try whose departments failed; the second try must not make another one. */
  const madeOrg = useRef<string>(undefined);
  useEffect(() => {
    if (!open) return;
    setOrgName(tenantName);
    setPicked([]);
    setOwn("");
    setError(undefined);
    madeOrg.current = undefined;
  }, [open, tenantName]);
  if (!open) return null;

  const same = (a: string, b: string) =>
    a.toLocaleLowerCase("tr-TR") === b.toLocaleLowerCase("tr-TR");
  const offered = COMMON_DEPARTMENTS.filter((d) => !existing.some((e) => same(d, e)));

  /** The list with what is typed; false when the typed name cannot be used. */
  function withOwn(): string[] | false {
    const value = own.trim();
    if (!value) return picked;
    if (existing.some((e) => same(e, value))) {
      setError(`“${value}” zaten var`);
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
    const { error: err } = await supabase
      .from("departments")
      .insert(names.map((name) => ({ name, organization_id: id })));
    setBusy(false);
    if (err) return setError(writeError("department", err));
    toast.success(names.length > 1 ? `${names.length} departman eklendi` : "Departman eklendi", {
      description: names.join(", "),
    });
    onSaved();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Layers}
        title={organization ? "Departman ekle" : "Yapınızı kurun"}
        description={
          organization
            ? "Birden çok departmanı tek seferde ekleyebilirsiniz."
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
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Hangi departmanlarınız var?</p>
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
  onClose,
  onRemoved,
}: {
  target: Removal | null;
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
      description={`“${target.name}”`}
      points={
        target.kind === "position"
          ? [
              "Pozisyon şemadan silinir.",
              "Ona bağlı pozisyonlar en üst pozisyon olur; yöneticilerini yeniden seçmeniz gerekir.",
              "Bu işlem geri alınamaz.",
            ]
          : [`${noun} silinir.`, "Bu işlem geri alınamaz."]
      }
      confirmLabel={DELETE_LABEL[target.kind]}
      busy={busy}
      onConfirm={remove}
    >
      {alert && <Alert className="mt-3">{alert}</Alert>}
    </ConfirmDialog>
  );
}
