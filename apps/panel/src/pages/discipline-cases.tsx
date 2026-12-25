import {
  Alert,
  Badge,
  Block,
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { OctagonAlert, Plus } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import {
  DISCIPLINE_KINDS,
  type DisciplineCase,
  type Step,
  fmt,
  nextSteps,
  todayIso,
} from "./discipline";
import { own } from "./payroll-section";

const STATUS: Record<DisciplineCase["status"], string> = {
  open: "Tutanak tutuldu",
  defence_requested: "Savunma bekleniyor",
  defence_done: "Karar bekliyor",
  decided: "Tebliğ edilecek",
  served: "Tebliğ edildi",
  cancelled: "İptal edildi",
};
const METHODS = {
  hand: "Elden, imza karşılığı",
  registered_mail: "İadeli taahhütlü posta",
  notary: "Noter",
  electronic: "Elektronik",
};
/** /:slug/disiplin — tutanak, savunma, karar, tebliğ (doc §10). Records stay on the card. */
export function DisciplinePage() {
  const panel = usePanel();
  const canEdit = panel.permissions.has("employees.discipline.edit");
  const [cases, setCases] = useState<DisciplineCase[] | null>();
  const [texts, setTexts] = useState<Record<string, Record<string, string | null>>>({});
  const [opening, setOpening] = useState(false);
  const [acting, setActing] = useState<{ item: DisciplineCase; step: Step }>();

  const reload = useCallback(() => {
    supabase.rpc("discipline_cases", { p_tenant_id: panel.tenantId }).then(({ data, error }) => {
      setCases(error ? null : (data as DisciplineCase[]));
      setTexts({});
    });
  }, [panel.tenantId]);
  useEffect(reload, [reload]);

  async function reveal(id: string) {
    const { data, error } = await supabase.rpc("discipline_case_text", { p_id: id });
    if (error) return toast.error("Dosya açılamadı");
    setTexts((t) => ({ ...t, [id]: data as Record<string, string | null> }));
  }

  return (
    <Page
      title="Disiplin"
      description="Tutanak, savunma, karar ve tebliğ. Ceza, karar tebliğ edilince personel kartına işlenir."
      actions={
        canEdit && (
          <Button onClick={() => setOpening(true)}>
            <Plus />
            Tutanak ekle
          </Button>
        )
      }
    >
      {cases === null && <Alert>Dosyalar yüklenemedi. Sayfayı yenileyin.</Alert>}
      {cases === undefined && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
      {cases?.length === 0 && (
        <EmptyState
          illustration="inbox"
          title="Açık dosya yok"
          description="Tutanak eklediğinizde süreç burada adım adım ilerler."
        />
      )}
      {cases?.map((c) => (
        <Block
          key={c.id}
          title={c.name}
          icon={OctagonAlert}
          note={`Olay ${fmt(c.incident_on)}${c.status === "defence_requested" ? `, savunma son günü ${fmt(c.defence_due!)}` : ""}`}
          bodyClassName={blockBodyClass}
          action={
            <Badge tone={c.status === "served" || c.status === "cancelled" ? "neutral" : "warning"}>
              {STATUS[c.status]}
            </Badge>
          }
        >
          {(c.status === "decided" || c.status === "served") && (
            <p className="text-sm">
              {c.kind ? DISCIPLINE_KINDS[c.kind] : "Ceza verilmedi"}
              {c.served_on ? `, tebliğ ${fmt(c.served_on)}` : ""}
            </p>
          )}
          {texts[c.id] && (
            <dl className="flex flex-col gap-2 text-sm">
              {(
                [
                  ["incident", "Tutanak"],
                  ["defence", c.defence_given === false ? "Savunma verilmedi" : "Savunma"],
                  ["decision", "Karar"],
                ] as const
              ).map(
                ([key, label]) =>
                  texts[c.id]![key] && (
                    <div key={key}>
                      <dt className="text-foreground-muted">{label}</dt>
                      <dd className="whitespace-pre-line">{texts[c.id]![key]}</dd>
                    </div>
                  ),
              )}
            </dl>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {!texts[c.id] && (
              <Button variant="ghost" size="sm" onClick={() => void reveal(c.id)}>
                Metinleri göster
              </Button>
            )}
            {canEdit &&
              nextSteps(c.status).map((s) => (
                <Button
                  key={s.step}
                  variant="secondary"
                  size="sm"
                  onClick={() => setActing({ item: c, step: s.step })}
                >
                  {s.label}
                </Button>
              ))}
            {canEdit && c.status !== "served" && c.status !== "cancelled" && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setActing({ item: c, step: "cancel" })}
              >
                Dosyayı iptal et
              </Button>
            )}
          </div>
        </Block>
      ))}
      {opening && (
        <OpenDialog
          tenantId={panel.tenantId}
          onClose={() => setOpening(false)}
          onDone={() => {
            setOpening(false);
            reload();
          }}
        />
      )}
      {acting && (
        <StepDialog
          {...acting}
          onClose={() => setActing(undefined)}
          onDone={() => {
            setActing(undefined);
            reload();
          }}
        />
      )}
    </Page>
  );
}

/** The database's own sentence for a refused step, else a general one. */
const message = (e: { code?: string; message: string }) =>
  e.code === "P0001" || e.code === "55000" ? e.message : "Kaydedilemedi. Tekrar deneyin.";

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
    if (!person || !day || !text.trim()) return setError("Kişiyi, olay gününü ve tutanağı girin");
    const { error: e } = await supabase.rpc("open_discipline_case", {
      p_employee_id: person,
      p_incident_on: day,
      p_incident: text,
    });
    if (e) return setError(e.code === "42501" ? "Bu kişi için yetkiniz yok." : message(e));
    toast.success("Tutanak kaydedildi");
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={OctagonAlert}
        title="Tutanak ekle"
        description="Metin şifreli saklanır; her açılışı kaydedilir."
        footer={<Button onClick={() => void save()}>Kaydet</Button>}
      >
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {error && <Alert>{error}</Alert>}
          <Field label="Kişi">
            {(p) => (
              <Select value={person} onValueChange={setPerson}>
                <SelectTrigger {...p}>
                  <SelectValue placeholder="Personel seçin" />
                </SelectTrigger>
                <SelectContent>
                  {people.map((x) => (
                    <SelectItem key={x.id} value={x.id}>
                      {x.first_name} {x.last_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          <Field label="Olay günü">
            {(p) => (
              <Input {...p} type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            )}
          </Field>
          <Field label="Tutanak">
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

const STEP_TITLE: Record<Step, string> = {
  request: "Savunma iste",
  defence: "Savunmayı kaydet",
  no_defence: "Savunma verilmedi",
  decide: "Karar ver",
  serve: "Tebliğ et",
  cancel: "Dosyayı iptal et",
};

function StepDialog({
  item,
  step,
  onClose,
  onDone,
}: {
  item: DisciplineCase;
  step: Step;
  onClose: () => void;
  onDone: () => void;
}) {
  const [text, setText] = useState("");
  const [day, setDay] = useState(step === "request" ? "" : todayIso());
  const [kind, setKind] = useState("");
  const [ends, setEnds] = useState("");
  const [method, setMethod] = useState("hand");
  const [error, setError] = useState<string>();

  async function save() {
    const { error: e } = await supabase.rpc("discipline_case_step", {
      p_id: item.id,
      p_step: step,
      p_values: {
        text,
        date: day || null,
        kind: kind === "none" ? "" : kind,
        ends_on: ends || null,
        method,
      },
    });
    if (e) return setError(message(e));
    toast.success("Kaydedildi", { description: item.name });
    onDone();
  }

  const textLabel = {
    defence: "Savunma",
    no_defence: "Süre dolmadıysa: kişi nasıl bildirdi?",
    decide: "Karar ve gerekçesi",
  }[step as "defence" | "no_defence" | "decide"];
  const dayLabel = {
    request: "Savunma son günü",
    defence: "Savunmanın alındığı gün",
    serve: "Tebliğ günü",
  }[step as "request" | "defence" | "serve"];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={OctagonAlert}
        title={STEP_TITLE[step]}
        description={item.name}
        footer={
          <Button disabled={step === "decide" && !kind} onClick={() => void save()}>
            {STEP_TITLE[step]}
          </Button>
        }
      >
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {error && <Alert>{error}</Alert>}
          {step === "cancel" && (
            <p className="text-sm">Dosya silinmez, iptal edildi olarak kalır. Geri alınamaz.</p>
          )}
          {step === "decide" && (
            <Field label="Ceza">
              {(p) => (
                <Select value={kind} onValueChange={setKind}>
                  <SelectTrigger {...p}>
                    <SelectValue placeholder="Seçin" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Ceza verilmedi</SelectItem>
                    {Object.entries(DISCIPLINE_KINDS).map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          )}
          {step === "decide" && kind && kind !== "none" && (
            <Field label="Bitiş tarihi" hint="Boşsa süresiz">
              {(p) => (
                <Input {...p} type="date" value={ends} onChange={(e) => setEnds(e.target.value)} />
              )}
            </Field>
          )}
          {dayLabel && (
            <Field label={dayLabel}>
              {(p) => (
                <Input {...p} type="date" value={day} onChange={(e) => setDay(e.target.value)} />
              )}
            </Field>
          )}
          {step === "serve" && (
            <Field label="Tebliğ yolu">
              {(p) => (
                <Select value={method} onValueChange={setMethod}>
                  <SelectTrigger {...p}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(METHODS).map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          )}
          {textLabel && (
            <Field label={textLabel}>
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
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
