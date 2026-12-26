import { t } from "@motivera/ui/i18n";
import { Button, Dialog, DialogContent, Input, toast } from "@motivera/ui";
import { Plus, Trash2, List } from "@motivera/ui/icons";
import { useState } from "react";
import { supabase } from "../lib/supabase";
import type { OrgData } from "./organization";
import { own } from "./payroll-section";

const LISTS = [
  {
    table: "salary_bands",
    key: "salaryBands",
    title: t("Maaş bantları"),
    placeholder: t("B2 Kıdemli uzman"),
    noun: t("Maaş bandı"),
  },
  {
    table: "cost_centers",
    key: "costCenters",
    title: t("Masraf merkezleri"),
    placeholder: t("770.01 Genel yönetim"),
    noun: t("Masraf merkezi"),
  },
] as const;

/** Tenant lists the personnel card picks from (PR 2.2b-1); org.edit changes them. */
export function CardListsDialog({
  open,
  data,
  tenantId,
  onClose,
  onSaved,
}: {
  open: boolean;
  data: OrgData | undefined;
  tenantId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={List}
        title={t("Kart listeleri")}
        description={t(
          "Personel kartında seçilen maaş bandı ve masraf merkezi. Silinen kayıt kartlardan da kaldırılır.",
        )}
        className="sm:max-w-3xl"
      >
        <div className="grid gap-6 sm:grid-cols-2">
          {LISTS.map((l) => (
            <ListEditor
              key={l.table}
              list={l}
              items={data?.[l.key] ?? []}
              tenantId={tenantId}
              onSaved={onSaved}
            />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ListEditor({
  list,
  items,
  tenantId,
  onSaved,
}: {
  list: (typeof LISTS)[number];
  items: { id: string; name: string }[];
  tenantId: string;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function add() {
    const value = name.trim();
    if (!value) return setError(t("Ad yazın"));
    setBusy(true);
    const { error: e } = await supabase
      .from(list.table)
      .insert({ tenant_id: tenantId, name: value });
    setBusy(false);
    if (e)
      return setError(e.code === "23505" ? t("Bu ad zaten var") : t("Eklenemedi. Tekrar deneyin."));
    setName("");
    toast.success(`${list.noun} eklendi`, { description: value });
    onSaved();
  }

  async function remove(id: string, label: string) {
    const { error: e } = await supabase.from(list.table).delete().eq("id", id);
    if (e) return toast.error(t("Silinemedi. Tekrar deneyin."));
    toast.success(`${list.noun} silindi`, { description: label });
    onSaved();
  }

  const inputId = `liste-${list.table}`;
  return (
    <section aria-labelledby={`${inputId}-title`} className="flex min-w-0 flex-col gap-3">
      <h3 id={`${inputId}-title`} className="font-heading text-sm font-semibold">
        {list.title}
      </h3>
      <form noValidate onSubmit={own(add)} className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Input
            id={inputId}
            aria-label={t("{noun} adı", { noun: list.noun })}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${inputId}-error` : undefined}
            maxLength={100}
            placeholder={list.placeholder}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(undefined);
            }}
          />
          {error && (
            <p id={`${inputId}-error`} className="text-[0.8125rem] text-danger">
              {error}
            </p>
          )}
        </div>
        <Button type="submit" variant="secondary" disabled={busy}>
          <Plus />
          {t("Ekle")}
        </Button>
      </form>
      {items.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t("Henüz kayıt yok.")}</p>
      ) : (
        <ul className="flex max-h-64 flex-col divide-y divide-border overflow-y-auto">
          {items.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
              <span className="truncate">{x.name}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("{name} kaydını sil", { name: x.name })}
                onClick={() => remove(x.id, x.name)}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
