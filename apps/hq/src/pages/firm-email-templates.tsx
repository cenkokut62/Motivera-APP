import type { FirmMailTemplate } from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  Button,
  ConfirmDialog,
  EmptyState,
  OverviewSkeleton,
  Page,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { House, Mail, Pencil, Plus, Settings, Trash2 } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { EmailFrame } from "./email-preview";
import { firmMailContent } from "./firm-mail-parts";
import { SystemEmailList } from "./system-emails";

export const TABLE = "firm_email_templates";

export function useFirmTemplates(enabled: boolean) {
  const { revision } = useHq();
  const [templates, setTemplates] = useState<FirmMailTemplate[]>();
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from(TABLE)
      .select("id, title, subject, body, html, system_key")
      .order("title")
      .order("id");
    setFailed(Boolean(error));
    if (!error) setTemplates(data as FirmMailTemplate[]);
  }, []);
  useEffect(() => {
    if (enabled) void load();
  }, [enabled, load, revision]);
  return { templates, failed, load };
}

/** /eposta-sablonlari — texts for firm owners (by hand, reminder, automation) and, in ?bolum=sistem, the system's own. */
export function FirmEmailTemplatesPage() {
  const canEdit = useHq().permissions.has("hq.email_templates.edit");
  const { templates, failed, load } = useFirmTemplates(canEdit);
  const [deleting, setDeleting] = useState<FirmMailTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useSearchParams();
  const system = query.get("bolum") === "sistem";

  if (!canEdit)
    return (
      <Page title="E-posta şablonları">
        <p className="text-sm text-foreground-muted">
          E-posta şablonlarını düzenleme yetkiniz yok.
        </p>
      </Page>
    );

  async function remove() {
    setBusy(true);
    const { data, error } = await supabase.from(TABLE).delete().eq("id", deleting!.id).select("id");
    setBusy(false);
    if (error || !data.length)
      return void toast.error(
        error?.code === "23503"
          ? "Bir otomasyon kuralı bu şablonu gönderiyor. Önce kuralda başka şablon seçin."
          : "Şablon silinemedi, yeniden deneyin.",
      );
    toast.success("Şablon silindi");
    setDeleting(null);
    void load();
  }

  return (
    <Page
      title="E-posta şablonları"
      description={
        system
          ? "Hesap, abonelik, talep ve destek işlemlerinde sistemin kendiliğinden gönderdiği e-postalar."
          : "Firma sahiplerine giden hazır metinler ve tasarımları. Firma sayfasından elle, otomasyon kurallarıyla kendiliğinden gönderilir."
      }
      actions={
        !system &&
        templates && (
          <Button asChild>
            <Link to="/eposta-sablonlari/firma/yeni">
              <Plus />
              Şablon ekle
            </Link>
          </Button>
        )
      }
    >
      <Tabs
        value={system ? "sistem" : "firma"}
        onValueChange={(v) => setQuery(v === "sistem" ? { bolum: v } : {}, { replace: true })}
      >
        <TabsList aria-label="E-posta türü">
          <TabsTrigger value="firma" icon={<House />}>
            Firma sahiplerine
          </TabsTrigger>
          <TabsTrigger value="sistem" icon={<Settings />}>
            Sistem e-postaları
          </TabsTrigger>
        </TabsList>
        <TabsContent value="sistem">
          <SystemEmailList />
        </TabsContent>
        <TabsContent value="firma" className="flex flex-col gap-4">
          {failed && (
            <Alert title="Şablonlar yüklenemedi">
              Bağlantınızı kontrol edip sayfayı yenileyin.
            </Alert>
          )}
          {!templates && !failed && <OverviewSkeleton />}
          {templates?.length === 0 && (
            <EmptyState
              illustration="inbox"
              title="Şablon yok"
              description="Firmalara sık yazdığınız metinleri ekleyin."
            />
          )}
          {templates && templates.length > 0 && (
            <>
              <div className="grid items-start gap-4 xl:grid-cols-2">
                {templates.map((t) => (
                  <Block
                    key={t.id}
                    title={t.title}
                    note={
                      t.system_key
                        ? "Kurulumu yarım kalan firmaya denemenin 3. ve 7. gününde kendiliğinden gider."
                        : undefined
                    }
                    icon={Mail}
                    bodyClassName={blockBodyClass}
                    action={
                      <>
                        {t.system_key ? (
                          <Badge>Otomatik</Badge>
                        ) : (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`${t.title}: sil`}
                            onClick={() => setDeleting(t)}
                          >
                            <Trash2 />
                          </Button>
                        )}
                        <Button asChild size="sm" variant="secondary">
                          <Link
                            to={`/eposta-sablonlari/firma/${t.id}`}
                            aria-label={`${t.title}: düzenle`}
                          >
                            <Pencil />
                            Düzenle
                          </Link>
                        </Button>
                      </>
                    }
                  >
                    <EmailFrame {...firmMailContent(t)} text={undefined} className="h-96" />
                  </Block>
                ))}
              </div>
              <p className="text-[0.8125rem] text-foreground-muted">
                Metinler örnek bir firmanın bilgileriyle gösterilir.
              </p>
            </>
          )}
        </TabsContent>
      </Tabs>
      {deleting && (
        <ConfirmDialog
          icon={<Trash2 />}
          open
          onOpenChange={(o) => !o && !busy && setDeleting(null)}
          title="Şablon silinsin mi?"
          description={deleting.title}
          points={["Bugüne kadar gönderilen e-postalar firmaların geçmişinde kalır."]}
          confirmLabel="Şablonu sil"
          busy={busy}
          onConfirm={() => void remove()}
        />
      )}
    </Page>
  );
}
