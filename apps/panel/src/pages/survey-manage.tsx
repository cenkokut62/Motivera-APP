import { t } from "@motivera/ui/i18n";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  Tabs,
  TabsList,
  TabsTrigger,
  cn,
  toast,
} from "@motivera/ui";
import { ReadRings } from "@motivera/ui/charts";
import {
  BellRing,
  CalendarClock,
  Check,
  Clock3,
  Copy,
  Layers,
  LockKeyhole,
  Pencil,
  PencilLine,
  Search,
  Trash2,
} from "@motivera/ui/icons";
import { type ReactNode, useState } from "react";
import { supabase } from "../lib/supabase";
import { Results } from "./survey-results";
import { day, enps, history, meta, signed, type Survey } from "./survey-model";

const FILTERS = [
  { key: "all", label: () => t("Tümü"), icon: Layers },
  { key: "open", label: () => t("Açık"), icon: Clock3 },
  { key: "closed", label: () => t("Kapanan"), icon: Check },
  { key: "planned", label: () => t("Zamanlanan"), icon: CalendarClock },
  { key: "draft", label: () => t("Taslak"), icon: PencilLine },
];

/** A change against the previous period: a green rising or a red falling line with an arrow head. */
function Trend({ delta }: { delta: number }) {
  if (!delta) return null;
  const up = delta > 0;
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 text-sm font-medium tabular-nums",
        up ? "text-success" : "text-danger",
      )}
    >
      <svg aria-hidden viewBox="0 0 44 24" className="h-6 w-11" fill="none" stroke="currentColor">
        <path
          d={up ? "M2 20 12 12l8 4L40 4M31 3h10v9" : "M2 4l10 8 8-4 20 12M31 21h10v-9"}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {signed(delta)}
      <span className="sr-only">{up ? t("yükseldi") : t("düştü")}</span>
    </span>
  );
}

function Stat({
  label,
  value,
  note,
  delta,
}: {
  label: string;
  value: ReactNode;
  note: string;
  delta?: number;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 lg:px-6 lg:first:pl-0">
      <dt className="text-xs text-foreground-muted">{label}</dt>
      <dd className="flex flex-wrap items-center gap-x-3 font-heading text-2xl font-semibold tabular-nums">
        {value}
        {delta !== undefined && <Trend delta={delta} />}
      </dd>
      <dd className="text-xs text-foreground-muted">{note}</dd>
    </div>
  );
}

const rate = (s: Survey) => (100 * (s.summary.responses ?? 0)) / (s.asked || 1);

function Stats({ all }: { all: Survey[] }) {
  const open = all.filter((s) => s.status === "open");
  const scored = all
    .filter((s) => s.status === "closed" && enps(s.summary) !== null)
    .sort((a, b) => b.closed_on!.localeCompare(a.closed_on!));
  const last = scored[0];
  const before = last && history(all, last).at(-2);
  const closed = all
    .filter((s) => s.status === "closed" && s.asked)
    .sort((a, b) => b.closed_on!.localeCompare(a.closed_on!));
  const mean = (list: Survey[]) =>
    Math.round(list.reduce((sum, s) => sum + rate(s), 0) / list.length);
  const recent = closed.slice(0, 4);
  const average = recent.length ? mean(recent) : null;
  const next = all
    .filter((s) => s.status === "planned")
    .sort((a, b) => a.opened_on.localeCompare(b.opened_on))[0];
  return (
    <dl className="grid grid-cols-2 gap-y-5 border-y border-border py-5 lg:grid-cols-4 lg:divide-x lg:divide-border">
      <Stat
        label={t("Açık anket")}
        value={open.length}
        note={t("{count} yanıt geldi", {
          count: open.reduce((n, s) => n + (s.summary.responses ?? 0), 0),
        })}
      />
      <Stat
        label={t("Son tavsiye puanı")}
        value={last ? signed(enps(last.summary)!) : "–"}
        delta={before && enps(last.summary)! - before.score}
        note={last ? day(last.closed_on!) : t("Henüz sonuç yok")}
      />
      <Stat
        label={t("Ortalama katılım")}
        value={average === null ? "–" : `%${average}`}
        // The same four-survey window, one survey earlier.
        delta={closed.length > 1 ? average! - mean(closed.slice(1, 5)) : undefined}
        note={t("son {count} anket", { count: recent.length })}
      />
      <Stat
        label={t("Sıradaki")}
        value={next ? day(next.opened_on) : "–"}
        note={next?.title ?? t("Zamanlanmış anket yok")}
      />
    </dl>
  );
}

export function Manage({
  all,
  onChanged,
  onEdit,
  onNew,
}: {
  all: Survey[];
  onChanged: () => Promise<void>;
  onEdit: (survey: Survey, copy?: boolean) => void;
  onNew: () => void;
}) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string>();
  const find = query.trim().toLocaleLowerCase("tr");
  const rows = all.filter(
    (s) =>
      (filter === "all" || s.status === filter) &&
      (!find || s.title.toLocaleLowerCase("tr").includes(find)),
  );
  const survey = rows.find((s) => s.id === picked) ?? rows[0];

  if (all.length === 0)
    return (
      <EmptyState
        title={t("Henüz anket yok")}
        description={t("Hazır bir şablonla ilk anketinizi birkaç dakikada açabilirsiniz.")}
        illustration="clear"
        action={<Button onClick={onNew}>{t("Yeni anket")}</Button>}
      />
    );
  return (
    <>
      <Stats all={all} />
      <div className="grid gap-8 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-3 lg:border-r lg:border-border lg:pr-4">
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted"
            />
            <Input
              type="search"
              className="pl-9"
              aria-label={t("Anket ara")}
              placeholder={t("Anket ara")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <Tabs value={filter} onValueChange={setFilter}>
            <TabsList className="flex w-full flex-wrap">
              {FILTERS.map(({ key, label, icon: Icon }) => (
                <TabsTrigger key={key} value={key} icon={<Icon aria-hidden />} className="text-xs">
                  {label()}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {rows.length === 0 && (
            <p role="status" className="py-6 text-center text-sm text-foreground-muted">
              {t("Eşleşen anket yok")}
            </p>
          )}
          <ul className="flex flex-col divide-y divide-border">
            {rows.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  aria-current={s.id === survey?.id}
                  onClick={() => setPicked(s.id)}
                  className={cn(
                    "flex w-full flex-col gap-1.5 border-l-2 py-3.5 pl-3 text-left",
                    s.id === survey?.id ? "border-primary" : "border-transparent",
                  )}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-medium">{s.title}</span>
                    {s.status === "open" && <Badge tone="success">{t("Açık")}</Badge>}
                  </span>
                  <span className="text-xs text-foreground-muted">{meta(s)}</span>
                  {!!s.asked && (
                    <span className="flex items-center gap-2 text-xs text-foreground-muted">
                      <span aria-hidden className="h-1.5 flex-1 rounded-full bg-surface-muted">
                        <span
                          className="block h-full rounded-full bg-primary"
                          style={{ width: `${rate(s)}%` }}
                        />
                      </span>
                      {s.summary.responses ?? 0} / {s.asked}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
        {survey && (
          <Detail key={survey.id} survey={survey} all={all} onChanged={onChanged} onEdit={onEdit} />
        )}
      </div>
    </>
  );
}

function Detail({
  survey,
  all,
  onChanged,
  onEdit,
}: {
  survey: Survey;
  all: Survey[];
  onChanged: () => Promise<void>;
  onEdit: (survey: Survey, copy?: boolean) => void;
}) {
  const [confirm, setConfirm] = useState<"close" | "delete" | "remind" | null>(null);
  const [busy, setBusy] = useState(false);
  const open = survey.status === "open";
  const waiting = survey.status === "draft" || survey.status === "planned";
  const hire = survey.repeat === "hire";
  const responses = survey.summary.responses ?? 0;

  async function run(action: "close" | "delete" | "remind") {
    setBusy(true);
    const fn = { close: "close_survey", delete: "delete_survey", remind: "remind_survey" }[action];
    const { data, error } = await supabase.rpc(fn, { p_id: survey.id });
    setBusy(false);
    setConfirm(null);
    if (error) toast.error(t("İşlem yapılamadı. Sayfayı yenileyip tekrar deneyin."));
    else if (action === "remind")
      toast.success(
        data
          ? t("{count} kişiye hatırlatma gönderildi", { count: data as number })
          : t("Hatırlatılacak kimse yok ya da bugün zaten hatırlatıldı"),
      );
    await onChanged();
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-heading text-xl font-semibold break-words">{survey.title}</h2>
          <p className="text-sm text-foreground-muted">
            {meta(survey)}, {survey.audience === "all" ? t("Tüm firma") : t("Seçilen gruplar")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => onEdit(survey, true)}>
            <Copy aria-hidden /> {t("Çoğalt")}
          </Button>
          {waiting && (
            <>
              <Button variant="ghost" onClick={() => setConfirm("delete")}>
                <Trash2 aria-hidden /> {t("Sil")}
              </Button>
              <Button onClick={() => onEdit(survey)}>
                <Pencil aria-hidden /> {t("Düzenle")}
              </Button>
            </>
          )}
          {open && (
            <>
              <Button variant="secondary" onClick={() => setConfirm("close")}>
                {t("Anketi kapat")}
              </Button>
              {!hire && (
                <Button onClick={() => setConfirm("remind")}>
                  <BellRing aria-hidden /> {t("Hatırlat")}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {open && (
        <div className="flex flex-col items-center gap-8 border-t border-border pt-8 sm:flex-row">
          {survey.asked !== null && (
            <ReadRings read={responses} total={survey.asked} label={t("katıldı")} />
          )}
          <dl className="grid flex-1 gap-5 sm:grid-cols-3">
            {[
              ...(survey.asked === null
                ? []
                : [[t("Yanıtlayan"), `${responses} / ${survey.asked}`]]),
              [
                t("Otomatik kapanış"),
                survey.closes_on ? day(survey.closes_on) : t("Siz kapatana kadar açık"),
              ],
              [
                t("Otomatik hatırlatma"),
                survey.remind && survey.closes_on ? t("Kapanıştan 2 gün önce") : t("Kapalı"),
              ],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-foreground-muted">{k}</dt>
                <dd className="font-heading text-lg font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {open && (
        <p className="flex items-center gap-2 text-sm text-foreground-muted">
          <LockKeyhole aria-hidden className="size-4 shrink-0" />
          {hire
            ? t(
                "Kimin yanıtladığı anlaşılmasın diye katılım da gösterilmez. Sonuçlar anket kapatılınca açılır.",
              )
            : t("Sonuçlar anket kapanınca açılır. Kimin yanıtladığı gösterilmez.")}
        </p>
      )}
      {survey.status === "closed" &&
        (responses < 5 ? (
          <EmptyState
            title={t("Sonuç gösterilmiyor")}
            description={t(
              "{asked} kişiden {responses} yanıt geldi. İsimsizlik için en az beş yanıt gerekir.",
              {
                asked: survey.asked ?? 0,
                responses,
              },
            )}
            illustration="clear"
          />
        ) : (
          <Results survey={survey} all={all} onChanged={onChanged} />
        ))}
      {waiting && (
        <ol className="flex flex-col divide-y divide-border border-t border-border">
          {survey.questions.map((q, i) => (
            <li key={q.id} className="flex gap-3 py-3 text-sm">
              <span className="font-semibold tabular-nums">{i + 1}</span>
              <span className="min-w-0 break-words">{q.text}</span>
            </li>
          ))}
        </ol>
      )}

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        busy={busy}
        tone={confirm === "remind" ? "primary" : "danger"}
        title={
          confirm === "delete"
            ? t("Anket silinsin mi?")
            : confirm === "remind"
              ? t("Yanıtlamayanlara hatırlatılsın mı?")
              : t("Anket kapatılsın mı?")
        }
        points={
          confirm === "delete"
            ? [t("Silinen anket geri gelmez.")]
            : confirm === "remind"
              ? [t("Bildirim yalnızca yanıtlamayanlara gider; kim oldukları size gösterilmez.")]
              : [t("Kapanan anket yeniden açılamaz."), t("Kimse yeni yanıt veremez.")]
        }
        confirmLabel={
          confirm === "delete"
            ? t("Sil")
            : confirm === "remind"
              ? t("Hatırlat")
              : t("Kapat", undefined, "close")
        }
        onConfirm={() => confirm && void run(confirm)}
      />
    </div>
  );
}
