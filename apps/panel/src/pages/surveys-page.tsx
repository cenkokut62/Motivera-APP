import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Badge,
  Block,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Page,
  Textarea,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { MessageSquareText } from "@motivera/ui/icons";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

interface Summary {
  responses: number;
  promoters?: number;
  passives?: number;
  detractors?: number;
  departments?: { name: string; responses: number; score: number }[] | null;
  comments?: string[] | null;
}
interface Survey {
  id: string;
  title: string;
  status: "open" | "closed";
  opened_on: string;
  closed_on: string | null;
  asked: number;
  summary: Summary;
}

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });
const day = (v: string) => dateFmt.format(new Date(`${v}T00:00:00`));
const SCORES = Array.from({ length: 11 }, (_, i) => i);

/** /:slug/anketler — answer open surveys; with surveys.manage, open them and read the totals. */
export function SurveysPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("surveys.manage");
  const [mine, setMine] = useState<{ id: string; title: string }[]>([]);
  const [all, setAll] = useState<Survey[]>([]);

  const load = useCallback(async () => {
    const args = { p_tenant_id: panel.tenantId };
    const [open, list] = await Promise.all([
      supabase.rpc("my_surveys", args),
      manage ? supabase.rpc("survey_list", args) : null,
    ]);
    setMine((open.data ?? []) as typeof mine);
    setAll((list?.data ?? []) as Survey[]);
  }, [panel.tenantId, manage]);
  useEffect(() => {
    void load();
  }, [load, panel.revision]);

  return (
    <Page
      title={t("Anketler")}
      description={t("İsimsiz tavsiye anketi. Yanıtınız adınızla birlikte saklanmaz.")}
    >
      {mine.length === 0 && !manage && (
        <EmptyState title={t("Yanıtınızı bekleyen anket yok")} illustration="clear" />
      )}
      {mine.map((s) => (
        <Answer key={s.id} survey={s} onDone={load} />
      ))}
      {manage && (
        <>
          <NewSurvey onSaved={load} />
          {all.map((s) => (
            <Results key={s.id} survey={s} onChanged={load} />
          ))}
        </>
      )}
    </Page>
  );
}

function Answer({
  survey,
  onDone,
}: {
  survey: { id: string; title: string };
  onDone: () => Promise<void>;
}) {
  const [score, setScore] = useState<number>();
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.rpc("answer_survey", {
      p_id: survey.id,
      p_score: score,
      p_comment: comment,
    });
    setBusy(false);
    if (error) return toast.error(t("Gönderilemedi. Sayfayı yenileyip tekrar deneyin."));
    toast.success(t("Yanıtınız alındı"));
    await onDone();
  }

  return (
    <Block title={survey.title} icon={MessageSquareText} bodyClassName={blockBodyClass}>
      <form onSubmit={send} className="flex flex-col gap-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">
            {t("Bu işyerini bir tanıdığınıza ne kadar tavsiye edersiniz? (0 hiç, 10 kesinlikle)")}
          </legend>
          <div className="flex flex-wrap gap-2">
            {SCORES.map((n) => (
              <Button
                key={n}
                type="button"
                size="icon-sm"
                variant={score === n ? "primary" : "secondary"}
                aria-pressed={score === n}
                onClick={() => setScore(n)}
              >
                {n}
              </Button>
            ))}
          </div>
        </fieldset>
        <Field
          label={t("Yorumunuz (isteğe bağlı)")}
          hint={t("Adınızı ya da sizi tanıtacak bir ayrıntıyı yazmayın.")}
        >
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              maxLength={1000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" className="self-start" disabled={busy || score === undefined}>
          {t("Gönder")}
        </Button>
      </form>
    </Block>
  );
}

function NewSurvey({ onSaved }: { onSaved: () => Promise<void> }) {
  const panel = usePanel();
  const [title, setTitle] = useState("");

  async function open(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.rpc("open_survey", {
      p_tenant_id: panel.tenantId,
      p_title: title,
    });
    if (error) return toast.error(t("Anket açılamadı. Tekrar deneyin."));
    setTitle("");
    toast.success(t("Anket açıldı"));
    await onSaved();
  }

  return (
    <Block
      title={t("Yeni anket")}
      icon={MessageSquareText}
      bodyClassName={blockBodyClass}
      note={t(
        "Hesabı olan bütün çalışanlara bildirim gider. Sonuçlar anket kapatılınca ve en az beş yanıt varsa açılır.",
      )}
    >
      <form onSubmit={open} className="flex flex-wrap items-end gap-3">
        <Field label={t("Anket adı")} className="min-w-56 flex-1">
          {(p) => (
            <Input
              {...p}
              maxLength={150}
              placeholder={t("Örn. Ocak tavsiye anketi")}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}
        </Field>
        <Button type="submit" disabled={!title.trim()}>
          {t("Anketi aç")}
        </Button>
      </form>
    </Block>
  );
}

function Results({ survey, onChanged }: { survey: Survey; onChanged: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const s = survey.summary;
  const score =
    s.promoters === undefined
      ? null
      : Math.round((100 * (s.promoters - (s.detractors ?? 0))) / s.responses);

  async function close() {
    const { error } = await supabase.rpc("close_survey", { p_id: survey.id });
    setConfirm(false);
    if (error) toast.error(t("Kapatılamadı", undefined, "close"));
    await onChanged();
  }

  return (
    <Block
      title={survey.title}
      icon={MessageSquareText}
      bodyClassName={blockBodyClass}
      action={
        survey.status === "open" ? (
          <Button size="sm" variant="secondary" onClick={() => setConfirm(true)}>
            {t("Anketi kapat")}
          </Button>
        ) : (
          <Badge tone="neutral">{t("Kapandı")}</Badge>
        )
      }
    >
      <p className="text-sm text-foreground-muted">
        {day(survey.opened_on)},{" "}
        {t("{asked} kişiden {responses} yanıt", { asked: survey.asked, responses: s.responses })}
      </p>
      {score === null ? (
        <p className="text-sm">
          {survey.status === "open"
            ? t("Sonuçlar anket kapatılınca açılır.")
            : t("Beşten az yanıt var, sonuç gösterilmiyor.")}
        </p>
      ) : (
        <>
          <p className="text-3xl font-semibold tabular-nums">
            {score} <span className="text-sm font-normal text-foreground-muted">{t("eNPS")}</span>
          </p>
          <p className="text-sm">
            {t("Tavsiye eden {promoters}, kararsız {passives}, tavsiye etmeyen {detractors}", {
              promoters: s.promoters ?? 0,
              passives: s.passives ?? 0,
              detractors: s.detractors ?? 0,
            })}
          </p>
          {s.departments && (
            <ul className="text-sm">
              {s.departments.map((d) => (
                <li key={d.name}>
                  {d.name}: {d.score} ({t("{count} yanıt", { count: d.responses })})
                </li>
              ))}
            </ul>
          )}
          {s.comments && (
            <ul className="flex flex-col gap-2 text-sm">
              {s.comments.map((c, i) => (
                <li key={i} className="border-l-2 border-border pl-3">
                  {c}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t("Anket kapatılsın mı?")}
        points={[t("Kapanan anket yeniden açılamaz."), t("Kimse yeni yanıt veremez.")]}
        confirmLabel={t("Kapat", undefined, "close")}
        onConfirm={() => void close()}
      />
    </Block>
  );
}
