import { t } from "@motivera/ui/i18n";
import { Alert, Button, Field, Input, Switch, toast } from "@motivera/ui";
import { Plus, X } from "@motivera/ui/icons";
import { useEffect, useId, useState } from "react";
import { supabase } from "../lib/supabase";
import { type PollDraft, percent } from "./announcements";

/** What announcement_poll returns: totals are null while they are hidden from the reader. */
interface Poll extends PollDraft {
  can_vote: boolean;
  voted: boolean;
  my_choices: number[] | null;
  voters: number | null;
  counts: number[] | null;
}

function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span>
        {label}
        <span className="block text-xs text-foreground-muted">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

/** The poll part of the announcement form; undefined while the saved poll is loading, null when there is none. */
export function PollEditor({
  poll,
  onChange,
}: {
  poll: PollDraft | null | undefined;
  onChange: (poll: PollDraft | null) => void;
}) {
  const setOption = (i: number, v: string) =>
    poll && onChange({ ...poll, options: poll.options.map((o, n) => (n === i ? v : o)) });
  return (
    <div className="flex flex-col gap-4">
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>
          {t("Anket ekle")}
          <span className="block text-xs text-foreground-muted">
            {t("Alıcılar duyurunun altında oy verir.")}
          </span>
        </span>
        <Switch
          checked={!!poll}
          disabled={poll === undefined}
          onCheckedChange={(on) =>
            onChange(
              on ? { question: "", options: ["", ""], multiple: false, anonymous: true } : null,
            )
          }
        />
      </label>
      {poll && (
        <fieldset className="flex flex-col gap-4 rounded-card border border-border p-4">
          <legend className="sr-only">{t("Anket")}</legend>
          <Field label={t("Soru")}>
            {(p) => (
              <Input
                {...p}
                maxLength={200}
                value={poll.question}
                onChange={(e) => onChange({ ...poll, question: e.target.value })}
              />
            )}
          </Field>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t("Seçenekler")}</span>
            {poll.options.map((o, i) => (
              <div key={i} className="flex items-center gap-2">
                <Input
                  aria-label={t("{x}. seçenek", { x: i + 1 })}
                  placeholder={t("{x}. seçenek", { x: i + 1 })}
                  maxLength={100}
                  value={o}
                  onChange={(e) => setOption(i, e.target.value)}
                />
                {poll.options.length > 2 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={t("{x}. seçeneği sil", { x: i + 1 })}
                    onClick={() =>
                      onChange({ ...poll, options: poll.options.filter((_, n) => n !== i) })
                    }
                  >
                    <X className="size-4" />
                  </Button>
                )}
              </div>
            ))}
            {poll.options.length < 10 && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="self-start"
                onClick={() => onChange({ ...poll, options: [...poll.options, ""] })}
              >
                <Plus className="size-4" />
                {t("Seçenek ekle")}
              </Button>
            )}
          </div>
          <SwitchRow
            label={t("Birden çok seçenek seçilebilsin")}
            hint={t("Kapalıyken herkes tek seçenek işaretler.")}
            checked={poll.multiple}
            onChange={(multiple) => onChange({ ...poll, multiple })}
          />
          <SwitchRow
            label={t("Gizli oylama")}
            hint={
              poll.anonymous
                ? t("Kimin neyi seçtiği saklanmaz. Sonuçlar 3 oydan sonra görünür.")
                : t(
                    "Kimin neyi seçtiğini duyuru yöneticileri görür; çalışana oy vermeden önce söylenir.",
                  )
            }
            checked={poll.anonymous}
            onChange={(anonymous) => onChange({ ...poll, anonymous })}
          />
        </fieldset>
      )}
    </div>
  );
}

function Results({ poll }: { poll: Poll }) {
  if (!poll.counts)
    return (
      <p className="text-sm text-foreground-muted">
        {t("{count} kişi oy verdi. Gizli oylamada sonuçlar 3 oydan sonra görünür.", {
          count: poll.voters ?? 0,
        })}
      </p>
    );
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {poll.options.map((o, i) => {
          const share = percent(poll.counts?.[i] ?? 0, poll.voters ?? 0);
          return (
            <li key={o} className="flex flex-col gap-1 text-sm">
              <span className="flex justify-between gap-3">
                <span className="min-w-0 break-words">
                  {o}
                  {poll.my_choices?.includes(i + 1) && (
                    <span className="text-foreground-muted"> {t("(sizin oyunuz)")}</span>
                  )}
                </span>
                <span className="shrink-0 tabular-nums text-foreground-muted">
                  %{share} · {poll.counts?.[i]}
                </span>
              </span>
              <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface">
                <span
                  className="block h-full rounded-full bg-primary"
                  style={{ width: `${share}%` }}
                />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-foreground-muted">
        {t("{count} kişi oy verdi.", { count: poll.voters ?? 0 })}
        {poll.multiple && t(" Birden çok seçenek seçilebildiği için toplam %100'ü aşabilir.")}
      </p>
    </div>
  );
}

/** The poll of a published announcement: the ballot, or the totals after voting. Nothing when there is no poll. */
export function PollBox({ id, report = false }: { id: string; report?: boolean }) {
  const [poll, setPoll] = useState<Poll | null>();
  const [failed, setFailed] = useState(false);
  const [names, setNames] =
    useState<{ employee_id: string; full_name: string; choices: number[] }[]>();
  const [chosen, setChosen] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const name = useId();

  useEffect(() => {
    let live = true;
    supabase.rpc("announcement_poll", { p_id: id }).then(({ data, error }) => {
      if (!live) return;
      setFailed(!!error);
      setPoll((data as Poll | null) ?? null);
      if (report && data && !(data as Poll).anonymous)
        supabase
          .rpc("announcement_poll_report", { p_id: id })
          .then((r) => live && setNames(r.data ?? undefined));
    });
    return () => {
      live = false;
    };
  }, [id, report, version]);

  if (failed)
    return <Alert title={t("Anket yüklenemedi")}>{t("Pencereyi kapatıp yeniden açın.")}</Alert>;
  if (!poll) return null;

  async function vote() {
    setBusy(true);
    const { error } = await supabase.rpc("vote_announcement", { p_id: id, p_choices: chosen });
    setBusy(false);
    if (error) toast.error(error.message);
    else toast.success(t("Oyunuz kaydedildi"));
    setVersion((v) => v + 1);
  }

  return (
    <section className="flex flex-col gap-3 rounded-card border border-border p-4">
      <h3 className="font-heading text-sm font-semibold">{poll.question}</h3>
      {report || !poll.can_vote ? (
        <Results poll={poll} />
      ) : (
        <>
          <div
            role={poll.multiple ? "group" : "radiogroup"}
            aria-label={poll.question}
            className="flex flex-col gap-1"
          >
            {poll.options.map((o, i) => (
              <label key={o} className="flex min-h-11 items-center gap-3 text-sm">
                <input
                  type={poll.multiple ? "checkbox" : "radio"}
                  name={name}
                  className="size-4 shrink-0 accent-primary"
                  checked={chosen.includes(i + 1)}
                  onChange={(e) =>
                    setChosen(
                      !poll.multiple
                        ? [i + 1]
                        : e.target.checked
                          ? [...chosen, i + 1]
                          : chosen.filter((c) => c !== i + 1),
                    )
                  }
                />
                <span className="min-w-0 break-words">{o}</span>
              </label>
            ))}
          </div>
          <p className="text-xs text-foreground-muted">
            {poll.anonymous
              ? t("Gizli oylama: seçiminiz adınızla birlikte saklanmaz.")
              : t("İsimli oylama: duyuru yöneticileri neyi seçtiğinizi görür.")}{" "}
            {poll.multiple && t("Birden çok seçenek işaretleyebilirsiniz. ")}
            {t("Oyunuzu sonradan değiştiremezsiniz.")}
          </p>
          <Button
            className="self-start"
            disabled={busy || chosen.length === 0}
            onClick={() => void vote()}
          >
            {t("Oy ver")}
          </Button>
        </>
      )}
      {names && names.length > 0 && (
        <ul className="flex max-h-60 flex-col divide-y divide-border overflow-y-auto border-t border-border text-sm">
          {names.map((n) => (
            <li key={n.employee_id} className="flex justify-between gap-3 py-2">
              <span>{n.full_name}</span>
              <span className="text-right text-xs text-foreground-muted">
                {n.choices.map((c) => poll.options[c - 1]).join(", ")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
