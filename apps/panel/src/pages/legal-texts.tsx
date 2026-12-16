import { LEGAL_TEXT_LABELS, type LegalTextKind, legalTemplate } from "@motivera/shared";
import {
  Alert,
  Button,
  ConfirmDialog,
  Page,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  toast,
} from "@motivera/ui";
import { useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";

interface Published {
  version: number;
  body: string;
  published_at: string;
}

const KINDS: LegalTextKind[] = ["privacy_notice", "special_consent"];

const NOTE: Record<LegalTextKind, string> = {
  privacy_notice:
    "Personel bu metni ilk mobil girişinde okur ve onaylar. Yeni sürüm yayınlarsanız bir sonraki girişte yeniden onaylar.",
  special_consent:
    "Özel nitelikli veri anahtarı açıksa personel mobilde bu metni görür ve açık rıza verir.",
};

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

/** /:slug/yasal-metinler — the firm's own employee texts, versioned (PR 2.4e, doc §17). */
export function LegalTextsPage({
  initial,
}: {
  /** Dev preview only: nothing published yet, no load. */
  initial?: null;
}) {
  return (
    <Page
      title="Yasal metinler"
      description="Veri sorumlusu firmanızdır; metinler firmanız adına personele gösterilir."
    >
      <Tabs defaultValue="privacy_notice" className="flex flex-col gap-4">
        <TabsList>
          {KINDS.map((k) => (
            <TabsTrigger key={k} value={k}>
              {LEGAL_TEXT_LABELS[k]}
            </TabsTrigger>
          ))}
        </TabsList>
        {KINDS.map((k) => (
          <TabsContent key={k} value={k}>
            <LegalTextEditor kind={k} initial={initial} />
          </TabsContent>
        ))}
      </Tabs>
    </Page>
  );
}

function LegalTextEditor({ kind, initial }: { kind: LegalTextKind; initial?: null }) {
  const panel = usePanel();
  const [current, setCurrent] = useState<Published | null | undefined>(initial);
  const [body, setBody] = useState(() =>
    initial === null ? legalTemplate(kind, panel.tenantName) : "",
  );
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (initial === null && tick === 0) return;
    let cancelled = false;
    supabase
      .from("tenant_legal_texts")
      .select("version, body, published_at")
      .eq("tenant_id", panel.tenantId)
      .eq("kind", kind)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle<Published>()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) return toast.error("Metin yüklenemedi");
        setCurrent(data);
        setBody(data?.body ?? legalTemplate(kind, panel.tenantName));
      });
    return () => {
      cancelled = true;
    };
  }, [initial, kind, panel.tenantId, panel.tenantName, tick]);

  const unchanged = current ? body.trim() === current.body : false;
  const tooShort = body.trim().length < 50;
  const unfilled = /\[[^\]]+\]/.test(body);

  async function publish() {
    setBusy(true);
    const { data, error } = await supabase.rpc("publish_legal_text", {
      p_tenant_id: panel.tenantId,
      p_kind: kind,
      p_body: body,
    });
    setBusy(false);
    setConfirming(false);
    if (error) return toast.error("Yayınlanamadı. Tekrar deneyin.");
    toast.success(`Sürüm ${data} yayınlandı`, { description: LEGAL_TEXT_LABELS[kind] });
    setTick((t) => t + 1);
  }

  if (current === undefined) return <p className="text-sm text-foreground-muted">Yükleniyor…</p>;

  return (
    <section className="flex flex-col gap-4 rounded-card border border-border bg-background p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">
            {current
              ? `Yayındaki sürüm ${current.version} · ${dateFmt.format(new Date(current.published_at))}`
              : "Henüz yayınlanmadı. Aşağıdaki şablonu firmanıza göre düzenleyip yayınlayın."}
          </p>
          <p className="text-sm text-foreground-muted">{NOTE[kind]}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setBody(legalTemplate(kind, panel.tenantName))}
        >
          Şablonu yükle
        </Button>
      </div>
      {unfilled && (
        <Alert tone="info">
          Köşeli parantez içindeki alanları ([…]) firmanızın bilgileriyle doldurun. Metni hukuk
          danışmanınıza kontrol ettirmenizi öneririz.
        </Alert>
      )}
      <Textarea
        aria-label={LEGAL_TEXT_LABELS[kind]}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        className="h-[max(220px,calc(100dvh-620px))] resize-none text-sm leading-relaxed"
      />
      <div className="flex flex-wrap items-center justify-end gap-3">
        {unchanged && (
          <span className="text-sm text-foreground-muted">Yayındaki sürümle aynı.</span>
        )}
        <Button
          type="button"
          disabled={unchanged || tooShort || unfilled}
          onClick={() => setConfirming(true)}
        >
          {current ? "Yeni sürüm olarak yayınla" : "Yayınla"}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="primary"
        title={`${LEGAL_TEXT_LABELS[kind]} yayınlansın mı?`}
        points={[
          `Metin sürüm ${current ? current.version + 1 : 1} olarak yayınlanır.`,
          current
            ? "Personel yeni sürümü mobil uygulamaya ilk girişinde yeniden onaylar."
            : "Personel metni mobil uygulamaya ilk girişinde okur ve onaylar.",
          "Yayınlanan sürüm değiştirilemez; değişiklik için yeni sürüm yayınlanır.",
        ]}
        acknowledge="Metni kontrol ettim, firmamız adına yayınlanabilir"
        confirmLabel="Yayınla"
        busy={busy}
        onConfirm={publish}
      />
    </section>
  );
}
