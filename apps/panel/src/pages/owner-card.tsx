import { dateLocale, rich, t } from "@motivera/ui/i18n";
import { ownerTransferSchema } from "@motivera/shared";
import {
  Alert,
  Badge,
  Block,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Turnstile,
  type TurnstileHandle,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { ShieldCheck } from "@motivera/ui/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePanel } from "../lib/panel";
import { TURNSTILE_SITE_KEY, bffPost, supabase } from "../lib/supabase";

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" });

interface Transfer {
  to_name: string;
  expires_at: string;
  /** The signed-in person is the one asked to take over. */
  incoming: boolean;
}

/** Firm ownership (doc §5): the owner asks a colleague, who accepts here within seven days. */
export function OwnerCard() {
  const panel = usePanel();
  /** undefined while loading; null when nothing is open. */
  const [transfer, setTransfer] = useState<Transfer | null>();
  const [asking, setAsking] = useState<"start" | "accept" | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .rpc("my_owner_transfer", { p_tenant_id: panel.tenantId })
      .maybeSingle<Transfer>();
    if (!error) setTransfer(data);
  }, [panel.tenantId]);
  useEffect(() => {
    void load();
  }, [load, panel.revision]);

  async function answer(accept: boolean, done: string) {
    setBusy(true);
    const { error } = await supabase.rpc("answer_owner_transfer", {
      p_tenant_id: panel.tenantId,
      p_accept: accept,
    });
    setBusy(false);
    setAsking(null);
    if (error)
      toast.error(t("İşlem yapılamadı"), {
        description: error.code === "P0001" ? error.message : t("Tekrar deneyin."),
      });
    else toast.success(done);
    await load();
    if (accept) panel.refresh();
  }

  if (transfer === undefined || (!panel.isOwner && !transfer)) return null;
  const until = transfer && dateFmt.format(new Date(transfer.expires_at));
  return (
    <Block
      title={t("Firma sahipliği")}
      icon={ShieldCheck}
      bodyClassName={blockBodyClass}
      action={transfer && <Badge tone="warning">{t("Yanıt bekleniyor")}</Badge>}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 text-sm text-foreground-muted">
          {transfer?.incoming ? (
            <>
              {rich("Firma sahibi, sahipliği size devretmek istiyor. Yanıt için son gün {day}.", {
                day: <strong className="text-foreground">{until}</strong>,
              })}
            </>
          ) : transfer ? (
            <>
              {rich("{name} {day} tarihine kadar kabul edebilir. O zamana kadar sahip sizsiniz.", {
                name: <strong className="text-foreground">{transfer.to_name}</strong>,
                day: until,
              })}
            </>
          ) : (
            t(
              "Firmanın sahibi sizsiniz. Aboneliği, veri kopyasını ve panel adresini yalnızca siz yönetirsiniz.",
            )
          )}
        </p>
        {transfer?.incoming ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void answer(false, t("Teklifi reddettiniz"))}
            >
              {t("Reddet")}
            </Button>
            <Button disabled={busy} onClick={() => setAsking("accept")}>
              {t("Kabul et")}
            </Button>
          </div>
        ) : transfer ? (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void answer(false, t("Devirden vazgeçtiniz"))}
          >
            {t("Vazgeç")}
          </Button>
        ) : (
          !panel.locked && (
            <Button variant="secondary" onClick={() => setAsking("start")}>
              {t("Sahipliği devret")}
            </Button>
          )
        )}
      </div>
      <ConfirmDialog
        open={asking === "accept"}
        onOpenChange={(o) => !busy && setAsking(o ? "accept" : null)}
        tone="primary"
        icon={<ShieldCheck />}
        title={t("{tenantName} firmasının sahibi siz olun mu?", { tenantName: panel.tenantName })}
        points={[
          t("Panelin bütün yetkileri size geçer."),
          t("Abonelik ve ödeme sizin sorumluluğunuzda olur."),
          t("Firma sahibiyken hesabınızı silemez, işten ayrıldı olarak işaretlenemezsiniz."),
        ]}
        confirmLabel={t("Sahipliği kabul et")}
        busy={busy}
        onConfirm={() => void answer(true, t("Artık firmanın sahibi sizsiniz"))}
      />
      <StartDialog
        open={asking === "start"}
        onClose={() => setAsking(null)}
        onStarted={() => {
          setAsking(null);
          void load();
        }}
      />
    </Block>
  );
}

interface Person {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string;
}

function StartDialog({
  open,
  onClose,
  onStarted,
}: {
  open: boolean;
  onClose: () => void;
  onStarted: () => void;
}) {
  const panel = usePanel();
  const turnstile = useRef<TurnstileHandle>(null);
  const [people, setPeople] = useState<Person[]>();
  const [employeeId, setEmployeeId] = useState("");
  const [password, setPassword] = useState("");
  const [token, setToken] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [alert, setAlert] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEmployeeId("");
    setPassword("");
    setToken("");
    setErrors({});
    setAlert(null);
    setPeople(undefined);
    let cancelled = false;
    void (async () => {
      const { data: ids, error } = await supabase.rpc("panel_employee_ids", {
        p_tenant_id: panel.tenantId,
      });
      const list = error
        ? null
        : await supabase
            .from("employees")
            .select("id, user_id, first_name, last_name")
            .in("id", (ids ?? []) as string[])
            .eq("status", "active")
            .neq("user_id", panel.userId)
            .order("first_name")
            .returns<Person[]>();
      if (cancelled) return;
      if (!list?.data) return setAlert(t("Kişiler yüklenemedi. Pencereyi kapatıp tekrar açın."));
      setPeople(list.data);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, panel.tenantId, panel.userId]);

  async function submit() {
    setAlert(null);
    const parsed = ownerTransferSchema.safeParse({
      slug: panel.slug,
      employeeId,
      password,
      turnstileToken: token,
    });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message;
      return setErrors(next);
    }
    setErrors({});
    setBusy(true);
    const { data: auth } = await supabase.auth.getSession();
    const { status, data } = await bffPost<{ error?: string; fields?: Record<string, string> }>(
      "/v1/auth/owner-transfer",
      parsed.data,
      auth.session?.access_token,
    );
    setBusy(false);
    turnstile.current?.reset();
    setToken("");
    if (status === 200) {
      toast.success(t("Devir isteği gönderildi"), {
        description: t("Yeni sahip 7 gün içinde kabul ederse sahiplik geçer."),
      });
      return onStarted();
    }
    if (data.fields) return setErrors(data.fields);
    setAlert(
      data.error === "locked" || data.error === "rate_limited"
        ? t("Çok fazla deneme yapıldı. Bir süre sonra tekrar deneyin.")
        : t("İstek gönderilemedi. Tekrar deneyin."),
    );
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => !o && !busy && onClose()}
      title={t("Firma sahipliği devredilsin mi?")}
      points={[
        t(
          "Seçtiğiniz kişi 7 gün içinde kabul edince sahiplik geçer. O zamana kadar vazgeçebilirsiniz.",
        ),
        t("“Firma Sahibi” rolünüz yeni sahibe geçer; diğer rolleriniz kalır."),
        t(
          "Başka rolünüz yoksa web paneline giremezsiniz. Gerekiyorsa önce kendinize bir rol verin.",
        ),
      ]}
      confirmLabel={t("Devir isteğini gönder")}
      busy={busy}
      onConfirm={() => void submit()}
    >
      <div className="flex flex-col gap-4">
        {alert && <Alert>{alert}</Alert>}
        <Field
          label={t("Yeni sahip")}
          error={errors.employeeId}
          hint={
            people?.length === 0
              ? t(
                  "Web paneline girebilen başka kimse yok. Önce birine kartından panel yetkisi olan bir rol verin.",
                )
              : t("Listede web paneline girebilen çalışanlar var.")
          }
        >
          {(p) => (
            <Select value={employeeId} onValueChange={setEmployeeId} disabled={!people?.length}>
              <SelectTrigger {...p}>
                <SelectValue placeholder={t("Bir çalışan seçin")} />
              </SelectTrigger>
              <SelectContent>
                {people?.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.first_name} {e.last_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label={t("Şifreniz")} error={errors.password}>
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <div className="flex flex-col gap-1.5">
          <Turnstile ref={turnstile} siteKey={TURNSTILE_SITE_KEY} onToken={setToken} />
          {errors.turnstileToken && (
            <p className="text-sm text-danger">{t(errors.turnstileToken)}</p>
          )}
        </div>
      </div>
    </ConfirmDialog>
  );
}
