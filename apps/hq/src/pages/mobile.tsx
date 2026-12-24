import {
  MOBILE_VERSION,
  type MobilePlatform,
  type MobileRelease,
  NO_MINIMUM,
  canGoLive,
  requestPercent,
  requestTotals,
  shareBelow,
  versionBelow,
} from "@motivera/shared";
import {
  Activity,
  CloudDownload,
  FileClock,
  Pencil,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
} from "@motivera/ui/icons";
import {
  Alert,
  Badge,
  Block,
  Button,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Fact,
  Facts,
  Field,
  IconTile,
  Input,
  OverviewSkeleton,
  Page,
  PhoneInput,
  Row,
  Rows,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { bffPost, supabase } from "../lib/supabase";

const LABEL = { ios: "iOS", android: "Android" } as const;
const IN_STORE = { ios: "App Store'da", android: "Google Play'de" } as const;
const TO_STORE = { ios: "App Store'a", android: "Google Play'e" } as const;
const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short" });
const numberFmt = new Intl.NumberFormat("tr-TR");
const at = (iso: string) => dateFmt.format(new Date(iso));

/** /mobil — store versions, what EAS built and sent, and which versions ask for their config (doc §13). */
export function MobilePage() {
  const hq = useHq();
  const allowed = hq.permissions.has("hq.mobile.manage");
  const [platforms, setPlatforms] = useState<MobilePlatform[]>();
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("hq_mobile");
    setFailed(Boolean(error));
    if (!error) setPlatforms(data as MobilePlatform[]);
  }, []);
  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load, hq.revision]);

  return (
    <Page
      title="Mobil uygulama"
      description="Mağazadaki sürüm, uzaktan güncellemeler ve hangi sürümlerin kullanıldığı."
    >
      {!allowed && (
        <p className="text-sm text-foreground-muted">Mobil uygulamayı yönetme yetkiniz yok.</p>
      )}
      {failed && (
        <Alert>
          Sürümler yüklenemedi.
          {platforms ? " Aşağıdaki bilgi eski olabilir." : " Sayfayı yenileyin."}
        </Alert>
      )}
      {allowed && !platforms && !failed && <OverviewSkeleton />}
      {platforms && (
        <Tabs defaultValue="ios">
          <TabsList aria-label="Platform">
            {platforms.map((p) => (
              <TabsTrigger key={p.platform} value={p.platform} icon={<Smartphone />}>
                {LABEL[p.platform]}
              </TabsTrigger>
            ))}
          </TabsList>
          {platforms.map((p) => (
            <TabsContent key={p.platform} value={p.platform}>
              <Platform info={p} onChange={load} />
            </TabsContent>
          ))}
        </Tabs>
      )}
      {allowed && <TestSmsForm />}
    </Page>
  );
}

type Open = { kind: "min" } | { kind: "edit" } | { kind: "live"; release: MobileRelease };

function Platform({ info, onChange }: { info: MobilePlatform; onChange: () => Promise<void> }) {
  const [open, setOpen] = useState<Open | null>(null);
  const requests = info.requests.reduce((n, r) => n + r.n, 0);
  const done = (message: string) => {
    toast.success(message, { description: LABEL[info.platform] });
    setOpen(null);
    void onChange();
  };
  const props = { info, onClose: () => setOpen(null), onDone: done };
  return (
    <div className="flex flex-col gap-4">
      <Facts label="Özet">
        <Fact
          icon={Smartphone}
          label="Mağazadaki sürüm"
          value={info.latest === NO_MINIMUM ? "Belirlenmedi" : info.latest}
          note={
            info.latest === NO_MINIMUM
              ? "Kimseye güncelleme önerilmiyor"
              : "Altındaki sürümlere güncelleme önerilir"
          }
        />
        <Fact
          icon={ShieldCheck}
          label="Minimum sürüm"
          value={info.min === NO_MINIMUM ? "Sınır yok" : info.min}
          note={info.min === NO_MINIMUM ? "Her sürüm açılıyor" : "Altındaki sürümler açılmaz"}
        />
        <Fact
          icon={CloudDownload}
          label="Son uzaktan güncelleme"
          value={info.last_update ? at(info.last_update.created_at) : "Henüz yok"}
          note={info.last_update?.message ?? "Mağazaya çıkmadan gönderilen düzeltmeler"}
        />
        <Fact
          icon={Activity}
          label="Son 7 günde istek"
          value={numberFmt.format(requests)}
          note="Kişi sayısı değildir"
        />
      </Facts>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <HistoryBlock info={info} onLive={(release) => setOpen({ kind: "live", release })} />
        <div className="flex min-w-0 flex-col gap-4">
          <SettingsBlock info={info} onOpen={(kind) => setOpen({ kind })} />
          <RequestsBlock info={info} total={requests} />
        </div>
      </div>
      {open?.kind === "min" && <MinDialog {...props} />}
      {open?.kind === "edit" && <EditDialog {...props} />}
      {open?.kind === "live" && <LiveDialog {...props} release={open.release} />}
    </div>
  );
}

const KIND = {
  build: { icon: Smartphone, name: "Derleme" },
  submit: { icon: Send, name: "Mağazaya gönderim" },
  update: { icon: CloudDownload, name: "Uzaktan güncelleme" },
};
const STATUS = {
  finished: { tone: "success", label: "Tamamlandı" },
  errored: { tone: "danger", label: "Hata verdi" },
  canceled: { tone: "neutral", label: "İptal edildi" },
} as const;

function HistoryBlock({
  info,
  onLive,
}: {
  info: MobilePlatform;
  onLive: (release: MobileRelease) => void;
}) {
  return (
    <Block
      title="Sürüm geçmişi"
      icon={FileClock}
      note="Derleme ve gönderimler EAS'ten kendiliğinden gelir. Mağaza incelemesi bitince siz işaretlersiniz."
    >
      {info.releases.length === 0 ? (
        <EmptyState
          illustration="publish"
          title="Henüz kayıt yok"
          description="İlk derleme, mağaza gönderimi ya da uzaktan güncelleme burada görünür."
        />
      ) : (
        <Rows className="max-h-[40rem] overflow-y-auto">
          {info.releases.map((r) => (
            <Row
              key={r.id}
              lead={<IconTile icon={KIND[r.kind].icon} />}
              title={
                r.version
                  ? `${r.version}${r.build_number ? ` (${r.build_number})` : ""}`
                  : r.kind === "update"
                    ? (r.message ?? KIND.update.name)
                    : "Sürümü bilinmiyor"
              }
              detail={
                <>
                  {[KIND[r.kind].name, at(r.created_at), r.profile ?? r.channel]
                    .filter(Boolean)
                    .join(", ")}
                  {r.message && r.version && (
                    <span className="block [overflow-wrap:anywhere]">{r.message}</span>
                  )}
                </>
              }
            >
              {r.store_live_at ? (
                <Badge tone="success">Mağazada: {at(r.store_live_at)}</Badge>
              ) : (
                <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
              )}
              {canGoLive(r, info) && (
                <Button size="sm" variant="secondary" onClick={() => onLive(r)}>
                  Mağazada yayında
                </Button>
              )}
            </Row>
          ))}
        </Rows>
      )}
    </Block>
  );
}

function SettingsBlock({
  info,
  onOpen,
}: {
  info: MobilePlatform;
  onOpen: (kind: "min" | "edit") => void;
}) {
  return (
    <Block
      title="Sürüm ayarları"
      icon={SlidersHorizontal}
      note={`Son değişiklik ${at(info.updated_at)}${info.updated_by ? `, ${info.updated_by}` : ""}`}
      action={
        <Button size="sm" variant="secondary" onClick={() => onOpen("edit")}>
          <Pencil />
          Düzenle
        </Button>
      }
    >
      <Rows>
        <Row
          title="Minimum sürüm"
          detail={
            info.store_url
              ? "Altındaki uygulama açılmaz, mağazaya yönlendirir"
              : "Yükseltmek için önce mağaza adresini ekleyin"
          }
        >
          <Button
            size="sm"
            variant="secondary"
            disabled={!info.store_url && info.min === NO_MINIMUM}
            onClick={() => onOpen("min")}
          >
            Değiştir
          </Button>
        </Row>
        <Row title="Mağaza adresi" detail={info.store_url ?? "Eklenmedi"} />
        <Row title="Yenilikler metni" detail={info.note ?? "Yazılmadı"} />
      </Rows>
    </Block>
  );
}

function RequestsBlock({ info, total }: { info: MobilePlatform; total: number }) {
  const { versions, updates } = requestTotals(info.requests);
  const bars = (rows: { key: string; label: string; n: number }[]) =>
    rows.map((r) => (
      <li key={r.key} className="flex flex-col gap-1.5 text-sm">
        <span className="flex justify-between gap-3">
          <span className="font-medium">{r.label}</span>
          <span className="text-foreground-muted tabular-nums">
            {numberFmt.format(r.n)} istek, {requestPercent(r.n / total)}
          </span>
        </span>
        <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
          <span
            className="block h-full rounded-full bg-foreground"
            style={{ width: `${(r.n / total) * 100}%` }}
          />
        </span>
      </li>
    ));
  return (
    <Block
      title="Sürüm dağılımı"
      icon={Activity}
      note="Son 7 günün istekleri. Uygulama açılışta ve açık kaldıkça 30 dakikada bir sorar, bu yüzden kişi sayısı değildir."
      bodyClassName={total ? blockBodyClass : undefined}
    >
      {total === 0 ? (
        <EmptyState
          illustration="search"
          title="Henüz istek yok"
          description="Uygulama sürüm sorunca hangi sürümlerin kullanıldığı burada görünür."
        />
      ) : (
        <>
          <ul className="flex flex-col gap-3.5" aria-label="Sürümler">
            {bars(
              versions.map((v) => ({
                ...v,
                label: v.key === "unknown" ? "Bilinmeyen sürümler" : v.key,
              })),
            )}
          </ul>
          <h3 className="border-t border-border pt-4 text-sm font-semibold">Uzaktan güncelleme</h3>
          <ul className="flex flex-col gap-3.5" aria-label="Uzaktan güncellemeler">
            {bars(
              updates.map((u) => ({
                ...u,
                label:
                  u.key === ""
                    ? "Bilgi göndermeyen sürümler"
                    : u.key === "embedded"
                      ? "Güncelleme almamış"
                      : u.at
                        ? at(u.at)
                        : "Bilinmeyen güncelleme",
              })),
            )}
          </ul>
        </>
      )}
    </Block>
  );
}

interface DialogProps {
  info: MobilePlatform;
  onClose: () => void;
  onDone: (message: string) => void;
}

function useSave(onDone: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<string>();
  async function save(fn: string, args: object, message: string, invalid: string) {
    setBusy(true);
    setAlert(undefined);
    const { error } = await supabase.rpc(fn, args);
    setBusy(false);
    if (!error) return onDone(message);
    setAlert(
      error.code === "42501"
        ? "Bu işlem için yetkiniz yok."
        : error.code === "22023" || error.code === "23514"
          ? invalid
          : "Kaydedilemedi. Yeniden deneyin.",
    );
  }
  return { busy, alert, save };
}

const NOTE_MAX = 200;
function NoteField({
  value,
  version,
  onChange,
}: {
  value: string;
  version?: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field
      label="Yenilikler metni (isteğe bağlı)"
      hint={`Güncelleme ekranında${version ? ` ${version} için` : ""} görünür. ${value.length}/${NOTE_MAX}`}
    >
      {(p) => (
        <Textarea
          {...p}
          rows={3}
          maxLength={NOTE_MAX}
          placeholder="Örn. İzin takvimi daha hızlı açılıyor."
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

function LiveDialog({ info, release, onClose, onDone }: DialogProps & { release: MobileRelease }) {
  const { busy, alert, save } = useSave(onDone);
  const version = release.version!;
  // Already typed by hand for this version: keep it.
  const [note, setNote] = useState(info.latest === version ? (info.note ?? "") : "");
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      illustration="publish"
      tone="primary"
      title={`${version} ${IN_STORE[info.platform]} yayında mı?`}
      description="Mağazada indirilebildiğini kontrol ettikten sonra onaylayın."
      points={[
        info.latest === version
          ? `Mağazadaki sürüm ${version} olarak kalır.`
          : info.latest === NO_MINIMUM
            ? `Mağazadaki sürüm ${version} olur.`
            : `Mağazadaki sürüm ${info.latest} yerine ${version} olur.`,
        "Daha eski sürümü kullananlara güncelleme önerilir.",
        "Kimsenin uygulaması kapanmaz, minimum sürüm değişmez.",
      ]}
      confirmLabel="Evet, yayında"
      busy={busy}
      onConfirm={() =>
        void save(
          "hq_mobile_store_live",
          { p_id: release.id, p_note: note },
          `${version} mağazada yayında olarak işaretlendi`,
          "Bu sürüm işaretlenemedi, bu arada daha yeni bir sürüm yayınlanmış olabilir. Sayfayı yenileyin.",
        )
      }
    >
      <NoteField value={note} version={version} onChange={setNote} />
      {alert && <Alert>{alert}</Alert>}
    </ConfirmDialog>
  );
}

function MinDialog({ info, onClose, onDone }: DialogProps) {
  const { busy, alert, save } = useSave(onDone);
  const [version, setVersion] = useState(info.min);
  const share = shareBelow(info.requests, version);
  const same = version === info.min;
  const raised = versionBelow(info.min, version);
  const choices = [
    ...info.live_versions.filter(() => Boolean(info.store_url)),
    ...(info.min !== NO_MINIMUM && !info.live_versions.includes(info.min) ? [info.min] : []),
    NO_MINIMUM,
  ];
  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      icon={<ShieldCheck />}
      tone={raised ? "danger" : "primary"}
      title="Minimum sürüm değiştirilsin mi?"
      description="Yalnızca mağazada yayında olan sürümler seçilebilir."
      points={
        same
          ? ["Şu anki minimum sürüm bu. Değiştirmek için aşağıdan başka bir sürüm seçin."]
          : version === NO_MINIMUM
            ? ["Her sürüm açılır, kimse güncellemeye zorlanmaz."]
            : [
                `${version} altındaki uygulama açılmaz ve ${TO_STORE[info.platform]} yönlendirir.`,
                share.total === 0
                  ? "Son 7 günde istek yok, kaç açılışın etkileneceği bilinmiyor."
                  : `Son 7 günde bu sürümün altından gelen istek oranı: ${requestPercent(share.below)}.`,
                ...(share.unknown > 0
                  ? [`Sürümü bilinmeyen istek oranı: ${requestPercent(share.unknown)}.`]
                  : []),
                "En geç bir dakika içinde geçerli olur.",
              ]
      }
      acknowledge={
        raised ? "Etkilenenlerin uygulamayı güncellemesi gerekeceğini anladım" : undefined
      }
      confirmLabel={
        same ? "Böyle kalsın" : version === NO_MINIMUM ? "Sınırı kaldır" : "Minimum sürümü değiştir"
      }
      busy={busy}
      onConfirm={() =>
        same
          ? onClose()
          : void save(
              "hq_mobile_min",
              { p_platform: info.platform, p_version: version },
              version === NO_MINIMUM ? "Minimum sürüm kaldırıldı" : `Minimum sürüm ${version} oldu`,
              "Bu sürüm minimum yapılamaz. Mağazada yayında olduğunu ve mağaza adresini kontrol edin.",
            )
      }
    >
      <Field label="Minimum sürüm">
        {(p) => (
          <Select value={version} onValueChange={setVersion}>
            <SelectTrigger {...p}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {choices.map((v) => (
                <SelectItem key={v} value={v}>
                  {v === NO_MINIMUM ? "Sınır yok" : v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
      {alert && <Alert>{alert}</Alert>}
    </ConfirmDialog>
  );
}

function EditDialog({ info, onClose, onDone }: DialogProps) {
  const { busy, alert, save } = useSave(onDone);
  const [latest, setLatest] = useState(info.latest);
  const [url, setUrl] = useState(info.store_url ?? "");
  const [note, setNote] = useState(info.note ?? "");
  const [errors, setErrors] = useState<{ latest?: string; url?: string }>({});

  function submit(e: FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (!MOBILE_VERSION.test(latest)) next.latest = "Sürümü 1.2.0 biçiminde yazın";
    else if (versionBelow(latest, info.min))
      next.latest = `Minimum sürümden (${info.min}) küçük olamaz`;
    if (url && !/^https:\/\/\S+$/.test(url)) next.url = "https:// ile başlayan adres yazın";
    else if (!url && info.min !== NO_MINIMUM)
      next.url = "Minimum sürüm varken gerekir: açılmayan uygulama buraya yönlendirir";
    setErrors(next);
    if (Object.keys(next).length) return;
    void save(
      "hq_mobile_save",
      { p_platform: info.platform, p_latest: latest, p_store_url: url, p_note: note },
      "Sürüm ayarları kaydedildi",
      "Kaydedilemedi. Minimum sürüm bu arada değişmiş olabilir, sayfayı yenileyin.",
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent
        icon={SlidersHorizontal}
        title={`${LABEL[info.platform]} sürüm ayarları`}
        description="Değişiklik en geç bir dakika içinde uygulamaya ulaşır."
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" form="mobile-settings" disabled={busy}>
              {busy ? "Kaydediliyor…" : "Kaydet"}
            </Button>
          </>
        }
      >
        {alert && <Alert>{alert}</Alert>}
        <form id="mobile-settings" noValidate className="flex flex-col gap-4" onSubmit={submit}>
          <Field label="Mağaza adresi" error={errors.url}>
            {(p) => (
              <Input
                {...p}
                type="url"
                placeholder="https://"
                value={url}
                onChange={(e) => setUrl(e.target.value.trim())}
              />
            )}
          </Field>
          <NoteField value={note} onChange={setNote} />
          <Field
            label="Mağazadaki sürüm"
            hint="Sürüm geçmişinden işaretlemek yeterlidir. Kayıt gelmediyse elle yazın."
            error={errors.latest}
          >
            {(p) => (
              <Input
                {...p}
                inputMode="decimal"
                value={latest}
                onChange={(e) => setLatest(e.target.value.trim())}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const SMS_ERRORS: Record<number, string> = {
  0: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  400: "Numarayı kontrol edin.",
  401: "Oturumunuz sona erdi. Yeniden giriş yapın.",
  403: "SMS denemesi için Mobil uygulama yetkisi gerekir.",
  429: "Bir saatte en çok 5 deneme yapılabilir. Biraz sonra tekrar deneyin.",
};

/** One fixed SMS to a number, to check the provider, sender name and balance (BFF /v1/hq/sms/test). */
function TestSmsForm() {
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!phone) return setError("Numarayı yazın");
    setBusy(true);
    const { data: session } = await supabase.auth.getSession();
    const { status, data } = await bffPost<{
      error?: string;
      provider?: string;
      orderId?: string | null;
    }>("/v1/hq/sms/test", { phone }, session.session?.access_token);
    setBusy(false);
    if (status === 200)
      return toast.success("Deneme SMS'i gönderildi", {
        description: data.orderId
          ? `İleti Merkezi sipariş no: ${data.orderId}. Telefonunuza birkaç saniye içinde ulaşır.`
          : "Telefonunuza birkaç saniye içinde ulaşır.",
      });
    if (status === 502)
      return setError(
        `İleti Merkezi gönderimi reddetti (hata kodu ${data.provider ?? "?"}). Kodun anlamı İleti Merkezi API belgelerinde yazar.`,
      );
    if (status === 503)
      return setError(
        data.error === "sms_off"
          ? "SMS kapalı: sunucuda SMS_PROVIDER veya İleti Merkezi bilgileri eksik."
          : "Sunucu şu an hazır değil. Biraz sonra tekrar deneyin.",
      );
    setError(SMS_ERRORS[status] ?? "Gönderilemedi. Tekrar deneyin.");
  }

  return (
    <Block
      as="form"
      noValidate
      onSubmit={onSubmit}
      title="SMS gönderimini dene"
      icon={Send}
      note="Yazdığınız numaraya sabit bir deneme mesajı gider. Gönderici adını, API bilgilerini ve bakiyeyi birlikte sınar. Her gönderim İleti Merkezi bakiyesinden düşer."
      bodyClassName={blockBodyClass}
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Alıcı numarası" error={error} className="min-w-64 flex-1">
          {(p) => (
            <PhoneInput
              {...p}
              countries={["TR"]}
              value={phone}
              onChange={(v) => {
                setPhone(v);
                setError(undefined);
              }}
            />
          )}
        </Field>
        <Button type="submit" disabled={busy}>
          {busy ? "Gönderiliyor…" : "Deneme SMS'i gönder"}
        </Button>
      </div>
    </Block>
  );
}
