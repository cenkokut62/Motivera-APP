import { dateLocale, t } from "@motivera/ui/i18n";
import { Button, Dialog, DialogContent, Field, Input, Row, Rows } from "@motivera/ui";
import { useCallback, useEffect, useState } from "react";
import { MODULE_ICONS } from "../lib/module-icons";
import { parseMoney } from "../lib/money";
import { supabase } from "../lib/supabase";
import type { Advance, Settlement } from "./advances";

const money = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const day = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });

interface Candidate {
  run_id: string;
  title: string;
  started_at: string;
  total: number;
}

/** Closing a travel advance: what was credited so far, the person's approved expense requests, cash given back. */
export function SettleDialog({
  advance,
  busy,
  write,
  onClose,
}: {
  advance: Advance;
  busy: boolean;
  write: (
    call: PromiseLike<{ error: { message: string; code?: string } | null }>,
    done: string,
  ) => Promise<boolean>;
  onClose: () => void;
}) {
  const [done, setDone] = useState<Settlement[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>();
  const [cash, setCash] = useState("");
  // A converted advance keeps its history, read only.
  const manage = advance.can_manage && advance.kind === "travel";
  const open = advance.status === "paid";
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const [list, found] = await Promise.all([
      supabase
        .from("advance_settlements")
        .select("id, advance_id, amount, claimed, run_id, note, created_at")
        .eq("advance_id", advance.id)
        .order("created_at"),
      manage && open
        ? supabase.rpc("settlement_candidates", { p_advance_id: advance.id })
        : Promise.resolve({ data: [], error: null }),
    ]);
    setFailed(Boolean(list.error || found.error));
    setDone((list.data as Settlement[] | null) ?? []);
    setCandidates((found.data as Candidate[] | null) ?? []);
  }, [advance.id, manage, open]);
  useEffect(() => {
    void load();
  }, [load]);

  async function run(call: Parameters<typeof write>[0], text: string) {
    if (!(await write(call, text))) return;
    setCash("");
    await load();
  }
  const settle = (runId: string | null, amount: number | null) =>
    run(
      supabase.rpc("settle_advance", {
        p_advance_id: advance.id,
        p_run_id: runId,
        p_amount: amount,
        p_note: null,
      }),
      t("Kapatmaya eklendi"),
    );
  const value = parseMoney(cash) ?? 0;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={MODULE_ICONS.avanslar}
        title={t("{name}: seyahat avansı", { name: advance.name })}
        description={`${money.format(advance.amount)} verildi, kalan ${money.format(advance.remaining)}.`}
      >
        {failed && (
          <p role="alert" className="text-sm text-danger">
            {t("Bilgiler yüklenemedi. Pencereyi kapatıp yeniden açın.")}
          </p>
        )}
        {done.length > 0 && <h3 className="text-sm font-semibold">{t("Avanstan düşülenler")}</h3>}
        {done.length > 0 && (
          <Rows>
            {done.map((s) => (
              <Row
                key={s.id}
                title={`${s.run_id ? t("Masraf talebi") : t("Nakit iade")} · ${money.format(s.amount)}`}
                detail={`${day.format(new Date(s.created_at))}${
                  s.claimed > s.amount
                    ? t(" · çalışana {amount} ödenecek", {
                        amount: money.format(s.claimed - s.amount),
                      })
                    : ""
                }`}
              >
                {manage && (
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        supabase.rpc("remove_advance_settlement", { p_id: s.id }),
                        t("Kapatmadan çıkarıldı"),
                      )
                    }
                  >
                    {t("Geri al")}
                  </Button>
                )}
              </Row>
            ))}
          </Rows>
        )}
        {manage && open && (
          <>
            <h3 className="text-sm font-semibold">{t("Onaylı masraf talepleri")}</h3>
            {candidates?.length ? (
              <Rows>
                {candidates.map((c) => (
                  <Row
                    key={c.run_id}
                    title={`${c.title} · ${money.format(c.total)}`}
                    detail={t("{date} tarihli onaylı talep", {
                      date: day.format(new Date(c.started_at)),
                    })}
                  >
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void settle(c.run_id, null)}
                    >
                      {t("Avanstan düş")}
                    </Button>
                  </Row>
                ))}
              </Rows>
            ) : (
              <p className="text-sm text-foreground-muted">
                {candidates ? t("Kullanılabilecek onaylı masraf talebi yok.") : t("Yükleniyor…")}
              </p>
            )}
            <Field label={t("Geri verilen nakit (TL)")}>
              {(p) => (
                <span className="flex gap-2">
                  <Input
                    {...p}
                    inputMode="decimal"
                    value={cash}
                    onChange={(e) => setCash(e.target.value)}
                  />
                  <Button
                    disabled={busy || !(value > 0 && value <= advance.remaining)}
                    onClick={() => void settle(null, value)}
                  >
                    {t("Ekle")}
                  </Button>
                </span>
              )}
            </Field>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
