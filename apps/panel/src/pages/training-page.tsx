import { dateLocale, t } from "@motivera/ui/i18n";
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
import { TRAINING_MONTHS, useHazard } from "../lib/isg";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

/** The name the suggested training is saved under: a record, so it stays Turkish. */
const ISG_TRAINING = "Temel İSG eğitimi"; // i18n-stored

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

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });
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
      title={t("Eğitimler")}
      description={t(
        "Alınan eğitimler ve sertifikalar. Süresi dolmadan 30 gün önce kişiye ve yetkiliye bildirim gider.",
      )}
    >
      <Block
        title={t("Kayıtlar")}
        icon={GraduationCap}
        bodyClassName={blockBodyClass}
        note={t("Belgenin dosyasını çalışanın kartındaki Belgeler bölümüne yükleyin.")}
      >
        <div className="flex gap-2" role="group" aria-label={t("Kayıt süzgeci")}>
          {(
            [
              ["due", t("Süresi dolan ve yaklaşan")],
              ["all", t("Tümü")],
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
            title={filter === "all" ? t("Henüz kayıt yok") : t("Süresi yaklaşan sertifika yok")}
          />
        ) : (
          <Rows>
            {shown.map((r) => (
              <Row
                key={r.id}
                title={
                  r.employees ? `${r.employees.first_name} ${r.employees.last_name}` : t("Çalışan")
                }
                detail={`${name(r.training_id)}, ${day(r.completed_on)}${
                  r.expires_on ? t(". Geçerlilik sonu {x}", { x: day(r.expires_on) }) : ""
                }`}
              >
                {r.expires_on && r.expires_on <= soon && (
                  <Badge tone={r.expires_on < today ? "danger" : "warning"}>
                    {r.expires_on < today ? t("Süresi doldu") : t("Yaklaşıyor")}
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
    if (error) toast.error(t("Silinemedi"));
    await onDone();
  }
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        {t("Sil")}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("Bu eğitim kaydı silinsin mi?")}
        confirmLabel={t("Sil")}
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
          ? t("Seçilenlerden birinin bu tarihte aynı kaydı var")
          : t("Kaydedilemedi. Tekrar deneyin."),
      );
    toast.success(t("{count} kayıt eklendi", { count: chosen.length }));
    setChosen([]);
    await onSaved();
  }

  return (
    <Block title={t("Katılım ekle")} icon={GraduationCap} bodyClassName={blockBodyClass}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-3">
          <Field label={t("Eğitim", undefined, "training")} className="min-w-56 flex-1">
            {(p) => (
              <Select value={training} onValueChange={setTraining}>
                <SelectTrigger {...p}>
                  <SelectValue placeholder={t("Seçin")} />
                </SelectTrigger>
                <SelectContent>
                  {trainings.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label={t("Tamamlandığı tarih")}>
            {(p) => <Input {...p} type="date" value={on} onChange={(e) => setOn(e.target.value)} />}
          </Field>
        </div>
        <fieldset className="flex max-h-64 flex-col gap-2 overflow-y-auto">
          <legend className="mb-2 text-sm font-medium">{t("Katılanlar")}</legend>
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
          {t("Kaydet")}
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
  const hazard = useHazard(panel.tenantId);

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
          ? t("Bu adla bir eğitim var")
          : t("Kaydedilemedi. Ad ve ay sayısını denetleyin."),
      );
    setTitle("");
    setMonths("");
    await onSaved();
  }

  return (
    <Block title={t("Eğitim listesi")} icon={GraduationCap} bodyClassName={blockBodyClass}>
      {trainings.length === 0 ? (
        <EmptyState title={t("Henüz eğitim tanımlanmadı")} />
      ) : (
        <Rows>
          {trainings.map((item) => (
            <Row
              key={item.id}
              title={item.name}
              detail={
                item.valid_months
                  ? t("{count} ay geçerli", { count: item.valid_months })
                  : t("Süresiz")
              }
            />
          ))}
        </Rows>
      )}
      {canEdit && hazard && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground-muted">
          {t("Tehlike sınıfınızda temel İSG eğitimi en geç {count} ayda bir tekrarlanır.", {
            count: TRAINING_MONTHS[hazard],
          })}
          {!trainings.some((x) => x.name === ISG_TRAINING) && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setTitle(ISG_TRAINING);
                setMonths(String(TRAINING_MONTHS[hazard]));
              }}
            >
              {t("Forma doldur")}
            </Button>
          )}
        </p>
      )}
      {canEdit && (
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <Field label={t("Eğitim adı")} className="min-w-56 flex-1">
            {(p) => (
              <Input
                {...p}
                maxLength={150}
                placeholder={t("Örn. Yüksekte çalışma")}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("Geçerlilik (ay, isteğe bağlı)")}>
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
            {t("Eğitim ekle")}
          </Button>
        </form>
      )}
    </Block>
  );
}
