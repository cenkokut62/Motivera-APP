import { t } from "@motivera/ui/i18n";
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  EmptyState,
  Input,
  Page,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  cn,
  toast,
} from "@motivera/ui";
import { downloadCsv } from "@motivera/ui/csv";
import { Plus, Search } from "@motivera/ui/icons";
import { Banknote, CalendarClock, Download, FileText, List, Scissors } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { MODULE_ICONS } from "../lib/module-icons";
import { usePanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { AdvanceDocuments } from "./advance-documents";
import { type Advance, type AdvanceExtra, type Installment, addMonths, monthOf } from "./advances";
import {
  AddDialog,
  Bar,
  CloseDialog,
  Detail,
  KIND,
  PayDialog,
  Person,
  PostponeDialog,
  ReasonDialog,
  SeenDialog,
  type Write,
  day,
  docNote,
  money,
  monthName,
  state,
  today,
} from "./advances-dialogs";
import { Pager } from "./pager";
import { recordPdf } from "./request-view";

const PAGE = 10;
const rowClass =
  "grid items-center gap-x-6 gap-y-3 py-3.5 lg:grid-cols-[15rem_minmax(0,1fr)_8rem_18rem]";
const sum = <T,>(list: T[], of: (x: T) => number) =>
  Math.round(list.reduce((s, x) => s + Number(of(x)) * 100, 0)) / 100;

type Open =
  | { what: "pay" | "cancel" | "close" | "settle" | "seen" | "document"; id: string }
  | { what: "postpone"; id: string; part: Installment }
  | { what: "add" }
  | null;

/** Avanslar: payments waiting, pay deductions by month, what needs following up, and every advance. */
export function AdvancesPage() {
  const panel = usePanel();
  const manage = panel.permissions.has("advances.manage");
  const [rows, setRows] = useState<Advance[]>();
  const [allParts, setParts] = useState<Installment[]>([]);
  const [extra, setExtra] = useState<Map<string, AdvanceExtra>>(new Map());
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("odemeler");
  const [detail, setDetail] = useState<string>();
  const [open, setOpen] = useState<Open>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const thisMonth = monthOf(new Date());
  const [month, setMonth] = useState(thisMonth);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState("all");
  const [pages, setPages] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    const all: Installment[] = [];
    let failed: boolean;
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from("advance_installments")
        .select(
          "id, advance_id, seq, month, amount, deducted_on, original_month, moved_reason, deducted_source",
        )
        .eq("tenant_id", panel.tenantId)
        .order("month")
        .order("seq")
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

  /** Runs one write, says what happened and reloads; false when it failed. */
  const write: Write = async (call, done) => {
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
  };

  const list = rows ?? [];
  const byId = new Map(list.map((a) => [a.id, a]));
  const payBy = (a: Advance) => extra.get(a.id)?.pay_by ?? null;
  const late = (a: Advance) => a.status === "approved" && (payBy(a) ?? "9") < today();
  const waiting = list
    .filter((a) => a.status === "approved")
    .sort((x, y) => (payBy(x) ?? "9").localeCompare(payBy(y) ?? "9"));
  const parts = allParts.filter((p) => !p.deducted_on && byId.get(p.advance_id)?.status === "paid");
  // This month also carries what was not confirmed in earlier months.
  const inMonth = (m: string) =>
    parts.filter((p) => {
      const at = p.month.slice(0, 7);
      return m === thisMonth ? at <= m : at === m;
    });
  const due = inMonth(month);
  const selectable = manage && month <= thisMonth;
  const mine = due.filter((p) => byId.get(p.advance_id)?.can_manage);
  const picked = mine.filter((p) => !skipped.includes(p.id));
  const months = Array.from({ length: 6 }, (_, i) => addMonths(thisMonth, i));
  const top = Math.max(1, ...months.map((m) => sum(inMonth(m), (p) => p.amount)));
  const follow = list.filter(
    (a) =>
      (a.kind === "travel" && a.status === "paid") ||
      (a.kind === "emergency" && a.status !== "cancelled" && a.doc_status !== "seen"),
  );
  const docLate = (a: Advance) => a.doc_status === "waiting" && (a.doc_due_on ?? "9") < today();
  const lateIds = new Set([
    ...follow.filter(docLate).map((a) => a.id),
    ...waiting.filter(late).map((a) => a.id),
    ...parts.filter((p) => p.month.slice(0, 7) < thisMonth).map((p) => p.advance_id),
    ...follow.filter((a) => a.status === "paid" && (a.due_on ?? "9") < today()).map((a) => a.id),
  ]);
  const found = list.filter(
    (a) =>
      (kind === "all" || a.kind === kind) &&
      (status === "all" || (status === "late" ? lateIds.has(a.id) : a.status === status)) &&
      `${a.name} ${a.employee_no}`.toLocaleLowerCase("tr").includes(q.toLocaleLowerCase("tr")),
  );

  /** A figure opens its tab; the list figures also set the filter they count. */
  function go(to: string, filter?: string) {
    setTab(to);
    if (!filter) return;
    setStatus(filter);
    setKind("all");
    setQ("");
    setPages((p) => ({ ...p, all: 0 }));
  }
  function paged<T>(key: string, items: T[]) {
    const count = Math.max(1, Math.ceil(items.length / PAGE));
    const page = Math.min(pages[key] ?? 0, count - 1);
    return {
      shown: items.slice(page * PAGE, (page + 1) * PAGE),
      pager: (
        <Pager page={page} pages={count} onPage={(n) => setPages((p) => ({ ...p, [key]: n }))} />
      ),
    };
  }
  const W = paged("waiting", waiting);
  const D = paged("due", due);
  const F = paged("follow", follow);
  const A = paged("all", found);

  const figures: [string, string, string, string, string?, boolean?][] = [
    [
      "odemeler",
      t("Ödenecek"),
      money.format(sum(waiting, (a) => a.amount)),
      t("{count} avans", { count: waiting.length }),
    ],
    [
      "kesintiler",
      t("Bu ay kesilecek"),
      money.format(sum(inMonth(thisMonth), (p) => p.amount)),
      t("{count} taksit", { count: inMonth(thisMonth).length }),
    ],
    [
      "tumu",
      t("Açık bakiye"),
      money.format(
        sum(
          list.filter((a) => a.status === "paid"),
          (a) => a.remaining,
        ),
      ),
      t("Ödenmiş, henüz kapanmamış"),
      "paid",
    ],
    [
      "tumu",
      t("Geciken"),
      String(lateIds.size),
      t("Gecikmesi olan avans"),
      "late",
      lateIds.size > 0,
    ],
  ];
  const tabs = [
    ["odemeler", t("Ödemeler"), Banknote, waiting.length],
    ["kesintiler", t("Kesintiler"), Scissors, inMonth(thisMonth).length],
    ["takip", t("Takip bekleyenler"), CalendarClock, follow.length],
    ["tumu", t("Tüm avanslar"), List, list.length],
  ] as const;

  const share = (p: Installment) => {
    const a = byId.get(p.advance_id)!;
    const n = allParts.filter((x) => x.advance_id === a.id).length;
    return { a, n: Math.max(a.installments, n) };
  };
  function csv() {
    downloadCsv(
      `avans-kesintileri-${month}.csv`,
      [t("Sicil"), t("Ad soyad"), t("Kesinti ayı"), t("Tutar")],
      due.map((p) => {
        const { a } = share(p);
        return [a.employee_no, a.name, p.month.slice(0, 7), p.amount.toString().replace(".", ",")];
      }),
    );
  }
  /** The list payroll works from, on the firm's page design; records are kept in Turkish. */
  const pdf = () =>
    void recordPdf(
      panel.tenantId,
      panel.tenantName,
      `Avans kesinti listesi ${month}`, // i18n-stored
      [
        ...due.map((p) => {
          const { a, n } = share(p);
          return [`${a.name} (${a.employee_no}) · ${p.seq}/${n}`, money.format(p.amount)] as [
            string,
            string,
          ];
        }),
        ["Toplam", money.format(sum(due, (p) => p.amount))], // i18n-stored
      ],
      [],
      ["Hazırlayan", "Onaylayan"], // i18n-stored
    );

  const shown = detail ? byId.get(detail) : undefined;
  const target = open && open.what !== "add" ? byId.get(open.id) : undefined;
  const dialog = { busy, write, onClose: () => setOpen(null) };
  /** An action from a row or the side panel; the panel closes so the two never stack. */
  const act = (what: Exclude<NonNullable<Open>["what"], "add" | "postpone">, id: string) => {
    setDetail(undefined);
    setOpen({ what, id });
  };

  return (
    <Page
      title={t("Avanslar")}
      description={t("Onaylanan avansların ödemesi, kesintileri ve kapatılması.")}
      actions={
        manage && (
          <Button variant="secondary" onClick={() => setOpen({ what: "add" })}>
            <Plus className="size-4" />
            {t("Devreden avans ekle")}
          </Button>
        )
      }
    >
      <div className="grid grid-cols-2 gap-4 border-t border-border pt-5 sm:grid-cols-4 sm:gap-0 sm:divide-x sm:divide-border">
        {figures.map(([to, label, value, note, filter, danger]) => (
          <button
            key={label}
            type="button"
            onClick={() => go(to, filter)}
            className="flex min-w-0 flex-col gap-1 text-left sm:px-6 sm:first:pl-0"
          >
            <span className="text-sm text-foreground-muted">{label}</span>
            <span
              className={cn(
                "font-heading text-xl font-semibold tabular-nums sm:text-2xl",
                danger && "text-danger",
              )}
            >
              {value}
            </span>
            <span className="text-xs text-foreground-muted">{note}</span>
          </button>
        ))}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="max-w-full overflow-x-auto">
          {tabs.map(([value, label, Icon, count]) => (
            <TabsTrigger key={value} value={value}>
              <Icon className="size-4" />
              {label} ({count})
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="odemeler">
          {!rows ? (
            <p className="py-6 text-sm text-foreground-muted">{t("Yükleniyor…")}</p>
          ) : waiting.length === 0 ? (
            <EmptyState
              illustration="clear"
              title={t("Ödeme bekleyen avans yok")}
              description={t("Onaylanan avans talepleri burada görünür.")}
            />
          ) : (
            <ul className="divide-y divide-border border-t border-border">
              {W.shown.map((a) => (
                <li key={a.id} className={rowClass}>
                  <button type="button" className="text-left" onClick={() => setDetail(a.id)}>
                    <Person
                      a={a}
                      note={`${a.employee_no} · ${t("{date} tarihinde onaylandı", { date: day(a.created_at) })}`}
                    />
                  </button>
                  <span className="text-sm">
                    {KIND[a.kind]}
                    <span className="block text-xs text-foreground-muted">
                      {a.kind === "travel"
                        ? t("Masrafla kapatılır")
                        : t("{count} taksit", { count: a.installments })}
                      {a.payable_from > today() &&
                        ` · ${t("{amount} ödeme dönemi", { amount: monthName(a.payable_from) })}`}
                      {payBy(a) && t(" · son ödeme günü {date}", { date: day(payBy(a)!) })}
                      {a.departed && t(" · işten ayrıldı")}
                    </span>
                  </span>
                  <b className="font-heading text-base tabular-nums lg:text-right">
                    {money.format(a.amount)}
                  </b>
                  <span className="flex min-w-44 items-center justify-end gap-2">
                    {late(a) && <Badge tone="danger">{t("Ödeme gecikti")}</Badge>}
                    {a.can_manage && (
                      <Button size="sm" onClick={() => act("pay", a.id)}>
                        {t("Ödendi")}
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {W.pager}
        </TabsContent>

        <TabsContent value="kesintiler" className="flex flex-col gap-5">
          <div className="grid grid-cols-6 items-end gap-2" role="group" aria-label={t("Ay seçin")}>
            {months.map((m) => {
              const total = sum(inMonth(m), (p) => p.amount);
              return (
                <button
                  key={m}
                  type="button"
                  aria-pressed={m === month}
                  onClick={() => {
                    setMonth(m);
                    setSkipped([]);
                    setPages((p) => ({ ...p, due: 0 }));
                  }}
                  className={cn(
                    "flex min-w-0 flex-col items-center gap-1 rounded-control p-2 hover:bg-surface-muted",
                    m === month && "bg-surface-muted",
                  )}
                >
                  <span className="hidden text-xs font-medium tabular-nums sm:block">
                    {money.format(total)}
                  </span>
                  <span className="flex h-16 w-full items-end justify-center">
                    <span
                      className={cn(
                        "w-full max-w-10 rounded-t-[4px]",
                        m === month ? "bg-primary" : "bg-border-strong/30",
                      )}
                      style={{ height: `${Math.max(3, (total / top) * 100)}%` }}
                    />
                  </span>
                  <span className="text-xs whitespace-nowrap text-foreground-muted">
                    {monthName(m, true)}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-3 border-y border-border py-3">
            {selectable && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={picked.length > 0 && picked.length === mine.length}
                  onCheckedChange={(on) => setSkipped(on === true ? [] : mine.map((p) => p.id))}
                />
                {t("Hepsini seç")}
              </label>
            )}
            <span className="basis-full text-sm text-foreground-muted sm:basis-0 sm:grow">
              {monthName(month)}: {t("{count} taksit", { count: due.length })},{" "}
              <b className="text-foreground tabular-nums">
                {money.format(sum(due, (p) => p.amount))}
              </b>
            </span>
            <Button size="sm" variant="ghost" disabled={!due.length} onClick={csv}>
              <Download />
              CSV
            </Button>
            <Button size="sm" variant="ghost" disabled={!due.length} onClick={pdf}>
              <FileText />
              {t("Kesinti listesi (PDF)")}
            </Button>
            {selectable && (
              <Button
                size="sm"
                disabled={busy || picked.length === 0}
                onClick={() =>
                  void write(
                    supabase.rpc("deduct_advance_installments", {
                      p_ids: picked.map((p) => p.id),
                      p_done: true,
                    }),
                    t("{count} kesinti onaylandı", { count: picked.length }),
                  )
                }
              >
                {t("{count} kesintiyi onayla", { count: picked.length })}
              </Button>
            )}
          </div>
          {due.length === 0 ? (
            <EmptyState illustration="clear" title={t("Bu ayda kesinti yok")} />
          ) : (
            <ul className="divide-y divide-border">
              {D.shown.map((p) => {
                const { a, n } = share(p);
                const can = a.can_manage && selectable;
                return (
                  <li key={p.id} className="flex items-center gap-4 py-3">
                    <Checkbox
                      aria-label={t("{name}, {month} kesintisi", {
                        name: a.name,
                        month: monthName(p.month),
                      })}
                      disabled={!can}
                      checked={can && !skipped.includes(p.id)}
                      onCheckedChange={(on) =>
                        setSkipped((s) =>
                          on === true ? s.filter((x) => x !== p.id) : [...s, p.id],
                        )
                      }
                    />
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => setDetail(a.id)}
                    >
                      <Person
                        a={a}
                        note={`${monthName(p.month)} · ${t("{seq}/{n}. taksit", { seq: p.seq, n })}`}
                      />
                    </button>
                    {p.month.slice(0, 7) < thisMonth && (
                      <Badge tone="danger">{t("Gecikmiş")}</Badge>
                    )}
                    <b className="text-sm tabular-nums">{money.format(p.amount)}</b>
                  </li>
                );
              })}
            </ul>
          )}
          {D.pager}
        </TabsContent>

        <TabsContent value="takip">
          {follow.length === 0 ? (
            <EmptyState illustration="clear" title={t("Takip bekleyen avans yok")} />
          ) : (
            <ul className="divide-y divide-border border-t border-border">
              {F.shown.map((a) => {
                const travel = a.kind === "travel";
                return (
                  <li key={a.id} className={rowClass}>
                    <button type="button" className="text-left" onClick={() => setDetail(a.id)}>
                      <Person a={a} />
                    </button>
                    <span className="text-sm">
                      {travel ? t("Seyahat avansı kapatılacak") : t("Acil durum belgesi")}
                      <span className="block text-xs text-foreground-muted">
                        {travel
                          ? t("Dönüş {date} · son gün {date2} · {date3} günü maaş avansı olur", {
                              date: day(a.return_on!),
                              date2: day(a.due_on!),
                              date3: day(a.converts_on!),
                            })
                          : a.doc_due_on &&
                            t("Son gün {date} · süre dolsa da avans engellenmez", {
                              date: day(a.doc_due_on),
                            })}
                      </span>
                    </span>
                    <b className="text-sm tabular-nums lg:text-right">
                      {money.format(travel ? a.remaining : a.amount)}
                    </b>
                    <span className="flex min-w-44 flex-wrap items-center justify-end gap-2">
                      {travel ? (
                        <>
                          {a.due_on! < today() && <Badge tone="danger">{t("Gecikmiş")}</Badge>}
                          {a.flag === "over_limit" && (
                            <Badge tone="warning">{t("Limit aşımı")}</Badge>
                          )}
                          {a.can_manage && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => act("settle", a.id)}
                            >
                              {t("Kapat", undefined, "advance")}
                            </Button>
                          )}
                        </>
                      ) : (
                        <>
                          {docLate(a) && <Badge tone="danger">{t("Gecikmiş")}</Badge>}
                          <Badge tone={a.doc_status === "uploaded" ? "success" : "neutral"}>
                            {a.doc_status === "uploaded"
                              ? t("Belge yüklendi")
                              : t("Belge bekleniyor")}
                          </Badge>
                          {a.doc_can_open && a.doc_count > 0 && (
                            <Button size="sm" variant="ghost" onClick={() => act("document", a.id)}>
                              {t("Belgeyi aç")}
                            </Button>
                          )}
                          {a.doc_can_mark && (
                            <Button size="sm" variant="secondary" onClick={() => act("seen", a.id)}>
                              {t("Belge görüldü")}
                            </Button>
                          )}
                        </>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          {follow.some((a) => a.doc_can_open && a.doc_count > 0) && (
            <p className="mt-2 text-xs text-foreground-muted">{docNote()}</p>
          )}
          {F.pager}
        </TabsContent>

        <TabsContent value="tumu" className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <label className="relative min-w-56 flex-1">
              <span className="sr-only">{t("Kişi ara")}</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-foreground-muted" />
              <Input
                className="pl-9"
                placeholder={t("Ad ya da sicil ara")}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            {(
              [
                [t("Tür"), kind, setKind, { all: t("Bütün türler"), ...KIND }],
                [
                  t("Durum"),
                  status,
                  setStatus,
                  {
                    all: t("Bütün durumlar"),
                    approved: t("Ödeme bekliyor"),
                    paid: t("Açık"),
                    late: t("Geciken"),
                    closed: t("Kapandı"),
                    cancelled: t("İptal"),
                  },
                ],
              ] as const
            ).map(([label, value, set, options]) => (
              <Select key={label} value={value} onValueChange={set}>
                <SelectTrigger className="w-44" aria-label={label}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(options).map(([k, v]) => (
                    <SelectItem key={k} value={k}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ))}
          </div>
          {found.length === 0 ? (
            <EmptyState
              illustration="search"
              title={list.length ? t("Bu süzgeçle avans yok") : t("Henüz avans kaydı yok.")}
            />
          ) : (
            <ul className="divide-y divide-border border-t border-border">
              {A.shown.map((a) => (
                <li key={a.id}>
                  <button
                    type="button"
                    onClick={() => setDetail(a.id)}
                    className={cn(rowClass, "w-full text-left hover:bg-card")}
                  >
                    <Person a={a} note={`${a.employee_no} · ${KIND[a.kind]}`} />
                    <Bar a={a} />
                    <b className="text-sm tabular-nums lg:text-right">{money.format(a.amount)}</b>
                    <span className="flex min-w-44 flex-wrap justify-end gap-1">
                      {a.departed && a.status === "paid" && (
                        <Badge tone="danger">{t("Ayrıldı, borcu var")}</Badge>
                      )}
                      {a.converted_on && (
                        <Badge tone="warning">
                          {a.flag === "over_limit"
                            ? t("Limit aşımlı dönüşüm")
                            : a.flag === "no_salary"
                              ? t("Dönüşüm, maaş kayıtlı değil")
                              : t("Seyahat avansından dönüştü")}
                        </Badge>
                      )}
                      <Badge tone={state(a)[1]}>{state(a)[0]}</Badge>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {A.pager}
        </TabsContent>
      </Tabs>

      <Detail
        advance={shown}
        extra={shown && extra.get(shown.id)}
        parts={shown ? allParts.filter((p) => p.advance_id === shown.id) : []}
        busy={busy}
        write={write}
        onClose={() => setDetail(undefined)}
        onAction={(what, part) => {
          if (!shown) return;
          if (what !== "postpone") return act(what, shown.id);
          setDetail(undefined);
          setOpen({ what, id: shown.id, part: part! });
        }}
      />
      {open?.what === "add" && <AddDialog {...dialog} />}
      {target && open?.what === "pay" && <PayDialog {...dialog} advance={target} />}
      {target && (open?.what === "cancel" || open?.what === "close") && (
        <ReasonDialog {...dialog} advance={target} what={open.what} />
      )}
      {target && open?.what === "settle" && <CloseDialog {...dialog} advance={target} />}
      {target && open?.what === "seen" && <SeenDialog {...dialog} advance={target} />}
      {target && open?.what === "postpone" && (
        <PostponeDialog {...dialog} advance={target} part={open.part} />
      )}
      {target?.run_id && open?.what === "document" && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)}>
          <DialogContent
            icon={MODULE_ICONS.avanslar}
            title={t("{name}: belge", { name: target.name })}
            description={docNote()}
          >
            <AdvanceDocuments id={target.run_id} onChange={() => void load()} />
          </DialogContent>
        </Dialog>
      )}
    </Page>
  );
}
