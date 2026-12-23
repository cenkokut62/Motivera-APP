import type { AuditRow, SupportAccess } from "@motivera/shared";
import { Alert, Button, ConfirmDialog, Page, cn, toast, Block, blockBodyClass } from "@motivera/ui";
import { SupportSessions } from "@motivera/ui/support-access";
import { FileClock, Headphones, LockKeyholeOpen, Lock } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

const DAYS = { 1: "1 gün", 7: "7 gün", 30: "30 gün" } as const;
type Days = keyof typeof DAYS;
const untilFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

async function loadEntries(id: string): Promise<AuditRow[] | null> {
  const { data, error } = await supabase.rpc("support_session_entries", { p_session_id: id });
  if (error) return null;
  // detail holds the same keys the audit log selects one by one.
  return (data as (AuditRow & { detail: object | null })[]).map((r) => ({ ...r, ...r.detail }));
}

/** /:slug/destek-erisimi — the firm lets the Motivera team into its panel for a while, and reads what was done. */
export function SupportAccessPage() {
  const { tenantId, permissions, revision } = usePanel();
  const canEdit = permissions.has("settings.edit");
  const allowed = canEdit || permissions.has("audit.view");
  const [data, setData] = useState<SupportAccess | null>();
  const [days, setDays] = useState<Days>(1);
  const [ask, setAsk] = useState<"open" | "close" | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data: d, error } = await supabase.rpc("support_access", { p_tenant_id: tenantId });
    setData(error ? null : (d as SupportAccess));
  }, [tenantId]);
  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load, revision]);

  async function save(next: Days | null) {
    setBusy(true);
    const { error } = await supabase.rpc("set_support_access", {
      p_tenant_id: tenantId,
      p_days: next,
    });
    setBusy(false);
    if (error) return toast.error("Değişiklik kaydedilemedi, tekrar deneyin.");
    setAsk(null);
    toast.success(next ? "Destek erişimi açıldı" : "Destek erişimi kapatıldı");
    void load();
  }

  return (
    <Page
      title="Destek erişimi"
      description="Motivera destek ekibinin panelinize girip sorunu yerinde çözmesine izin verin. Siz açmadan kimse giremez."
      width="narrow"
    >
      {!allowed ? (
        <p className="text-sm text-foreground-muted">Destek erişimini görme yetkiniz yok.</p>
      ) : data === null ? (
        <Alert title="Destek erişimi yüklenemedi">
          Bağlantınızı kontrol edip sayfayı yenileyin.
        </Alert>
      ) : data === undefined ? (
        <p className="text-sm text-foreground-muted">Yükleniyor…</p>
      ) : (
        <>
          <Block
            title={data.until ? "Erişim açık" : "Erişim kapalı"}
            icon={LockKeyholeOpen}
            note={
              data.until
                ? `${untilFmt.format(new Date(data.until))} tarihinde kendiliğinden kapanır.`
                : "Destek ekibi şu an panelinize giremez."
            }
            bodyClassName={blockBodyClass}
          >
            {canEdit &&
              (data.until ? (
                <Button variant="secondary" className="self-start" onClick={() => setAsk("close")}>
                  Erişimi şimdi kapat
                </Button>
              ) : (
                <>
                  <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-sm font-medium">Ne kadar açık kalsın?</legend>
                    <div className="grid grid-cols-3 gap-2 sm:max-w-sm">
                      {(Object.keys(DAYS).map(Number) as Days[]).map((d) => (
                        <label
                          key={d}
                          className={cn(
                            "flex min-h-11 cursor-pointer items-center justify-center rounded-control border text-sm font-medium transition-colors duration-(--duration-micro) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary",
                            days === d
                              ? "border-primary bg-accent-soft text-on-accent-soft"
                              : "border-border-input hover:bg-surface-muted",
                          )}
                        >
                          <input
                            type="radio"
                            name="sure"
                            className="sr-only"
                            checked={days === d}
                            onChange={() => setDays(d)}
                          />
                          {DAYS[d]}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <Button className="self-start" onClick={() => setAsk("open")}>
                    Erişimi aç
                  </Button>
                </>
              ))}
            <ul className="flex list-disc flex-col gap-1.5 border-t border-border pt-4 pl-5 text-sm text-foreground-muted">
              <li>Her giriş için gerekçe yazılır ve oturum en çok 1 saat sürer.</li>
              <li>
                TCKN, IBAN, maaş, sağlık ve disiplin bilgileri, kişisel bilgiler, personel belgeleri
                ve taleplere eklenen dosyalar kapalı kalır.
              </li>
              <li>Ekip sohbetinize, aboneliğinize ve veri kopyasına girilemez.</li>
            </ul>
          </Block>
          <Block title="Panelinize yapılan girişler" icon={FileClock} bodyClassName="p-3">
            <SupportSessions sessions={data.sessions} loadEntries={loadEntries} />
          </Block>
          <ConfirmDialog
            open={ask === "open"}
            onOpenChange={(o) => !o && setAsk(null)}
            tone="primary"
            icon={<Headphones />}
            title={`Destek erişimi ${DAYS[days]} açılsın mı?`}
            points={[
              "Motivera destek ekibi gerekçe yazarak panelinize girebilir ve ayarlarınızı değiştirebilir.",
              "Her girişte bildirim alırsınız. Kimin ne yaptığı bu sayfada listelenir.",
              "Süre dolunca erişim kendiliğinden kapanır. İstediğiniz an siz de kapatabilirsiniz.",
            ]}
            confirmLabel="Erişimi aç"
            busy={busy}
            onConfirm={() => void save(days)}
          />
          <ConfirmDialog
            icon={<Lock />}
            open={ask === "close"}
            onOpenChange={(o) => !o && setAsk(null)}
            title="Destek erişimi kapatılsın mı?"
            points={[
              "Destek ekibi panelinize giremez.",
              "Şu an içeride biri varsa oturumu hemen biter.",
            ]}
            confirmLabel="Erişimi kapat"
            busy={busy}
            onConfirm={() => void save(null)}
          />
        </>
      )}
    </Page>
  );
}
