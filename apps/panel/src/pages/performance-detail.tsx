import {
  Avatar,
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  Field,
  Input,
  SearchSelect,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import { Check, Send, Users } from "@motivera/ui/icons";
import { t } from "@motivera/ui/i18n";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import {
  type Colleague,
  day,
  fail,
  type Item,
  type Period,
  type Review,
  type Role,
  type Row,
  score,
  type View,
} from "./performance-data";
import { Flags } from "./performance-flags";
import { complete, type Draft, WeightedList } from "./performance-weighted";

/** One person in one period, as far as the caller may see and act on it. */
export function Detail({
  period,
  id,
  name,
  role,
  manage,
  selfId,
  row,
  people,
  onChanged,
}: {
  period: Period;
  id: string;
  name: string;
  /** What the caller owes this person in this period; "hr" owes nothing. */
  role: Role;
  manage: boolean;
  selfId: string | undefined;
  row: Row | undefined;
  people: Colleague[];
  onChanged: () => Promise<void>;
}) {
  const [view, setView] = useState<View>();
  const [dialog, setDialog] = useState<"peers" | "handover">();
  const args = { p_period_id: period.id, p_employee_id: id };

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("perf_view", {
      p_period_id: period.id,
      p_employee_id: id,
    });
    setView(data as View);
  }, [period.id, id]);
  useEffect(() => {
    void load();
  }, [load]);

  async function call(rpc: string, params: object) {
    const { error } = await supabase.rpc(rpc, params);
    if (error) return void fail(error);
    setDialog(undefined);
    toast.success(t("Kaydedildi"));
    await load();
    await onChanged();
  }

  if (!view) return null;
  const { stage } = period;
  const self = id === selfId;
  const hr = manage && !self;
  const boss = role === "manager";
  const open = stage === "goals" || stage === "review";
  const published = stage === "calibration" || stage === "shared";
  const items = [...view.goals, ...view.competencies];
  const writes = stage === "review" && role !== "hr";
  // Scores of one's own page only come with sharing; the server sends nothing otherwise.
  const scored = view.score !== null;
  const missing = published && !scored && (hr || (self && stage === "shared") || boss);

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={name} id={id} size={52} />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{name}</h2>
          <p className="text-sm text-foreground-muted">
            {[row?.job, view.manager_name && t("Yönetici: {name}", { name: view.manager_name })]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {scored && (
          <p className="text-4xl font-semibold tabular-nums">
            {score(view.score!)}{" "}
            <span className="text-base font-normal text-foreground-muted">/ 5</span>
          </p>
        )}
        {missing && <Badge tone="warning">{t("Eksik veri, puan yok")}</Badge>}
      </div>
      {row && hr && (
        <div className="flex flex-wrap gap-2 empty:hidden">
          <Flags row={row} period={period} />
        </div>
      )}
      {view.calibration_reason && (
        <p className="text-sm">
          {t("Kalibrasyon gerekçesi: {reason}", { reason: view.calibration_reason })}
        </p>
      )}

      {writes && (
        <ScoreForm
          key={view.mine ? "sent" : "new"}
          person={name}
          role={role}
          goals={view.goals}
          competencies={view.competencies}
          goalWeight={period.goal_weight}
          initial={view.mine}
          onSave={(scores, comment) =>
            call("perf_submit", { ...args, p_kind: role, p_scores: scores, p_comment: comment })
          }
        />
      )}

      {stage === "goals" && role !== "peer" && (self || boss || manage) && (
        <Goals
          key={view.goals.map((g) => g.id).join()}
          initial={view.goals}
          onSave={(goals) => call("perf_save_goals", { ...args, p_goals: goals })}
        />
      )}

      {stage !== "goals" && role !== "peer" && items.length > 0 && (
        <Results view={view} items={items} />
      )}

      {view.history.length > 0 && (
        <p className="text-sm text-foreground-muted">
          {t("Önceki dönemler")}:{" "}
          {view.history.map((h) => `${h.name} ${score(h.score)}`).join(" · ")}
        </p>
      )}

      {stage === "shared" && self && (
        <div>
          {view.acknowledged_on ? (
            <p className="flex items-center gap-2 text-sm">
              <Check className="size-4 text-primary" aria-hidden />
              {t("{date} tarihinde okudunuz.", { date: day(view.acknowledged_on) })}
            </p>
          ) : (
            <Button onClick={() => void call("perf_ack", { p_period_id: period.id })}>
              {t("Sonucu okudum")}
            </Button>
          )}
        </div>
      )}
      {stage === "shared" && !self && (boss || hr) && (
        <>
          <p className="flex items-center gap-2 text-sm text-foreground-muted">
            {view.acknowledged_on && <Check className="size-4 text-primary" aria-hidden />}
            {view.acknowledged_on
              ? t("{date} tarihinde okundu.", { date: day(view.acknowledged_on) })
              : t("Henüz okunmadı.")}
          </p>
          <Plan
            key={view.plan?.join() ?? ""}
            initial={view.plan}
            onSave={(plan) => call("perf_save_plan", { ...args, p_plan: plan })}
          />
        </>
      )}
      {stage === "shared" && self && view.plan?.some(Boolean) && (
        <section className="flex flex-col gap-2 text-sm">
          <h3 className="font-semibold">{t("Gelişim planı")}</h3>
          <ul className="flex flex-col gap-1">
            {view.plan.map(
              (step, i) =>
                step && <li key={i}>{t("{n}. gün: {step}", { n: (i + 1) * 30, step })}</li>,
            )}
          </ul>
        </section>
      )}

      {open && (boss || hr) && (
        <div className="flex flex-wrap gap-2">
          {period.use_peers && view.peer_ids && (
            <Button variant="secondary" onClick={() => setDialog("peers")}>
              <Users />
              {t("Görüş verenleri seç ({n})", { n: view.peer_ids.length })}
            </Button>
          )}
          {hr && view.goals.length === 0 && period.goal_weight > 0 && period.goal_weight < 100 && (
            <Button
              variant="secondary"
              onClick={() => void call("perf_exempt", { ...args, p_exempt: !view.exempt })}
            >
              {view.exempt ? t("Muafiyeti kaldır") : t("Hedeften muaf tut")}
            </Button>
          )}
          {hr && (
            <Button variant="ghost" onClick={() => setDialog("handover")}>
              {t("Değerlendiriciyi devret")}
            </Button>
          )}
        </div>
      )}
      {dialog === "peers" && (
        <Peers
          people={people.filter((p) => p.id !== id)}
          initial={view.peer_ids ?? []}
          onClose={() => setDialog(undefined)}
          onSave={(ids) => call("perf_set_peers", { ...args, p_peers: ids })}
        />
      )}
      {dialog === "handover" && (
        <Handover
          current={view.manager_name}
          people={people.filter((p) => p.id !== id)}
          onClose={() => setDialog(undefined)}
          onSave={(to, reason) =>
            call("perf_handover", { ...args, p_manager_id: to, p_reason: reason })
          }
        />
      )}
    </div>
  );
}

function Results({ view, items }: { view: View; items: Item[] }) {
  const columns = [
    [t("Kendisi"), view.self?.scores],
    [t("Yönetici"), view.manager?.scores],
    [t("Arkadaşlar"), view.peers?.scores ?? undefined],
  ].filter(([, v]) => v) as [string, Record<string, number>][];
  const comments = [
    [t("Kendisi"), view.self?.comment],
    [t("Yönetici"), view.manager?.comment],
    ...(view.peers?.comments ?? []).map((c) => [t("Çalışma arkadaşı"), c]),
  ].filter(([, c]) => c) as [string, string][];
  if (columns.length === 0) return null;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-border text-left text-foreground-muted">
              <th className="py-2 pr-3 font-medium">{t("Başlık")}</th>
              {columns.map(([label]) => (
                <th key={label} className="w-24 px-2 py-2 text-right font-medium">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((i) => (
              <tr key={i.id}>
                <td className="py-2 pr-3">{i.title ?? i.name}</td>
                {columns.map(([label, scores]) => (
                  <td key={label} className="px-2 py-2 text-right tabular-nums">
                    {scores[i.id] === undefined ? "—" : score(scores[i.id]!)}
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

function Goals({
  initial,
  onSave,
}: {
  initial: Item[];
  onSave: (goals: { id?: string; title: string; weight: number }[]) => Promise<void>;
}) {
  const [goals, setGoals] = useState<Draft[]>(
    initial.map((g) => ({ id: g.id, title: g.title ?? "", weight: String(g.weight) })),
  );
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(goals.map((g) => ({ id: g.id, title: g.title, weight: Number(g.weight) })));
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
  person,
  role,
  goals,
  competencies,
  goalWeight,
  initial,
  onSave,
}: {
  person: string;
  role: Role;
  goals: Item[];
  competencies: Item[];
  goalWeight: number;
  initial: Review | null;
  onSave: (scores: Record<string, number>, comment: string) => Promise<void>;
}) {
  const items = [...goals, ...competencies];
  const [scores, setScores] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      items.flatMap((i) => (initial?.scores[i.id] ? [[i.id, initial.scores[i.id]!]] : [])),
    ),
  );
  const [comment, setComment] = useState(initial?.comment ?? "");
  const done = Object.keys(scores).length;
  const groups: [string, Item[]][] = [
    [t("Hedefler (puanın %{n} kadarı)", { n: goalWeight }), goals],
    [t("Yetkinlikler (puanın %{n} kadarı)", { n: 100 - goalWeight }), competencies],
  ];
  return (
    <form
      className="flex flex-col gap-4 rounded-card border border-border p-4 sm:p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(scores, comment);
      }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">
          {role === "self"
            ? t("Öz değerlendirmeniz")
            : t("{name} için değerlendirmeniz", { name: person })}
        </h3>
        <p className="text-sm text-foreground-muted tabular-nums" aria-live="polite">
          {t("{done} / {total} · 1 zayıf, 5 çok iyi", { done, total: items.length })}
        </p>
      </div>
      {initial && done < items.length && (
        <p className="text-sm text-warning">
          {t("Hedefler değişti; eksik puanları verip yeniden gönderin.")}
        </p>
      )}
      {groups.map(
        ([title, list]) =>
          list.length > 0 && (
            <div key={title} className="flex flex-col">
              <p className="pb-1 text-sm text-foreground-muted">{title}</p>
              {list.map((item) => {
                const label = item.title ?? item.name!;
                return (
                  <div
                    key={item.id}
                    className="grid gap-2 border-t border-border py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                  >
                    <span className="text-sm font-medium">{label}</span>
                    <div className="flex gap-1" role="group" aria-label={label}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Button
                          key={n}
                          type="button"
                          size="icon-sm"
                          className={cn("max-sm:flex-1")}
                          variant={scores[item.id] === n ? "primary" : "secondary"}
                          aria-pressed={scores[item.id] === n}
                          aria-label={`${label}: ${n}`}
                          onClick={() => setScores({ ...scores, [item.id]: n })}
                        >
                          {n}
                        </Button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ),
      )}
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
      <Button type="submit" className="self-start" disabled={done < items.length}>
        <Send />
        {initial ? t("Değerlendirmeyi güncelle") : t("Değerlendirmeyi gönder")}
      </Button>
    </form>
  );
}

function Plan({
  initial,
  onSave,
}: {
  initial: string[] | null;
  onSave: (plan: string[]) => Promise<void>;
}) {
  const [plan, setPlan] = useState([0, 1, 2].map((i) => initial?.[i] ?? ""));
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void onSave(plan);
      }}
    >
      <h3 className="font-semibold">{t("Gelişim planı")}</h3>
      {plan.map((step, i) => (
        <Field key={i} label={t("{n} gün", { n: (i + 1) * 30 })}>
          {(p) => (
            <Input
              {...p}
              maxLength={500}
              value={step}
              onChange={(e) => setPlan(plan.map((x, j) => (i === j ? e.target.value : x)))}
            />
          )}
        </Field>
      ))}
      <Button type="submit" className="self-start">
        {t("Planı kaydet")}
      </Button>
    </form>
  );
}

function Peers({
  people,
  initial,
  onClose,
  onSave,
}: {
  people: Colleague[];
  initial: string[];
  onClose: () => void;
  onSave: (ids: string[]) => Promise<void>;
}) {
  const [ids, setIds] = useState(initial);
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      tone="primary"
      icon={<Users />}
      title={t("Kimlerden görüş istensin?")}
      description={t(
        "Ortalama en az üç görüşle gösterilir. Yanıt vermiş kişi listeden çıkarılamaz.",
      )}
      confirmLabel={t("Seçimi kaydet")}
      onConfirm={() => void onSave(ids)}
    >
      <div className="flex max-h-64 flex-col gap-2 overflow-y-auto">
        {people.map((p) => (
          <label key={p.id} className="flex items-center gap-3 text-sm">
            <Checkbox
              checked={ids.includes(p.id)}
              onCheckedChange={(v) =>
                setIds((c) => (v === true ? [...c, p.id] : c.filter((x) => x !== p.id)))
              }
            />
            <Avatar name={`${p.first_name} ${p.last_name}`} id={p.id} size={28} />
            {p.first_name} {p.last_name}
          </label>
        ))}
      </div>
    </ConfirmDialog>
  );
}

function Handover({
  current,
  people,
  onClose,
  onSave,
}: {
  current: string | null;
  people: Colleague[];
  onClose: () => void;
  onSave: (to: string, reason: string) => Promise<void>;
}) {
  const [to, setTo] = useState("");
  const [reason, setReason] = useState("");
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && onClose()}
      tone="primary"
      icon={<Users />}
      title={t("Değerlendirici değiştirilsin mi?")}
      description={t(
        "Şu anki değerlendirici: {name}. Onun gönderdiği değerlendirme puana katılmaz.",
        {
          name: current ?? "—",
        },
      )}
      confirmLabel={t("Devret")}
      onConfirm={() => {
        if (!to || !reason.trim())
          return void fail({ code: "22023", message: t("Kişiyi seçin ve gerekçe yazın") });
        void onSave(to, reason);
      }}
    >
      <div className="flex flex-col gap-3">
        <SearchSelect
          label={t("Yeni değerlendirici")}
          placeholder={t("Yeni değerlendirici")}
          value={to}
          onChange={setTo}
          options={people.map((p) => ({ value: p.id, label: `${p.first_name} ${p.last_name}` }))}
        />
        <Field label={t("Gerekçe")}>
          {(p) => (
            <Input
              {...p}
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </div>
    </ConfirmDialog>
  );
}
