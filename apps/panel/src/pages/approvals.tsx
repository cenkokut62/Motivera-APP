import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Page,
  Textarea,
  toast,
} from "@motivera/ui";
import { Check, X } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { ExpenseLinesView, isExpenseValue } from "./expense-lines";
import { own } from "./payroll-section";

interface Approval {
  id: string;
  flow_name: string;
  subject_name: string | null;
  requested_at: string;
  input: Record<string, unknown> | null;
}

const dateFmt = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short" });

const FILE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/;

async function openFile(path: string) {
  const { data, error } = await supabase.storage.from("request-files").createSignedUrl(path, 120);
  if (error || !data) return toast.error("Dosya açılamadı");
  window.open(data.signedUrl, "_blank", "noopener,noreferrer");
}

function show(v: unknown): ReactNode {
  if (v === true) return "Onaylandı";
  if (typeof v === "string" && FILE_PATH.test(v))
    return (
      <button
        type="button"
        className="text-accent underline underline-offset-2"
        onClick={() => void openFile(v)}
      >
        Dosyayı aç
      </button>
    );
  if (isExpenseValue(v)) return <ExpenseLinesView value={v} file={show} />;
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "object" && "from" in v && "to" in v) {
    const [from, to] = [v.from, v.to].map((d) => String(d).split("-").reverse().join("."));
    return from === to ? from : `${from} – ${to}`;
  }
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/** /:slug/onaylar — requests waiting for the signed-in person's decision (doc §8.2, PR F2.4a). */
export function ApprovalsPage() {
  const panel = usePanel();
  const [items, setItems] = useState<Approval[] | null>();
  const [deciding, setDeciding] = useState<{ item: Approval; approve: boolean }>();
  const reload = useCallback(() => {
    supabase.rpc("my_approvals", { p_tenant_id: panel.tenantId }).then(({ data, error }) => {
      setItems(error ? null : (data as unknown as Approval[]));
    });
  }, [panel.tenantId]);
  useEffect(reload, [reload]);

  return (
    <Page
      title="Onay kutusu"
      description="Kararınızı bekleyen talepler. Karar verdiğiniz talep akışta bir sonraki adıma geçer."
    >
      {items === null && (
        <Alert title="Onaylar yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
      )}
      {items === undefined && <p className="text-sm text-foreground-muted">Yükleniyor…</p>}
      {items?.length === 0 && (
        <EmptyState
          illustration="inbox"
          title="Bekleyen onay yok"
          description="Size gelen talepler burada görünür."
        />
      )}
      {items && items.length > 0 && (
        <ul className="flex flex-col gap-3">
          {items.map((a) => (
            <li
              key={a.id}
              className="flex flex-col gap-3 rounded-card border border-border bg-surface p-4"
            >
              <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-heading text-base font-semibold">{a.flow_name}</span>
                  <span className="text-sm text-foreground-muted">
                    {a.subject_name ?? "Talep eden belirtilmemiş"} ·{" "}
                    {dateFmt.format(new Date(a.requested_at))}
                  </span>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => setDeciding({ item: a, approve: false })}
                  >
                    <X />
                    Reddet
                  </Button>
                  <Button onClick={() => setDeciding({ item: a, approve: true })}>
                    <Check />
                    Onayla
                  </Button>
                </div>
              </div>
              {a.input && Object.keys(a.input).length > 0 && (
                <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                  {Object.entries(a.input).map(([k, v]) => (
                    <div key={k} className={isExpenseValue(v) ? "sm:col-span-2" : "flex gap-2"}>
                      <dt className="text-foreground-muted">{k}:</dt>
                      <dd className="min-w-0 break-words">{show(v)}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          ))}
        </ul>
      )}
      {deciding && (
        <DecideDialog
          item={deciding.item}
          approve={deciding.approve}
          onClose={() => setDeciding(undefined)}
          onDone={() => {
            setDeciding(undefined);
            reload();
          }}
        />
      )}
    </Page>
  );
}

function DecideDialog({
  item,
  approve,
  onClose,
  onDone,
}: {
  item: Approval;
  approve: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    if (comment.length > 500) return setError("Açıklama en fazla 500 karakter olabilir");
    setBusy(true);
    const { error: e } = await supabase.rpc("decide_approval", {
      p_approval_id: item.id,
      p_approve: approve,
      p_comment: comment.trim() || undefined,
    });
    setBusy(false);
    if (e) {
      // 22023: already decided or the request moved on; the list reloads either way.
      if (e.code === "22023") {
        toast.error("Bu talep artık onay beklemiyor");
        return onDone();
      }
      return setError("Karar kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin.");
    }
    toast.success(approve ? "Talep onaylandı" : "Talep reddedildi", {
      description: item.flow_name,
    });
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={approve ? "Bu talebi onaylıyor musunuz?" : "Bu talebi reddediyor musunuz?"}
        description={`${item.flow_name}${item.subject_name ? ` · ${item.subject_name}` : ""}`}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Vazgeç
            </Button>
            <Button
              type="submit"
              form="decide-form"
              variant={approve ? "primary" : "danger"}
              disabled={busy}
            >
              {busy ? "Kaydediliyor…" : approve ? "Onayla" : "Reddet"}
            </Button>
          </>
        }
      >
        <form id="decide-form" noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label="Açıklama (isteğe bağlı)">
            {(p) => (
              <Textarea
                {...p}
                rows={3}
                maxLength={500}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            )}
          </Field>
          <p className="text-sm text-foreground-muted">
            Kararınız geri alınamaz. Açıklamayı yalnızca akış yöneticileri görür.
          </p>
        </form>
      </DialogContent>
    </Dialog>
  );
}
