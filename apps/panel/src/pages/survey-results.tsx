import { dateLocale, t } from "@motivera/ui/i18n";
import { Button, Input, cn, toast } from "@motivera/ui";
import { TimeChart } from "@motivera/ui/charts";
import {
  ChartColumn,
  ClipboardList,
  Download,
  Layers,
  LockKeyhole,
  Megaphone,
  MessageSquareText,
  Plus,
  UsersRound,
  X,
  Zap,
} from "@motivera/ui/icons";
import { motion, useReducedMotion } from "motion/react";
import { type FormEvent, type ReactNode, useState } from "react";
import { useNavigate } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { surveyCsv, surveyPdf } from "./survey-export";
import {
  day,
  enps,
  history,
  signed,
  type Department,
  type Question,
  type QuestionResult,
  type Survey,
} from "./survey-model";

const decimal = new Intl.NumberFormat(dateLocale(), { maximumFractionDigits: 1 });
const month = new Intl.DateTimeFormat(dateLocale(), { day: "numeric", month: "short" });

function Section({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-4 border-t border-border pt-6">
      <h3 className="flex items-center gap-2 font-heading text-base font-semibold break-words">
        <span aria-hidden className="text-primary">
          {icon}
        </span>
        {title}
      </h3>
      {children}
    </section>
  );
}

export function Results({
  survey,
  all,
  onChanged,
}: {
  survey: Survey;
  all: Survey[];
  onChanged: () => Promise<void>;
}) {
  const panel = usePanel();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const still = useReducedMotion();
  const s = survey.summary;
  const score = enps(s);
  const trend = score === null ? [] : history(all, survey);
  const at = trend.findIndex((x) => x.id === survey.id);
  const delta = at > 0 ? score! - trend[at - 1]!.score : null;
  const departments = s.departments ?? [];
  const announce =
    panel.permissions.has("announcements.manage") && panel.features.has("announcements");

  async function pdf() {
    setBusy(true);
    await surveyPdf(panel, survey).catch(() => toast.error(t("PDF hazırlanamadı")));
    setBusy(false);
  }

  function share() {
    const lines = [
      t("{asked} kişiden {responses} yanıt", {
        asked: survey.asked ?? 0,
        responses: s.responses ?? 0,
      }),
      ...(score === null ? [] : [`${t("Tavsiye puanı (eNPS)")}: ${signed(score)}`]),
      // Only finished actions and plans are told, never a comment.
      ...survey.actions.map((a) => `- ${a.body}`),
    ];
    void navigate(`/${panel.slug}/duyurular`, {
      state: {
        compose: {
          title: t("Anket sonucu: {title}", { title: survey.title }),
          body: lines.join("\n"),
        },
      },
    });
  }

  return (
    <>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" disabled={busy} onClick={() => void pdf()}>
          <Download aria-hidden /> PDF
        </Button>
        <Button variant="ghost" onClick={() => surveyCsv(survey)}>
          <Download aria-hidden /> CSV
        </Button>
        {announce && (
          <Button onClick={share}>
            <Megaphone aria-hidden /> {t("Sonucu duyur")}
          </Button>
        )}
      </div>

      {score !== null && (
        <div className="grid gap-8 2xl:grid-cols-[16rem_minmax(0,1fr)]">
          <div className="flex flex-col gap-2">
            <p className="text-sm text-foreground-muted">{t("Tavsiye puanı (eNPS)")}</p>
            <p className="font-heading text-6xl font-semibold tabular-nums">{signed(score)}</p>
            {delta !== null && delta !== 0 && (
              <p className={cn("text-sm", delta > 0 ? "text-success" : "text-danger")}>
                {delta > 0
                  ? t("Önceki döneme göre {count} puan yukarı", { count: delta })
                  : t("Önceki döneme göre {count} puan aşağı", { count: -delta })}
              </p>
            )}
            <dl className="mt-3 flex flex-col gap-2 text-sm">
              {[
                [t("Tavsiye eden (9-10)"), s.promoters, "bg-success"],
                [t("Kararsız (7-8)"), s.passives, "bg-chart-5"],
                [t("Tavsiye etmeyen (0-6)"), s.detractors, "bg-warning"],
              ].map(([label, n, color]) => (
                <div key={label as string} className="flex items-center gap-2">
                  <span aria-hidden className={cn("size-2.5 rounded-full", color as string)} />
                  <dt className="flex-1">{label}</dt>
                  <dd className="font-medium tabular-nums">{n}</dd>
                </div>
              ))}
            </dl>
          </div>
          {survey.questions
            .filter((q) => q.kind === "enps")
            .map((q) => (
              <Distribution key={q.id} result={s.questions?.[q.id]} />
            ))}
        </div>
      )}

      {departments.length > 0 && <Highlights survey={survey} departments={departments} />}

      {score !== null && departments.length > 0 && (
        <Section icon={<UsersRound className="size-4" />} title={t("Bölümlere göre puan")}>
          <ul className="flex flex-col gap-3">
            {departments.map((d) => (
              <li
                key={d.name}
                className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_3rem] items-center gap-3 text-sm sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_6rem_3rem]"
              >
                <span className="truncate">{d.name}</span>
                {/* The score runs from -100 to +100: the bar grows from the middle. */}
                <span aria-hidden className="relative h-7 rounded-md bg-surface-muted">
                  <span className="absolute inset-y-0 left-1/2 w-px bg-border-strong" />
                  <motion.span
                    className={cn(
                      "absolute inset-y-0.5 rounded-sm",
                      d.score! < 0 ? "right-1/2 bg-warning" : "left-1/2 bg-primary",
                    )}
                    initial={still ? false : { width: 0 }}
                    animate={{ width: `${Math.abs(d.score!) / 2}%` }}
                    transition={{ duration: 0.6 }}
                  />
                </span>
                <span className="hidden text-foreground-muted tabular-nums sm:block">
                  {t("{count} yanıt", { count: d.responses })}
                </span>
                <span className="text-right font-semibold tabular-nums">{signed(d.score!)}</span>
              </li>
            ))}
          </ul>
          <Hidden />
        </Section>
      )}

      {trend.length > 1 && (
        <Section icon={<ChartColumn className="size-4" />} title={t("Dönemlere göre puan")}>
          <TimeChart
            flush
            kind="area"
            caption={t("Dönemlere göre tavsiye puanı")}
            empty={t("Puanların hepsi sıfır")}
            series={[{ key: "score", label: t("Puan") }]}
            data={trend.map((x) => ({
              x: month.format(new Date(`${x.on}T00:00:00`)),
              score: x.score,
            }))}
          />
        </Section>
      )}

      <div className="grid gap-x-10 gap-y-6 xl:grid-cols-2">
        {survey.questions
          .filter((q) => q.kind === "scale" || q.kind === "choice")
          .map((q) => (
            <QuestionBlock key={q.id} question={q} result={s.questions?.[q.id]} />
          ))}
      </div>

      {departments.length > 0 && <Heat survey={survey} departments={departments} />}

      {survey.questions
        .filter((q) => q.kind === "text" && s.questions?.[q.id]?.comments?.length)
        .map((q) => (
          <Section key={q.id} icon={<MessageSquareText className="size-4" />} title={q.text}>
            <ul className="grid gap-x-10 gap-y-4 xl:grid-cols-2">
              {s.questions![q.id]!.comments!.map((c, i) => (
                <li key={i} className="min-w-0 border-l-2 border-border pl-4 text-sm break-words">
                  {c}
                </li>
              ))}
            </ul>
            <p className="text-xs text-foreground-muted">
              {t("Yorumlar karışık sırada; yanında ad, bölüm, puan ya da saat yok.")}
            </p>
          </Section>
        ))}

      <Actions survey={survey} onChanged={onChanged} />
    </>
  );
}

function Hidden() {
  return (
    <p className="flex items-center gap-2 text-sm text-foreground-muted">
      <LockKeyhole aria-hidden className="size-4 shrink-0" />
      {t("Beşten az yanıt veren bölümler gösterilmez.")}
    </p>
  );
}

const bandColor = (n: number) => (n >= 9 ? "bg-success" : n >= 7 ? "bg-chart-5" : "bg-warning");

function Distribution({ result }: { result?: QuestionResult }) {
  const [bar, setBar] = useState<number | null>(null);
  const still = useReducedMotion();
  const counts = Array.from({ length: 11 }, (_, n) => result?.counts?.[n] ?? 0);
  const max = Math.max(1, ...counts);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p aria-live="polite" className="text-sm text-foreground-muted">
        {bar === null
          ? t("Verilen puanların dağılımı")
          : t("{score} puan: {count} yanıt, %{share}", {
              score: bar,
              count: counts[bar]!,
              share: Math.round((100 * counts[bar]!) / (result?.n || 1)),
            })}
      </p>
      <ol className="flex h-52 items-end gap-1 sm:gap-2">
        {counts.map((count, n) => (
          <li
            key={n}
            aria-label={t("{score} puan: {count} yanıt", { score: n, count })}
            tabIndex={0}
            onMouseEnter={() => setBar(n)}
            onMouseLeave={() => setBar(null)}
            onFocus={() => setBar(n)}
            onBlur={() => setBar(null)}
            className={cn(
              "flex h-full flex-1 flex-col items-center justify-end gap-1.5 rounded-md transition-opacity focus-visible:outline-2 focus-visible:outline-primary",
              bar !== null && bar !== n && "opacity-40",
            )}
          >
            <span className="h-4 text-xs text-foreground-muted tabular-nums">{count || ""}</span>
            <span aria-hidden className="relative w-full flex-1">
              <motion.span
                className={cn("absolute inset-x-0 bottom-0 rounded-t-md", bandColor(n))}
                initial={still ? false : { height: 0 }}
                animate={{ height: `${(count / max) * 100}%` }}
                transition={{ duration: 0.5, delay: n * 0.03 }}
              />
            </span>
            <span aria-hidden className="text-xs font-medium tabular-nums">
              {n}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Plain facts read off the numbers: the best and the weakest department. */
function Highlights({ survey, departments }: { survey: Survey; departments: Department[] }) {
  const key = survey.questions.find((q) => q.kind === "enps" || q.kind === "scale");
  if (!key || departments.length < 2) return null;
  const sorted = departments
    .filter((d) => d.values?.[key.id] !== undefined)
    .sort((a, b) => b.values![key.id]! - a.values![key.id]!);
  const [best, worst] = [sorted[0], sorted.at(-1)];
  if (!best || !worst || best.values![key.id] === worst.values![key.id]) return null;
  return (
    <p className="flex items-start gap-2 text-sm">
      <Zap aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
      {t("En güçlü bölüm {best}, en çok destek isteyen {worst}.", {
        best: best.name,
        worst: worst.name,
      })}
    </p>
  );
}

function QuestionBlock({ question, result }: { question: Question; result?: QuestionResult }) {
  const counts = result?.counts;
  const keys = question.kind === "choice" ? question.options! : ["1", "2", "3", "4", "5"];
  const max = Math.max(1, ...Object.values(counts ?? {}));
  return (
    <Section icon={<ClipboardList className="size-4" />} title={question.text}>
      {!counts ? (
        <p className="text-sm text-foreground-muted">{t("Beşten az yanıt var")}</p>
      ) : (
        <>
          {question.kind === "scale" && (
            <p className="flex items-baseline gap-2">
              <span className="font-heading text-4xl font-semibold tabular-nums">
                {decimal.format(result!.avg!)}
              </span>
              <span className="text-sm text-foreground-muted">
                / 5, {t("{count} yanıt", { count: result!.n! })}
              </span>
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {keys.map((k) => (
              <li key={k} className="flex flex-col gap-1.5 text-sm">
                <span className="flex justify-between gap-3">
                  <span className="min-w-0 break-words">{k}</span>
                  <span className="font-medium tabular-nums">{counts[k] ?? 0}</span>
                </span>
                <span aria-hidden className="h-2 rounded-full bg-surface-muted">
                  <span
                    className="block h-full rounded-full bg-chart-1"
                    style={{ width: `${((counts[k] ?? 0) / max) * 100}%` }}
                  />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

/** Departments against the scored questions; the server already hid the small groups. */
function Heat({ survey, departments }: { survey: Survey; departments: Department[] }) {
  const questions = survey.questions.filter((q) => q.kind === "enps" || q.kind === "scale");
  if (questions.length < 2) return null;
  const strength = (q: Question, v: number) => (q.kind === "enps" ? (v + 100) / 200 : (v - 1) / 4);
  return (
    <Section icon={<Layers className="size-4" />} title={t("Bölüm ve soru tablosu")}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[28rem] border-separate border-spacing-1 text-sm">
          <thead>
            <tr>
              <td />
              {questions.map((q) => (
                <th
                  key={q.id}
                  scope="col"
                  className="max-w-48 px-2 pb-1 text-left align-bottom text-xs font-medium text-foreground-muted"
                >
                  {q.text}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {departments.map((d) => (
              <tr key={d.name}>
                <th scope="row" className="pr-2 text-left font-medium">
                  {d.name}
                </th>
                {questions.map((q) => {
                  const v = d.values?.[q.id];
                  return (
                    <td
                      key={q.id}
                      className="rounded-md px-3 py-2 font-semibold tabular-nums"
                      style={
                        v === undefined
                          ? undefined
                          : {
                              backgroundColor: `color-mix(in srgb, var(--chart-1) ${Math.round(8 + 30 * strength(q, v))}%, transparent)`,
                            }
                      }
                    >
                      {v === undefined ? "–" : q.kind === "enps" ? signed(v) : decimal.format(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Hidden />
    </Section>
  );
}

function Actions({ survey, onChanged }: { survey: Survey; onChanged: () => Promise<void> }) {
  const [body, setBody] = useState("");
  const [owner, setOwner] = useState("");
  const [due, setDue] = useState("");

  async function call(fn: string, args: Record<string, unknown>) {
    const { error } = await supabase.rpc(fn, args);
    if (error) toast.error(t("İşlem yapılamadı. Sayfayı yenileyip tekrar deneyin."));
    await onChanged();
    return !error;
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    const ok = await call("add_survey_action", {
      p_survey_id: survey.id,
      p_body: body,
      p_owner: owner,
      p_due_on: due || null,
    });
    if (!ok) return;
    setBody("");
    setOwner("");
    setDue("");
  }

  return (
    <Section icon={<ClipboardList className="size-4" />} title={t("Alınan aksiyonlar")}>
      <ul className="flex flex-col divide-y divide-border">
        {survey.actions.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={a.done}
                onChange={() => void call("set_survey_action", { p_id: a.id, p_done: !a.done })}
              />
              <span
                className={cn(
                  "min-w-0 font-medium break-words",
                  a.done && "text-foreground-muted line-through",
                )}
              >
                {a.body}
              </span>
            </label>
            <span className="text-foreground-muted">
              {[a.owner, a.due_on && day(a.due_on)].filter(Boolean).join(", ")}
            </span>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t("Aksiyonu sil")}
              onClick={() => void call("set_survey_action", { p_id: a.id, p_done: null })}
            >
              <X aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
      <form className="flex flex-wrap gap-2" onSubmit={add}>
        <Input
          aria-label={t("Yeni aksiyon")}
          placeholder={t("Bu sonuca göre ne yapacaksınız?")}
          className="min-w-56 flex-[2]"
          maxLength={300}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <Input
          aria-label={t("Sorumlu")}
          placeholder={t("Sorumlu")}
          className="min-w-36 flex-1"
          maxLength={120}
          value={owner}
          onChange={(e) => setOwner(e.target.value)}
        />
        <Input
          type="date"
          aria-label={t("Son tarih")}
          className="w-44"
          value={due}
          onChange={(e) => setDue(e.target.value)}
        />
        <Button type="submit" variant="secondary" disabled={!body.trim()}>
          <Plus aria-hidden /> {t("Aksiyon ekle")}
        </Button>
      </form>
    </Section>
  );
}
