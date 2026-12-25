import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  toast,
} from "@motivera/ui";
import { Pencil, Plus, Trash2, SlidersHorizontal } from "@motivera/ui/icons";
import { useState } from "react";
import { supabase } from "../lib/supabase";
import { parseOptions } from "./employee-form";
import type { CustomField, OrgData } from "./organization";
import { own } from "./payroll-section";

export const KIND_LABEL: Record<CustomField["kind"], string> = {
  text: "Metin",
  number: "Sayı",
  date: "Tarih",
  select: "Liste (tek seçim)",
  multi: "Çoklu seçim",
  boolean: "Evet / Hayır",
  person: "Kişi",
  file: "Dosya",
};
const ALL = "all";

interface Draft {
  id?: string;
  label: string;
  kind: CustomField["kind"];
  options: string;
  personal: boolean;
  /** all, org:<id> or dep:<id> */
  scope: string;
  listable: boolean;
}
const EMPTY: Draft = {
  label: "",
  kind: "text",
  options: "",
  personal: false,
  scope: ALL,
  listable: true,
};

const hasOptions = (k: CustomField["kind"]) => k === "select" || k === "multi";

function scopeLabel(x: CustomField, org: OrgData) {
  if (x.department_id)
    return org.departments.find((d) => d.id === x.department_id)?.name ?? "Departman";
  if (x.organization_id)
    return org.organizations.find((o) => o.id === x.organization_id)?.name ?? "Organizasyon";
  return "Tüm firma";
}

/** "Kart alanları": the tenant's own personnel card fields (PR 2.2b-2); employees.fields.manage. */
export function CustomFieldsDialog({
  open,
  org,
  tenantId,
  onClose,
  onSaved,
}: {
  open: boolean;
  org: OrgData | undefined;
  tenantId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [errors, setErrors] = useState<{ label?: string; options?: string }>({});
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<CustomField>();
  const fields = [...(org?.customFields ?? []), ...(org?.fileFields ?? [])].sort(
    (a, b) => a.position - b.position,
  );
  const editing = fields.find((x) => x.id === draft.id);
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setErrors({});
  };

  function edit(x: CustomField) {
    setErrors({});
    setDraft({
      id: x.id,
      label: x.label,
      kind: x.kind,
      options: (x.options ?? []).join("\n"),
      personal: x.personal,
      scope: x.department_id
        ? `dep:${x.department_id}`
        : x.organization_id
          ? `org:${x.organization_id}`
          : ALL,
      listable: x.listable,
    });
  }

  async function save() {
    const label = draft.label.trim();
    const options = hasOptions(draft.kind) ? parseOptions(draft.options) : null;
    const e: typeof errors = {};
    if (!label) e.label = "Alan adı yazın";
    if (options && options.length === 0) e.options = "En az bir seçenek yazın";
    if (options && options.length > 100) e.options = "En çok 100 seçenek";
    if (e.label || e.options) return setErrors(e);
    const [type, scopeId] = draft.scope.split(":");
    const row = {
      label,
      options,
      organization_id: type === "org" ? scopeId : null,
      department_id: type === "dep" ? scopeId : null,
      listable: draft.kind !== "file" && draft.listable,
    };
    setBusy(true);
    const { error } = draft.id
      ? await supabase.from("custom_fields").update(row).eq("id", draft.id)
      : await supabase.from("custom_fields").insert({
          ...row,
          tenant_id: tenantId,
          kind: draft.kind,
          personal: draft.kind !== "file" && draft.personal,
          position: Math.max(0, ...fields.map((x) => x.position)) + 1,
        });
    setBusy(false);
    if (error)
      return setErrors({
        label:
          error.code === "23505" ? "Bu adla bir alan zaten var" : "Kaydedilemedi. Tekrar deneyin.",
      });
    toast.success(draft.id ? "Alan güncellendi" : "Alan eklendi", { description: label });
    setDraft(EMPTY);
    onSaved();
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    const { error } = await supabase.from("custom_fields").delete().eq("id", removing.id);
    setBusy(false);
    if (error) return toast.error("Silinemedi. Tekrar deneyin.");
    toast.success("Alan silindi", { description: removing.label });
    if (draft.id === removing.id) setDraft(EMPTY);
    setRemoving(undefined);
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={SlidersHorizontal}
        title="Kart alanları"
        description="Firmanıza özel personel kartı alanları. Kartta Ek alanlar sekmesinde, personel listesinde sütun olarak görünür."
        className="sm:max-w-4xl"
      >
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <section aria-label="Tanımlı alanlar" className="flex min-w-0 flex-col gap-3">
            <h3 className="font-heading text-sm font-semibold">Tanımlı alanlar</h3>
            {fields.length === 0 ? (
              <p className="text-sm text-foreground-muted">
                Henüz alan yok. Örneğin servis güzergâhı, iş kıyafeti bedeni veya mentor.
              </p>
            ) : (
              <ul className="flex max-h-[min(24rem,55dvh)] flex-col divide-y divide-border overflow-y-auto">
                {fields.map((x) => (
                  <li
                    key={x.id}
                    aria-current={draft.id === x.id || undefined}
                    className="flex items-center gap-2 py-2 aria-[current]:text-primary"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="truncate text-sm font-medium">{x.label}</span>
                      <span className="flex flex-wrap items-center gap-1.5 text-[0.8125rem] text-foreground-muted">
                        <Badge tone={x.personal ? "accent" : "neutral"}>
                          {x.personal ? "Kişisel" : "İş"}
                        </Badge>
                        {KIND_LABEL[x.kind]} · {org ? scopeLabel(x, org) : ""}
                        {!x.listable && " · Listede yok"}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${x.label} alanını düzenle`}
                      onClick={() => edit(x)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`${x.label} alanını sil`}
                      onClick={() => setRemoving(x)}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <form
            noValidate
            onSubmit={own(save)}
            aria-label={editing ? "Alanı düzenle" : "Yeni alan"}
            className="flex min-w-0 flex-col gap-4 rounded-card border border-border p-4"
          >
            <h3 className="font-heading text-sm font-semibold">
              {editing ? `Düzenle: ${editing.label}` : "Yeni alan"}
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Alan adı" error={errors.label}>
                {(p) => (
                  <Input
                    {...p}
                    maxLength={100}
                    placeholder="Servis güzergâhı"
                    value={draft.label}
                    onChange={(e) => set({ label: e.target.value })}
                  />
                )}
              </Field>
              <Field label="Tür" hint={editing ? "Kayıttan sonra değişmez." : undefined}>
                {(p) => (
                  <Select
                    value={draft.kind}
                    disabled={Boolean(editing)}
                    onValueChange={(v) => set({ kind: v as CustomField["kind"] })}
                  >
                    <SelectTrigger {...p}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(KIND_LABEL).map(([k, v]) => (
                        <SelectItem key={k} value={k}>
                          {v}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </Field>
              {hasOptions(draft.kind) && (
                <Field
                  label="Seçenekler"
                  className="sm:col-span-2"
                  error={errors.options}
                  hint={
                    editing
                      ? "Her satıra bir seçenek. Kaldırılan seçenek kartlardan da silinir."
                      : "Her satıra bir seçenek."
                  }
                >
                  {(p) => (
                    <Textarea
                      {...p}
                      rows={3}
                      className="min-h-20"
                      placeholder={"Bornova\nKarşıyaka\nBuca"}
                      value={draft.options}
                      onChange={(e) => set({ options: e.target.value })}
                    />
                  )}
                </Field>
              )}
              {draft.kind === "file" && (
                <p className="text-sm text-foreground-muted sm:col-span-2">
                  Dosya, personel kartının Belgeler sekmesinden yüklenir ve belge yetkisi olanlar
                  görür.
                </p>
              )}
              {draft.kind !== "file" && (
                <Field
                  label="Veri türü"
                  hint={
                    draft.personal
                      ? "Kişisel bilgi yetkisi olanlar görür ve düzenler."
                      : "Personel kartı yetkisi olanlar görür ve düzenler."
                  }
                >
                  {(p) => (
                    <Select
                      value={draft.personal ? "personal" : "work"}
                      disabled={Boolean(editing)}
                      onValueChange={(v) => set({ personal: v === "personal" })}
                    >
                      <SelectTrigger {...p}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="work">İş bilgisi</SelectItem>
                        <SelectItem value="personal">Kişisel bilgi</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                </Field>
              )}
              <Field label="Kimlerin kartında" hint="Pozisyonun departmanına göre gösterilir.">
                {(p) => (
                  <Select value={draft.scope} onValueChange={(v) => set({ scope: v })}>
                    <SelectTrigger {...p}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>Tüm firma</SelectItem>
                      {(org?.organizations ?? []).map((o) => (
                        <SelectItem key={o.id} value={`org:${o.id}`}>
                          {o.name}
                        </SelectItem>
                      ))}
                      {(org?.departments ?? []).map((d) => (
                        <SelectItem key={d.id} value={`dep:${d.id}`}>
                          {d.name} departmanı
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </Field>
            </div>
            {draft.kind !== "file" && (
              <label className="flex items-center gap-2.5 text-sm">
                <Checkbox
                  checked={draft.listable}
                  onCheckedChange={(c) => set({ listable: c === true })}
                />
                Personel listesinde sütun ve filtre olarak kullanılabilir
              </label>
            )}
            <div className="flex justify-end gap-2">
              {editing && (
                <Button type="button" variant="secondary" onClick={() => set(EMPTY)}>
                  Vazgeç
                </Button>
              )}
              <Button type="submit" disabled={busy}>
                {!editing && <Plus />}
                {busy ? "Kaydediliyor…" : editing ? "Kaydet" : "Alan ekle"}
              </Button>
            </div>
          </form>
        </div>
        <ConfirmDialog
          icon={<Trash2 />}
          open={Boolean(removing)}
          onOpenChange={(o) => !o && setRemoving(undefined)}
          title={`${removing?.label ?? ""} alanı silinsin mi?`}
          points={[
            "Alan bütün personel kartlarından kaldırılır.",
            "Kartlara girilmiş değerler de silinir.",
            "Bu işlem geri alınamaz.",
          ]}
          acknowledge="Değerlerin silineceğini anladım"
          confirmLabel="Alanı sil"
          busy={busy}
          onConfirm={remove}
        />
      </DialogContent>
    </Dialog>
  );
}
