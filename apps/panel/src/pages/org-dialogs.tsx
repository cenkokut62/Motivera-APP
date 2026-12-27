import { t } from "@motivera/ui/i18n";
import {
  Alert,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  toast,
} from "@motivera/ui";
import { PencilLine, Plus, Trash2 } from "@motivera/ui/icons";
import { type FormEvent, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

export type Kind = "organization" | "location" | "department" | "team" | "position";
const TABLE = {
  organization: "organizations",
  location: "locations",
  department: "departments",
  team: "teams",
  position: "positions",
} as const;
const TAKEN: Record<Kind, string> = {
  organization: t("Bu adla bir şirket zaten var."),
  location: t("Bu şirkette bu adla bir lokasyon zaten var."),
  department: t("Bu şirkette bu adla bir departman zaten var."),
  team: t("Bu adla bir ekip zaten var."),
  position: t("Bu adla bir pozisyon zaten var."),
};
const ONLY_EMPTY: Record<Kind, string> = {
  organization: t(
    "Şirket yalnızca boşsa silinir. Doluysa hiçbir şey değişmez, önce ne yapacağınız burada yazar.",
  ),
  location: t(
    "Lokasyon yalnızca boşsa silinir. Doluysa hiçbir şey değişmez, önce ne yapacağınız burada yazar.",
  ),
  department: t(
    "Departman yalnızca boşsa silinir. Doluysa hiçbir şey değişmez, önce ne yapacağınız burada yazar.",
  ),
  team: t(
    "Ekip yalnızca boşsa silinir. Doluysa hiçbir şey değişmez, önce ne yapacağınız burada yazar.",
  ),
  position: t(
    "Pozisyon yalnızca boşsa silinir. Doluysa hiçbir şey değişmez, önce ne yapacağınız burada yazar.",
  ),
};
const DELETE_ASK: Record<Kind, string> = {
  organization: t("Şirket silinsin mi?"),
  location: t("Lokasyon silinsin mi?"),
  department: t("Departman silinsin mi?"),
  team: t("Ekip silinsin mi?"),
  position: t("Pozisyon silinsin mi?"),
};
const NAME_MISSING = {
  organization: t("Şirket adını yazın"),
  location: t("Lokasyon adını yazın"),
  team: t("Ekip adını yazın"),
} as const;
const RENAME = {
  organization: t("Şirket adını değiştir"),
  location: t("Lokasyon adını değiştir"),
  team: t("Ekip adını değiştir"),
} as const;
const ADD = {
  organization: t("Şirket ekle"),
  location: t("Lokasyon ekle"),
  team: t("Ekip ekle"),
} as const;
const NAME_ASK = {
  organization: t("Şirket adı ne?"),
  location: t("Lokasyon adı ne?"),
  team: t("Ekip adı ne?"),
} as const;
const SAVED = {
  organization: t("Şirket kaydedildi"),
  location: t("Lokasyon kaydedildi"),
  team: t("Ekip kaydedildi"),
} as const;
const ADDED = {
  organization: t("Şirket eklendi"),
  location: t("Lokasyon eklendi"),
  team: t("Ekip eklendi"),
} as const;
// What still points at a record when the database refuses to delete it (23503).
const IN_USE: Record<Kind, string> = {
  organization: t("Önce bu şirketteki departmanları ve lokasyonları silin."),
  location: t("Bu lokasyonda pozisyon var. Önce pozisyonların lokasyonunu değiştirin."),
  department: t(
    "Önce altındaki departmanları başka yere taşıyın, içindeki pozisyonları ve ekipleri silin.",
  ),
  team: t("Bu ekipte pozisyon var. Önce pozisyonların ekibini değiştirin."),
  position: t("Bu pozisyonda personel var. Önce personelin pozisyonunu değiştirin."),
};
const DELETE_LABEL: Record<Kind, string> = {
  organization: t("Şirketi sil"),
  location: t("Lokasyonu sil"),
  department: t("Departmanı sil"),
  team: t("Ekibi sil"),
  position: t("Pozisyonu sil"),
};

export function writeError(kind: Kind, error: { code?: string; message: string }) {
  if (error.code === "23505") return TAKEN[kind];
  if (error.code === "23503") return IN_USE[kind];
  if (error.code === "P0001") return error.message;
  return t("Değişiklik kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.");
}

export type NameEdit = {
  /** Departments and positions are edited beside the chart. */
  kind: Exclude<Kind, "position" | "department">;
  id?: string;
  parentId?: string;
  name: string;
};
export type Removal = { kind: Kind; id: string; name: string };

const PARENT_COLUMN = {
  organization: "tenant_id",
  location: "organization_id",
  team: "department_id",
} as const;

export function NameDialog({
  edit,
  company,
  tenantId,
  onClose,
  onSaved,
}: {
  edit: NameEdit | null;
  company: string | undefined;
  tenantId: string;
  onClose: () => void;
  onSaved: (kind: NameEdit["kind"], id: string) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(edit?.name ?? "");
    setError(null);
  }, [edit]);
  if (!edit) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const value = name.trim();
    if (!value) return setError(NAME_MISSING[edit.kind]);
    if (value.length > 100) return setError(t("En fazla 100 karakter"));
    setBusy(true);
    const table = supabase.from(TABLE[edit.kind]);
    const res = edit.id
      ? await table.update({ name: value }).eq("id", edit.id).select("id").single()
      : await table
          .insert({
            name: value,
            [PARENT_COLUMN[edit.kind]]: edit.kind === "organization" ? tenantId : edit.parentId,
          })
          .select("id")
          .single();
    setBusy(false);
    if (res.error) return setError(writeError(edit.kind, res.error));
    toast.success(edit.id ? SAVED[edit.kind] : ADDED[edit.kind], { description: value });
    onSaved(edit.kind, res.data.id);
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={edit.id ? PencilLine : Plus}
        title={edit.id ? RENAME[edit.kind] : ADD[edit.kind]}
        description={edit.kind === "organization" ? undefined : company}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button type="submit" form="org-name-form" disabled={busy}>
              {busy ? t("Kaydediliyor…") : edit.id ? t("Kaydet") : t("Ekle")}
            </Button>
          </>
        }
      >
        <form id="org-name-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label={NAME_ASK[edit.kind]} error={error ?? undefined}>
            {(p) => (
              <Input
                {...p}
                autoFocus
                maxLength={100}
                value={name}
                placeholder={PLACEHOLDER[edit.kind]}
                onChange={(e) => {
                  setName(e.target.value);
                  setError(null);
                }}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const PLACEHOLDER: Record<NameEdit["kind"], string> = {
  organization: t("Kaya Tekstil Ankara"),
  location: t("İstanbul Merkez"),
  team: t("Kurumsal Satış"),
};

export const COMMON_DEPARTMENTS = [
  "Yönetim", // i18n-stored
  "İnsan Kaynakları", // i18n-stored
  "Muhasebe ve Finans", // i18n-stored
  "Satış", // i18n-stored
  "Pazarlama", // i18n-stored
  "Satın Alma", // i18n-stored
  "Üretim", // i18n-stored
  "Depo ve Lojistik", // i18n-stored
  "Bilgi Teknolojileri", // i18n-stored
  "Müşteri Hizmetleri", // i18n-stored
  "Kalite", // i18n-stored
  "İdari İşler", // i18n-stored
];

export function RemoveDialog({
  target,
  company,
  onClose,
  onRemoved,
}: {
  target: Removal | null;
  company: string | undefined;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string | null>(null);
  useEffect(() => setAlert(null), [target]);
  if (!target) return null;

  async function remove() {
    if (!target) return;
    setBusy(true);
    const { error } = await supabase.from(TABLE[target.kind]).delete().eq("id", target.id);
    setBusy(false);
    if (error) return setAlert(writeError(target.kind, error));
    toast.success(t("“{name}” silindi", { name: target.name }));
    onRemoved();
  }

  return (
    <ConfirmDialog
      icon={<Trash2 />}
      open
      onOpenChange={(o) => !o && onClose()}
      title={DELETE_ASK[target.kind]}
      description={
        target.kind === "organization" || !company
          ? `“${target.name}”`
          : `“${target.name}”, ${company}`
      }
      points={
        target.kind === "position"
          ? [
              t("Pozisyon şemadan silinir."),
              t(
                "Ona bağlı pozisyonlar en üst pozisyon olur; yöneticilerini yeniden seçmeniz gerekir.",
              ),
              t("Bu işlem geri alınamaz."),
            ]
          : [ONLY_EMPTY[target.kind], t("Bu işlem geri alınamaz.")]
      }
      confirmLabel={DELETE_LABEL[target.kind]}
      busy={busy}
      onConfirm={remove}
    >
      {alert && <Alert className="mt-3">{alert}</Alert>}
    </ConfirmDialog>
  );
}
