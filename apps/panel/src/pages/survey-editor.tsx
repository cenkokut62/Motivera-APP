import { t } from "@motivera/ui/i18n";
import {
  Button,
  Field,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  cn,
  toast,
} from "@motivera/ui";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarClock,
  EyeOff,
  Plus,
  Trash2,
} from "@motivera/ui/icons";
import { useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { PhoneFrame } from "./phone-frame";
import {
  KINDS,
  TEMPLATES,
  isClassic,
  type Audience,
  type Kind,
  type Question,
  type Repeat,
  type Survey,
} from "./survey-model";

interface Group {
  id: string;
  name: string;
  people: number;
}
interface Reach {
  all: number;
  departments: Group[];
  locations: Group[];
}

/** A new survey, a draft or planned one being changed, or a copy of any survey. */
export function SurveyEditor({
  survey,
  copy,
  onClose,
}: {
  survey?: Survey;
  copy?: boolean;
  onClose: () => void;
}) {
  const panel = usePanel();
  const [template, setTemplate] = useState<string>();
  const [title, setTitle] = useState(survey?.title ?? "");
  const [questions, setQuestions] = useState<Question[]>(survey?.questions ?? []);
  const [audience, setAudience] = useState<Audience>(survey?.audience ?? "all");
  const [targets, setTargets] = useState<string[]>(survey?.targets ?? []);
  const [repeat, setRepeat] = useState<Repeat>(survey?.repeat ?? "once");
  const [days, setDays] = useState(survey ? String(survey.days ?? "") : "7");
  const [remind, setRemind] = useState(survey?.remind ?? true);
  const [openOn, setOpenOn] = useState(
    survey?.status === "planned" && !copy ? survey.opened_on : "",
  );
  const [reach, setReach] = useState<Reach>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase
      .rpc("survey_audience", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setReach((data as Reach | null) ?? undefined));
  }, [panel.tenantId]);

  const groups = audience === "all" ? [] : (reach?.[audience] ?? []);
  const people =
    audience === "all"
      ? (reach?.all ?? 0)
      : groups.filter((g) => targets.includes(g.id)).reduce((n, g) => n + g.people, 0);
  const hire = repeat === "hire";
  const tooFew = !hire && audience !== "all" && people < 5;
  const complete =
    title.trim() !== "" &&
    questions.length > 0 &&
    questions.every(
      (q) =>
        q.text.trim() !== "" &&
        (q.kind !== "choice" || (q.options ?? []).filter((o) => o.trim()).length >= 2),
    );
  const phoneNeedsUpdate = questions.length > 0 && !isClassic(questions);

  const patch = (id: string, change: Partial<Question>) =>
    setQuestions((qs) => qs.map((q) => (q.id === id ? { ...q, ...change } : q)));
  const move = (i: number, by: number) =>
    setQuestions((qs) => {
      const next = [...qs];
      [next[i], next[i + by]] = [next[i + by]!, next[i]!];
      return next;
    });

  async function save(action: "draft" | "schedule" | "open") {
    setBusy(true);
    const { error } = await supabase.rpc("save_survey", {
      p_tenant_id: panel.tenantId,
      p_id: copy ? null : (survey?.id ?? null),
      p_survey: {
        title,
        questions,
        audience,
        targets,
        repeat,
        days: days && !hire ? Number(days) : null,
        remind: remind && !hire,
        action,
        open_on: openOn || null,
      },
    });
    setBusy(false);
    // The server's own sentence says what is wrong (group too small, missing option).
    if (error)
      return toast.error(error.code === "P0001" ? error.message : t("Anket kaydedilemedi"));
    toast.success(
      action === "open"
        ? t("Anket açıldı")
        : action === "schedule"
          ? t("Anket zamanlandı")
          : t("Taslak kaydedildi"),
    );
    onClose();
  }

  return (
    <Page
      title={survey && !copy ? t("Anketi düzenle") : t("Yeni anket")}
      description={t("Açıldıktan sonra sorular değiştirilemez.")}
      actions={
        <Button variant="ghost" onClick={onClose}>
          <ArrowLeft aria-hidden /> {t("Anketlere dön")}
        </Button>
      }
    >
      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex min-w-0 flex-col gap-6">
          {!survey && (
            <div className="grid gap-x-6 sm:grid-cols-2 2xl:grid-cols-4">
              {TEMPLATES.map((x) => (
                <button
                  key={x.key}
                  type="button"
                  aria-pressed={template === x.key}
                  onClick={() => {
                    setTemplate(x.key);
                    setQuestions(x.questions());
                    setRepeat(x.repeat);
                    setTitle(x.key === "blank" ? "" : t(x.name));
                  }}
                  className={cn(
                    "border-b-2 py-3 text-left",
                    template === x.key ? "border-primary" : "border-border",
                  )}
                >
                  <span className="block text-sm font-medium">{t(x.name)}</span>
                  <span className="block text-xs text-foreground-muted">{t(x.note)}</span>
                </button>
              ))}
            </div>
          )}

          <Field label={t("Anket adı")}>
            {(p) => (
              <Input
                {...p}
                maxLength={150}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
          </Field>
          <ol className="flex flex-col divide-y divide-border">
            {questions.map((q, i) => (
              <li key={q.id} className="flex flex-col gap-3 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-6 font-heading font-semibold tabular-nums">{i + 1}</span>
                  <Select
                    value={q.kind}
                    onValueChange={(v) =>
                      patch(q.id, {
                        kind: v as Kind,
                        options: v === "choice" ? ["", ""] : undefined,
                      })
                    }
                  >
                    <SelectTrigger
                      className="w-52"
                      aria-label={t("{number}. sorunun türü", { number: i + 1 })}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(KINDS).map(([v, label]) => (
                        <SelectItem key={v} value={v}>
                          {t(label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span className="ml-auto flex">
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t("Yukarı taşı")}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t("Aşağı taşı")}
                      disabled={i === questions.length - 1}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={t("Soruyu sil")}
                      onClick={() => setQuestions((qs) => qs.filter((x) => x.id !== q.id))}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </span>
                </div>
                <Input
                  aria-label={t("{number}. soru", { number: i + 1 })}
                  maxLength={300}
                  value={q.text}
                  onChange={(e) => patch(q.id, { text: e.target.value })}
                />
                {q.kind === "choice" && (
                  <Input
                    aria-label={t("Seçenekler")}
                    placeholder={t("Seçenekleri virgülle ayırın, 2 ile 8 arası")}
                    value={(q.options ?? []).join(",")}
                    onChange={(e) => patch(q.id, { options: e.target.value.split(",") })}
                  />
                )}
              </li>
            ))}
          </ol>
          <Button
            variant="secondary"
            className="self-start"
            disabled={questions.length >= 10}
            onClick={() =>
              setQuestions((qs) => [
                ...qs,
                {
                  id: `q${Math.max(0, ...qs.map((q) => Number(q.id.slice(1)))) + 1}`,
                  kind: "scale",
                  text: "",
                },
              ])
            }
          >
            <Plus aria-hidden /> {t("Soru ekle")}
          </Button>
          {phoneNeedsUpdate && (
            <p className="text-sm text-foreground-muted">
              {t(
                "Mobil uygulama güncellenene kadar bu anketi telefondan yanıtlayamazlar; tek soruluk tavsiye anketi her sürümde çalışır.",
              )}
            </p>
          )}

          <div className="grid gap-4 border-t border-border pt-6 sm:grid-cols-3">
            <Field label={t("Kime")}>
              {(p) => (
                <Select
                  value={audience}
                  onValueChange={(v) => {
                    setAudience(v as Audience);
                    setTargets([]);
                  }}
                >
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tüm firma")}</SelectItem>
                    <SelectItem value="departments">{t("Seçilen bölümler")}</SelectItem>
                    <SelectItem value="locations">{t("Seçilen lokasyonlar")}</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label={t("Tekrar")}>
              {(p) => (
                <Select value={repeat} onValueChange={(v) => setRepeat(v as Repeat)}>
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="once">{t("Tek sefer")}</SelectItem>
                    <SelectItem value="monthly">{t("Her ay")}</SelectItem>
                    <SelectItem value="quarterly">{t("Üç ayda bir")}</SelectItem>
                    <SelectItem value="hire">{t("İşe girişten 30 gün sonra")}</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </Field>
            {!hire && (
              <Field label={t("Açık kalacağı gün")} hint={t("Boş bırakırsanız siz kapatırsınız.")}>
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    min={1}
                    max={60}
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                  />
                )}
              </Field>
            )}
          </div>
          {audience !== "all" && (
            <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
              <legend className="sr-only">{t("Kime")}</legend>
              {groups.map((g) => (
                <label key={g.id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={targets.includes(g.id)}
                    onChange={(e) =>
                      setTargets(
                        e.target.checked ? [...targets, g.id] : targets.filter((x) => x !== g.id),
                      )
                    }
                  />
                  {g.name}
                  <span className="text-foreground-muted tabular-nums">{g.people}</span>
                </label>
              ))}
            </fieldset>
          )}
          {hire ? (
            <p className="text-sm text-foreground-muted">
              {t(
                "Her çalışana işe girişinin 30. gününde gider. Katılım gösterilmez; sonuçlar anketi kapatınca, en az beş yanıt varsa açılır.",
              )}
            </p>
          ) : (
            <>
              <label className="flex items-center gap-3 text-sm">
                <Switch checked={remind} onCheckedChange={setRemind} disabled={!days} />
                {t("Kapanıştan 2 gün önce yanıtlamayanlara hatırlat")}
              </label>
              <Field label={t("Zamanlanacaksa açılacağı gün")} className="max-w-60">
                {(p) => (
                  <Input
                    {...p}
                    type="date"
                    value={openOn}
                    onChange={(e) => setOpenOn(e.target.value)}
                  />
                )}
              </Field>
            </>
          )}
          {tooFew && (
            <p role="alert" className="text-sm text-warning">
              {t("Seçilen grupta en az beş hesaplı çalışan olmalı; yoksa sonuç hiç açılamaz.")}
            </p>
          )}

          <div className="bg-surface sm:sticky sm:bottom-0 sm:pb-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background py-3 pr-3 pl-5 shadow-lg">
              <span className="text-sm text-foreground-muted">
                {!hire && reach && t("{count} kişiye gidecek", { count: people })}
              </span>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  disabled={busy || !complete}
                  onClick={() => void save("draft")}
                >
                  {t("Taslak kaydet")}
                </Button>
                {!hire && (
                  <Button
                    variant="secondary"
                    disabled={busy || !complete || !openOn || tooFew}
                    onClick={() => void save("schedule")}
                  >
                    <CalendarClock aria-hidden /> {t("Zamanla")}
                  </Button>
                )}
                <Button disabled={busy || !complete || tooFew} onClick={() => void save("open")}>
                  {t("Anketi aç")}
                </Button>
              </div>
            </div>
          </div>
        </div>
        <aside className="flex flex-col gap-2 xl:sticky xl:top-6 xl:self-start">
          <p className="text-sm text-foreground-muted">{t("Telefonda böyle görünür")}</p>
          <Phone title={title} questions={questions} />
        </aside>
      </div>
    </Page>
  );
}

function Phone({ title, questions }: { title: string; questions: Question[] }) {
  return (
    <PhoneFrame label={t("Telefon önizlemesi")}>
      <div>
        <p className="font-heading text-lg font-semibold break-words">{title || t("Anket adı")}</p>
        <p className="flex items-center gap-1.5 text-xs text-foreground-muted">
          <EyeOff aria-hidden className="size-3.5" /> {t("İsimsiz")}
        </p>
      </div>
      {questions.length === 0 && (
        <p className="text-sm text-foreground-muted">{t("Soru ekleyince burada görünür.")}</p>
      )}
      {questions.map((q) => (
        <div key={q.id} className="flex flex-col gap-2 border-t border-border pt-3">
          <p className="text-sm font-medium break-words">{q.text}</p>
          {q.kind === "enps" || q.kind === "scale" ? (
            <div className="flex gap-1">
              {Array.from({ length: q.kind === "enps" ? 11 : 5 }, (_, i) => (
                <span
                  key={i}
                  className="grid h-8 flex-1 place-content-center rounded-md border border-border text-xs tabular-nums"
                >
                  {q.kind === "enps" ? i : i + 1}
                </span>
              ))}
            </div>
          ) : q.kind === "choice" ? (
            (q.options ?? [])
              .filter((o) => o.trim())
              .map((o, i) => (
                <span key={i} className="rounded-md border border-border px-3 py-2 text-xs">
                  {o}
                </span>
              ))
          ) : (
            <span className="h-16 rounded-md border border-border" />
          )}
        </div>
      ))}
    </PhoneFrame>
  );
}
