import { t } from "@motivera/ui/i18n";
import {
  Button,
  EmptyState,
  Field,
  Page,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import { ArrowLeft, ArrowRight, Check, EyeOff, List, Plus, Send } from "@motivera/ui/icons";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { SurveyEditor } from "./survey-editor";
import { Manage } from "./survey-manage";
import { day, type Question, type Survey } from "./survey-model";

interface Mine {
  id: string;
  title: string;
  closes_on: string | null;
  questions: Question[];
}

/** /:slug/anketler — answer open surveys; with surveys.manage, prepare them and read the totals. */
export function SurveysPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("surveys.manage");
  const [mine, setMine] = useState<Mine[]>();
  const [all, setAll] = useState<Survey[]>();
  const [tab, setTab] = useState(manage ? "manage" : "mine");
  const [editing, setEditing] = useState<{ survey?: Survey; copy?: boolean } | null>(null);

  const load = useCallback(async () => {
    const args = { p_tenant_id: panel.tenantId };
    const [open, list] = await Promise.all([
      supabase.rpc("my_survey_forms", args),
      manage ? supabase.rpc("survey_list", args) : null,
    ]);
    if (open.error || list?.error) toast.error(t("Anketler yüklenemedi"));
    setMine((open.data ?? []) as Mine[]);
    setAll((list?.data ?? []) as Survey[]);
  }, [panel.tenantId, manage]);
  useEffect(() => {
    void load();
  }, [load, panel.revision]);

  if (editing)
    return (
      <SurveyEditor
        survey={editing.survey}
        copy={editing.copy}
        onClose={() => {
          setEditing(null);
          void load();
        }}
      />
    );

  return (
    <Page
      title={t("Anketler")}
      description={t("İsimsiz çalışan anketleri. Yanıtlar kimin verdiği bilinmeden saklanır.")}
      actions={
        manage && (
          <Button onClick={() => setEditing({})}>
            <Plus aria-hidden /> {t("Yeni anket")}
          </Button>
        )
      }
    >
      {manage && (
        <Tabs className="self-start" value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="mine" icon={<Send aria-hidden />}>
              {mine?.length ? t("Bana gelen ({count})", { count: mine.length }) : t("Bana gelen")}
            </TabsTrigger>
            <TabsTrigger value="manage" icon={<List aria-hidden />}>
              {t("Anket yönetimi")}
            </TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      {!mine || !all ? (
        <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
      ) : tab === "manage" && manage ? (
        <Manage
          all={all}
          onChanged={load}
          onEdit={(survey, copy) => setEditing({ survey, copy })}
          onNew={() => setEditing({})}
        />
      ) : (
        <Answering mine={mine} onDone={load} />
      )}
    </Page>
  );
}

function Answering({ mine, onDone }: { mine: Mine[]; onDone: () => Promise<void> }) {
  const [picked, setPicked] = useState<string>();
  const survey = mine.find((s) => s.id === picked) ?? mine[0];
  if (!survey)
    return <EmptyState title={t("Yanıtınızı bekleyen anket yok")} illustration="clear" />;
  return (
    <div className="grid gap-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <ul className="flex flex-col divide-y divide-border self-start lg:border-r lg:border-border lg:pr-4">
        {mine.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              aria-current={s.id === survey.id}
              onClick={() => setPicked(s.id)}
              className={cn(
                "w-full border-l-2 py-3.5 pl-3 text-left",
                s.id === survey.id ? "border-primary" : "border-transparent",
              )}
            >
              <span className="block text-sm font-medium break-words">{s.title}</span>
              <span className="block text-xs text-foreground-muted">
                {t("{count} soru", { count: s.questions.length })}
                {s.closes_on && `, ${t("{date} günü kapanır", { date: day(s.closes_on) })}`}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Form key={survey.id} survey={survey} onDone={onDone} />
    </div>
  );
}

function Form({ survey, onDone }: { survey: Mine; onDone: () => Promise<void> }) {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const still = useReducedMotion();
  const q = survey.questions[step]!;
  const last = step === survey.questions.length - 1;
  const value = answers[q.id] ?? "";
  const set = (v: string) => setAnswers((a) => ({ ...a, [q.id]: v }));

  async function next() {
    if (!last) return setStep(step + 1);
    setBusy(true);
    const { error } = await supabase.rpc("answer_survey_form", {
      p_id: survey.id,
      p_answers: answers,
    });
    setBusy(false);
    if (error) return toast.error(t("Gönderilemedi. Sayfayı yenileyip tekrar deneyin."));
    toast.success(t("Yanıtınız alındı"));
    await onDone();
  }

  return (
    <form
      className="flex min-w-0 flex-col gap-7"
      onSubmit={(e) => {
        e.preventDefault();
        void next();
      }}
    >
      <div className="flex items-center gap-4">
        <div aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted">
          <motion.div
            className="h-full rounded-full bg-primary"
            initial={false}
            animate={{ width: `${((step + 1) / survey.questions.length) * 100}%` }}
            transition={{ duration: still ? 0 : 0.35 }}
          />
        </div>
        <span className="text-sm text-foreground-muted tabular-nums">
          {step + 1} / {survey.questions.length}
        </span>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.fieldset
          key={q.id}
          initial={still ? false : { opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={still ? undefined : { opacity: 0, x: -24 }}
          transition={{ duration: 0.2 }}
          className="flex min-h-56 min-w-0 flex-col gap-6"
        >
          <legend className="mb-6 font-heading text-2xl font-semibold text-balance break-words">
            {q.text}
          </legend>
          {(q.kind === "enps" || q.kind === "scale") && (
            <Scale name={q.id} kind={q.kind} value={value} onPick={set} />
          )}
          {q.kind === "choice" && (
            <div className="grid gap-2 sm:grid-cols-2">
              {q.options!.map((o) => (
                <label
                  key={o}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-3 rounded-control border px-4 py-3.5 text-sm font-medium has-focus-visible:outline-2 has-focus-visible:outline-primary",
                    value === o ? "border-primary text-primary" : "border-border",
                  )}
                >
                  <input
                    type="radio"
                    name={q.id}
                    className="sr-only"
                    checked={value === o}
                    onChange={() => set(o)}
                  />
                  <span className="min-w-0 break-words">{o}</span>
                  {value === o && <Check aria-hidden className="size-4" />}
                </label>
              ))}
            </div>
          )}
          {q.kind === "text" && (
            <Field
              label={t("Yanıtınız (isteğe bağlı)")}
              hint={t("Adınızı ya da sizi tanıtacak bir ayrıntıyı yazmayın.")}
            >
              {(p) => (
                <Textarea
                  {...p}
                  rows={4}
                  maxLength={1000}
                  value={value}
                  onChange={(e) => set(e.target.value)}
                />
              )}
            </Field>
          )}
        </motion.fieldset>
      </AnimatePresence>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
        <p className="flex items-center gap-2 text-sm text-foreground-muted">
          <EyeOff aria-hidden className="size-4" />
          {t("Yanıtınız adınızla birlikte saklanmaz.")}
        </p>
        <div className="flex gap-2">
          {step > 0 && (
            <Button type="button" variant="ghost" onClick={() => setStep(step - 1)}>
              <ArrowLeft aria-hidden /> {t("Geri")}
            </Button>
          )}
          <Button type="submit" disabled={busy || (q.kind !== "text" && !value)}>
            {last ? t("Gönder") : t("Devam")} <ArrowRight aria-hidden />
          </Button>
        </div>
      </div>
    </form>
  );
}

function Scale({
  name,
  kind,
  value,
  onPick,
}: {
  name: string;
  kind: "enps" | "scale";
  value: string;
  onPick: (v: string) => void;
}) {
  const [from, to] = kind === "enps" ? [0, 10] : [1, 5];
  return (
    <div className="flex flex-col gap-2">
      <div
        className={cn("grid gap-1.5", to > 5 ? "grid-cols-6 sm:grid-cols-11" : "grid-cols-5")}
        role="radiogroup"
      >
        {Array.from({ length: to - from + 1 }, (_, i) => String(from + i)).map((n) => (
          <label
            key={n}
            className={cn(
              "grid h-12 cursor-pointer place-content-center rounded-control border text-base font-medium tabular-nums transition-colors has-focus-visible:outline-2 has-focus-visible:outline-primary",
              value === n
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border hover:border-primary",
            )}
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={value === n}
              onChange={() => onPick(n)}
            />
            {n}
          </label>
        ))}
      </div>
      <div className="flex justify-between text-xs text-foreground-muted">
        <span>{kind === "enps" ? t("Hiç tavsiye etmem") : t("Hayır, hiç")}</span>
        <span>{kind === "enps" ? t("Kesinlikle ederim") : t("Evet, tamamen")}</span>
      </div>
    </div>
  );
}
