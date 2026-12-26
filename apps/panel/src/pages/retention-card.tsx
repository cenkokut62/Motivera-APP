import { dateLocale, t } from "@motivera/ui/i18n";
import { Block, Button, ConfirmDialog, Field, Input, blockBodyClass, toast } from "@motivera/ui";
import { Archive } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" });

interface Due {
  id: string;
  employee_no: string;
  full_name: string;
  leave_date: string;
}

/** Removes files of anonymised cards; a failed one stays listed and goes with the next run. */
async function removeFiles(tenantId: string) {
  const { data, error } = await supabase.rpc("anonymized_employee_files", {
    p_tenant_id: tenantId,
  });
  if (error) return false;
  const byBucket = new Map<string, string[]>();
  for (const f of (data ?? []) as { bucket_id: string; name: string }[])
    byBucket.set(f.bucket_id, [...(byBucket.get(f.bucket_id) ?? []), f.name]);
  const results = await Promise.all(
    [...byBucket].map(([bucket, names]) => supabase.storage.from(bucket).remove(names)),
  );
  return results.every((r) => !r.error);
}

/** Cards past the firm's retention period: the owner confirms each one, nothing is deleted on its own. */
export function RetentionCard() {
  const panel = usePanel();
  const [years, setYears] = useState<number>();
  const [draft, setDraft] = useState("");
  const [due, setDue] = useState<Due[]>([]);
  const [asking, setAsking] = useState<Due | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [tenant, list] = await Promise.all([
      supabase
        .from("tenants")
        .select("employee_retention_years")
        .eq("id", panel.tenantId)
        .maybeSingle<{ employee_retention_years: number }>(),
      supabase.rpc("retention_due", { p_tenant_id: panel.tenantId }),
    ]);
    if (tenant.data) {
      setYears(tenant.data.employee_retention_years);
      setDraft(String(tenant.data.employee_retention_years));
    }
    setDue((list.data ?? []) as Due[]);
  }, [panel.tenantId]);
  useEffect(() => {
    if (panel.isOwner) void load();
  }, [load, panel.isOwner, panel.revision]);

  async function saveYears() {
    setBusy(true);
    const { error } = await supabase
      .from("tenants")
      .update({ employee_retention_years: Number(draft) })
      .eq("id", panel.tenantId);
    setBusy(false);
    if (error) return toast.error(t("Kaydedilemedi. 1 ile 50 arasında bir yıl yazın."));
    toast.success(t("Saklama süresi kaydedildi"));
    await load();
  }

  async function anonymize(person: Due) {
    setBusy(true);
    const { error } = await supabase.rpc("anonymize_employee", { p_id: person.id });
    const cleaned = !error && (await removeFiles(panel.tenantId));
    setBusy(false);
    setAsking(null);
    if (error)
      return toast.error(t("Anonimleştirilemedi"), {
        description: error.code === "22023" ? error.message : t("Tekrar deneyin."),
      });
    if (cleaned) toast.success(t("Kart anonimleştirildi"));
    else toast.error(t("Kart anonimleştirildi ama bazı dosyaları silinemedi. Sayfayı yenileyin."));
    await load();
  }

  if (!panel.isOwner || years === undefined) return null;
  return (
    <Block
      title={t("Ayrılan personelin saklama süresi")}
      icon={Archive}
      bodyClassName={blockBodyClass}
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t("Ayrılıştan sonra kaç yıl")}>
          {(control) => (
            <Input
              {...control}
              type="number"
              min={1}
              max={50}
              className="w-28"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          )}
        </Field>
        <Button
          variant="secondary"
          disabled={busy || Number(draft) === years || !draft}
          onClick={() => void saveYears()}
        >
          {t("Kaydet")}
        </Button>
      </div>
      {due.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          {t(
            "Süresi dolan kart yok. Dolduğunda burada listelenir; onaylamadan hiçbir şey silinmez.",
          )}
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {due.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="min-w-0 text-sm">
                <span className="font-medium text-foreground">{p.full_name}</span>{" "}
                <span className="text-foreground-muted">
                  {t("{number}, {day} tarihinde ayrıldı", {
                    number: p.employee_no,
                    day: dateFmt.format(new Date(p.leave_date)),
                  })}
                </span>
              </span>
              <Button variant="secondary" onClick={() => setAsking(p)}>
                {t("Anonimleştir")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={!!asking}
        onOpenChange={(o) => !o && !busy && setAsking(null)}
        tone="danger"
        icon={<Archive />}
        title={t("{name} anonimleştirilsin mi?", { name: asking?.full_name ?? "" })}
        points={[
          t("Ad, iletişim, kişisel bilgiler, belgeler ve talepleri kalıcı olarak silinir."),
          t("Giriş hesabı başka yerde kullanılmıyorsa kapanır."),
          t("Bu işlem geri alınamaz."),
        ]}
        confirmLabel={t("Kalıcı olarak anonimleştir")}
        busy={busy}
        onConfirm={() => asking && void anonymize(asking)}
      />
    </Block>
  );
}
