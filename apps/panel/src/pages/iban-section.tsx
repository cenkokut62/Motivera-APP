import { t } from "@motivera/ui/i18n";
import {
  Alert,
  Block,
  Button,
  Dialog,
  DialogContent,
  Input,
  Rows,
  Textarea,
  blockBodyClass,
  toast,
} from "@motivera/ui";
import { CreditCard } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { useWaitingChanged, waitingChanged } from "../lib/waiting";
import { Field } from "../lib/ui";
import { own } from "./payroll-section";

interface Mine {
  current: string | null;
  request: {
    id: string;
    status: "pending" | "approved" | "rejected";
    note: string | null;
    iban: string | null;
  } | null;
}

/** Profilim: the person sees their masked IBAN and asks to change it. Hidden while pay data is off. */
export function MyIban({ panel }: { panel: PanelState }) {
  const [mine, setMine] = useState<Mine | null>(null);
  const [iban, setIban] = useState("");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    supabase
      .rpc("my_iban", { p_tenant_id: panel.tenantId })
      .then(({ data }) => setMine((data as Mine | null) ?? null));
  }, [panel.tenantId, panel.revision, tick]);

  if (!mine) return null;
  const request = mine.request;

  async function send() {
    const { error: e } = await supabase.rpc("request_iban_change", {
      p_tenant_id: panel.tenantId,
      p_iban: iban,
    });
    if (e) return setError(e.code === "22023" ? e.message : t("Talep gönderilemedi"));
    toast.success(t("Talebiniz maaş yetkilisine gönderildi"));
    setOpen(false);
    setTick((t) => t + 1);
  }

  async function cancel() {
    const { error: e } = await supabase.rpc("cancel_iban_change", { p_id: request!.id });
    if (e) return toast.error(t("Geri çekilemedi"));
    setTick((t) => t + 1);
  }

  return (
    <Block
      title={t("Maaş hesabı")}
      icon={CreditCard}
      bodyClassName={blockBodyClass}
      action={
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setIban("");
            setError(undefined);
            setOpen(true);
          }}
        >
          {t("Değiştir")}
        </Button>
      }
    >
      <p className="text-sm tabular-nums">{mine.current ?? t("IBAN kayıtlı değil.")}</p>
      {request?.status === "pending" && (
        <p className="flex items-center justify-between gap-3 text-sm text-foreground-muted">
          {t("Sonu {iban} olan IBAN onay bekliyor.", { iban: request.iban ?? "" })}
          <Button variant="ghost" size="sm" onClick={() => void cancel()}>
            {t("Geri çek")}
          </Button>
        </p>
      )}
      {request?.status === "rejected" && (
        <Alert tone="info">
          {t("Son talebiniz reddedildi: {note}", { note: request.note ?? "" })}
        </Alert>
      )}
      {open && (
        <Dialog open onOpenChange={(o) => !o && setOpen(false)}>
          <DialogContent
            icon={CreditCard}
            title={t("IBAN değişikliği iste")}
            description={t("Maaş yetkilisi onaylayınca kartınıza yazılır.")}
            footer={<Button onClick={() => void send()}>{t("Gönder")}</Button>}
          >
            <form onSubmit={own(send)}>
              <Field label={t("Yeni IBAN")} error={error}>
                {(props) => (
                  <Input
                    {...props}
                    autoComplete="off"
                    maxLength={40}
                    placeholder={t("TR..")}
                    value={iban}
                    onChange={(e) => setIban(e.target.value)}
                  />
                )}
              </Field>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </Block>
  );
}

interface Waiting {
  id: string;
  name: string;
  masked: string;
}

/** Onay kutusu: IBAN changes waiting for a payroll editor. Renders nothing when there are none. */
export function IbanRequests({
  panel,
  onCount,
}: {
  panel: PanelState;
  onCount: (n: number) => void;
}) {
  const [items, setItems] = useState<Waiting[]>([]);
  const [opened, setOpened] = useState<Record<string, string>>({});
  const [refusing, setRefusing] = useState<Waiting>();
  const [note, setNote] = useState("");
  const [tick, setTick] = useState(0);

  const again = useCallback(() => setTick((t) => t + 1), []);
  useWaitingChanged(again);

  useEffect(() => {
    supabase.rpc("iban_requests", { p_tenant_id: panel.tenantId }).then(({ data }) => {
      const rows = (data as Waiting[] | null) ?? [];
      setItems(rows);
      onCount(rows.length);
    });
  }, [panel.tenantId, panel.revision, tick, onCount]);

  async function reveal(id: string) {
    const { data, error } = await supabase.rpc("reveal_iban_request", { p_id: id });
    if (error) return toast.error(t("IBAN açılamadı"));
    setOpened((o) => ({ ...o, [id]: data as string }));
  }

  async function decide(item: Waiting, approve: boolean) {
    const { error } = await supabase.rpc("decide_iban_change", {
      p_id: item.id,
      p_approve: approve,
      p_note: approve ? null : note,
    });
    if (error) return toast.error(error.code === "22023" ? error.message : t("Kaydedilemedi"));
    toast.success(approve ? t("IBAN güncellendi") : t("Talep reddedildi"), {
      description: item.name,
    });
    setRefusing(undefined);
    waitingChanged();
    setTick((t) => t + 1);
  }

  if (items.length === 0) return null;
  return (
    <Block title={t("IBAN değişikliği talepleri")} icon={CreditCard} bodyClassName={blockBodyClass}>
      <Rows>
        {items.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="flex flex-col text-sm">
              <span className="font-medium">{x.name}</span>
              <span className="tabular-nums text-foreground-muted">{opened[x.id] ?? x.masked}</span>
            </span>
            <span className="flex gap-2">
              {!opened[x.id] && (
                <Button variant="ghost" size="sm" onClick={() => void reveal(x.id)}>
                  {t("Göster")}
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setNote("");
                  setRefusing(x);
                }}
              >
                {t("Reddet")}
              </Button>
              <Button size="sm" onClick={() => void decide(x, true)}>
                {t("Onayla")}
              </Button>
            </span>
          </li>
        ))}
      </Rows>
      {refusing && (
        <Dialog open onOpenChange={(o) => !o && setRefusing(undefined)}>
          <DialogContent
            icon={CreditCard}
            title={t("Talebi reddet")}
            description={t("{name} nedeni görür.", { name: refusing.name })}
            footer={<Button onClick={() => void decide(refusing, false)}>{t("Reddet")}</Button>}
          >
            <Field label={t("Neden")}>
              {(props) => (
                <Textarea
                  {...props}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
            </Field>
          </DialogContent>
        </Dialog>
      )}
    </Block>
  );
}
