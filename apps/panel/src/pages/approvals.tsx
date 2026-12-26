import { dateLocale, t } from "@motivera/ui/i18n";
import {
  Avatar,
  Alert,
  Block,
  Button,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Page,
  Textarea,
  toast,
} from "@motivera/ui";
import { IbanRequests } from "./iban-section";
import { Check, X } from "@motivera/ui/icons";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useSignedUrls } from "../lib/chat";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { useWaitingChanged, waitingChanged } from "../lib/waiting";
import { ExpenseLinesView, isExpenseValue } from "./expense-lines";
import { AdvanceDocuments } from "./advance-documents";
import { TaskList } from "./flow-tasks";
import { own } from "./payroll-section";

interface Approval {
  id: string;
  flow_name: string;
  subject_name: string | null;
  requested_at: string;
  input: Record<string, unknown> | null;
}

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long", timeStyle: "short" });

const FILE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/;

async function openFile(path: string) {
  const { data, error } = await supabase.storage.from("request-files").createSignedUrl(path, 120);
  if (error || !data) return toast.error(t("Dosya açılamadı"));
  window.open(data.signedUrl, "_blank", "noopener,noreferrer");
}

function show(v: unknown): ReactNode {
  if (v === true) return t("Onaylandı");
  if (typeof v === "string" && FILE_PATH.test(v))
    return (
      <button
        type="button"
        className="text-accent underline underline-offset-2"
        onClick={() => void openFile(v)}
      >
        {t("Dosyayı aç")}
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

/** /:slug/onaylar — what waits for the signed-in person: decisions and flow tasks (doc §8.2). */
export function ApprovalsPage() {
  const panel = usePanel();
  const [items, setItems] = useState<Approval[] | null>();
  const [taskCount, setTaskCount] = useState(0);
  const [photos, setPhotos] = useState<{ approval_id: string; avatar_path: string }[]>([]);
  const photoUrls = useSignedUrls(
    "avatars",
    photos.map((p) => p.avatar_path),
  );
  const [ibanCount, setIbanCount] = useState(0);
  const [deciding, setDeciding] = useState<{ item: Approval; approve: boolean }>();
  const reload = useCallback(() => {
    supabase.rpc("my_approvals", { p_tenant_id: panel.tenantId }).then(({ data, error }) => {
      setItems(error ? null : (data as unknown as Approval[]));
    });
    // Only for cards the approver may see; a failure leaves the initials.
    supabase
      .rpc("approval_photos", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setPhotos((data as typeof photos | null) ?? []));
  }, [panel.tenantId]);
  useEffect(reload, [reload]);
  useWaitingChanged(reload);

  return (
    <Page
      title={t("Onay kutusu")}
      description={t(
        "Kararınızı ya da yanıtınızı bekleyen işler. Siz işlem yapınca akış sonraki adıma geçer.",
      )}
    >
      <TaskList onCount={setTaskCount} />
      <IbanRequests panel={panel} onCount={setIbanCount} />
      {items === null && (
        <Alert title={t("Onaylar yüklenemedi")}>
          {t("Bağlantınızı kontrol edip sayfayı yenileyin.")}
        </Alert>
      )}
      {items === undefined && <p className="text-sm text-foreground-muted">{t("Yükleniyor…")}</p>}
      {items?.length === 0 && taskCount === 0 && ibanCount === 0 && (
        <EmptyState
          illustration="inbox"
          title={t("Bekleyen onay yok")}
          description={t("Onayınıza gelen işler burada görünür.")}
        />
      )}
      {items && items.length > 0 && (
        <div className="flex flex-col gap-4">
          {items.map((a) => (
            <Block
              key={a.id}
              icon={MODULE_ICONS.talepler}
              title={a.flow_name}
              note={
                <span className="flex items-center gap-2">
                  {a.subject_name && (
                    <Avatar
                      name={a.subject_name}
                      id={a.subject_name}
                      size={24}
                      src={photoUrls(photos.find((p) => p.approval_id === a.id)?.avatar_path)}
                    />
                  )}
                  {a.subject_name ?? t("Kişi belirtilmemiş")} ·{" "}
                  {dateFmt.format(new Date(a.requested_at))}
                </span>
              }
              bodyClassName="px-4 py-3"
              action={
                <>
                  <Button
                    variant="secondary"
                    onClick={() => setDeciding({ item: a, approve: false })}
                  >
                    <X />
                    {t("Reddet")}
                  </Button>
                  <Button onClick={() => setDeciding({ item: a, approve: true })}>
                    <Check />
                    {t("Onayla")}
                  </Button>
                </>
              }
            >
              {a.input && Object.keys(a.input).length > 0 ? (
                <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                  {Object.entries(a.input).map(([k, v]) => (
                    <div key={k} className={isExpenseValue(v) ? "sm:col-span-2" : "flex gap-2"}>
                      <dt className="text-foreground-muted">{k}:</dt>
                      <dd className="min-w-0 break-words">{show(v)}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm text-foreground-muted">{t("Bu talebin formu boş.")}</p>
              )}
            </Block>
          ))}
        </div>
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
    if (comment.length > 500) return setError(t("Açıklama en fazla 500 karakter olabilir"));
    setBusy(true);
    const { error: e } = await supabase.rpc("decide_approval", {
      p_approval_id: item.id,
      p_approve: approve,
      p_comment: comment.trim() || undefined,
    });
    setBusy(false);
    waitingChanged();
    if (e) {
      // 22023: already decided or the request moved on; the list reloads either way.
      if (e.code === "22023") {
        toast.error(t("Bu iş artık onay beklemiyor"));
        return onDone();
      }
      return setError(t("Karar kaydedilemedi. Bağlantınızı kontrol edip tekrar deneyin."));
    }
    toast.success(approve ? t("Onaylandı") : t("Reddedildi"), {
      description: item.flow_name,
    });
    onDone();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={approve ? Check : X}
        title={approve ? t("Onaylıyor musunuz?") : t("Reddediyor musunuz?")}
        description={`${item.flow_name}${item.subject_name ? ` · ${item.subject_name}` : ""}`}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("Vazgeç")}
            </Button>
            <Button
              type="submit"
              form="decide-form"
              variant={approve ? "primary" : "danger"}
              disabled={busy}
            >
              {busy ? t("Kaydediliyor…") : approve ? t("Onayla") : t("Reddet")}
            </Button>
          </>
        }
      >
        <AdvanceDocuments id={item.id} />
        <form id="decide-form" noValidate onSubmit={own(save)} className="flex flex-col gap-4">
          {error && <Alert tone="danger">{error}</Alert>}
          <Field label={t("Açıklama (isteğe bağlı)")}>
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
            {t("Kararınız geri alınamaz. Açıklamayı yalnızca akış yöneticileri görür.")}
          </p>
        </form>
      </DialogContent>
    </Dialog>
  );
}
