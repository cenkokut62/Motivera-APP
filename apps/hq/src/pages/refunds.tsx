import { REFUND_REASONS, type RefundReason, refundSentSchema } from "@motivera/shared";
import {
  Alert,
  Avatar,
  Badge,
  type BadgeTone,
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  MoneyInput,
  Row,
  Rows,
  SearchSelect,
  formatKurus,
  toast,
} from "@motivera/ui";
import { Plus, Send } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { useHq } from "../lib/hq";
import { bffPost, supabase } from "../lib/supabase";
import { loadTenants } from "./tenants";

/** One row of private.hq_refunds. Amounts in kuruş, days as yyyy-mm-dd. */
interface Refund {
  id: string;
  status: "pending" | "approved" | "sent" | "cancelled";
  tenant_id: string;
  tenant: string;
  code: string | null;
  amount: number;
  reported: number | null;
  reason: RefundReason;
  note: string | null;
  requested_on: string;
  created_by: string | null;
  approved_by: string | null;
  self_approved: boolean;
  sent_on: string | null;
  own: boolean;
}

const STATUS: Record<Refund["status"], [string, BadgeTone]> = {
  pending: ["Onay bekliyor", "warning"],
  approved: ["Gönderilecek", "accent"],
  sent: ["İade edildi", "success"],
  cancelled: ["İptal edildi", "neutral"],
};

const dayFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeZone: "UTC" });
const day = (d: string) => dayFmt.format(new Date(d));
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format();
/** A withdrawal is repaid within 14 days of the request. */
const deadline = (d: string) =>
  new Date(Date.parse(d) + 14 * 86_400_000).toISOString().slice(0, 10);

function detail(r: Refund) {
  return [
    REFUND_REASONS[r.reason],
    r.code,
    `istendi ${day(r.requested_on)}`,
    r.reason === "withdrawal" &&
      (r.status === "pending" || r.status === "approved") &&
      `son gün ${day(deadline(r.requested_on))}`,
    r.sent_on && `gönderildi ${day(r.sent_on)}`,
    r.created_by && `açan ${r.created_by}`,
    r.approved_by && `onaylayan ${r.approved_by}${r.self_approved ? " (kendi kaydı)" : ""}`,
    r.note,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function Refunds() {
  const { permissions, revision } = useHq();
  const canOpen = permissions.has("hq.refunds.open");
  const canApprove = permissions.has("hq.refunds.approve");
  const [items, setItems] = useState<Refund[]>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [sending, setSending] = useState<Refund>();
  const [asking, setAsking] = useState<{ r: Refund; cancel: boolean }>();

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("hq_refunds");
    setFailed(Boolean(error));
    if (!error) setItems(data as Refund[]);
  }, []);
  useEffect(() => void load(), [load, revision]);

  async function act(fn: "hq_approve_refund" | "hq_cancel_refund", id: string, done: string) {
    setBusy(true);
    const { error } = await supabase.rpc(fn, { p_id: id });
    setBusy(false);
    if (error) toast.error("İşlem yapılamadı. Kayıt değişmiş olabilir.");
    else toast.success(done);
    await load();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-foreground-muted">
          Sistem para göndermez. İadeyi bankadan siz yaparsınız, burada kaydı tutulur.
        </p>
        {canOpen && (
          <Button onClick={() => setOpening(true)}>
            <Plus />
            İade kaydı aç
          </Button>
        )}
      </div>
      {failed && <Alert>İadeler yüklenemedi. Sayfayı yenileyin.</Alert>}
      {!items ? (
        !failed && (
          <p role="status" className="text-sm text-foreground-muted">
            Yükleniyor…
          </p>
        )
      ) : !items.length ? (
        <EmptyState illustration="clear" title="İade kaydı yok" />
      ) : (
        <Rows framed>
          {items.map((r) => (
            <Row
              key={r.id}
              lead={<Avatar square name={r.tenant} id={r.tenant_id} size={36} />}
              title={r.tenant}
              detail={detail(r)}
            >
              <span className="text-sm font-semibold whitespace-nowrap tabular-nums">
                {formatKurus(r.amount)}
              </span>
              <Badge dot tone={STATUS[r.status][1]}>
                {STATUS[r.status][0]}
              </Badge>
              {r.reported !== null && r.amount > r.reported && (
                <Badge dot tone="danger">
                  Bildirilenden fazla
                </Badge>
              )}
              {r.status === "pending" && canApprove && !r.own && (
                <Button size="sm" disabled={busy} onClick={() => setAsking({ r, cancel: false })}>
                  Onayla
                </Button>
              )}
              {r.status === "approved" && canApprove && (
                <Button size="sm" onClick={() => setSending(r)}>
                  Gönderildi işaretle
                </Button>
              )}
              {(r.status === "pending" || r.status === "approved") && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => setAsking({ r, cancel: true })}
                >
                  İptal
                </Button>
              )}
            </Row>
          ))}
        </Rows>
      )}
      {asking && (
        <Dialog open onOpenChange={(o) => !o && setAsking(undefined)}>
          <DialogContent
            icon={Send}
            title={asking.cancel ? "İade kaydı iptal edilsin mi?" : "İade onaylansın mı?"}
            description={`${asking.r.tenant} · ${formatKurus(asking.r.amount)} · ${REFUND_REASONS[asking.r.reason]}`}
            footer={
              <>
                <Button variant="secondary" onClick={() => setAsking(undefined)}>
                  Vazgeç
                </Button>
                <Button
                  disabled={busy}
                  onClick={async () => {
                    await (asking.cancel
                      ? act("hq_cancel_refund", asking.r.id, "İade kaydı iptal edildi")
                      : act("hq_approve_refund", asking.r.id, "İade onaylandı"));
                    setAsking(undefined);
                  }}
                >
                  {asking.cancel ? "Kaydı iptal et" : "Onayla"}
                </Button>
              </>
            }
          >
            <p className="text-sm">
              {asking.cancel
                ? "Geri alınamaz. Para bankadan gönderildiyse iptal etmeyin, gönderildi olarak işaretleyin."
                : "Onaydan sonra tutarı bankadan gönderip kaydı gönderildi olarak işaretleyin."}
            </p>
          </DialogContent>
        </Dialog>
      )}
      {opening && <RefundDialog onClose={() => setOpening(false)} onDone={load} />}
      {sending && <SentDialog r={sending} onClose={() => setSending(undefined)} onDone={load} />}
    </div>
  );
}

function SentDialog({
  r,
  onClose,
  onDone,
}: {
  r: Refund;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [sentOn, setSentOn] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function save() {
    const parsed = refundSentSchema.safeParse({ sentOn });
    if (!parsed.success) return setError("Gönderim gününü seçin.");
    setBusy(true);
    const { data } = await supabase.auth.getSession();
    const res = await bffPost<{ mailed?: boolean }>(
      `/v1/hq/refunds/${r.id}/sent`,
      parsed.data,
      data.session?.access_token,
    );
    setBusy(false);
    if (res.status !== 200)
      return setError("Kaydedilemedi. Gün, istek gününden önce ya da ileri tarihli olamaz.");
    toast.success("İade gönderildi olarak işaretlendi");
    if (!res.data.mailed) toast.error("Firma sahibine e-posta gönderilemedi");
    onClose();
    await onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Send}
        title="İade gönderildi mi?"
        description={`${r.tenant} · ${formatKurus(r.amount)}. Firma sahibine e-posta gider; geri alınamaz.`}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button disabled={busy} onClick={() => void save()}>
              Gönderildi
            </Button>
          </>
        }
      >
        <Field label="Gönderildiği gün" error={error}>
          {(p) => (
            <Input
              {...p}
              type="date"
              min={r.requested_on}
              max={today()}
              value={sentOn}
              onChange={(e) => setSentOn(e.target.value)}
            />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}

/** Opened from the refunds list (pick the firm) or from a reported payment (firm and amount known). */
export function RefundDialog({
  notice,
  onClose,
  onDone,
}: {
  notice?: {
    id: string;
    tenantId: string;
    tenant: string;
    amount: number;
    expected: number;
    rejected: boolean;
    /** What a statement line says is owed back. */
    owed?: { amount: number; reason: RefundReason };
  };
  onClose: () => void;
  onDone?: () => Promise<void>;
}) {
  const [tenants, setTenants] = useState<{ value: string; label: string }[]>([]);
  const [tenantId, setTenantId] = useState(notice?.tenantId ?? "");
  // A rejected report goes back whole; an approved one only what was paid too much.
  const owed = !notice
    ? 0
    : (notice.owed?.amount ?? (notice.rejected ? notice.amount : notice.amount - notice.expected));
  const [amount, setAmount] = useState(owed > 0 ? String(owed / 100) : "");
  const [reason, setReason] = useState<RefundReason>(
    notice?.owed?.reason ?? (notice?.rejected ? "rejected" : "excess"),
  );
  const [requestedOn, setRequestedOn] = useState(today);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (notice) return;
    loadTenants().then(
      (all) => setTenants(all.map((t) => ({ value: t.id, label: t.name }))),
      () => setError("Firmalar yüklenemedi."),
    );
  }, [notice]);

  async function save() {
    const kurus = Math.round(Number(amount) * 100);
    if (!tenantId || !(kurus > 0) || !requestedOn)
      return setError("Firma, tutar ve istek gününü girin.");
    setBusy(true);
    const { error } = await supabase.rpc("hq_open_refund", {
      p_tenant_id: tenantId,
      p_notice_id: notice?.id ?? null,
      p_amount: kurus,
      p_reason: reason,
      p_note: note,
      p_requested_on: requestedOn,
    });
    setBusy(false);
    if (error)
      return setError(
        error.code === "23505"
          ? "Bu bildirim için aynı nedenle açık bir iade var."
          : "Kayıt açılamadı.",
      );
    toast.success("İade kaydı açıldı, onay bekliyor");
    onClose();
    await onDone?.();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={Send}
        title="İade kaydı"
        description={notice ? notice.tenant : "Gönderileceği IBAN firmanın yazılı talebinde kalır."}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button disabled={busy} onClick={() => void save()}>
              Onaya gönder
            </Button>
          </>
        }
      >
        {error && <Alert>{error}</Alert>}
        {!notice && (
          <Field label="Firma">
            {(p) => (
              <SearchSelect
                {...p}
                options={tenants}
                value={tenantId}
                onChange={setTenantId}
                placeholder="Firma seçin"
                label="Firma"
                searchPlaceholder="Firma ara"
                empty="Firma bulunamadı"
              />
            )}
          </Field>
        )}
        <div role="radiogroup" aria-label="Neden" className="flex flex-wrap gap-2">
          {(Object.keys(REFUND_REASONS) as RefundReason[]).map((x) => (
            <Button
              key={x}
              size="sm"
              role="radio"
              aria-checked={x === reason}
              variant={x === reason ? "primary" : "secondary"}
              onClick={() => setReason(x)}
            >
              {REFUND_REASONS[x]}
            </Button>
          ))}
        </div>
        {reason === "withdrawal" && (
          <Alert tone="info">
            Cayma iadesi 14 gün içinde yapılır. Dönem de kapanacaksa ödemeyi firma sayfasından geri
            alın.
          </Alert>
        )}
        <Field label="İade tutarı (TL)">
          {(p) => <MoneyInput {...p} value={amount} onChange={setAmount} />}
        </Field>
        <Field label="Firmanın istediği gün">
          {(p) => (
            <Input
              {...p}
              type="date"
              max={today()}
              value={requestedOn}
              onChange={(e) => setRequestedOn(e.target.value)}
            />
          )}
        </Field>
        <Field label="Not (isteğe bağlı)">
          {(p) => (
            <Input {...p} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}
