import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@motivera/ui";
import { Plus, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { own } from "./payroll-section";

/** ISO 639-1 codes the card offers, in the order most Turkish firms need them. */
export const LANGUAGES: Record<string, string> = {
  en: "İngilizce",
  de: "Almanca",
  fr: "Fransızca",
  ar: "Arapça",
  ru: "Rusça",
  es: "İspanyolca",
  it: "İtalyanca",
  zh: "Çince",
  ja: "Japonca",
  nl: "Felemenkçe",
  pt: "Portekizce",
  az: "Azerbaycanca",
  bg: "Bulgarca",
  el: "Yunanca",
  fa: "Farsça",
  ku: "Kürtçe",
  tr: "Türkçe",
};
export const LEVELS: Record<string, string> = {
  A1: "A1 Başlangıç",
  A2: "A2 Temel",
  B1: "B1 Orta",
  B2: "B2 İyi",
  C1: "C1 İleri",
  C2: "C2 Uzman",
  native: "Anadili",
};

export interface Language {
  id: string;
  language: string;
  level: string;
}
export interface Certificate {
  id: string;
  name: string;
  issuer: string | null;
  expires_on: string | null;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });
const SOON_DAYS = 60;

/** Days until a date (local midnight); negative when past. */
function daysLeft(date: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((new Date(`${date}T00:00:00`).getTime() - today.getTime()) / 86_400_000);
}

/** Languages and certificates of the card (PR 2.2b-1): rows of their own, saved one by one. */
export function SkillsSection({
  panel,
  employeeId,
  name,
  initial,
  className = "grid gap-4 lg:grid-cols-2",
  own = false,
}: {
  panel: PanelState;
  employeeId: string;
  name: string;
  /** Dev preview only: sample rows instead of a load. */
  initial?: { languages: Language[]; certificates: Certificate[] };
  /** The card lays the two blocks into its own grid with "contents". */
  className?: string;
  /** Profilim: the person edits their own rows (PR 2.4b). */
  own?: boolean;
}) {
  const canEdit = own || panel.permissions.has("employees.edit");
  const [languages, setLanguages] = useState<Language[] | undefined>(initial?.languages);
  const [certificates, setCertificates] = useState<Certificate[] | undefined>(
    initial?.certificates,
  );
  const [adding, setAdding] = useState<"language" | "certificate" | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (initial) return;
    let cancelled = false;
    Promise.all([
      supabase
        .from("employee_languages")
        .select("id, language, level")
        .eq("employee_id", employeeId),
      supabase
        .from("employee_certificates")
        .select("id, name, issuer, expires_on")
        .eq("employee_id", employeeId)
        .order("expires_on", { nullsFirst: false }),
    ]).then(([l, c]) => {
      if (cancelled) return;
      if (l.error || c.error) return toast.error("Dil ve sertifika bilgileri yüklenemedi");
      setLanguages(l.data as Language[]);
      setCertificates(c.data as Certificate[]);
    });
    return () => {
      cancelled = true;
    };
  }, [employeeId, initial, tick, panel.revision]);

  async function remove(table: "employee_languages" | "employee_certificates", id: string) {
    const { error } = await supabase.from(table).delete().eq("id", id);
    if (error) return toast.error("Silinemedi. Tekrar deneyin.");
    toast.success("Silindi", { description: name });
    setTick((t) => t + 1);
  }

  const del = (table: "employee_languages" | "employee_certificates", id: string, label: string) =>
    canEdit && (
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={`${label} kaydını sil`}
        onClick={() => remove(table, id)}
      >
        <Trash2 />
      </Button>
    );

  return (
    <div className={className}>
      <Block
        title="Yabancı diller"
        empty="Dil eklenmedi."
        loading={!languages}
        onAdd={canEdit ? () => setAdding("language") : undefined}
      >
        {[...(languages ?? [])]
          .sort((a, b) =>
            (LANGUAGES[a.language] ?? a.language).localeCompare(
              LANGUAGES[b.language] ?? b.language,
              "tr",
            ),
          )
          .map((l) => {
            const label = LANGUAGES[l.language] ?? l.language;
            return (
              <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
                <span className="text-sm">{label}</span>
                <span className="flex items-center gap-2">
                  <Badge tone="neutral">{LEVELS[l.level] ?? l.level}</Badge>
                  {del("employee_languages", l.id, label)}
                </span>
              </li>
            );
          })}
      </Block>
      <Block
        title="Sertifikalar"
        empty="Sertifika eklenmedi."
        loading={!certificates}
        onAdd={canEdit ? () => setAdding("certificate") : undefined}
      >
        {(certificates ?? []).map((c) => {
          const left = c.expires_on ? daysLeft(c.expires_on) : null;
          return (
            <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
              <span className="flex min-w-0 flex-col text-sm">
                <span className="truncate">{c.name}</span>
                <span className="truncate text-[0.8125rem] text-foreground-muted">
                  {[
                    c.issuer,
                    c.expires_on && `Bitiş ${dateFmt.format(new Date(`${c.expires_on}T00:00:00`))}`,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Süresiz"}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                {left !== null && left < 0 && <Badge tone="danger">Süresi doldu</Badge>}
                {left !== null && left >= 0 && left <= SOON_DAYS && (
                  <Badge tone="warning">{left} gün kaldı</Badge>
                )}
                {del("employee_certificates", c.id, c.name)}
              </span>
            </li>
          );
        })}
      </Block>
      <LanguageDialog
        open={adding === "language"}
        employeeId={employeeId}
        taken={(languages ?? []).map((l) => l.language)}
        onClose={() => setAdding(null)}
        onSaved={() => {
          setAdding(null);
          setTick((t) => t + 1);
        }}
      />
      <CertificateDialog
        open={adding === "certificate"}
        employeeId={employeeId}
        onClose={() => setAdding(null)}
        onSaved={() => {
          setAdding(null);
          setTick((t) => t + 1);
        }}
      />
    </div>
  );
}

function Block({
  title,
  empty,
  loading,
  onAdd,
  children,
}: {
  title: string;
  empty: string;
  loading: boolean;
  onAdd?: () => void;
  children: ReactNode[];
}) {
  return (
    <section className="flex flex-col gap-2 rounded-card border border-border bg-background p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-heading text-sm font-semibold">{title}</h3>
        {onAdd && (
          <Button type="button" variant="secondary" size="sm" onClick={onAdd}>
            <Plus />
            Ekle
          </Button>
        )}
      </div>
      {loading ? (
        <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      ) : children.length === 0 ? (
        <p className="text-sm text-foreground-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">{children}</ul>
      )}
    </section>
  );
}

function LanguageDialog({
  open,
  employeeId,
  taken,
  onClose,
  onSaved,
}: {
  open: boolean;
  employeeId: string;
  taken: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [language, setLanguage] = useState("");
  const [level, setLevel] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setLanguage("");
    setLevel("");
    setError(undefined);
  }, [open]);

  async function save() {
    if (!language || !level) return setError("Dil ve seviye seçin");
    setBusy(true);
    const { error: e } = await supabase
      .from("employee_languages")
      .insert({ employee_id: employeeId, language, level });
    setBusy(false);
    if (e)
      return setError(e.code === "23505" ? "Bu dil zaten ekli" : "Kaydedilemedi. Tekrar deneyin.");
    toast.success("Dil eklendi", { description: LANGUAGES[language] });
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Dil ekle">
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Dil" error={error}>
              {(p) => (
                <Select value={language} onValueChange={setLanguage}>
                  <SelectTrigger {...p}>
                    <SelectValue placeholder="Seçin" />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(LANGUAGES)
                      .filter(([k]) => !taken.includes(k))
                      .map(([k, v]) => (
                        <SelectItem key={k} value={k}>
                          {v}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="Seviye">
              {(p) => (
                <Select value={level} onValueChange={setLevel}>
                  <SelectTrigger {...p}>
                    <SelectValue placeholder="Seçin" />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(LEVELS).map(([k, v]) => (
                      <SelectItem key={k} value={k}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Kaydediliyor…" : "Ekle"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CertificateDialog({
  open,
  employeeId,
  onClose,
  onSaved,
}: {
  open: boolean;
  employeeId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({ name: "", issuer: "", expires_on: "" });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setForm({ name: "", issuer: "", expires_on: "" });
    setError(undefined);
  }, [open]);

  async function save() {
    const name = form.name.trim();
    if (!name) return setError("Sertifika adını yazın");
    setBusy(true);
    const { error: e } = await supabase.from("employee_certificates").insert({
      employee_id: employeeId,
      name,
      issuer: form.issuer.trim() || null,
      expires_on: form.expires_on || null,
    });
    setBusy(false);
    if (e) return setError("Kaydedilemedi. Tekrar deneyin.");
    toast.success("Sertifika eklendi", { description: name });
    onSaved();
  }

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Sertifika ekle">
        <form noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          <Field label="Sertifika adı" error={error}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={200}
                placeholder="Forklift operatörlüğü"
                value={form.name}
                onChange={set("name")}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Veren kurum">
              {(p) => (
                <Input
                  {...p}
                  maxLength={200}
                  placeholder="MEB"
                  value={form.issuer}
                  onChange={set("issuer")}
                />
              )}
            </Field>
            <Field label="Geçerlilik bitişi" hint="Süresizse boş bırakın">
              {(p) => (
                <Input {...p} type="date" value={form.expires_on} onChange={set("expires_on")} />
              )}
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Kaydediliyor…" : "Ekle"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
