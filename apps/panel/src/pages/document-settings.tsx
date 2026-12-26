import { t } from "@motivera/ui/i18n";
import { Field, Input, Switch } from "@motivera/ui";
import type { Audience } from "./audience";
import { AudiencePicker } from "./audience-picker";

export interface DocSettings {
  title: string;
  category: string;
  description: string;
  ack: boolean;
  /** yyyy-mm-dd or "" */
  until: string;
  audience: Audience;
  targets: string[];
}

const CATEGORIES = [
  "Yönetmelik", // i18n-stored
  "El kitabı", // i18n-stored
  "Prosedür", // i18n-stored
  "Form", // i18n-stored
  "Sözleşme örneği", // i18n-stored
];

export function settingsProblem(s: DocSettings): string | null {
  if (!s.title.trim()) return t("Evraka bir başlık yazın");
  if (s.audience !== "all" && s.targets.length === 0) return t("Evrakı kimlerin göreceğini seçin");
  return null;
}

/** Parameters that add_document and update_document share. */
export const settingsParams = (s: DocSettings) => ({
  p_title: s.title,
  p_category: s.category,
  p_description: s.description,
  p_requires_ack: s.ack,
  p_valid_until: s.until || null,
  p_audience: s.audience,
  p_targets: s.audience === "all" ? null : s.targets,
});

export function SettingsFields({
  value,
  onChange,
  withTitle,
}: {
  value: DocSettings;
  onChange: (next: DocSettings) => void;
  /** The editor asks for the title on the sheet itself. */
  withTitle: boolean;
}) {
  const set = (part: Partial<DocSettings>) => onChange({ ...value, ...part });
  return (
    <>
      {withTitle && (
        <Field label={t("Başlık")}>
          {(p) => (
            <Input
              {...p}
              value={value.title}
              maxLength={200}
              onChange={(e) => set({ title: e.target.value })}
            />
          )}
        </Field>
      )}
      <AudiencePicker
        audience={value.audience}
        targets={value.targets}
        onChange={(audience, targets) => set({ audience, targets })}
      />
      <label className="flex items-start gap-3 rounded-control bg-surface-muted p-3.5 text-sm">
        <Switch checked={value.ack} onCheckedChange={(ack) => set({ ack })} />
        <span className="flex flex-col">
          <span className="font-medium">{t("Okuma onayı iste")}</span>
          <span className="text-[0.8125rem] text-foreground-muted">
            {t("Görenler “okudum, onayladım” der, kimin onayladığını raporda görürsünüz.")}
          </span>
        </span>
      </label>
      <Field label={t("Kategori (isteğe bağlı)")}>
        {(p) => (
          <>
            <Input
              {...p}
              value={value.category}
              maxLength={60}
              list="library-categories"
              onChange={(e) => set({ category: e.target.value })}
            />
            <datalist id="library-categories">
              {CATEGORIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </>
        )}
      </Field>
      <Field label={t("Kısa açıklama (isteğe bağlı)")}>
        {(p) => (
          <Input
            {...p}
            value={value.description}
            maxLength={1000}
            onChange={(e) => set({ description: e.target.value })}
          />
        )}
      </Field>
      <Field label={t("Geçerlilik bitişi (isteğe bağlı)")}>
        {(p) => (
          <Input
            {...p}
            type="date"
            value={value.until}
            onChange={(e) => set({ until: e.target.value })}
          />
        )}
      </Field>
    </>
  );
}
