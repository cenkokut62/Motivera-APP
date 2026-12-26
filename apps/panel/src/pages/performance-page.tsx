import { t } from "@motivera/ui/i18n";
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
  Textarea,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { Activity } from "@motivera/ui/icons";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

const STAGE = {
  goals: t("Hedef belirleme"),
  review: t("Değerlendirme"),
  calibration: t("Kalibrasyon"),
  shared: t("Paylaşıldı"),
} as const;
type Stage = keyof typeof STAGE;
const NEXT: Partial<Record<Stage, { label: string; point: string }>> = {
  goals: {
    label: t("Değerlendirmeyi başlat"),
    point: t("Hedefler artık değiştirilemez. Çalışanlara bildirim gider."),
  },
  review: {
    label: t("Kalibrasyona geç"),
    point: t("Yeni değerlendirme alınmaz, puanlar yönetici değerlendirmesinden hesaplanır."),
  },
  calibration: {
    label: t("Sonuçları paylaş"),
    point: t("Herkes kendi puanını ve yönetici değerlendirmesini görür."),
  },
};
const ROLE = {
  self: t("Ben"),
  manager: t("Ekibim"),
  peer: t("Görüşüm istendi"),
  hr: t("Diğer"),
} as const;

interface Period {
  id: string;
  name: string;
  stage: Stage;
  goal_weight: number;
}
interface Person {
  employee_id: string;
  full_name: string;
  role: keyof typeof ROLE;
  done: boolean;
  score: number | null;
}
interface Item {
  id: string;
  weight: number;
  title?: string;
  name?: string;
}
interface Review {
  scores: Record<string, number>;
  comment: string | null;
}
interface View {
  goals: Item[];
  competencies: Item[];
  mine: Review | null;
  self: Review | null;
  manager: Review | null;
  peers: {
    count: number;
    scores: Record<string, number> | null;
    comments: string[] | null;
    names: string[] | null;
  } | null;
  peer_ids: string[] | null;
  score: number | null;
  calibration_reason: string | null;
}

const fail = (error: { code?: string; message: string }) =>
  toast.error(error.code === "22023" ? error.message : t("Kaydedilemedi. Tekrar deneyin."));

/** /:slug/performans — periods, goals, self, manager and colleague reviews, score and calibration. */
export function PerformancePage() {
  const panel = usePanel();
  const manage = panel.permissions.has("performance.manage");
  const [periods, setPeriods] = useState<Period[]>([]);
  const [chosen, setChosen] = useState("");
  const [people, setPeople] = useState<Person[]>([]);
  const [open, setOpen] = useState<Person>();
  const [confirm, setConfirm] = useState(false);
  const period = periods.find((p) => p.id === chosen) ?? periods[0];

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("perf_periods", { p_tenant_id: panel.tenantId });
    setPeriods((data ?? []) as Period[]);
  }, [panel.tenantId]);
  useEffect(() => {
    void load();
  }, [load, panel.revision]);

  const loadPeople = useCallback(async () => {
    if (!period) return;
    const { data } = await supabase.rpc("perf_people", { p_period_id: period.id });
    setPeople((data ?? []) as Person[]);
  }, [period]);
  useEffect(() => {
    void loadPeople();
  }, [loadPeople]);

  async function advance() {
    const { error } = await supabase.rpc("perf_advance", { p_period_id: period!.id });
    setConfirm(false);
    if (error) return fail(error);
    setOpen(undefined);
    await load();
  }

  const next = period && NEXT[period.stage];
  const isOpen = (p: Person) => open?.employee_id === p.employee_id && open.role === p.role;
  return (
    <Page
      title={t("Performans")}
      description={t("Hedefler, yetkinlikler ve çok yönlü değerlendirme.")}
    >
      {!period && <EmptyState title={t("Henüz değerlendirme dönemi yok")} />}
      {period && (
        <Block
          title={period.name}
          icon={Activity}
          bodyClassName={blockBodyClass}
          action={
            <Badge tone={period.stage === "shared" ? "success" : "neutral"}>
              {STAGE[period.stage]}
            </Badge>
          }
        >
          <div className="flex flex-wrap items-center gap-3">
            {periods.length > 1 && (
              <Select
                value={period.id}
                onValueChange={(v) => {
                  setChosen(v);
                  setOpen(undefined);
                }}
              >
                <SelectTrigger className="w-64" aria-label={t("Dönem")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {periods.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {manage && next && (
              <Button variant="secondary" onClick={() => setConfirm(true)}>
                {next.label}
              </Button>
            )}
          </div>
          <Rows>
            {people.map((p) => (
              <Row key={`${p.employee_id}:${p.role}`} title={p.full_name} detail={ROLE[p.role]}>
                {period.stage === "review" && p.done && (
                  <Badge tone="success">{t("Gönderildi")}</Badge>
                )}
                {p.score !== null && (
                  <Badge tone="neutral">{t("Puan {score}", { score: p.score })}</Badge>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  aria-expanded={isOpen(p)}
                  onClick={() => setOpen(isOpen(p) ? undefined : p)}
                >
                  {isOpen(p) ? t("Kapat", undefined, "close") : t("Aç")}
                </Button>
              </Row>
            ))}
          </Rows>
        </Block>
      )}
      {period && open && (
        <PersonReview
          key={`${period.id}:${open.employee_id}:${open.role}:${period.stage}`}
          period={period}
          person={open}
          onChanged={loadPeople}
        />
      )}
      {manage && <NewPeriod onSaved={load} />}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`${next?.label ?? ""}?`}
        points={[next?.point ?? "", t("Bir önceki aşamaya dönülemez.")]}
        confirmLabel={t("Devam et")}
        onConfirm={() => void advance()}
      />
    </Page>
  );
}

function PersonReview({
  period,
  person,
  onChanged,
}: {
  period: Period;
  person: Person;
  onChanged: () => Promise<void>;
}) {
  const panel = usePanel();
  const manage = panel.permissions.has("performance.manage");
  const [view, setView] = useState<View>();
  const args = { p_period_id: period.id, p_employee_id: person.employee_id };

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("perf_view", {
      p_period_id: period.id,
      p_employee_id: person.employee_id,
    });
    setView(data as View);
  }, [period.id, person.employee_id]);
  useEffect(() => {
    void load();
  }, [load]);
  // The detail sits under the whole list; bring it into view when it opens.
  const show = useCallback((el: HTMLElement | null) => el?.scrollIntoView({ block: "start" }), []);
  const saved = async () => {
    toast.success(t("Kaydedildi"));
    await load();
    await onChanged();
  };

  if (!view) return null;
  const items = [...view.goals, ...view.competencies];
  const boss = person.role === "manager" || (manage && person.role !== "self");
  const writes = period.stage === "review" && person.role !== "hr";

  return (
    <div ref={show}>
      <Block title={person.full_name} icon={Activity} bodyClassName={blockBodyClass}>
        {period.stage === "goals" && person.role !== "peer" && (
          <Goals
            initial={view.goals}
            onSave={async (goals) => {
              const { error } = await supabase.rpc("perf_save_goals", { ...args, p_goals: goals });
              if (error) fail(error);
              else await saved();
            }}
          />
        )}
        {period.stage !== "goals" && items.length > 0 && <Results view={view} items={items} />}
        {writes && (
          <ScoreForm
            items={items}
            initial={view.mine}
            onSave={async (scores, comment) => {
              const { error } = await supabase.rpc("perf_submit", {
                ...args,
                p_kind: person.role,
                p_scores: scores,
                p_comment: comment,
              });
              if (error) fail(error);
              else await saved();
            }}
          />
        )}
        {boss && view.peer_ids && (period.stage === "goals" || period.stage === "review") && (
          <Peers
            employeeId={person.employee_id}
            initial={view.peer_ids}
            onSave={async (ids) => {
              const { error } = await supabase.rpc("perf_set_peers", { ...args, p_peers: ids });
              if (error) fail(error);
              else await saved();
            }}
          />
        )}
        {manage &&
          person.role !== "self" &&
          person.role !== "peer" &&
          period.stage === "calibration" && (
            <Calibrate
              view={view}
              onSave={async (score, reason) => {
                const { error } = await supabase.rpc("perf_calibrate", {
                  ...args,
                  p_score: score,
                  p_reason: reason,
                });
                if (error) fail(error);
                else await saved();
              }}
            />
          )}
      </Block>
    </div>
  );
}

function Results({ view, items }: { view: View; items: Item[] }) {
  const columns = [
    [t("Kendisi"), view.self?.scores],
    [t("Yönetici"), view.manager?.scores],
    [t("Çalışma arkadaşları"), view.peers?.scores ?? undefined],
  ].filter(([, v]) => v) as [string, Record<string, number>][];
  const comments = [
    [t("Kendisi"), view.self?.comment],
    [t("Yönetici"), view.manager?.comment],
    ...(view.peers?.comments ?? []).map((c) => [t("Çalışma arkadaşı"), c]),
  ].filter(([, c]) => c) as [string, string][];
  if (columns.length === 0 && view.score === null) return null;
  return (
    <div className="flex flex-col gap-3 text-sm">
      {view.score !== null && (
        <p className="text-3xl font-semibold tabular-nums">
          {view.score} <span className="text-sm font-normal text-foreground-muted">/ 5</span>
        </p>
      )}
      {view.calibration_reason && (
        <p>{t("Kalibrasyon gerekçesi: {reason}", { reason: view.calibration_reason })}</p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr>
              <th className="py-1 font-medium">{t("Başlık")}</th>
              {columns.map(([label]) => (
                <th key={label} className="py-1 font-medium">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((i) => (
              <tr key={i.id}>
                <td className="py-1.5">{i.title ?? i.name}</td>
                {columns.map(([label, scores]) => (
                  <td key={label} className="py-1.5 tabular-nums">
                    {scores[i.id] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {view.peers?.names && (
        <p>{t("Görüş verenler: {names}", { names: view.peers.names.join(", ") })}</p>
      )}
      {comments.map(([who, text], i) => (
        <p key={i} className="border-l-2 border-border pl-3">
          <span className="font-medium">{who}:</span> {text}
        </p>
      ))}
    </div>
  );
}

type Draft = { title: string; weight: string };
const sum = (list: Draft[]) => list.reduce((total, x) => total + Number(x.weight || 0), 0);
const complete = (list: Draft[]) => sum(list) === 100 && list.every((x) => x.title.trim());

/** Name and weight rows; the weights must add up to 100. */
function WeightedList({
  noun,
  value,
  onChange,
}: {
  noun: string;
  value: Draft[];
  onChange: (next: Draft[]) => void;
}) {
  const set = (i: number, patch: Partial<Draft>) =>
    onChange(value.map((x, j) => (i === j ? { ...x, ...patch } : x)));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">
        {t("{noun} (ağırlık toplamı {sum}/100)", { noun, sum: sum(value) })}
      </legend>
      {value.map((x, i) => (
        <div key={i} className="flex flex-wrap gap-2">
          <Input
            className="min-w-56 flex-1"
            aria-label={t("{x}. satır adı", { x: i + 1 })}
            maxLength={200}
            value={x.title}
            onChange={(e) => set(i, { title: e.target.value })}
          />
          <Input
            className="w-24"
            type="number"
            min={1}
            max={100}
            aria-label={t("{x}. satır ağırlığı", { x: i + 1 })}
            value={x.weight}
            onChange={(e) => set(i, { weight: e.target.value })}
          />
          <Button
            type="button"
            variant="secondary"
            onClick={() => onChange(value.filter((_, j) => j !== i))}
          >
            {t("Sil")}
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        className="self-start"
        onClick={() => onChange([...value, { title: "", weight: "" }])}
      >
        {t("Satır ekle")}
      </Button>
    </fieldset>
  );
}

function Goals({
  initial,
  onSave,
}: {
  initial: Item[];
  onSave: (goals: { title: string; weight: number }[]) => Promise<void>;
}) {
  const [goals, setGoals] = useState<Draft[]>(
    initial.map((g) => ({ title: g.title ?? "", weight: String(g.weight) })),
  );
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(goals.map((g) => ({ title: g.title, weight: Number(g.weight) })));
      }}
    >
      <WeightedList noun={t("Hedefler")} value={goals} onChange={setGoals} />
      <Button type="submit" className="self-start" disabled={goals.length > 0 && !complete(goals)}>
        {t("Hedefleri kaydet")}
      </Button>
    </form>
  );
}

function ScoreForm({
  items,
  initial,
  onSave,
}: {
  items: Item[];
  initial: Review | null;
  onSave: (scores: Record<string, number>, comment: string) => Promise<void>;
}) {
  const [scores, setScores] = useState(initial?.scores ?? {});
  const [comment, setComment] = useState(initial?.comment ?? "");
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(scores, comment);
      }}
    >
      <p className="text-sm font-medium">{t("Değerlendirmem (1 zayıf, 5 çok iyi)")}</p>
      {items.map((item) => (
        <fieldset key={item.id} className="flex flex-wrap items-center justify-between gap-2">
          <legend className="sr-only">{item.title ?? item.name}</legend>
          <span className="text-sm">{item.title ?? item.name}</span>
          <div className="flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <Button
                key={n}
                type="button"
                size="icon-sm"
                variant={scores[item.id] === n ? "primary" : "secondary"}
                aria-pressed={scores[item.id] === n}
                aria-label={`${item.title ?? item.name}: ${n}`}
                onClick={() => setScores({ ...scores, [item.id]: n })}
              >
                {n}
              </Button>
            ))}
          </div>
        </fieldset>
      ))}
      <Field label={t("Yorum (isteğe bağlı)")}>
        {(p) => (
          <Textarea
            {...p}
            rows={3}
            maxLength={2000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
        )}
      </Field>
      <Button type="submit" className="self-start" disabled={items.some((i) => !scores[i.id])}>
        {t("Değerlendirmeyi gönder")}
      </Button>
    </form>
  );
}

function Peers({
  employeeId,
  initial,
  onSave,
}: {
  employeeId: string;
  initial: string[];
  onSave: (ids: string[]) => Promise<void>;
}) {
  const panel = usePanel();
  const [people, setPeople] = useState<{ id: string; first_name: string; last_name: string }[]>([]);
  const [ids, setIds] = useState(initial);
  useEffect(() => {
    void supabase
      .from("employees")
      .select("id, first_name, last_name")
      .eq("tenant_id", panel.tenantId)
      .neq("status", "left")
      .neq("id", employeeId)
      .order("first_name")
      .returns<typeof people>()
      .then(({ data }) => setPeople(data ?? []));
  }, [panel.tenantId, employeeId]);
  return (
    <div className="flex flex-col gap-2">
      <fieldset className="flex max-h-48 flex-col gap-2 overflow-y-auto">
        <legend className="mb-2 text-sm font-medium">
          {t("Görüş verecek arkadaşlar (ortalama en az üç görüşle gösterilir)")}
        </legend>
        {people.map((p) => (
          <label key={p.id} className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={ids.includes(p.id)}
              onCheckedChange={(v) =>
                setIds((c) => (v === true ? [...c, p.id] : c.filter((x) => x !== p.id)))
              }
            />
            {p.first_name} {p.last_name}
          </label>
        ))}
      </fieldset>
      <Button variant="secondary" className="self-start" onClick={() => void onSave(ids)}>
        {t("Seçimi kaydet")}
      </Button>
    </div>
  );
}

function Calibrate({
  view,
  onSave,
}: {
  view: View;
  onSave: (score: number | null, reason: string) => Promise<void>;
}) {
  const [score, setScore] = useState("");
  const [reason, setReason] = useState(view.calibration_reason ?? "");
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(Number(score.replace(",", ".")), reason);
      }}
    >
      <Field label={t("Yeni puan (1-5)")}>
        {(p) => (
          <Input
            {...p}
            inputMode="decimal"
            value={score}
            onChange={(e) => setScore(e.target.value)}
          />
        )}
      </Field>
      <Field label={t("Gerekçe")} className="min-w-56 flex-1">
        {(p) => (
          <Input
            {...p}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </Field>
      <Button type="submit" disabled={!score || !reason.trim()}>
        {t("Puanı değiştir")}
      </Button>
    </form>
  );
}

function NewPeriod({ onSaved }: { onSaved: () => Promise<void> }) {
  const panel = usePanel();
  const [name, setName] = useState("");
  const [goalWeight, setGoalWeight] = useState("60");
  const [list, setList] = useState<Draft[]>([
    { title: t("İletişim"), weight: "40" }, // i18n-stored
    { title: t("Ekip çalışması"), weight: "30" }, // i18n-stored
    { title: t("Sorumluluk"), weight: "30" }, // i18n-stored
  ]);

  async function save(e: FormEvent) {
    e.preventDefault();
    const competencies = list.map((c) => ({ name: c.title, weight: Number(c.weight) }));
    const { error } = await supabase.rpc("perf_create", {
      p_tenant_id: panel.tenantId,
      p_name: name,
      p_goal_weight: Number(goalWeight),
      p_competencies: competencies,
    });
    if (error) return fail(error);
    setName("");
    toast.success(t("Dönem açıldı"));
    await onSaved();
  }

  return (
    <Block
      title={t("Yeni dönem")}
      icon={Activity}
      bodyClassName={blockBodyClass}
      note={t("Pozisyonu olan herkes döneme alınır; yönetici bu anda sabitlenir.")}
    >
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-3">
          <Field label={t("Dönem adı")} className="min-w-56 flex-1">
            {(p) => (
              <Input
                {...p}
                maxLength={100}
                placeholder={t("Örn. 2027 ilk yarı")}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("Hedeflerin payı (%)")}>
            {(p) => (
              <Input
                {...p}
                type="number"
                min={0}
                max={100}
                value={goalWeight}
                onChange={(e) => setGoalWeight(e.target.value)}
              />
            )}
          </Field>
        </div>
        {Number(goalWeight) < 100 && (
          <WeightedList noun={t("Yetkinlikler")} value={list} onChange={setList} />
        )}
        <Button
          type="submit"
          className="self-start"
          disabled={!name.trim() || (Number(goalWeight) < 100 && !complete(list))}
        >
          {t("Dönemi aç")}
        </Button>
      </form>
    </Block>
  );
}
