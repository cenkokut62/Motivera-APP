import {
  Alert,
  Badge,
  Block,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  OverviewSkeleton,
  Page,
  PhoneInput,
  Row,
  Rows,
  SearchSelect,
  Switch,
  toast,
  formatPhone,
} from "@motivera/ui";
import { ShieldAlert, ShieldBan, Siren } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { supabase } from "../lib/supabase";
import { ReasonField, reasonError } from "./reason-dialog";

type BlockKind = "ip" | "phone" | "tenant";
type EventKind = "login_failed" | "login_locked" | "rate_limited" | "sms_code" | "blocked";
interface Security {
  totals: Partial<Record<EventKind, number>>;
  events: {
    kind: EventKind;
    ip: string | null;
    phone: string | null;
    path: string;
    at: string;
    hits: number;
  }[];
  blocks: {
    id: string;
    kind: BlockKind;
    value: string;
    name: string | null;
    reason: string;
    until: string | null;
    created_at: string;
    by: string | null;
  }[];
  thresholds: { kind: EventKind; hits: number; minutes: number; enabled: boolean }[];
  firms: { id: string; name: string }[];
}

const EVENTS: Record<EventKind, string> = {
  login_failed: "Hatalı giriş",
  login_locked: "Kilitli giriş denemesi",
  rate_limited: "Hız sınırı",
  sms_code: "SMS kodu isteği",
  blocked: "Engellenen istek",
};
const KINDS: Record<BlockKind, string> = { ip: "IP adresi", phone: "Telefon", tenant: "Firma" };
const DURATIONS = [
  { value: "1", label: "1 gün" },
  { value: "7", label: "7 gün" },
  { value: "30", label: "30 gün" },
  { value: "0", label: "Süresiz" },
];
const timeFmt = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul",
  dateStyle: "medium",
  timeStyle: "short",
});
const at = (v: string) => timeFmt.format(new Date(v));

/** /guvenlik — what goes wrong at the door, who is kept out and when to be told (doc §16). */
export function SecurityPage() {
  const { permissions, revision } = useHq();
  const allowed = permissions.has("hq.security.manage");
  const [data, setData] = useState<Security>();
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState<{ kind: BlockKind; value: string } | null>(null);
  const [lifting, setLifting] = useState<Security["blocks"][number] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("hq_security");
    setFailed(Boolean(error));
    if (!error) setData(data as Security);
  }, []);
  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load, revision]);

  if (!allowed)
    return (
      <Page title="Güvenlik">
        <p className="text-sm text-foreground-muted">
          Güvenlik olaylarını yönetme yetkisi gerekir.
        </p>
      </Page>
    );

  async function lift() {
    setBusy(true);
    const { error } = await supabase.rpc("hq_security_unblock", { p_id: lifting!.id });
    setBusy(false);
    if (error) return void toast.error("Engel kaldırılamadı, yeniden deneyin.");
    toast.success("Engel kaldırıldı");
    setLifting(null);
    void load();
  }

  const add = (
    <Button onClick={() => setAdding({ kind: "ip", value: "" })}>
      <ShieldBan />
      Engel ekle
    </Button>
  );
  const totals = data
    ? (Object.keys(EVENTS) as EventKind[])
        .filter((k) => data.totals[k])
        .map(
          (k) =>
            `${data.totals[k]} ${EVENTS[k].replace(/^[HGE]/, (l) => l.toLocaleLowerCase("tr"))}`,
        )
        .join(", ")
    : "";

  return (
    <Page
      title="Güvenlik"
      description="Kayıt ve giriş kapısındaki olaylar, engeller ve uyarılar. Olay kayıtları 90 gün saklanır."
      actions={data && add}
    >
      {failed && (
        <Alert title="Güvenlik bilgileri yüklenemedi">
          Bağlantınızı kontrol edip sayfayı yenileyin.
        </Alert>
      )}
      {!data && !failed && <OverviewSkeleton />}
      {data && (
        <>
          <Block
            title="Engeller"
            note="IP ve telefon engeli kayıt ve giriş kapısında uygulanır; açık oturumları kapatmaz. Firma engeli firmayı kilitler."
            icon={ShieldBan}
          >
            {data.blocks.length === 0 ? (
              <EmptyState
                illustration="clear"
                title="Engellenen yok"
                description="Bir adres, numara ya da firma engellendiğinde burada görünür."
              />
            ) : (
              <Rows>
                {data.blocks.map((b) => (
                  <Row
                    key={b.id}
                    title={
                      b.kind === "tenant"
                        ? (b.name ?? "Silinmiş firma")
                        : b.kind === "phone"
                          ? formatPhone(b.value)
                          : b.value
                    }
                    detail={`${KINDS[b.kind]}. ${b.reason}. ${b.by ?? "Eski kullanıcı"}, ${at(b.created_at)}.`}
                  >
                    <Badge tone={b.until ? "warning" : "danger"} dot>
                      {b.until ? `${at(b.until)} tarihine kadar` : "Süresiz"}
                    </Badge>
                    <Button size="sm" variant="secondary" onClick={() => setLifting(b)}>
                      Kaldır
                    </Button>
                  </Row>
                ))}
              </Rows>
            )}
          </Block>
          <Block
            title="Olaylar"
            note={totals ? `Son 24 saat: ${totals}.` : "Son 24 saatte olay yok."}
            icon={ShieldAlert}
          >
            {data.events.length === 0 ? (
              <p className="text-sm text-foreground-muted">Henüz kayıtlı olay yok.</p>
            ) : (
              <div className="max-h-[32rem] overflow-y-auto">
                <Rows>
                  {data.events.map((e, i) => {
                    const target = e.phone ?? e.ip;
                    return (
                      <Row
                        key={i}
                        title={`${EVENTS[e.kind]}${e.hits > 1 ? `, ${e.hits} kez` : ""}`}
                        detail={[e.ip, formatPhone(e.phone), at(e.at)].filter(Boolean).join(" · ")}
                      >
                        {target && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`${target}: engelle`}
                            onClick={() =>
                              setAdding({ kind: e.phone ? "phone" : "ip", value: target })
                            }
                          >
                            Engelle
                          </Button>
                        )}
                      </Row>
                    );
                  })}
                </Rows>
              </div>
            )}
          </Block>
          <Block
            title="Uyarılar"
            note="Sınır aşılınca güvenlik yetkilisi olan herkese e-posta gider, aynı konuda saatte en fazla bir kez."
            icon={Siren}
          >
            <Rows>
              {data.thresholds.map((t) => (
                <Threshold key={t.kind} threshold={t} onSaved={() => void load()} />
              ))}
            </Rows>
          </Block>
        </>
      )}
      {adding && data && (
        <BlockDialog
          initial={adding}
          firms={data.firms}
          onClose={() => setAdding(null)}
          onSaved={() => {
            setAdding(null);
            void load();
          }}
        />
      )}
      {lifting && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && !busy && setLifting(null)}
          title="Engel kaldırılsın mı?"
          points={
            lifting.kind === "tenant"
              ? ["Firma, engelden önceki durumuna döner."]
              : ["Bu adres ya da numara yeniden giriş ve kayıt yapabilir."]
          }
          tone="primary"
          confirmLabel="Engeli kaldır"
          busy={busy}
          onConfirm={() => void lift()}
        />
      )}
    </Page>
  );
}

function Threshold({
  threshold,
  onSaved,
}: {
  threshold: Security["thresholds"][number];
  onSaved: () => void;
}) {
  const [hits, setHits] = useState(String(threshold.hits));
  const [minutes, setMinutes] = useState(String(threshold.minutes));
  const name = EVENTS[threshold.kind];
  const changed = hits !== String(threshold.hits) || minutes !== String(threshold.minutes);

  async function save(enabled: boolean) {
    const h = Number(hits);
    const m = Number(minutes);
    if (!Number.isInteger(h) || h < 1 || h > 100000 || !Number.isInteger(m) || m < 1 || m > 1440)
      return void toast.error("Olay sayısı en az 1, süre 1 ile 1440 dakika arasında olmalı.");
    const { error } = await supabase.rpc("hq_security_threshold", {
      p_kind: threshold.kind,
      p_hits: h,
      p_minutes: m,
      p_enabled: enabled,
    });
    if (error) return void toast.error("Uyarı kaydedilemedi, yeniden deneyin.");
    toast.success("Uyarı kaydedildi");
    onSaved();
  }

  return (
    <Row title={name} detail={`${threshold.minutes} dakikada ${threshold.hits} olay olunca`}>
      <Input
        className="w-24"
        inputMode="numeric"
        aria-label={`${name}: olay sayısı`}
        value={hits}
        onChange={(e) => setHits(e.target.value)}
      />
      <Input
        className="w-24"
        inputMode="numeric"
        aria-label={`${name}: dakika`}
        value={minutes}
        onChange={(e) => setMinutes(e.target.value)}
      />
      {changed && (
        <Button size="sm" onClick={() => void save(threshold.enabled)}>
          Kaydet
        </Button>
      )}
      <Switch
        aria-label={`${name}: uyarı gönder`}
        checked={threshold.enabled}
        onCheckedChange={(v) => void save(v)}
      />
    </Row>
  );
}

function BlockDialog({
  initial,
  firms,
  onClose,
  onSaved,
}: {
  initial: { kind: BlockKind; value: string };
  firms: Security["firms"];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState(initial.kind);
  const [value, setValue] = useState(initial.value);
  const [days, setDays] = useState("7");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ value?: string; reason?: string }>({});
  const [busy, setBusy] = useState(false);

  async function save() {
    const found = {
      value: value.trim() ? undefined : "Kimin engelleneceğini yazın ya da seçin",
      reason: reasonError(reason),
    };
    setErrors(found);
    if (found.value || found.reason) return;
    setBusy(true);
    const { error } = await supabase.rpc("hq_security_block", {
      p_kind: kind,
      p_value: value.trim(),
      p_reason: reason.trim(),
      p_days: days === "0" ? null : Number(days),
    });
    setBusy(false);
    if (!error) {
      toast.success("Engel eklendi");
      return onSaved();
    }
    if (error.code === "23505") return setErrors({ value: "Zaten engelli" });
    if (error.code === "22023") return setErrors({ value: "Geçerli bir değer girin" });
    toast.error("Engel eklenemedi, yeniden deneyin.");
  }

  return (
    <ConfirmDialog
      open
      onOpenChange={(o) => !o && !busy && onClose()}
      title="Engel ekle"
      points={
        kind === "tenant"
          ? [
              "Firma kilitlenir; ekibi panele ve mobil uygulamaya giremez.",
              "Engel sürerken ödeme alınmaz ve veriler silinme sırasına girmez.",
            ]
          : ["Kayıt ve giriş istekleri geri çevrilir, SMS gönderilmez.", "Açık oturumlar kapanmaz."]
      }
      confirmLabel="Engelle"
      busy={busy}
      onConfirm={() => void save()}
    >
      <Field label="Ne engellensin?">
        {(p) => (
          <SearchSelect
            {...p}
            label="Engel türü"
            value={kind}
            options={(Object.keys(KINDS) as BlockKind[]).map((k) => ({
              value: k,
              label: KINDS[k],
            }))}
            onChange={(v) => {
              setKind(v as BlockKind);
              setValue("");
              setErrors({});
            }}
          />
        )}
      </Field>
      <Field label={KINDS[kind]} error={errors.value}>
        {(p) =>
          kind === "tenant" ? (
            <SearchSelect
              {...p}
              label="Firmalar"
              placeholder="Firma seçin"
              value={value}
              options={firms.map((f) => ({ value: f.id, label: f.name }))}
              onChange={setValue}
            />
          ) : kind === "phone" ? (
            <PhoneInput {...p} value={value} onChange={setValue} />
          ) : (
            <Input
              {...p}
              placeholder="203.0.113.9"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          )
        }
      </Field>
      <Field label="Süre">
        {(p) => (
          <SearchSelect {...p} label="Süre" value={days} options={DURATIONS} onChange={setDays} />
        )}
      </Field>
      <ReasonField
        value={reason}
        onChange={setReason}
        error={errors.reason}
        placeholder="Art arda hatalı giriş denemesi"
        hint="Engel listesinde ve denetim kayıtlarında kalır. Kişi adı yazmayın."
      />
    </ConfirmDialog>
  );
}
