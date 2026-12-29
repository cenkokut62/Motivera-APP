import { t } from "@motivera/ui/i18n";
import {
  Button,
  Field,
  Input,
  Page,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  toast,
} from "@motivera/ui";
import { ExternalLink, ImageUp, Maximize2, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import type { JSONContent } from "@tiptap/react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { fitLogo, saveLogo } from "./company-page";
import { pdfBlob, pdfDefinition } from "./document-pdf";
import type { MarkModule } from "./important";
import { loadFrame } from "./pdf-firm";
import { DEFAULT_STYLE, type DocStyle, type Frame, RECORD_LOCALE } from "./pdf-frame";

const ACCENTS = [
  ["#06123C", t("Lacivert")],
  ["#3C2B87", t("Koyu mor")],
  ["#1F6F5C", t("Yeşil")],
  ["#8A3B12", t("Kiremit")],
  ["#1F2430", t("Antrasit")],
] as const;

const LABELS = ["ÖNEMLİ", "GİZLİ", "KİŞİYE ÖZEL"] as const; // i18n-stored

const MODULES: [MarkModule, string][] = [
  ["documents", t("Evrak yayınlama")],
  ["policies", t("Yönetmelikler")],
  ["discipline", t("Disiplin yazıları")],
  ["assets", t("Zimmet tutanakları")],
  ["advances", t("Avans belgeleri")],
];

const h = (text: string): JSONContent => ({
  type: "heading",
  attrs: { level: 2 },
  content: [{ type: "text", text }],
});
const p = (text: string): JSONContent => ({
  type: "paragraph",
  content: [{ type: "text", text }],
});

const SECTIONS = "Amaç|Kapsam|Başvuru|Limitler|Geri ödeme|Yürürlük".split("|"); // i18n-stored

/** Sample text for the preview; a printed document is in the firm's own words. */
const SAMPLES = {
  document: {
    label: t("Evrak"),
    title: "Uzaktan çalışma ek protokolü" /* i18n-stored */,
    doc: [
      h("Konu" /* i18n-stored */),
      p(
        "Bu protokol, çalışanın haftanın belirli günlerinde iş yeri dışında çalışmasının koşullarını düzenler." /* i18n-stored */,
      ),
      h("Süre" /* i18n-stored */),
      p(
        "Protokol imza tarihinde başlar ve bir yıl sürer. Taraflar otuz gün önceden yazılı bildirimle sonlandırabilir." /* i18n-stored */,
      ),
    ],
  },
  policy: {
    label: t("Yönetmelik"),
    title: "Avans Yönetmeliği" /* i18n-stored */,
    doc: SECTIONS.flatMap((name) => [
      // i18n-stored
      h(name),
      p(
        "Bu yönetmelik, maaş ve seyahat avansı taleplerinin nasıl yapılacağını, kimlerin onaylayacağını ve geri ödemenin nasıl takip edileceğini düzenler." /* i18n-stored */,
      ),
      p(
        "Onaylanan avans, muhasebe tarafından beş iş günü içinde çalışanın banka hesabına ödenir." /* i18n-stored */,
      ),
    ]),
  },
};
type Sample = keyof typeof SAMPLES;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-4 first:border-0 first:pt-0">
      <h2 className="font-heading text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
      <span>{label}</span>
      <Tabs value={value} onValueChange={(v) => onChange(v as T)}>
        <TabsList aria-label={label} className="w-auto">
          {options.map(([v, name]) => (
            <TabsTrigger key={v} value={v} disabled={disabled}>
              {name}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );
}

/** /:slug/belge-tasarimi — the frame every PDF of the firm is printed in, with the real file beside it. */
export function DocumentDesignPage() {
  const panel = usePanel();
  const canEdit = panel.permissions.has("settings.edit");
  const [frame, setFrame] = useState<Frame>();
  const [style, setStyle] = useState<DocStyle>(DEFAULT_STYLE);
  const [logoPath, setLogoPath] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sample, setSample] = useState<Sample>("document");
  const [url, setUrl] = useState<string>();
  const [hidden, setHidden] = useState(false);
  const [fit, setFit] = useState<"Fit" | "FitH">("Fit"); // i18n-stored
  const sheet = useRef<HTMLDivElement>(null);

  const load = useCallback(
    () =>
      Promise.all([
        loadFrame(panel.tenantId, panel.tenantName),
        supabase
          .from("tenant_profiles")
          .select("logo_path")
          .eq("tenant_id", panel.tenantId)
          .maybeSingle(),
      ]),
    [panel.tenantId, panel.tenantName],
  );
  useEffect(() => {
    let live = true;
    load().then(
      ([loaded, profile]) => {
        if (!live) return;
        setFrame(loaded);
        setStyle(loaded.style);
        setLogoPath(profile.data?.logo_path ?? null);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [load]);

  const info = {
    title: SAMPLES[sample].title,
    date: new Intl.DateTimeFormat(RECORD_LOCALE, { dateStyle: "long" }).format(new Date()),
    letterhead: true,
    draft: true,
    signers: ["Çalışan", "Firma yetkilisi"] /* i18n-stored */,
  };

  useEffect(() => {
    if (!frame) return;
    let live = true;
    const timer = setTimeout(() => {
      void pdfBlob(
        pdfDefinition(
          { type: "doc", content: SAMPLES[sample].doc },
          {
            ...info,
            firm: frame.firm,
            frame: { ...frame, style, label: style.important ? style.important_label : undefined },
          },
        ),
      ).then(
        (blob) => live && setUrl(URL.createObjectURL(blob)),
        () => live && toast.error(t("PDF hazırlanamadı, tekrar deneyin")),
      );
    }, 350);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // `info` is rebuilt from `sample` on every render.
  }, [frame, style, sample]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  const change = (next: Partial<DocStyle>) => {
    setStyle((old) => ({ ...old, ...next }));
    setDirty(true);
  };

  async function save() {
    setBusy(true);
    const { data, error } = await supabase
      .from("tenant_document_styles")
      .upsert({ tenant_id: panel.tenantId, ...style })
      .select("tenant_id");
    setBusy(false);
    if (error || !data?.length) return void toast.error(t("Kaydedilemedi, tekrar deneyin"));
    setDirty(false);
    toast.success(t("Kaydedildi"));
  }

  async function upload(file: File) {
    setBusy(true);
    try {
      await saveLogo(panel.tenantId, await fitLogo(file), logoPath);
      const [loaded, profile] = await load();
      setFrame(loaded);
      setLogoPath(profile.data?.logo_path ?? null);
      change({ show_logo: true });
    } catch {
      toast.error(t("Logo yüklenemedi"));
    }
    setBusy(false);
  }

  const toggle = (
    key:
      | "show_logo"
      | "show_details"
      | "signatures"
      | "page_numbers"
      | "confidential"
      | "draft_mark"
      | "watermark"
      | "important",
    label: string,
  ) => (
    <label className="flex items-center justify-between gap-3 text-sm">
      {label}
      <Switch
        checked={style[key]}
        disabled={!canEdit}
        onCheckedChange={(on) => change({ [key]: on })}
      />
    </label>
  );

  return (
    <Page
      title={t("Belge tasarımı")}
      description={t("Evrakların ve yönetmeliklerin PDF çerçevesi. Yandaki sayfa gerçek dosyadır.")}
      actions={
        canEdit && (
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setStyle(DEFAULT_STYLE);
                setDirty(true);
              }}
            >
              {t("Varsayılana dön")}
            </Button>
            <Button onClick={() => void save()} disabled={!dirty || busy || !frame}>
              {t("Kaydet")}
            </Button>
          </>
        )
      }
    >
      {failed && <p className="text-sm text-danger">{t("Bilgiler yüklenemedi.")}</p>}
      <div
        className={cn("grid items-start gap-y-6", !hidden && "lg:grid-cols-[22rem_minmax(0,1fr)]")}
      >
        <div className={cn("flex flex-col gap-5 lg:pr-6", hidden && "lg:hidden")}>
          <Group title={t("Logo")}>
            {toggle("show_logo", t("Logo görünsün"))}
            {canEdit && (
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-card border border-dashed border-border py-4 text-sm focus-within:border-primary hover:border-primary">
                <ImageUp className="size-4" />
                {t("Logo yükle")}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void upload(file);
                  }}
                />
              </label>
            )}
            {canEdit && (
              <p className="text-xs text-foreground-muted">
                {t("Yüklenen logo hemen firmanın logosu olur; Kaydet beklenmez.")}
              </p>
            )}
            <Choice
              label={t("Konum")}
              value={style.logo_position}
              disabled={!canEdit}
              options={[
                ["left", t("Sol")],
                ["center", t("Orta")],
                ["right", t("Sağ")],
              ]}
              onChange={(logo_position) => change({ logo_position })}
            />
            <Choice
              label={t("Boyut")}
              value={style.logo_size}
              disabled={!canEdit}
              options={[
                ["s", t("Küçük")],
                ["m", t("Orta boy")],
                ["l", t("Büyük")],
              ]}
              onChange={(logo_size) => change({ logo_size })}
            />
          </Group>
          <Group title={t("Vurgu rengi")}>
            <div className="flex gap-3">
              {ACCENTS.map(([color, name]) => (
                <button
                  key={color}
                  type="button"
                  aria-label={name}
                  aria-pressed={style.accent === color}
                  disabled={!canEdit}
                  onClick={() => change({ accent: color })}
                  style={{ background: color }}
                  className={cn(
                    "size-8 rounded-full",
                    style.accent === color &&
                      "ring-2 ring-primary ring-offset-2 ring-offset-surface",
                  )}
                />
              ))}
            </div>
          </Group>
          <Group title={t("Üst ve alt yazı")}>
            <Field label={t("Üst yazı")}>
              {(f) => (
                <Input
                  {...f}
                  maxLength={80}
                  disabled={!canEdit}
                  value={style.header_text}
                  onChange={(e) => change({ header_text: e.target.value })}
                />
              )}
            </Field>
            <Field label={t("Alt yazı (en çok 3 satır)")}>
              {(f) => (
                <Textarea
                  {...f}
                  rows={3}
                  maxLength={240}
                  disabled={!canEdit}
                  value={style.footer_text}
                  onChange={(e) => change({ footer_text: e.target.value })}
                />
              )}
            </Field>
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                {["{firma}", "{belge}", "{tarih}"].map((v) => (
                  <Button
                    key={v}
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      change({ footer_text: `${style.footer_text} ${v}`.trim().slice(0, 240) })
                    }
                  >
                    {v}
                  </Button>
                ))}
              </div>
            )}
          </Group>
          <Group title={t("Sayfada görünecekler")}>
            {toggle("show_details", t("Firma adresi ve vergi bilgisi"))}
            {toggle("signatures", t("İmza alanları"))}
            {toggle("page_numbers", t("Sayfa numarası"))}
            {toggle("confidential", t("Gizlilik notu"))}
            {toggle("draft_mark", t("Taslaklarda filigran"))}
          </Group>
          <Group title={t("Filigran")}>
            {toggle("watermark", t("Logo filigranı"))}
            {style.watermark &&
              (frame && !frame.logo ? (
                <p className="text-xs text-foreground-muted">
                  {t("Filigran için önce bir logo yükleyin.")}
                </p>
              ) : (
                <Choice
                  label={t("Belirginlik")}
                  value={style.watermark_strength}
                  disabled={!canEdit}
                  options={[
                    ["light", t("Hafif")],
                    ["medium", t("Orta belirgin")],
                    ["strong", t("Belirgin")],
                  ]}
                  onChange={(watermark_strength) => change({ watermark_strength })}
                />
              ))}
          </Group>
          <Group title={t("Önemli evrak")}>
            {toggle("important", t("Evraklar önemli olarak işaretlenebilsin"))}
            {style.important && (
              <>
                <Choice
                  label={t("Etiket")}
                  value={style.important_label}
                  disabled={!canEdit}
                  options={LABELS.map((l) => [l, l])}
                  onChange={(important_label) => change({ important_label })}
                />
                <p className="text-sm font-medium">{t("İşaretlenebilen modüller")}</p>
                {MODULES.map(([key, name]) => (
                  <label key={key} className="flex items-center justify-between gap-3 text-sm">
                    {name}
                    <Switch
                      checked={style.important_modules.includes(key)}
                      disabled={!canEdit}
                      onCheckedChange={(on) =>
                        change({
                          important_modules: on
                            ? [...style.important_modules, key]
                            : style.important_modules.filter((m) => m !== key),
                        })
                      }
                    />
                  </label>
                ))}
              </>
            )}
          </Group>
        </div>
        <div
          className={cn(
            "flex min-w-0 flex-col gap-3 lg:sticky lg:top-4",
            !hidden && "lg:border-l lg:border-border lg:pl-6",
          )}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Tabs value={sample} onValueChange={(v) => setSample(v as Sample)} className="mr-auto">
              <TabsList aria-label={t("Örnek belge")} className="w-auto">
                {Object.entries(SAMPLES).map(([key, s]) => (
                  <TabsTrigger key={key} value={key}>
                    {s.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <Button
              variant="ghost"
              size="sm"
              className="max-lg:hidden"
              aria-pressed={hidden}
              aria-label={hidden ? t("Ayarları göster") : t("Ayarları gizle")}
              title={hidden ? t("Ayarları göster") : t("Ayarları gizle")}
              onClick={() => setHidden(!hidden)}
            >
              {hidden ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
            <Tabs
              value={fit}
              onValueChange={(v) => setFit(v as typeof fit)}
              className="max-lg:hidden"
            >
              <TabsList aria-label={t("Görünüm")} className="w-auto">
                <TabsTrigger value="Fit">{t("Tam sayfa")}</TabsTrigger> {/* i18n-stored */}
                <TabsTrigger value="FitH">{t("Genişliğe sığdır")}</TabsTrigger> {/* i18n-stored */}
              </TabsList>
            </Tabs>
            <Button
              variant="ghost"
              size="sm"
              className="max-lg:hidden"
              aria-label={t("Tam ekran")}
              title={t("Tam ekran")}
              onClick={() => void sheet.current?.requestFullscreen()}
            >
              <Maximize2 />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              title={t("Yeni sekmede aç")}
              disabled={!url}
              onClick={() => window.open(url)}
            >
              <ExternalLink />
              <span className="lg:sr-only">{t("Yeni sekmede aç")}</span>
            </Button>
          </div>
          <p className="text-sm text-foreground-muted lg:hidden">
            {t("Telefonda sayfa burada gösterilemez. Yeni sekmede açın.")}
          </p>
          <div ref={sheet} className="bg-surface max-lg:hidden">
            {url ? (
              // The viewer reads the fit only when it loads, so a new choice needs a new frame.
              <iframe
                key={fit}
                title={t("PDF önizlemesi")}
                src={`${url}#toolbar=0&navpanes=0&view=${fit}`}
                className={cn(
                  "h-[calc(100dvh-9rem)] min-h-[36rem] rounded-card border border-border bg-surface-muted [:fullscreen>&]:h-dvh",
                  fit === "Fit" ? "mx-auto block aspect-[210/297] max-w-full" : "w-full", // i18n-stored
                )}
              />
            ) : (
              <p className="text-sm text-foreground-muted">{t("PDF hazırlanıyor…")}</p>
            )}
          </div>
        </div>
      </div>
    </Page>
  );
}
