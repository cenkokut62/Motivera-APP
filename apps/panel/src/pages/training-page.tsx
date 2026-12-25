import {
  Badge,
  Block,
  Button,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Page,
  Row,
  Rows,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { GraduationCap } from "@motivera/ui/icons";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

interface Training {
  id: string;
  name: string;
  valid_months: number | null;
}
interface TrainingRecord {
  id: string;
  completed_on: string;
  expires_on: string | null;
  employee_id: string;
  training_id: string;
  employees: { first_name: string; last_name: string } | null;
}
interface Person {
  id: string;
  first_name: string;
  last_name: string;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });
const day = (v: string) => dateFmt.format(new Date(`${v}T00:00:00`));
const inDays = (days: number) => new Date(Date.now() + days * 864e5).toLocaleDateString("sv-SE");

/** The latest record of each person and training: a renewed certificate replaces the old one on screen. */
function latest(records: TrainingRecord[]) {
  const seen = new Set<string>();
  return records.filter((r) => {
    const key = `${r.employee_id}:${r.training_id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** /:slug/egitimler — trainings, who took them and which certificates run out. */
export function TrainingPage() {
  const panel = usePanel();
  const canEdit = panel.permissions.has("employees.training.edit");
  const [trainings, setTrainings] = useState<Training[]>([]);
  const [records, setRecords] = useState<TrainingRecord[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [filter, setFilter] = useState<"due" | "all">("due");

  const load = useCallback(async () => {
    const [t, r] = await Promise.all([
      supabase
        .from("trainings")
        .select("id, name, valid_months")
        .eq("tenant_id", panel.tenantId)
        .order("name")
        .returns<Training[]>(),
      supabase
        .from("training_records")
        .select(
          "id, completed_on, expires_on, employee_id, training_id, employees(first_name, last_name)",
        )
        .eq("tenant_id", panel.tenantId)
        .order("completed_on", { ascending: false })
        .returns<TrainingRecord[]>(),
    ]);
    setTrainings(t.data ?? []);
    setRecords(r.data ?? []);
  }, [panel.tenantId]);
  useEffect(() => {
    void load();
  }, [load, panel.revision]);
  useEffect(() => {
    if (!canEdit) return;
    void supabase
      .from("employees")
      .select("id, first_name, last_name")
      .eq("tenant_id", panel.tenantId)
      .neq("status", "left")
      .order("first_name")
      .returns<Person[]>()
      .then(({ data }) => setPeople(data ?? []));
  }, [panel.tenantId, canEdit]);

  const soon = inDays(30);
  const today = inDays(0);
  const current = latest(records);
  const shown =
    filter === "all" ? current : current.filter((r) => r.expires_on && r.expires_on <= soon);
  const name = (id: string) => trainings.find((t) => t.id === id)?.name ?? "";

  return (
    <Page
      title="Eğitimler"
      description="Alınan eğitimler ve sertifikalar. Süresi dolmadan 30 gün önce kişiye ve yetkiliye bildirim gider."
    >
      <Block
        title="Kayıtlar"
        icon={GraduationCap}
        bodyClassName={blockBodyClass}
        note="Belgenin dosyasını çalışanın kartındaki Belgeler bölümüne yükleyin."
      >
        <div className="flex gap-2" role="group" aria-label="Kayıt süzgeci">
          {(
            [
              ["due", "Süresi dolan ve yaklaşan"],
              ["all", "Tümü"],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              size="sm"
              variant={filter === value ? "primary" : "secondary"}
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}
            </Button>
          ))}
        </div>
        {shown.length === 0 ? (
          <EmptyState
            title={filter === "all" ? "Henüz kayıt yok" : "Süresi yaklaşan sertifika yok"}
          />
        ) : (
          <Rows>
            {shown.map((r) => (
              <Row
                key={r.id}
                title={
                  r.employees ? `${r.employees.first_name} ${r.employees.last_name}` : "Çalışan"
                }
                detail={`${name(r.training_id)}, ${day(r.completed_on)}${
                  r.expires_on ? `. Geçerlilik sonu ${day(r.expires_on)}` : ""
                }`}
              >
                {r.expires_on && r.expires_on <= soon && (
                  <Badge tone={r.expires_on < today ? "danger" : "warning"}>
                    {r.expires_on < today ? "Süresi doldu" : "Yaklaşıyor"}
                  </Badge>
                )}
                {canEdit && <RemoveRecord id={r.id} onDone={load} />}
              </Row>
            ))}
          </Rows>
        )}
      </Block>
      {canEdit && trainings.length > 0 && (
        <AddRecords trainings={trainings} people={people} onSaved={load} />
      )}
      <Catalogue trainings={trainings} canEdit={canEdit} onSaved={load} />
    </Page>
  );
}

function RemoveRecord({ id, onDone }: { id: string; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  async function remove() {
    const { error } = await supabase.from("training_records").delete().eq("id", id);
    setOpen(false);
    if (error) toast.error("Silinemedi");
    await onDone();
  }
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        Sil
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Bu eğitim kaydı silinsin mi?"
        confirmLabel="Sil"
        onConfirm={() => void remove()}
      />
    </>
  );
}

function AddRecords({
  trainings,
  people,
  onSaved,
}: {
  trainings: Training[];
  people: Person[];
  onSaved: () => Promise<void>;
}) {
  const panel = usePanel();
  const [training, setTraining] = useState("");
  const [on, setOn] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.from("training_records").insert(
      chosen.map((employee_id) => ({
        tenant_id: panel.tenantId,
        training_id: training,
        employee_id,
        completed_on: on,
      })),
    );
    setBusy(false);
    if (error)
      return toast.error(
        error.code === "23505"
          ? "Seçilenlerden birinin bu tarihte aynı kaydı var"
          : "Kaydedilemedi. Tekrar deneyin.",
      );
    toast.success(`${chosen.length} kayıt eklendi`);
    setChosen([]);
    await onSaved();
  }

  return (
    <Block title="Katılım ekle" icon={GraduationCap} bodyClassName={blockBodyClass}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-3">
          <Field label="Eğitim" className="min-w-56 flex-1">
            {(p) => (
              <Select value={training} onValueChange={setTraining}>
                <SelectTrigger {...p}>
                  <SelectValue placeholder="Seçin" />
                </SelectTrigger>
                <SelectContent>
                  {trainings.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label="Tamamlandığı tarih">
            {(p) => <Input {...p} type="date" value={on} onChange={(e) => setOn(e.target.value)} />}
          </Field>
        </div>
        <fieldset className="flex max-h-64 flex-col gap-2 overflow-y-auto">
          <legend className="mb-2 text-sm font-medium">Katılanlar</legend>
          {people.map((person) => (
            <label key={person.id} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={chosen.includes(person.id)}
                onCheckedChange={(v) =>
                  setChosen((c) =>
                    v === true ? [...c, person.id] : c.filter((id) => id !== person.id),
                  )
                }
              />
              {person.first_name} {person.last_name}
            </label>
          ))}
        </fieldset>
        <Button
          type="submit"
          className="self-start"
          disabled={busy || !training || !on || chosen.length === 0}
        >
          Kaydet
        </Button>
      </form>
    </Block>
  );
}

function Catalogue({
  trainings,
  canEdit,
  onSaved,
}: {
  trainings: Training[];
  canEdit: boolean;
  onSaved: () => Promise<void>;
}) {
  const panel = usePanel();
  const [title, setTitle] = useState("");
  const [months, setMonths] = useState("");

  async function add(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from("trainings").insert({
      tenant_id: panel.tenantId,
      name: title.trim(),
      valid_months: months ? Number(months) : null,
    });
    if (error)
      return toast.error(
        error.code === "23505"
          ? "Bu adla bir eğitim var"
          : "Kaydedilemedi. Ad ve ay sayısını denetleyin.",
      );
    setTitle("");
    setMonths("");
    await onSaved();
  }

  return (
    <Block title="Eğitim listesi" icon={GraduationCap} bodyClassName={blockBodyClass}>
      {trainings.length === 0 ? (
        <EmptyState title="Henüz eğitim tanımlanmadı" />
      ) : (
        <Rows>
          {trainings.map((t) => (
            <Row
              key={t.id}
              title={t.name}
              detail={t.valid_months ? `${t.valid_months} ay geçerli` : "Süresiz"}
            />
          ))}
        </Rows>
      )}
      {canEdit && (
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <Field label="Eğitim adı" className="min-w-56 flex-1">
            {(p) => (
              <Input
                {...p}
                maxLength={150}
                placeholder="Örn. Yüksekte çalışma"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
          </Field>
          <Field label="Geçerlilik (ay, isteğe bağlı)">
            {(p) => (
              <Input
                {...p}
                type="number"
                min={1}
                max={600}
                value={months}
                onChange={(e) => setMonths(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" disabled={!title.trim()}>
            Eğitim ekle
          </Button>
        </form>
      )}
    </Block>
  );
}
