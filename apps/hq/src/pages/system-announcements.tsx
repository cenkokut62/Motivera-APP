import {
  Alert,
  Badge,
  Block,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  IconTile,
  Input,
  OverviewSkeleton,
  Page,
  Row,
  Rows,
  Switch,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import { Megaphone, Pencil, Plus, Trash2 } from "@motivera/ui/icons";
import {
  NEWS_KINDS,
  type News,
  NewsItem,
  type NewsKind,
  NewsStrip,
} from "@motivera/ui/system-news";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router";
import { useAddressAction, useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { STATUS, type Tenant, loadTenants } from "./tenants";

interface Announcement extends News {
  id: string;
  /** The strip in the panel shows until then. */
  important_until: string | null;
  published_at: string | null;
  created_at: string;
  by: string | null;
  /** null: every firm. */
  firms: { id: string; name: string }[] | null;
  readers: number;
}

const DAY = 86_400_000;
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });
/** The day in Istanbul, as a date input wants it. */
const dayOf = (at: number | string) =>
  new Date(at).toLocaleDateString("sv-SE", { timeZone: "Europe/Istanbul" });
const endOfDay = (day: string) => new Date(`${day}T23:59:59+03:00`);

const firmsText = (firms: { name: string }[] | null) =>
  !firms
    ? "Bütün firmalar"
    : firms.length === 0
      ? "Seçilen firma kalmadı"
      : firms.length <= 2
        ? firms.map((f) => f.name).join(", ")
        : `${firms[0]!.name} ve ${firms.length - 1} firma daha`;

/** /duyurular — what HQ tells firms in their panel (doc §18). */
export function SystemAnnouncementsPage() {
  const { permissions, revision } = useHq();
  const allowed = permissions.has("hq.announcements.manage") && permissions.has("hq.tenants.view");
  const [items, setItems] = useState<Announcement[]>();
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<Announcement | "new" | null>(null);
  const [deleting, setDeleting] = useState<Announcement | null>(null);
  // Firms chosen in the list (tenant-bulk); null: every firm.
  const [firms, setFirms] = useState<string[] | null>(null);
  const { state } = useLocation();
  useAddressAction("yeni", () => {
    setFirms((state as { firms?: string[] } | null)?.firms ?? null);
    setEditing("new");
  });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("hq_system_announcements");
    setFailed(Boolean(error));
    if (!error) setItems(data as Announcement[]);
  }, []);
  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load, revision]);

  if (!allowed)
    return (
      <Page title="Firma duyuruları">
        <p className="text-sm text-foreground-muted">
          Firmalara duyuru yazma ve firmaları görme yetkisi gerekir.
        </p>
      </Page>
    );

  async function remove() {
    setBusy(true);
    const { error } = await supabase.rpc("hq_delete_system_announcement", { p_id: deleting!.id });
    setBusy(false);
    if (error) return void toast.error("Duyuru silinemedi, yeniden deneyin.");
    toast.success("Duyuru silindi");
    setDeleting(null);
    void load();
  }
  const drafts = items?.filter((a) => !a.published_at) ?? [];
  const published = items?.filter((a) => a.published_at) ?? [];
  const add = (
    <Button
      onClick={() => {
        setFirms(null);
        setEditing("new");
      }}
    >
      <Plus />
      Duyuru yaz
    </Button>
  );
  const rows = (list: Announcement[]) => (
    <Rows>
      {list.map((a) => {
        const kind = NEWS_KINDS[a.kind];
        return (
          <Row
            key={a.id}
            lead={<IconTile icon={kind.icon} tone={kind.tone} size="md" />}
            title={a.title}
            detail={
              a.published_at
                ? `${kind.label}, ${dateFmt.format(new Date(a.published_at))}. ${firmsText(a.firms)}. ${a.readers ? `${a.readers} kişi okudu` : "Henüz okuyan yok"}.`
                : `${kind.label}. ${firmsText(a.firms)}. ${a.by ?? "Eski kullanıcı"} yazdı.`
            }
          >
            {a.published_at && a.important_until && new Date(a.important_until) > new Date() && (
              <Badge tone="warning" dot>
                Şerit {dateFmt.format(new Date(a.important_until))} gününe kadar
              </Badge>
            )}
            <Button
              size="sm"
              variant="secondary"
              aria-label={`${a.title}: düzenle`}
              onClick={() => setEditing(a)}
            >
              <Pencil />
              Düzenle
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`${a.title}: sil`}
              onClick={() => setDeleting(a)}
            >
              <Trash2 />
            </Button>
          </Row>
        );
      })}
    </Rows>
  );

  return (
    <Page
      title="Firma duyuruları"
      description="Yeni özellik, değişiklik ve bakım haberleri. Firmanın paneline giren herkes üst çubuktaki Yenilikler düğmesinde görür; mobil uygulamaya ve e-postaya gitmez."
      actions={items && items.length > 0 && add}
    >
      {failed && (
        <Alert title="Duyurular yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      {!items && !failed && <OverviewSkeleton />}
      {items?.length === 0 && (
        <EmptyState
          illustration="publish"
          title="Henüz duyuru yok"
          description="Firmalarınıza ilk haberi yazın. Taslak olarak saklayıp sonra yayınlayabilirsiniz."
          action={add}
        />
      )}
      {drafts.length > 0 && (
        <Block title="Taslaklar" note="Firmalar bunları görmez." icon={Pencil}>
          {rows(drafts)}
        </Block>
      )}
      {published.length > 0 && (
        <Block title="Yayındakiler" note="En yenisi üstte." icon={Megaphone}>
          {rows(published)}
        </Block>
      )}
      {editing && (
        <Editor
          existing={editing === "new" ? null : editing}
          firms={firms}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          icon={<Trash2 />}
          open
          onOpenChange={(o) => !o && !busy && setDeleting(null)}
          title="Duyuru silinsin mi?"
          description={deleting.title}
          points={
            deleting.published_at
              ? ["Firmaların panelinden hemen kalkar.", "Okuma sayısı da silinir."]
              : undefined
          }
          confirmLabel="Duyuruyu sil"
          busy={busy}
          onConfirm={() => void remove()}
        />
      )}
    </Page>
  );
}

const choice = (on: boolean) =>
  cn(
    "flex min-w-0 flex-col gap-0.5 rounded-card border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
    on ? "border-primary bg-surface" : "border-border hover:border-border-strong/60",
  );

function Editor({
  existing,
  firms,
  onClose,
  onSaved,
}: {
  existing: Announcement | null;
  /** Of a new one. */
  firms: string[] | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  // Made once per window, so a retry after a lost answer does not write a second one.
  const [id] = useState(() => existing?.id ?? crypto.randomUUID());
  const [text, setText] = useState<News>({
    kind: existing?.kind ?? "feature",
    title: existing?.title ?? "",
    body: existing?.body ?? "",
  });
  const [chosen, setChosen] = useState<string[] | null>(
    existing ? (existing.firms?.map((f) => f.id) ?? null) : firms,
  );
  const [until, setUntil] = useState(
    existing?.important_until ? dayOf(existing.important_until) : "",
  );
  const [errors, setErrors] = useState<
    Partial<Record<"title" | "body" | "firms" | "until", string>>
  >({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const live = Boolean(existing?.published_at);
  const set = (next: Partial<News>) => {
    setText({ ...text, ...next });
    setErrors({});
  };

  function check() {
    const oldDay = existing?.important_until && dayOf(existing.important_until);
    const next = {
      title: text.title.trim() ? undefined : "Başlığı yazın",
      body: text.body.trim() ? undefined : "Metni yazın",
      firms: chosen?.length === 0 ? "En az bir firma seçin" : undefined,
      until:
        until && until !== oldDay && endOfDay(until).getTime() < Date.now()
          ? "Bugün ya da sonrası olmalı"
          : undefined,
    };
    setErrors(next);
    return !Object.values(next).some(Boolean);
  }
  async function save(publish: boolean) {
    setBusy(true);
    const { error } = await supabase.rpc("hq_save_system_announcement", {
      p_id: id,
      p_kind: text.kind,
      p_title: text.title,
      p_body: text.body,
      p_important_until: until ? endOfDay(until).toISOString() : null,
      p_tenant_ids: chosen,
      p_publish: publish,
    });
    setBusy(false);
    if (error) {
      setConfirming(false);
      return void toast.error("Duyuru kaydedilemedi, yeniden deneyin.");
    }
    toast.success(
      publish ? "Duyuru yayınlandı" : live ? "Duyuru güncellendi" : "Taslak kaydedildi",
    );
    onSaved();
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!check()) return;
    if (live) void save(false);
    else setConfirming(true);
  }
  const shown: News = {
    kind: text.kind,
    title: text.title.trim() || "Duyurunun başlığı",
    body: text.body.trim() || "Metin burada görünür.",
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        icon={Megaphone}
        title={existing ? "Duyuruyu düzenle" : "Duyuru yaz"}
        description={
          live
            ? "Değişiklik firmaların panelinde hemen görünür. Okuyanlara yeniden yeni diye gösterilmez."
            : "Önizleme, firmanın panelinde nasıl görüneceğini gösterir."
        }
        className="sm:max-w-4xl"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              Vazgeç
            </Button>
            {!live && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => check() && void save(false)}
              >
                Taslak kaydet
              </Button>
            )}
            <Button type="submit" form="system-announcement" disabled={busy}>
              {live ? (busy ? "Kaydediliyor…" : "Kaydet") : "Yayınla"}
            </Button>
          </>
        }
      >
        <div className="grid items-start gap-6 md:grid-cols-[1.15fr_1fr]">
          <form
            id="system-announcement"
            noValidate
            onSubmit={submit}
            className="flex min-w-0 flex-col gap-5"
          >
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Tür</legend>
              <div role="radiogroup" aria-label="Tür" className="grid gap-2 sm:grid-cols-2">
                {(Object.keys(NEWS_KINDS) as NewsKind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={k === text.kind}
                    onClick={() => set({ kind: k })}
                    className={choice(k === text.kind)}
                  >
                    <span className="text-sm font-semibold">{NEWS_KINDS[k].label}</span>
                    <span className="text-[0.8125rem] leading-snug text-foreground-muted">
                      {NEWS_KINDS[k].detail}
                    </span>
                  </button>
                ))}
              </div>
            </fieldset>
            <Field label="Başlık" error={errors.title}>
              {(p) => (
                <Input
                  {...p}
                  maxLength={120}
                  placeholder="Örn. zimmetleri Excel ile toplu ekleyin"
                  value={text.title}
                  onChange={(e) => set({ title: e.target.value })}
                />
              )}
            </Field>
            <Field
              label="Metin"
              error={errors.body}
              hint="Ne değişti ve nerede bulunur, kısaca yazın. Kişi adı yazmayın."
            >
              {(p) => (
                <Textarea
                  {...p}
                  rows={6}
                  maxLength={4000}
                  value={text.body}
                  onChange={(e) => set({ body: e.target.value })}
                />
              )}
            </Field>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Kimler görsün</legend>
              <div
                role="radiogroup"
                aria-label="Kimler görsün"
                className="grid gap-2 sm:grid-cols-2"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={!chosen}
                  onClick={() => {
                    setChosen(null);
                    setErrors({});
                  }}
                  className={choice(!chosen)}
                >
                  <span className="text-sm font-semibold">Bütün firmalar</span>
                  <span className="text-[0.8125rem] leading-snug text-foreground-muted">
                    Sonradan katılanlar geçmişte görür
                  </span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={Boolean(chosen)}
                  onClick={() => chosen ?? setChosen([])}
                  className={choice(Boolean(chosen))}
                >
                  <span className="text-sm font-semibold">Seçtiğim firmalar</span>
                  <span className="text-[0.8125rem] leading-snug text-foreground-muted">
                    {chosen?.length ? `${chosen.length} firma seçili` : "Listeden seçersiniz"}
                  </span>
                </button>
              </div>
              {chosen && (
                <FirmPicker
                  value={chosen}
                  onChange={(next) => {
                    setChosen(next);
                    setErrors({});
                  }}
                />
              )}
              {errors.firms && (
                <p role="alert" className="text-[0.8125rem] font-medium text-danger">
                  {errors.firms}
                </p>
              )}
            </fieldset>
            <div className="flex flex-col gap-3 rounded-card border border-border p-4">
              <label className="flex cursor-pointer items-start justify-between gap-4">
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm font-semibold">Önemli, sayfanın üstünde göster</span>
                  <span className="text-[0.8125rem] leading-snug text-foreground-muted">
                    Kişi okuyana, kapatana ya da süresi dolana kadar her sayfada şerit olarak durur.
                  </span>
                </span>
                <Switch
                  checked={Boolean(until)}
                  onCheckedChange={(on) => {
                    setUntil(on ? dayOf(Date.now() + 7 * DAY) : "");
                    setErrors({});
                  }}
                />
              </label>
              {until && (
                <Field label="Son gün" error={errors.until}>
                  {(p) => (
                    <Input
                      {...p}
                      type="date"
                      required
                      value={until}
                      onChange={(e) => {
                        // An emptied date would switch the strip off without saying so.
                        if (e.target.value) setUntil(e.target.value);
                        setErrors({});
                      }}
                    />
                  )}
                </Field>
              )}
            </div>
          </form>
          <figure aria-label="Önizleme" className="flex min-w-0 flex-col gap-4 md:sticky md:top-0">
            {until && (
              <NewsStrip
                news={shown}
                actions={
                  <span className="text-[0.8125rem] font-medium text-foreground-muted">
                    Kapat, Tamamını oku
                  </span>
                }
              />
            )}
            <div className="overflow-hidden rounded-card border border-border bg-background">
              <p className="border-b border-border px-4 py-3 font-heading text-sm font-semibold">
                Yenilikler
              </p>
              <NewsItem
                news={shown}
                at={existing?.published_at ?? new Date().toISOString()}
                fresh={!live}
              />
            </div>
          </figure>
        </div>
        <ConfirmDialog
          illustration="publish"
          open={confirming}
          onOpenChange={(o) => !o && !busy && setConfirming(false)}
          title="Duyuru yayınlansın mı?"
          description={text.title}
          points={[
            chosen
              ? `Seçtiğiniz ${chosen.length} firmanın paneline giren herkes görür.`
              : "Bütün firmaların paneline giren herkes görür.",
            until
              ? `${dateFmt.format(endOfDay(until))} gününe kadar her sayfanın üstünde durur.`
              : "Yenilikler düğmesinde okunmamış olarak görünür.",
            "Sonradan düzeltebilir ya da silebilirsiniz.",
          ]}
          confirmLabel="Yayınla"
          tone="primary"
          busy={busy}
          onConfirm={() => void save(true)}
        />
      </DialogContent>
    </Dialog>
  );
}

const fold = (s: string) => s.toLocaleLowerCase("tr-TR");

/** Firms by name, state or package. */
function FirmPicker({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  const [firms, setFirms] = useState<Tenant[]>();
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    loadTenants().then(
      (all) =>
        setFirms(
          all
            .filter((t) => t.status !== "anonymized")
            .sort((a, b) => a.name.localeCompare(b.name, "tr")),
        ),
      () => setFailed(true),
    );
  }, []);
  const detail = (t: Tenant) => [STATUS[t.status].label, t.plan].filter(Boolean).join(", ");
  const found = useMemo(
    () => (firms ?? []).filter((t) => fold(`${t.name} ${detail(t)}`).includes(fold(query.trim()))),
    [firms, query],
  );
  if (failed)
    return (
      <Alert title="Firmalar yüklenemedi">Pencereyi kapatıp yeniden açın, metin silinir.</Alert>
    );
  const ids = new Set(value);
  const all = found.length > 0 && found.every((t) => ids.has(t.id));
  return (
    <div className="overflow-hidden rounded-card border border-border">
      <div className="flex items-center gap-2 border-b border-border p-2">
        <Input
          aria-label="Firma ara"
          placeholder="Firma, durum ya da paket arayın"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          // Enter would publish the form around it.
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        />
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={found.length === 0}
          onClick={() => {
            const shown = new Set(found.map((t) => t.id));
            onChange(all ? value.filter((v) => !shown.has(v)) : [...new Set([...value, ...shown])]);
          }}
        >
          {all ? "Bırak" : "Tümünü seç"}
        </Button>
      </div>
      <ul aria-label="Firmalar" className="max-h-56 overflow-y-auto p-1">
        {found.map((t) => (
          <li key={t.id}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control px-2.5 py-1.5 hover:bg-surface-muted">
              <Checkbox
                checked={ids.has(t.id)}
                onCheckedChange={(on) =>
                  onChange(on ? [...value, t.id] : value.filter((v) => v !== t.id))
                }
              />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium">{t.name}</span>
                <span className="text-[0.8125rem] text-foreground-muted">{detail(t)}</span>
              </span>
            </label>
          </li>
        ))}
        {firms && found.length === 0 && (
          <li className="px-2.5 py-6 text-center text-sm text-foreground-muted">
            Aramanıza uyan firma yok.
          </li>
        )}
        {!firms && <li className="px-2.5 py-6 text-center text-sm">Yükleniyor…</li>}
      </ul>
    </div>
  );
}
