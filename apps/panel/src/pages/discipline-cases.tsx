import { t } from "@motivera/ui/i18n";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  FileDrop,
  Illustration,
  Input,
  Page,
  SearchSelect,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import {
  Check,
  Clock,
  Download,
  FileText,
  Gavel,
  Lock,
  MessageSquareText,
  OctagonAlert,
  Plus,
  Send,
} from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { ImportantSwitch, importantLabel } from "./important";
import {
  DISCIPLINE_KINDS,
  type DisciplineCase,
  type DisciplineRecord,
  type Step,
  fmt,
  nextSteps,
  todayIso,
} from "./discipline";
import { own } from "./payroll-section";
import { saveFile } from "./request-view";

const STATUS: Record<DisciplineCase["status"], string> = {
  open: t("Savunma istenecek"),
  defence_requested: t("Savunma bekleniyor"),
  defence_done: t("Karar bekliyor"),
  decided: t("Tebliğ edilecek"),
  served: t("Tebliğ edildi"),
  cancelled: t("İptal edildi"),
};
const METHODS = {
  hand: t("Elden, imza karşılığı"),
  registered_mail: t("İadeli taahhütlü posta"),
  notary: t("Noter"),
  electronic: t("Elektronik"),
};
const PRINTED_KINDS: Record<string, string> = {
  verbal_warning: "Sözlü uyarı", // i18n-stored
  written_warning: "Yazılı uyarı (ihtar)", // i18n-stored
  reprimand: "Kınama", // i18n-stored
  pay_cut: "Ücret kesme", // i18n-stored
  other: "Diğer", // i18n-stored
};
const STAGES = [
  { status: "open", name: t("Tutanak"), icon: FileText },
  { status: "defence_requested", name: t("Savunma"), icon: MessageSquareText },
  { status: "defence_done", name: t("Karar"), icon: Gavel },
  { status: "decided", name: t("Tebliğ"), icon: Send },
] as const;
/** How many of the four stages are behind the case. */
const DONE: Record<DisciplineCase["status"], number> = {
  open: 1,
  defence_requested: 1,
  defence_done: 2,
  decided: 3,
  served: 4,
  cancelled: 0,
};
const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
const EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const MAX_BYTES = 10 * 1024 * 1024;
const over = (s: DisciplineCase["status"]) => s === "served" || s === "cancelled";
const daysLeft = (due: string) =>
  Math.round((Date.parse(due) - Date.parse(todayIso())) / 86_400_000);
const caseNo = (c: DisciplineCase) => `D-${String(c.case_no).padStart(4, "0")}`;

interface CaseFile {
  path: string;
  kind: "notice" | "defence";
  created_at: string;
}
type Texts = Record<"incident" | "defence" | "decision", string | null> & { files: CaseFile[] };

/** The database's own sentence for a refused step, else a general one. */
const message = (e: { code?: string; message: string }) =>
  e.code === "P0001" || e.code === "55000" ? e.message : t("Kaydedilemedi. Tekrar deneyin.");

/** Puts files under the case's folder; the step that follows ties them to the case. */
async function upload(tenantId: string, c: DisciplineCase, files: { type: string; body: Blob }[]) {
  const paths: string[] = [];
  for (const f of files) {
    const path = `${tenantId}/${c.employee_id}/${c.id}/${crypto.randomUUID()}.${EXTENSIONS[f.type]}`;
    const { error } = await supabase.storage
      .from("discipline")
      .upload(path, f.body, { contentType: f.type });
    if (error) {
      await supabase.storage.from("discipline").remove(paths);
      throw error;
    }
    paths.push(path);
  }
  return paths;
}

/** /:slug/disiplin — tutanak, savunma, karar, tebliğ (doc §10). Records stay on the card. */
export function DisciplinePage() {
  const panel = usePanel();
  const [cases, setCases] = useState<DisciplineCase[] | null>();
  const reload = useCallback(() => {
    supabase.rpc("discipline_cases", { p_tenant_id: panel.tenantId }).then(({ data, error }) => {
      setCases(error ? null : (data as DisciplineCase[]));
    });
  }, [panel.tenantId]);
  useEffect(reload, [reload]);
  return <DisciplineView panel={panel} cases={cases} onChanged={reload} />;
}

type Panel = ReturnType<typeof usePanel>;
const FILTERS = [
  ["open", t("Süren")],
  ["done", t("Sonuçlanan")],
  ["all", t("Tümü")],
] as const;

export function DisciplineView({
  panel,
  cases,
  onChanged,
}: {
  panel: Panel;
  cases: DisciplineCase[] | null | undefined;
  onChanged: () => void;
}) {
  const canEdit = panel.permissions.has("employees.discipline.edit");
  const [opening, setOpening] = useState(false);
  const [id, setId] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("open");
  const [query, setQuery] = useState("");
  const list = (cases ?? []).filter(
    (c) =>
      (filter === "all" || (filter === "done") === over(c.status)) &&
      c.name.toLocaleLowerCase("tr").includes(query.toLocaleLowerCase("tr")),
  );
  const item = list.find((c) => c.id === id) ?? list[0];

  return (
    <Page
      title={t("Disiplin")}
      description={t(
        "Tutanak, savunma, karar ve tebliğ. Ceza, karar tebliğ edilince personel kartına işlenir.",
      )}
      actions={
        canEdit && (
          <Button onClick={() => setOpening(true)}>
            <Plus />
            {t("Tutanak ekle")}
          </Button>
        )
      }
    >
      {cases === null && <Alert>{t("Dosyalar yüklenemedi. Sayfayı yenileyin.")}</Alert>}
      {cases === undefined && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
      {cases?.length === 0 && (
        <EmptyState
          illustration="inbox"
          title={t("Açık dosya yok")}
          description={t("Tutanak eklediğinizde süreç burada adım adım ilerler.")}
        />
      )}
      {!!cases?.length && (
        <>
          <div className="flex flex-wrap items-center gap-x-12 gap-y-4 border-b border-border pb-6">
            <Illustration name="inbox" className="h-20 w-auto" />
            {STAGES.map((s) => (
              <div key={s.status} className="flex items-center gap-3">
                <s.icon className="size-5 text-primary" aria-hidden />
                <p>
                  <span className="block text-xl font-semibold tabular-nums">
                    {cases.filter((c) => c.status === s.status).length}
                  </span>
                  <span className="text-sm text-foreground-muted">{STATUS[s.status]}</span>
                </p>
              </div>
            ))}
          </div>
          <div className="grid gap-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
            <div className="flex flex-col gap-3 lg:border-r lg:border-border lg:pr-4">
              <Input
                aria-label={t("Kişi ara")}
                placeholder={t("Kişi ara")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="flex gap-1" role="group" aria-label={t("Dosya durumu")}>
                {FILTERS.map(([k, label]) => (
                  <Button
                    key={k}
                    size="sm"
                    variant={filter === k ? "secondary" : "ghost"}
                    aria-pressed={filter === k}
                    onClick={() => setFilter(k)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <ul className="flex flex-col gap-1">
                {list.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      aria-current={c.id === item?.id}
                      onClick={() => setId(c.id)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-surface-muted",
                        c.id === item?.id && "bg-primary/10",
                      )}
                    >
                      <Avatar name={c.name} id={c.employee_id} size={36} />
                      <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                        <span className="font-medium">{c.name}</span>
                        <span className="text-xs text-foreground-muted">
                          {caseNo(c)} · {fmt(c.incident_on)}
                        </span>
                        <Badge tone={over(c.status) ? "neutral" : "warning"}>
                          {STATUS[c.status]}
                        </Badge>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            {item ? (
              <Detail
                key={`${item.id}-${item.status}`}
                panel={panel}
                item={item}
                canEdit={canEdit}
                onChanged={onChanged}
              />
            ) : (
              <p className="text-sm text-foreground-muted">{t("Bu süzgeçte dosya yok.")}</p>
            )}
          </div>
        </>
      )}
      {opening && (
        <OpenDialog
          tenantId={panel.tenantId}
          onClose={() => setOpening(false)}
          onDone={() => {
            setOpening(false);
            setFilter("open");
            onChanged();
          }}
        />
      )}
    </Page>
  );
}

function Stepper({ item }: { item: DisciplineCase }) {
  const done = DONE[item.status];
  const notes = [
    item.requested_on ? fmt(item.requested_on) : null,
    item.defence_on
      ? fmt(item.defence_on)
      : item.defence_due
        ? t("Son gün {date}", { date: fmt(item.defence_due) })
        : null,
    item.decided_on ? fmt(item.decided_on) : null,
    item.served_on ? fmt(item.served_on) : null,
  ];
  return (
    <ol className="grid grid-cols-4 gap-2">
      {STAGES.map((s, i) => {
        const past = i < done;
        const now = i === done && !over(item.status);
        return (
          <li
            key={s.status}
            className="flex flex-col gap-2"
            aria-current={now ? "step" : undefined}
          >
            <span
              className={cn(
                "h-1.5 rounded-full",
                past ? "bg-primary" : now ? "bg-primary/35" : "bg-border",
              )}
            />
            <span className="flex items-center gap-1.5 text-sm font-medium">
              {past ? (
                <Check className="size-4 text-primary" aria-label={t("Tamamlandı")} />
              ) : (
                <s.icon
                  className={cn("size-4", now ? "text-primary" : "text-foreground-muted")}
                  aria-hidden
                />
              )}
              {s.name}
            </span>
            <span className="text-xs text-foreground-muted">{notes[i] ?? "—"}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Detail({
  panel,
  item,
  canEdit,
  onChanged,
}: {
  panel: Panel;
  item: DisciplineCase;
  canEdit: boolean;
  onChanged: () => void;
}) {
  const [texts, setTexts] = useState<Texts>();
  const [acting, setActing] = useState<Step | "attach">();
  const [busy, setBusy] = useState(false);
  const [past, setPast] = useState<DisciplineRecord[]>();

  useEffect(() => {
    supabase
      .from("employee_discipline")
      .select("id, kind, issued_on, ends_on, has_note")
      .eq("employee_id", item.employee_id)
      .order("issued_on", { ascending: false })
      .then(({ data, error }) => setPast(error ? undefined : data));
  }, [item.employee_id]);

  async function reveal() {
    const { data, error } = await supabase.rpc("discipline_case_text", { p_id: item.id });
    if (error) {
      toast.error(t("Dosya açılamadı"));
      return;
    }
    setTexts(data as Texts);
    return data as Texts;
  }

  async function open(file: CaseFile) {
    const { data, error } = await supabase.storage
      .from("discipline")
      .createSignedUrl(file.path, 120);
    if (error) return toast.error(t("Dosya açılamadı"));
    window.open(data.signedUrl, "_blank", "noopener");
  }

  async function print(paper: "decision" | "service") {
    const shown = texts ?? (await reveal());
    if (!shown) return;
    try {
      const [{ loadFrame }, pdf] = await Promise.all([
        import("./pdf-firm"),
        import("./discipline-pdf"),
      ]);
      const frame = {
        ...(await loadFrame(panel.tenantId, panel.tenantName)),
        label: await importantLabel(panel.tenantId, "discipline", [item.id]),
      };
      const data = { person: item.name, no: caseNo(item), incidentOn: item.incident_on };
      const definition =
        paper === "decision"
          ? pdf.decisionDefinition(
              frame,
              data,
              item.kind ? PRINTED_KINDS[item.kind]! : "Ceza verilmedi" /* i18n-stored */,
              shown.decision ?? "",
              item.decided_on!,
            )
          : pdf.serviceDefinition(frame, data);
      const name = paper === "decision" ? "Disiplin kararı" : "Tebliğ tutanağı"; /* i18n-stored */
      saveFile(await pdf.pdfBlob(definition), `${name} ${data.no} ${item.name}.pdf`);
    } catch {
      toast.error(t("PDF hazırlanamadı"));
    }
  }

  const steps = nextSteps(item.status);
  const attach = item.status === "defence_done" && item.defence_given === true;
  const awaitingPaper =
    item.defence_given === true && item.status !== "cancelled" && !item.original_received_on;
  const notice = texts?.files.filter((f) => f.kind === "notice") ?? [];
  const answers = texts?.files.filter((f) => f.kind === "defence") ?? [];
  const left = item.status === "defence_requested" ? daysLeft(item.defence_due!) : undefined;

  async function originalReceived() {
    setBusy(true);
    const { error } = await supabase.rpc("discipline_case_step", {
      p_id: item.id,
      p_step: "original",
    });
    setBusy(false);
    if (error) return toast.error(message(error));
    toast.success(t("Aslı teslim alındı olarak işaretlendi"), { description: item.name });
    onChanged();
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          to={`/${panel.slug}/personel/${item.employee_id}`}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg"
        >
          <Avatar name={item.name} id={item.employee_id} size={52} />
          <span>
            <span className="block text-xl font-semibold">{item.name}</span>
            <span className="text-sm text-foreground-muted">
              {[item.position_name, t("Olay günü {date}", { date: fmt(item.incident_on) })]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
        </Link>
        {left !== undefined && (
          <p className="flex items-center gap-2 rounded-lg bg-warning/10 px-3 py-2 text-sm font-medium">
            <Clock className="size-4 text-warning" aria-hidden />
            {left < 0
              ? t("Savunma süresi doldu")
              : left === 0
                ? t("Savunma için son gün bugün")
                : t("Savunma için {n} gün kaldı", { n: String(left) })}
          </p>
        )}
      </div>

      {item.status !== "cancelled" && <Stepper item={item} />}

      {(item.status === "decided" || item.status === "served") && (
        <p className="text-sm">
          {item.kind ? DISCIPLINE_KINDS[item.kind] : t("Ceza verilmedi")}
          {item.served_on ? t(", tebliğ {date}", { date: fmt(item.served_on) }) : ""}
        </p>
      )}

      {awaitingPaper && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-warning/10 px-4 py-3 text-sm">
          <p className="flex-1">{t("Islak imzalı savunmanın aslı henüz teslim alınmadı.")}</p>
          {canEdit && (
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => void originalReceived()}
            >
              {t("Aslı teslim alındı")}
            </Button>
          )}
        </div>
      )}
      {item.original_received_on && (
        <p className="flex items-center gap-2 text-sm">
          <Check className="size-4 text-primary" aria-hidden />
          {t("Savunmanın aslı {date} tarihinde teslim alındı.", {
            date: fmt(item.original_received_on),
          })}
        </p>
      )}

      {canEdit &&
        !over(item.status) &&
        (acting ? (
          <StepForm
            panel={panel}
            item={item}
            step={acting}
            onClose={() => setActing(undefined)}
            onDone={() => {
              // A step that keeps the status does not remount this panel.
              setActing(undefined);
              setTexts(undefined);
              onChanged();
            }}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {steps.map((s) => (
              <Button
                key={s.step}
                variant={s.step === "no_defence" ? "secondary" : "primary"}
                onClick={() => setActing(s.step)}
              >
                {s.label}
              </Button>
            ))}
            {attach && (
              <Button variant="secondary" onClick={() => setActing("attach")}>
                {t("İmzalı savunma ekle")}
              </Button>
            )}
            <Button variant="ghost" onClick={() => setActing("cancel")}>
              {t("Dosyayı iptal et")}
            </Button>
          </div>
        ))}

      <section className="flex flex-col gap-3 border-t border-border pt-5">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="flex-1 font-semibold">{t("Dosya metinleri ve ekleri")}</h3>
          {!texts && (
            <Button variant="ghost" size="sm" onClick={() => void reveal()}>
              <Lock />
              {t("Dosyayı göster")}
            </Button>
          )}
        </div>
        {!texts && (
          <p className="text-sm text-foreground-muted">
            {t(
              "Her açılış kayda geçer. Dosyaları yalnızca disiplin yetkisi olanlar ve ilgili kişi görür.",
            )}
          </p>
        )}
        {texts && (
          <dl className="flex flex-col gap-3">
            {(
              [
                ["incident", t("Tutanak")],
                ["defence", item.defence_given === false ? t("Savunma verilmedi") : t("Savunma")],
                ["decision", t("Karar")],
              ] as const
            ).map(
              ([key, label]) =>
                texts[key] && (
                  <div key={key} className="border-l-2 border-primary/40 pl-4">
                    <dt className="text-xs text-foreground-muted">{label}</dt>
                    <dd className="max-w-prose text-sm whitespace-pre-line">{texts[key]}</dd>
                  </div>
                ),
            )}
          </dl>
        )}
        {texts && (
          <div className="flex flex-wrap gap-2">
            {notice.map((f) => (
              <Button key={f.path} variant="secondary" size="sm" onClick={() => void open(f)}>
                <Download />
                {t("Tutanak ve savunma istemi")}
              </Button>
            ))}
            {answers.map((f, i) => (
              <Button key={f.path} variant="secondary" size="sm" onClick={() => void open(f)}>
                <Download />
                {t("İmzalı savunma {n}", { n: String(i + 1) })}
              </Button>
            ))}
          </div>
        )}
      </section>

      {/* Set before the papers are printed: the defence request is stored as it was. */}
      <ImportantSwitch module="discipline" recordId={item.id} disabled={!canEdit} />

      {(item.status === "decided" || item.status === "served") && (
        <section className="flex flex-col gap-3 border-t border-border pt-5">
          <h3 className="font-semibold">{t("Belgeler")}</h3>
          <p className="text-sm text-foreground-muted">
            {t("Firmanızın belge tasarımıyla hazırlanır.")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void print("decision")}>
              <Download />
              {t("Karar yazısı")}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void print("service")}>
              <Download />
              {t("Tebliğ tutanağı")}
            </Button>
          </div>
        </section>
      )}

      {past && (
        <section className="flex flex-col gap-2 border-t border-border pt-5">
          <h3 className="font-semibold">{t("Bu kişinin geçmiş kayıtları")}</h3>
          {past.map((r) => (
            <p key={r.id} className="text-sm">
              {DISCIPLINE_KINDS[r.kind]} · {fmt(r.issued_on)}
            </p>
          ))}
          {!past.length && (
            <p className="text-sm text-foreground-muted">{t("Geçmiş kayıt yok.")}</p>
          )}
        </section>
      )}
    </div>
  );
}

function OpenDialog({
  tenantId,
  onClose,
  onDone,
}: {
  tenantId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [people, setPeople] = useState<{ id: string; first_name: string; last_name: string }[]>([]);
  const [person, setPerson] = useState("");
  const [day, setDay] = useState(todayIso());
  const [text, setText] = useState("");
  const [error, setError] = useState<string>();

  useEffect(() => {
    // shortcut: the first 1000 people; search when a firm is larger.
    supabase
      .from("employees")
      .select("id, first_name, last_name")
      .eq("tenant_id", tenantId)
      .neq("status", "left")
      .order("first_name")
      .then(({ data }) => setPeople(data ?? []));
  }, [tenantId]);

  async function save() {
    if (!person || !day || !text.trim())
      return setError(t("Kişiyi, olay gününü ve tutanağı girin"));
    const { error: e } = await supabase.rpc("open_discipline_case", {
      p_employee_id: person,
      p_incident_on: day,
      p_incident: text,
    });
    if (e) return setError(e.code === "42501" ? t("Bu kişi için yetkiniz yok.") : message(e));
    toast.success(t("Tutanak kaydedildi"));
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={OctagonAlert}
        title={t("Tutanak ekle")}
        description={t("Savunma istediğinizde bu metin kişiye de gider. Her açılışı kaydedilir.")}
        footer={<Button onClick={() => void save()}>{t("Kaydet")}</Button>}
      >
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {error && <Alert>{error}</Alert>}
          <Field label={t("Kişi")}>
            {(p) => (
              <SearchSelect
                {...p}
                label={t("Kişi")}
                placeholder={t("Personel seçin")}
                value={person}
                onChange={setPerson}
                options={people.map((x) => ({
                  value: x.id,
                  label: `${x.first_name} ${x.last_name}`,
                }))}
              />
            )}
          </Field>
          <Field label={t("Olay günü")}>
            {(p) => (
              <Input {...p} type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            )}
          </Field>
          <Field label={t("Tutanak")}>
            {(p) => (
              <Textarea
                {...p}
                rows={5}
                maxLength={4000}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const STEP_TITLE: Record<Step | "attach", string> = {
  request: t("Savunma iste"),
  defence: t("Savunmayı kaydet"),
  no_defence: t("Savunma verilmedi"),
  decide: t("Karar ver"),
  serve: t("Tebliğ et"),
  cancel: t("Dosyayı iptal et"),
  attach: t("İmzalı savunma ekle"),
};

function StepForm({
  panel,
  item,
  step,
  onClose,
  onDone,
}: {
  panel: Panel;
  item: DisciplineCase;
  step: Step | "attach";
  onClose: () => void;
  onDone: () => void;
}) {
  const [text, setText] = useState("");
  const [day, setDay] = useState(step === "request" ? "" : todayIso());
  const [kind, setKind] = useState("");
  const [ends, setEnds] = useState("");
  const [method, setMethod] = useState("hand");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const needsFiles = step === "defence" || step === "attach";

  async function save() {
    if (needsFiles && !files.length) return setError(t("İmzalı savunmanın dosyasını seçin."));
    if (files.some((f) => !EXTENSIONS[f.type] || f.size > MAX_BYTES))
      return setError(t("Dosya PDF, JPEG, PNG ya da WebP ve en çok 10 MB olmalı."));
    if (step === "request" && (!day || day < todayIso()))
      return setError(t("Savunma için bugün ya da sonrası bir son gün seçin."));
    setBusy(true);
    setError(undefined);
    let paths: string[] = [];
    try {
      if (step === "request") {
        const { data, error: e } = await supabase.rpc("discipline_case_text", { p_id: item.id });
        if (e) throw e;
        const [{ loadFrame }, pdf] = await Promise.all([
          import("./pdf-firm"),
          import("./discipline-pdf"),
        ]);
        const notice = await pdf.pdfBlob(
          pdf.noticeDefinition(
            {
              ...(await loadFrame(panel.tenantId, panel.tenantName)),
              label: await importantLabel(panel.tenantId, "discipline", [item.id]),
            },
            { person: item.name, no: caseNo(item), incidentOn: item.incident_on },
            (data as Texts).incident ?? "",
            day,
          ),
        );
        paths = await upload(panel.tenantId, item, [{ type: "application/pdf", body: notice }]);
      } else if (needsFiles) {
        paths = await upload(
          panel.tenantId,
          item,
          files.map((f) => ({ type: f.type, body: f })),
        );
      }
    } catch {
      setBusy(false);
      return setError(t("Dosya yüklenemedi. Tekrar deneyin."));
    }
    const { error: e } = await supabase.rpc("discipline_case_step", {
      p_id: item.id,
      p_step: step,
      p_values: {
        text,
        date: day || null,
        kind: kind === "none" ? "" : kind,
        ends_on: ends || null,
        method,
        files: paths,
      },
    });
    setBusy(false);
    if (e) {
      if (paths.length) await supabase.storage.from("discipline").remove(paths);
      return setError(message(e));
    }
    toast.success(t("Kaydedildi"), { description: item.name });
    onDone();
  }

  const textLabel = {
    defence: t("Not (isteğe bağlı)"),
    no_defence: t("Süre dolmadıysa: kişi nasıl bildirdi?"),
    decide: t("Karar ve gerekçesi"),
  }[step as "defence" | "no_defence" | "decide"];
  const dayLabel = {
    request: t("Savunma son günü"),
    defence: t("Savunmanın alındığı gün"),
    serve: t("Tebliğ günü"),
  }[step as "request" | "defence" | "serve"];

  return (
    <form
      noValidate
      onSubmit={own(save)}
      className="flex max-w-xl flex-col gap-4 rounded-lg bg-surface-muted p-4"
    >
      <p className="font-medium">{STEP_TITLE[step]}</p>
      {error && <Alert>{error}</Alert>}
      {step === "request" && (
        <p className="text-sm text-foreground-muted">
          {item.has_account
            ? t(
                "Kişiye bildirim gider. Mobil savunma ekranı yayınlanana kadar belgeyi ayrıca elden, imza karşılığı verin.",
              )
            : t("Bu kişinin mobil hesabı yok, bildirim gitmez. Belgeyi indirip elden verin.")}
        </p>
      )}
      {step === "cancel" && (
        <p className="text-sm">{t("Dosya silinmez, iptal edildi olarak kalır. Geri alınamaz.")}</p>
      )}
      {step === "decide" && (
        <Field label={t("Ceza")}>
          {(p) => (
            <SearchSelect
              {...p}
              label={t("Ceza")}
              value={kind}
              onChange={setKind}
              options={[
                { value: "none", label: t("Ceza verilmedi") },
                ...Object.entries(DISCIPLINE_KINDS).map(([value, label]) => ({ value, label })),
              ]}
            />
          )}
        </Field>
      )}
      {step === "decide" && kind && kind !== "none" && (
        <Field label={t("Bitiş tarihi")} hint={t("Boşsa süresiz")}>
          {(p) => (
            <Input {...p} type="date" value={ends} onChange={(e) => setEnds(e.target.value)} />
          )}
        </Field>
      )}
      {dayLabel && (
        <Field label={dayLabel}>
          {(p) => <Input {...p} type="date" value={day} onChange={(e) => setDay(e.target.value)} />}
        </Field>
      )}
      {step === "serve" && (
        <Field label={t("Tebliğ yolu")}>
          {(p) => (
            <SearchSelect
              {...p}
              label={t("Tebliğ yolu")}
              value={method}
              onChange={setMethod}
              options={Object.entries(METHODS).map(([value, label]) => ({ value, label }))}
            />
          )}
        </Field>
      )}
      {needsFiles && (
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-medium">{t("İmzalı savunma")}</p>
          <FileDrop
            files={files.map((f, i) => ({
              key: String(i),
              name: f.name,
              size: f.size,
              state: busy ? ("uploading" as const) : ("ready" as const),
            }))}
            onAdd={(added) => setFiles((now) => [...now, ...added])}
            onRemove={(key) => setFiles((now) => now.filter((_, i) => String(i) !== key))}
            accept={ACCEPT}
            hint={t("Fotoğraf ya da PDF, birden fazla sayfa seçilebilir")}
          />
        </div>
      )}
      {textLabel && (
        <Field label={textLabel}>
          {(p) => (
            <Textarea
              {...p}
              rows={4}
              maxLength={4000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          )}
        </Field>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy || (step === "decide" && !kind)}>
          {STEP_TITLE[step]}
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
          {t("Vazgeç")}
        </Button>
      </div>
    </form>
  );
}
