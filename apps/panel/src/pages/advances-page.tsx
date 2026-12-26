import { dateLocale, t } from "@motivera/ui/i18n";
import type { AdvanceExtra } from "./advances";
import {
  Badge,
  Block,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  IconTile,
  Input,
  Page,
  Row,
  Rows,
  SearchSelect,
  toast,
} from "@motivera/ui";
import { downloadCsv } from "@motivera/ui/csv";
import { Plus } from "@motivera/ui/icons";
import { useCallback, useEffect, useState } from "react";
import { parseMoney } from "../lib/money";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { AdvanceDocuments } from "./advance-documents";
import { SettleDialog } from "./advance-settle";
import { type Advance, type Installment, dueBy, monthOf, nextMonth } from "./advances";

const money = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" });
const day = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "medium" });
const month = new Intl.DateTimeFormat(dateLocale(), { month: "long", year: "numeric" });
// A date is kept as it is; a timestamp is shown on the local day, not the UTC one.
const fmtDay = (iso: string) => day.format(new Date(iso.length > 10 ? iso : `${iso}T12:00:00`));
const fmtMonth = (iso: string) => month.format(new Date(`${iso.slice(0, 10)}T12:00:00`));
const today = () => new Date().toLocaleDateString("sv-SE");

const STATUS: Record<Advance["status"], [string, "success" | "warning" | undefined]> = {
  approved: [t("Ödeme bekliyor"), "warning"],
  paid: [t("Kesiliyor"), undefined],
  closed: [t("Kapandı"), "success"],
  cancelled: [t("İptal"), undefined],
};

type Open =
  | { kind: "pay" | "cancel" | "close" | "plan" | "settle" | "document" | "seen"; advance: Advance }
  | { kind: "add" }
  | null;

/** Avanslar: payments waiting, this month's pay deductions, and every advance with its plan. */
export function AdvancesPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("advances.manage");
  const [rows, setRows] = useState<Advance[]>();
  const [parts, setParts] = useState<Installment[]>([]);
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Open>(null);
  const [extra, setExtra] = useState<Map<string, AdvanceExtra>>(new Map());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const all: Installment[] = [];
    let failed: boolean;
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from("advance_installments")
        .select("id, advance_id, seq, month, amount, deducted_on")
        .eq("tenant_id", panel.tenantId)
        .order("month")
        .order("id")
        .range(from, from + 999);
      failed = Boolean(error);
      all.push(...((data as Installment[] | null) ?? []));
      if (error || data.length < 1000) break;
    }
    const list = await supabase.rpc("advance_list", { p_tenant_id: panel.tenantId });
    if (list.error || failed) toast.error(t("Avanslar yüklenemedi. Sayfayı yenileyin."));
    const more = await supabase
      .from("advances")
      .select("id, pay_by, closed_reason")
      .eq("tenant_id", panel.tenantId)
      .or("pay_by.not.is.null,closed_reason.not.is.null");
    setExtra(new Map(((more.data as AdvanceExtra[] | null) ?? []).map((x) => [x.id, x])));
    setRows((list.data as Advance[] | null) ?? []);
    setParts(all);
  }, [panel.tenantId]);
  useEffect(() => {
    void load();
  }, [load]);

  const byId = new Map(rows?.map((a) => [a.id, a]));
  const waiting = rows?.filter((a) => a.status === "approved") ?? [];
  const thisMonth = monthOf(new Date());
  const due = dueBy(parts, thisMonth).filter((p) => byId.get(p.advance_id)?.status === "paid");
  const trips = rows?.filter((a) => a.kind === "travel" && a.status === "paid") ?? [];
  const documents =
    rows?.filter(
      (a) => a.kind === "emergency" && a.status !== "cancelled" && a.doc_status !== "seen",
    ) ?? [];
  const picked = due.filter((p) => byId.get(p.advance_id)?.can_manage && !skipped.has(p.id));

  /** Runs one write, says what happened and reloads; false when it failed. */
  async function write(
    call: PromiseLike<{ error: { message: string; code?: string } | null }>,
    done: string,
  ) {
    setBusy(true);
    const { error } = await call;
    setBusy(false);
    if (error) {
      // 22023 and 55000 carry a Turkish sentence written for the person.
      toast.error(
        error.code === "22023" || error.code === "55000" ? error.message : t("İşlem yapılamadı"),
      );
      return false;
    }
    toast.success(done);
    await load();
    return true;
  }

  const confirm = (ids: string[], isDone: boolean) =>
    write(
      supabase.rpc("deduct_advance_installments", { p_ids: ids, p_done: isDone }),
      isDone
        ? t("{count} kesinti onaylandı", { count: ids.length })
        : t("Kesinti onayı geri alındı"),
    );

  function csv() {
    downloadCsv(
      `avans-kesintileri-${thisMonth}.csv`,
      [t("Sicil"), t("Ad soyad"), t("Kesinti ayı"), t("Tutar")],
      due.map((p) => {
        const a = byId.get(p.advance_id)!;
        return [a.employee_no, a.name, p.month.slice(0, 7), p.amount.toString().replace(".", ",")];
      }),
    );
  }

  return (
    <Page
      title={t("Avanslar")}
      description={t("Onaylanan avansların ödemesi, kapatılması ve maaştan kesintileri.")}
      actions={
        manage && (
          <Button onClick={() => setOpen({ kind: "add" })}>
            <Plus className="size-4" />
            {t("Devreden avans ekle")}
          </Button>
        )
      }
    >
      <Block
        title={t("Ödeme bekleyenler")}
        icon={MODULE_ICONS.avanslar}
        note={waiting.length ? t("{count} avans ödenecek", { count: waiting.length }) : undefined}
      >
        {rows === undefined ? (
          <p className="p-3 text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
        ) : waiting.length === 0 ? (
          <EmptyState
            title={t("Ödeme bekleyen avans yok")}
            description={t("Onaylanan avans talepleri burada görünür.")}
          />
        ) : (
          <Rows>
            {waiting.map((a) => (
              <Row
                key={a.id}
                lead={<IconTile icon={MODULE_ICONS.avanslar} />}
                title={`${a.name} · ${money.format(a.amount)}`}
                detail={`${a.employee_no} · ${
                  a.kind === "travel"
                    ? t("seyahat avansı")
                    : `${a.kind === "emergency" ? t("acil durum · ") : ""}${t("{count} taksit", { count: a.installments })}`
                } · ${
                  a.payable_from > today()
                    ? t("{amount} ödeme dönemi", { amount: fmtMonth(a.payable_from) })
                    : t("{date} tarihinde onaylandı", { date: fmtDay(a.created_at) })
                }${a.departed ? t(" · işten ayrıldı") : ""}${
                  extra.get(a.id)?.pay_by
                    ? t(" · son ödeme günü {date}", { date: fmtDay(extra.get(a.id)!.pay_by!) })
                    : ""
                }`}
              >
                {(extra.get(a.id)?.pay_by ?? today()) < today() && (
                  <Badge tone="warning">{t("Ödeme gecikti")}</Badge>
                )}
                {a.can_manage && (
                  <span className="flex flex-wrap gap-2">
                    <Button variant="ghost" onClick={() => setOpen({ kind: "cancel", advance: a })}>
                      {t("İptal et", undefined, "advance")}
                    </Button>
                    <Button onClick={() => setOpen({ kind: "pay", advance: a })}>
                      {t("Ödendi")}
                    </Button>
                  </span>
                )}
              </Row>
            ))}
          </Rows>
        )}
      </Block>

      {trips.length > 0 && (
        <Block
          title={t("Kapatılacak seyahat avansları")}
          icon={MODULE_ICONS.avanslar}
          note={t(
            "Masraf talebiyle ya da geri verilen nakitle kapatılır. Süresinde kapatılmayan, maaş avansına dönüşür.",
          )}
        >
          <Rows>
            {trips.map((a) => (
              <Row
                key={a.id}
                lead={<IconTile icon={MODULE_ICONS.avanslar} />}
                title={t("{name} · kalan {amount}", {
                  name: a.name,
                  amount: money.format(a.remaining),
                })}
                detail={t(
                  "{employee_no} · dönüş {date} · son gün {date2} · {date3} günü maaş avansı olur",
                  {
                    employee_no: a.employee_no,
                    date: fmtDay(a.return_on!),
                    date2: fmtDay(a.due_on!),
                    date3: fmtDay(a.converts_on!),
                  },
                )}
              >
                <span className="flex flex-wrap items-center gap-2">
                  {a.due_on! < today() && <Badge tone="warning">{t("Gecikmiş")}</Badge>}
                  {a.flag === "over_limit" && <Badge tone="warning">{t("Limit aşımı")}</Badge>}
                  {a.can_manage && (
                    <Button onClick={() => setOpen({ kind: "settle", advance: a })}>
                      {t("Kapat", undefined, "advance")}
                    </Button>
                  )}
                </span>
              </Row>
            ))}
          </Rows>
        </Block>
      )}

      {documents.length > 0 && (
        <Block
          title={t("Acil durum avansı belgeleri")}
          icon={MODULE_ICONS.avanslar}
          note={t(
            "Belge yüklenmemişse elden görüp işaretleyebilirsiniz. Süre dolsa da avans engellenmez.",
          )}
        >
          <Rows>
            {documents.map((a) => (
              <Row
                key={a.id}
                lead={<IconTile icon={MODULE_ICONS.avanslar} />}
                title={`${a.name} · ${money.format(a.amount)}`}
                detail={t("{employee_no} · son gün {date}", {
                  employee_no: a.employee_no,
                  date: fmtDay(a.doc_due_on!),
                })}
              >
                <span className="flex flex-wrap items-center gap-2">
                  <Badge tone={a.doc_status === "uploaded" ? "success" : undefined}>
                    {a.doc_status === "uploaded" ? t("Yüklendi") : t("Bekleniyor")}
                  </Badge>
                  {a.doc_status === "waiting" && a.doc_due_on! < today() && (
                    <Badge tone="warning">{t("Gecikmiş")}</Badge>
                  )}
                  {a.doc_can_open && a.doc_count > 0 && (
                    <Button
                      variant="ghost"
                      onClick={() => setOpen({ kind: "document", advance: a })}
                    >
                      {t("Belgeyi aç")}
                    </Button>
                  )}
                  {a.doc_can_mark && (
                    <Button
                      variant="secondary"
                      onClick={() => setOpen({ kind: "seen", advance: a })}
                    >
                      {t("Belge görüldü")}
                    </Button>
                  )}
                </span>
              </Row>
            ))}
          </Rows>
        </Block>
      )}

      {due.length > 0 && (
        <Block
          title={t("{month} kesintileri", { month: fmtMonth(`${thisMonth}-01`) })}
          icon={MODULE_ICONS.avanslar}
          note={t(
            "Bordroda kestiklerinizi onaylayın. Önceki aylardan onaylanmayanlar da listededir.",
          )}
        >
          <Rows>
            {due.map((p) => {
              const a = byId.get(p.advance_id)!;
              return (
                <Row
                  key={p.id}
                  lead={
                    <Checkbox
                      aria-label={t("{name}, {month} kesintisi", {
                        name: a.name,
                        month: fmtMonth(p.month),
                      })}
                      disabled={!a.can_manage}
                      checked={a.can_manage && !skipped.has(p.id)}
                      onCheckedChange={(on) =>
                        setSkipped((s) => {
                          const next = new Set(s);
                          if (on) next.delete(p.id);
                          else next.add(p.id);
                          return next;
                        })
                      }
                    />
                  }
                  title={`${a.name} · ${money.format(p.amount)}`}
                  detail={t("{employee_no} · {month} · {seq}/{n}. taksit", {
                    employee_no: a.employee_no,
                    month: fmtMonth(p.month),
                    seq: p.seq,
                    n: a.installments,
                  })}
                >
                  {p.month.slice(0, 7) < thisMonth && <Badge tone="warning">{t("Gecikmiş")}</Badge>}
                </Row>
              );
            })}
          </Rows>
          <div className="flex flex-wrap justify-end gap-2 p-3">
            <Button variant="secondary" onClick={csv}>
              {t("CSV indir")}
            </Button>
            {manage && (
              <Button
                disabled={busy || picked.length === 0}
                onClick={() =>
                  void confirm(
                    picked.map((p) => p.id),
                    true,
                  )
                }
              >
                {t("{count} kesintiyi onayla", { count: picked.length })}
              </Button>
            )}
          </div>
        </Block>
      )}

      <Block title={t("Bütün avanslar")} icon={MODULE_ICONS.avanslar}>
        {rows?.length ? (
          <Rows>
            {rows.map((a) => (
              <Row
                key={a.id}
                lead={<IconTile icon={MODULE_ICONS.avanslar} />}
                title={`${a.name} · ${money.format(a.amount)}`}
                detail={
                  a.status === "paid"
                    ? t("{x}Kalan {amount} · {date} tarihinde ödendi", {
                        x: a.kind === "travel" ? t("Seyahat avansı · ") : "",
                        amount: money.format(a.remaining),
                        date: fmtDay(a.paid_on!),
                      })
                    : a.status === "cancelled"
                      ? t("İptal nedeni: {note}", { note: a.note ?? t("yazılmamış") })
                      : extra.get(a.id)?.closed_reason
                        ? t("Elle kapatıldı: {x}", { x: extra.get(a.id)!.closed_reason! })
                        : `${fmtDay(a.created_at)}${a.note ? ` · ${a.note}` : ""}`
                }
              >
                <span className="flex flex-wrap items-center gap-2">
                  {a.departed && a.status === "paid" && (
                    <Badge tone="warning">{t("Ayrıldı, borcu var")}</Badge>
                  )}
                  {a.converted_on && (
                    <Badge>
                      {a.flag === "over_limit"
                        ? t("Limit aşımlı dönüşüm")
                        : a.flag === "no_salary"
                          ? t("Dönüşüm, maaş kayıtlı değil")
                          : t("Seyahat avansından dönüştü")}
                    </Badge>
                  )}
                  <Badge tone={STATUS[a.status][1]}>
                    {a.kind === "travel" && a.status === "paid"
                      ? t("Kapatılacak")
                      : STATUS[a.status][0]}
                  </Badge>
                  {(a.converted_on || (a.kind === "travel" && a.status === "closed")) && (
                    <Button variant="ghost" onClick={() => setOpen({ kind: "settle", advance: a })}>
                      {t("Kapatma")}
                    </Button>
                  )}
                  {a.can_manage && a.status === "paid" && (a.departed || a.converted_on) && (
                    <Button variant="ghost" onClick={() => setOpen({ kind: "close", advance: a })}>
                      {t("Elle kapat")}
                    </Button>
                  )}
                  {a.kind === "emergency" && a.doc_can_open && a.doc_count > 0 && (
                    <Button
                      variant="ghost"
                      onClick={() => setOpen({ kind: "document", advance: a })}
                    >
                      {t("Belge")}
                    </Button>
                  )}
                  {a.kind !== "travel" && (a.status === "paid" || a.status === "closed") && (
                    <Button variant="ghost" onClick={() => setOpen({ kind: "plan", advance: a })}>
                      {t("Taksitler")}
                    </Button>
                  )}
                </span>
              </Row>
            ))}
          </Rows>
        ) : (
          <p className="p-3 text-sm text-foreground-muted">
            {rows ? t("Henüz avans kaydı yok.") : t("Yükleniyor…")}
          </p>
        )}
      </Block>

      {open?.kind === "pay" && (
        <PayDialog
          advance={open.advance}
          busy={busy}
          onClose={() => setOpen(null)}
          onSave={async (paid, first) => {
            const ok = await write(
              supabase.rpc("pay_advance", {
                p_id: open.advance.id,
                p_paid_on: paid,
                p_first_month: first,
              }),
              t("Ödendi olarak işaretlendi"),
            );
            if (ok) setOpen(null);
          }}
        />
      )}
      {open?.kind === "cancel" && (
        <ReasonDialog
          advance={open.advance}
          title={t("Avansı iptal et")}
          action={t("İptal et", undefined, "advance")}
          note={t("Kayıt silinmez, iptal olarak kalır.")}
          busy={busy}
          onClose={() => setOpen(null)}
          onSave={async (reason) => {
            const ok = await write(
              supabase.rpc("cancel_advance", { p_id: open.advance.id, p_reason: reason }),
              t("Avans iptal edildi"),
            );
            if (ok) setOpen(null);
          }}
        />
      )}
      {open?.kind === "close" && (
        <ReasonDialog
          advance={open.advance}
          title={t("Avansı elle kapat")}
          action={t("Kapat", undefined, "advance")}
          note={t("Kalan {amount} artık kesinti ya da kapatma beklemez. Geri alınamaz.", {
            amount: money.format(open.advance.remaining),
          })}
          busy={busy}
          onClose={() => setOpen(null)}
          onSave={async (reason) => {
            const ok = await write(
              supabase.rpc("close_advance", { p_id: open.advance.id, p_reason: reason }),
              t("Avans kapatıldı"),
            );
            if (ok) setOpen(null);
          }}
        />
      )}
      {open?.kind === "plan" && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent
            icon={MODULE_ICONS.avanslar}
            title={t("{name}: taksitler", { name: open.advance.name })}
            description={`${money.format(
              parts
                .filter((p) => p.advance_id === open.advance.id)
                .reduce((sum, p) => sum + Number(p.amount), 0),
            )}, ${t("{count} taksit", { count: open.advance.installments })}${
              open.advance.converted_on
                ? t(" · {amount} seyahat avansının kalanı", {
                    amount: money.format(open.advance.amount),
                  })
                : ""
            }`}
          >
            <Rows>
              {parts
                .filter((p) => p.advance_id === open.advance.id)
                .map((p) => (
                  <Row
                    key={p.id}
                    title={`${fmtMonth(p.month)} · ${money.format(p.amount)}`}
                    detail={
                      p.deducted_on
                        ? t("{date} tarihinde onaylandı", { date: fmtDay(p.deducted_on) })
                        : t("Bekliyor")
                    }
                  >
                    {open.advance.can_manage && (
                      <Button
                        variant="ghost"
                        disabled={busy}
                        onClick={() => void confirm([p.id], !p.deducted_on)}
                      >
                        {p.deducted_on ? t("Geri al") : t("Kesildi")}
                      </Button>
                    )}
                  </Row>
                ))}
            </Rows>
          </DialogContent>
        </Dialog>
      )}
      {open?.kind === "document" && open.advance.run_id && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent
            icon={MODULE_ICONS.avanslar}
            title={t("{name}: belge", { name: open.advance.name })}
            description={t(
              "Belgeyi yalnızca özel nitelikli veri yetkisi olanlar açabilir; her açılış kayda geçer.",
            )}
          >
            <AdvanceDocuments id={open.advance.run_id} onChange={() => void load()} />
          </DialogContent>
        </Dialog>
      )}
      {open?.kind === "seen" && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent
            icon={MODULE_ICONS.avanslar}
            title={t("Belgeyi gördünüz mü?")}
            description={t(
              "{name}. Bu işaret geri alınamaz; çalışan bu talebe artık belge yükleyemez.",
              { name: open.advance.name },
            )}
            footer={
              <Button
                disabled={busy}
                onClick={async () => {
                  const ok = await write(
                    supabase.rpc("mark_advance_document_seen", { p_advance_id: open.advance.id }),
                    t("Belge görüldü olarak işaretlendi"),
                  );
                  if (ok) setOpen(null);
                }}
              >
                {t("Evet, gördüm")}
              </Button>
            }
          />
        </Dialog>
      )}
      {open?.kind === "settle" && (
        <SettleDialog
          advance={rows?.find((a) => a.id === open.advance.id) ?? open.advance}
          busy={busy}
          write={write}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === "add" && (
        <AddDialog
          busy={busy}
          onClose={() => setOpen(null)}
          onSave={async (args) => {
            const ok = await write(supabase.rpc("add_advance", args), t("Avans eklendi"));
            if (ok) setOpen(null);
          }}
        />
      )}
    </Page>
  );
}

function PayDialog({
  advance,
  busy,
  onClose,
  onSave,
}: {
  advance: Advance;
  busy: boolean;
  onClose: () => void;
  onSave: (paid: string, first: string) => void;
}) {
  const [paid, setPaid] = useState(today);
  const [first, setFirst] = useState<string>();
  const firstMonth = first ?? nextMonth(paid || today()).slice(0, 7);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={MODULE_ICONS.avanslar}
        title={t("Ödendi olarak işaretle")}
        description={t("{name}, {amount}. Çalışana bildirim gider.", {
          name: advance.name,
          amount: money.format(advance.amount),
        })}
        footer={
          <Button
            disabled={busy || !paid || !firstMonth}
            onClick={() => onSave(paid, `${firstMonth}-01`)}
          >
            {t("Ödendi")}
          </Button>
        }
      >
        <Field label={t("Ödeme tarihi")}>
          {(p) => (
            <Input
              {...p}
              type="date"
              max={today()}
              value={paid}
              onChange={(e) => setPaid(e.target.value)}
            />
          )}
        </Field>
        {advance.kind !== "travel" && (
          <Field label={advance.installments > 1 ? t("İlk kesinti ayı") : t("Kesinti ayı")}>
            {(p) => (
              <Input
                {...p}
                type="month"
                value={firstMonth}
                onChange={(e) => setFirst(e.target.value)}
              />
            )}
          </Field>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ReasonDialog({
  advance,
  title,
  action,
  note,
  busy,
  onClose,
  onSave,
}: {
  advance: Advance;
  title: string;
  action: string;
  note: string;
  busy: boolean;
  onClose: () => void;
  onSave: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={MODULE_ICONS.avanslar}
        title={title}
        description={`${advance.name}, ${money.format(advance.amount)}. ${note}`}
        footer={
          <Button disabled={busy || !reason.trim()} onClick={() => onSave(reason)}>
            {action}
          </Button>
        }
      >
        <Field label={t("Nedeni")}>
          {(p) => (
            <Input
              {...p}
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}

/** A debt that existed before Motivera, or one approved outside a flow. */
function AddDialog({
  busy,
  onClose,
  onSave,
}: {
  busy: boolean;
  onClose: () => void;
  onSave: (args: Record<string, unknown>) => void;
}) {
  const panel = usePanel();
  const [people, setPeople] = useState<{ value: string; label: string; detail: string }[]>();
  const [person, setPerson] = useState("");
  const [amount, setAmount] = useState("");
  const [count, setCount] = useState("1");
  const [paid, setPaid] = useState(today);
  const [first, setFirst] = useState(() => monthOf(new Date()));
  const [note, setNote] = useState("");
  useEffect(() => {
    supabase
      .from("employees")
      .select("id, employee_no, first_name, last_name")
      .eq("tenant_id", panel.tenantId)
      .order("first_name")
      .then(({ data }) =>
        setPeople(
          (data ?? []).map((e) => ({
            value: e.id,
            label: `${e.first_name} ${e.last_name}`,
            detail: e.employee_no,
          })),
        ),
      );
  }, [panel.tenantId]);
  const value = parseMoney(amount) ?? 0;
  const n = Number(count);
  const ready = person && value > 0 && Number.isInteger(n) && n >= 1 && n <= 36 && paid && first;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        icon={MODULE_ICONS.avanslar}
        title={t("Devreden avans ekle")}
        description={t("Daha önce ödenmiş ve kesintisi süren avansı kaydedin. Kalan tutarı yazın.")}
        footer={
          <Button
            disabled={busy || !ready}
            onClick={() =>
              onSave({
                p_employee_id: person,
                p_amount: value,
                p_installments: n,
                p_paid_on: paid,
                p_first_month: `${first}-01`,
                p_note: note,
              })
            }
          >
            {t("Ekle")}
          </Button>
        }
      >
        <Field label={t("Kişi")}>
          {(p) => (
            <SearchSelect
              {...p}
              label={t("Kişi")}
              placeholder={t("Kişi seçin")}
              loading={!people}
              options={people ?? []}
              value={person}
              onChange={setPerson}
            />
          )}
        </Field>
        <Field label={t("Kalan tutar (TL)")}>
          {(p) => (
            <Input
              {...p}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          )}
        </Field>
        <Field label={t("Kalan taksit sayısı")}>
          {(p) => (
            <Input
              {...p}
              inputMode="numeric"
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          )}
        </Field>
        <Field label={t("Ödendiği tarih")}>
          {(p) => (
            <Input
              {...p}
              type="date"
              max={today()}
              value={paid}
              onChange={(e) => setPaid(e.target.value)}
            />
          )}
        </Field>
        <Field label={t("İlk kesinti ayı")}>
          {(p) => (
            <Input {...p} type="month" value={first} onChange={(e) => setFirst(e.target.value)} />
          )}
        </Field>
        <Field label={t("Not (isteğe bağlı)")}>
          {(p) => (
            <Input {...p} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          )}
        </Field>
      </DialogContent>
    </Dialog>
  );
}
