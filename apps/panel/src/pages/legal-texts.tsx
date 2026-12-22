import { LEGAL_TEXT_LABELS, type LegalTextKind, legalTemplate } from "@motivera/shared";
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Page,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import { Check, History, PencilLine } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { fillPlaceholders, placeholders, toBlocks } from "./legal-fill";

interface Published {
  kind: LegalTextKind;
  version: number;
  body: string;
  published_at: string;
}
type History = Record<LegalTextKind, Published[]>;

const KINDS: LegalTextKind[] = ["privacy_notice", "special_consent"];

const ABOUT: Record<LegalTextKind, { lead: string; note: string }> = {
  privacy_notice: {
    lead: "Çalışan hangi verisinin neden işlendiğini okur.",
    note: "Personel bu metni ilk mobil girişinde okur. Yeni sürüm yayınlarsanız bir sonraki girişte yeniden görür.",
  },
  special_consent: {
    lead: "Sağlık ve engellilik gibi verileri için çalışanın ayrıca vereceği rıza.",
    note: "Özel nitelikli veri anahtarı açıksa personel mobilde bu metni görür ve rıza verir. Rıza, aydınlatma metninden ayrıdır ve çalışanın isteğine bağlıdır.",
  },
};

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });
const shortDate = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });

const EMPTY: History = { privacy_notice: [], special_consent: [] };

/** /:slug/yasal-metinler: the firm's employee texts. Fill the blanks, watch the text take shape, publish a version. */
export function LegalTextsPage({
  initial,
}: {
  /** Dev preview only: nothing published yet, no load. */
  initial?: null;
}) {
  const panel = usePanel();
  const [kind, setKind] = useState<LegalTextKind>("privacy_notice");
  const [history, setHistory] = useState<History | undefined>(initial === null ? EMPTY : undefined);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("tenant_legal_texts")
      .select("kind, version, body, published_at")
      .eq("tenant_id", panel.tenantId)
      .order("version", { ascending: false })
      .limit(60);
    if (error) {
      toast.error("Metinler yüklenemedi");
      return;
    }
    const h: History = { privacy_notice: [], special_consent: [] };
    for (const r of (data as Published[] | null) ?? []) h[r.kind]?.push(r);
    setHistory(h);
  }, [panel.tenantId]);
  useEffect(() => {
    if (initial !== null) void load();
  }, [initial, load]);

  return (
    <Page
      title="Yasal metinler"
      description="Veri sorumlusu firmanızdır; bu metinler firmanız adına personele gösterilir."
    >
      <div className="grid gap-3 sm:grid-cols-2" role="tablist" aria-label="Metin seçimi">
        {KINDS.map((k) => {
          const cur = history?.[k][0];
          const active = k === kind;
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setKind(k)}
              className={cn(
                "flex flex-col gap-2 rounded-card border bg-background p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                active
                  ? "border-primary ring-1 ring-primary"
                  : "border-border hover:border-primary/50",
              )}
            >
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-heading text-base font-semibold">{LEGAL_TEXT_LABELS[k]}</span>
                {history &&
                  (cur ? (
                    <Badge>Yayında · Sürüm {cur.version}</Badge>
                  ) : (
                    <Badge>Henüz yayınlanmadı</Badge>
                  ))}
              </span>
              <span className="text-sm text-foreground-muted">{ABOUT[k].lead}</span>
              {cur && (
                <span className="text-xs text-foreground-muted">
                  Son yayın: {shortDate.format(new Date(cur.published_at))}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {history === undefined ? (
        <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      ) : (
        <Workspace key={kind} kind={kind} history={history[kind]} onPublished={load} />
      )}
    </Page>
  );
}

function Workspace({
  kind,
  history,
  onPublished,
}: {
  kind: LegalTextKind;
  history: Published[];
  onPublished: () => Promise<void>;
}) {
  const panel = usePanel();
  const current = history[0] ?? null;
  const [base, setBase] = useState(() => current?.body ?? legalTemplate(kind, panel.tenantName));
  const [values, setValues] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [viewing, setViewing] = useState<Published | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const fields = useMemo(() => placeholders(base), [base]);
  const body = useMemo(() => fillPlaceholders(base, values), [base, values]);
  const remaining = placeholders(body).length;
  const filled = fields.length - remaining;
  const unchanged = current ? body.trim() === current.body : false;
  const tooShort = body.trim().length < 50;
  const ready = remaining === 0 && !tooShort && !unchanged;

  async function publish() {
    setBusy(true);
    const { data, error } = await supabase.rpc("publish_legal_text", {
      p_tenant_id: panel.tenantId,
      p_kind: kind,
      p_body: body,
    });
    setBusy(false);
    setConfirming(false);
    if (error) return toast.error("Yayınlanamadı. Tekrar deneyin.");
    toast.success(`Sürüm ${data} yayınlandı`, { description: LEGAL_TEXT_LABELS[kind] });
    setValues({});
    await onPublished();
  }

  const shown = viewing ? viewing.body : body;
  const steps = [
    {
      label: "Bilgileri doldurun",
      done: remaining === 0,
      hint: fields.length ? `${filled}/${fields.length}` : "",
    },
    { label: "Metni gözden geçirin", done: !tooShort && remaining === 0 },
    { label: "Yayınlayın", done: unchanged && !!current },
  ];

  return (
    <section className="flex flex-col gap-4" aria-label={LEGAL_TEXT_LABELS[kind]}>
      <ol className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {steps.map((s, i) => (
          <li key={s.label} className="flex items-center gap-2">
            <span
              aria-hidden
              className={cn(
                "flex size-5 items-center justify-center rounded-full border text-xs font-medium",
                s.done
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border text-foreground-muted",
              )}
            >
              {s.done ? <Check className="size-3" /> : i + 1}
            </span>
            <span className={s.done ? "font-medium" : "text-foreground-muted"}>
              {s.label}
              {s.hint ? ` (${s.hint})` : ""}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-sm text-foreground-muted">{ABOUT[kind].note}</p>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 rounded-card border border-border bg-background p-4">
            <h2 className="font-heading text-sm font-semibold">Firmanıza özel bilgiler</h2>
            {fields.length === 0 ? (
              <p className="text-sm text-foreground-muted">
                Doldurulacak alan kalmadı. Metni sağdan okuyabilir, gerekirse elle
                düzenleyebilirsiniz.
              </p>
            ) : (
              fields.map((f) => (
                <Field key={f} label={f}>
                  {(p) => (
                    <Input
                      {...p}
                      value={values[f] ?? ""}
                      onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
                      placeholder="Yazdıkça metne işlenir"
                    />
                  )}
                </Field>
              ))
            )}
            <p className="text-xs text-foreground-muted">
              Metni yayınlamadan önce hukuk danışmanınıza kontrol ettirmenizi öneririz.
            </p>
          </div>

          <div className="flex flex-col gap-3 rounded-card border border-border bg-background p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-heading text-sm font-semibold">Metni elle düzenle</h2>
              <Button size="sm" variant="ghost" onClick={() => setEditing((e) => !e)}>
                <PencilLine className="size-4" />
                {editing ? "Gizle" : "Aç"}
              </Button>
            </div>
            {editing && (
              <>
                <Textarea
                  aria-label={LEGAL_TEXT_LABELS[kind]}
                  value={body}
                  onChange={(e) => {
                    setBase(e.target.value);
                    setValues({});
                    setViewing(null);
                  }}
                  className="h-72 resize-y text-sm leading-relaxed"
                />
                <Button
                  size="sm"
                  variant="ghost"
                  className="self-start"
                  onClick={() => {
                    setBase(legalTemplate(kind, panel.tenantName));
                    setValues({});
                    setViewing(null);
                  }}
                >
                  Şablona dön
                </Button>
              </>
            )}
          </div>

          {history.length > 0 && (
            <div className="flex flex-col gap-2 rounded-card border border-border bg-background p-4">
              <h2 className="flex items-center gap-2 font-heading text-sm font-semibold">
                <History className="size-4" aria-hidden />
                Yayın geçmişi
              </h2>
              <ul className="flex flex-col divide-y divide-border">
                {history.map((h) => (
                  <li
                    key={h.version}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <span className="text-sm">
                      Sürüm {h.version}
                      <span className="text-foreground-muted">
                        {" "}
                        · {dateFmt.format(new Date(h.published_at))}
                      </span>
                    </span>
                    <span className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setViewing(h)}>
                        Gör
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setBase(h.body);
                          setValues({});
                          setViewing(null);
                          toast.success(`Sürüm ${h.version} taslağa alındı`);
                        }}
                      >
                        Taslağa al
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 rounded-card border border-border bg-background p-5 sm:p-6 lg:sticky lg:top-20 lg:self-start">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-sm font-semibold">
              {viewing
                ? `Sürüm ${viewing.version} görüntüleniyor`
                : "Önizleme: çalışanın göreceği metin"}
            </h2>
            {viewing && (
              <Button size="sm" variant="secondary" onClick={() => setViewing(null)}>
                Taslağa dön
              </Button>
            )}
          </div>
          <div className="max-h-[calc(100dvh-22rem)] min-h-64 overflow-auto pr-1">
            <Preview text={shown} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
            <p className="text-sm text-foreground-muted" aria-live="polite">
              {unchanged
                ? "Yayındaki sürümle aynı."
                : remaining > 0
                  ? `${remaining} alan boş.`
                  : tooShort
                    ? "Metin çok kısa."
                    : "Yayınlanmaya hazır."}
            </p>
            <Button
              type="button"
              disabled={!ready || !!viewing}
              onClick={() => setConfirming(true)}
            >
              {current ? "Yeni sürüm olarak yayınla" : "Yayınla"}
            </Button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="primary"
        title={`${LEGAL_TEXT_LABELS[kind]} yayınlansın mı?`}
        points={[
          `Metin sürüm ${current ? current.version + 1 : 1} olarak yayınlanır.`,
          current
            ? "Personel yeni sürümü mobil uygulamaya ilk girişinde yeniden görür."
            : "Personel metni mobil uygulamaya ilk girişinde görür.",
          "Yayınlanan sürüm değiştirilemez; değişiklik için yeni sürüm yayınlanır.",
        ]}
        acknowledge="Metni kontrol ettim, firmamız adına yayınlanabilir"
        confirmLabel="Yayınla"
        busy={busy}
        onConfirm={publish}
      />
    </section>
  );
}

/** The text as a document; leftover [placeholders] are marked so nothing slips through unfilled. */
function Preview({ text }: { text: string }) {
  return (
    <article className="flex flex-col gap-3 text-sm leading-relaxed">
      {toBlocks(text).map((b, i) =>
        b.kind === "title" ? (
          <h3 key={i} className="font-heading text-base font-semibold leading-snug">
            {b.text}
          </h3>
        ) : b.kind === "heading" ? (
          <h4 key={i} className="mt-2 font-heading text-sm font-semibold">
            {b.text}
          </h4>
        ) : (
          <p key={i} className="whitespace-pre-line text-foreground-muted">
            <Marked text={b.text} />
          </p>
        ),
      )}
    </article>
  );
}

function Marked({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\[[^\]\n]+\])/g).map((part, i) =>
        /^\[[^\]\n]+\]$/.test(part) ? (
          <mark key={i} className="rounded bg-primary/15 px-1 text-primary">
            {part}
          </mark>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}
