import { t } from "@motivera/ui/i18n";
import {
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  MoneyInput,
} from "@motivera/ui";
import { ExpenseLinesInput } from "./expense-lines";
import { type ExpenseLine, type FormField, isVisible } from "./request-form";

type Values = Record<string, unknown>;

/** The fields of a request as the requester fills them: request form, flow trial and form preview. */
export function RequestFields({
  fields,
  values,
  onChange,
  people = [],
  upload,
  onFile,
  fileNames = {},
}: {
  fields: FormField[];
  values: Values;
  onChange: (update: (all: Values) => Values) => void;
  people?: { id: string; name: string }[];
  upload?: (f: File) => Promise<string | null>;
  onFile?: (key: string, file: File | undefined) => void;
  fileNames?: Record<string, string>;
}) {
  const set = (key: string, v: unknown) => onChange((all) => ({ ...all, [key]: v }));
  return fields
    .filter((f) => isVisible(f, values))
    .map((f) =>
      f.type === "expense_lines" ? (
        <ExpenseLinesInput
          key={f.key}
          field={f}
          value={values[f.key] as ExpenseLine[] | undefined}
          onChange={(update) =>
            onChange((all) => ({
              ...all,
              [f.key]: update(all[f.key] as ExpenseLine[] | undefined),
            }))
          }
          upload={upload}
        />
      ) : (
        <Field
          key={f.key}
          label={f.label + (f.required || f.type === "consent" ? "" : t(" (isteğe bağlı)"))}
        >
          {(p) => {
            const v = values[f.key];
            if (f.type === "list" || f.type === "person") {
              const opts =
                f.type === "list"
                  ? (f.options ?? []).filter(Boolean).map((o) => ({ id: o, name: o }))
                  : people;
              return (
                <Select value={(v as string) ?? ""} onValueChange={(x) => set(f.key, x)}>
                  <SelectTrigger id={p.id}>
                    <SelectValue placeholder={t("Seçin")} />
                  </SelectTrigger>
                  <SelectContent>
                    {opts.map((o) => (
                      <SelectItem key={o.id} value={o.id}>
                        {o.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              );
            }
            if (f.type === "consent") {
              return (
                <Switch id={p.id} checked={v === true} onCheckedChange={(c) => set(f.key, c)} />
              );
            }
            if (f.type === "file") {
              return (
                <>
                  <Input
                    {...p}
                    type="file"
                    disabled={!onFile}
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    onChange={(e) => onFile?.(f.key, e.target.files?.[0])}
                  />
                  {fileNames[f.key] && (
                    <span className="text-[0.8125rem] text-foreground-muted">
                      {t("Yüklendi: {file}", { file: fileNames[f.key]! })}
                    </span>
                  )}
                </>
              );
            }
            if (f.type === "date_range") {
              const r = (v as { from?: string; to?: string } | undefined) ?? {};
              return (
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    {...p}
                    type="date"
                    aria-label={t("{label}, başlangıç", { label: f.label })}
                    value={r.from ?? ""}
                    onChange={(e) => set(f.key, { ...r, from: e.target.value })}
                  />
                  <Input
                    type="date"
                    aria-label={t("{label}, bitiş", { label: f.label })}
                    value={r.to ?? ""}
                    onChange={(e) => set(f.key, { ...r, to: e.target.value })}
                  />
                </div>
              );
            }
            if (f.type === "money")
              return (
                <MoneyInput
                  {...p}
                  value={v as string | number | undefined}
                  onChange={(x) => set(f.key, x)}
                />
              );
            return (
              <Input
                {...p}
                type={f.type === "text" ? "text" : f.type === "date" ? "date" : "number"}
                value={(v as string | number | undefined) ?? ""}
                onChange={(e) => set(f.key, e.target.value)}
              />
            );
          }}
        </Field>
      ),
    );
}
