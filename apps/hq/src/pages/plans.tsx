import { PACKAGE_MODULES, discountOf } from "@motivera/shared";
import {
  Alert,
  Badge,
  Button,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Page,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  columnHelper,
  facetFilter,
  formatKurus,
  toast,
} from "@motivera/ui";
import { ArchiveRestore } from "lucide-react";
import { Archive, Copy, Ellipsis, Layers, Pencil, Plus, Tag } from "@motivera/ui/icons";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useHq } from "../lib/hq";
import { PLAN_ERRORS, type Plan, loadPlans, sendPlan } from "../lib/plans";
import { CouponList, NewCoupon } from "./coupons";

/** /paketler — packages: contents and per-employee price, each saved to Polar as monthly + yearly product; ?bolum=kuponlar: the coupons. */
export function PlansPage() {
  const hq = useHq();
  const navigate = useNavigate();
  const [query, setQuery] = useSearchParams();
  const tab = query.get("bolum") === "kuponlar" ? "kuponlar" : "paketler";
  const [plans, setPlans] = useState<Plan[] | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadPlans().then(
      (p) => {
        if (cancelled) return;
        setPlans(p);
        setFailed(false);
      },
      () => !cancelled && setFailed(true),
    );
    return () => {
      cancelled = true;
    };
    // revision grows after every change
  }, [hq]);

  const columns = useMemo(() => {
    const h = columnHelper<Plan>();
    return [
      h.accessor("name", {
        header: "Paket",
        enableHiding: false,
        sortFn: "text",
        cell: ({ row }) => (
          <div className="flex min-w-48 flex-col">
            <span className="flex flex-wrap items-center gap-2">
              <Link
                to={`/paketler/${row.original.id}`}
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                {row.original.name}
              </Link>
              {row.original.badge && <Badge tone="accent">{row.original.badge}</Badge>}
            </span>
            {(row.original.tagline || row.original.description) && (
              <span className="line-clamp-1 text-[0.8125rem] text-foreground-muted">
                {row.original.tagline || row.original.description}
              </span>
            )}
          </div>
        ),
      }),
      h.accessor("monthlyPrice", {
        header: "Aylık / kişi",
        cell: ({ getValue }) => <span className="tabular-nums">{formatKurus(getValue())}</span>,
      }),
      h.accessor("yearlyPrice", {
        header: "Yıllık / kişi",
        cell: ({ row }) => {
          const p = row.original;
          const off = discountOf(p.monthlyPrice, p.yearlyPrice);
          return (
            <span className="flex flex-col tabular-nums">
              {formatKurus(p.yearlyPrice)}
              {off > 0 && (
                <span className="text-[0.75rem] text-foreground-muted">
                  aylığa göre %{off.toLocaleString("tr-TR")} indirim
                </span>
              )}
            </span>
          );
        },
      }),
      h.accessor("minSeats", {
        header: "En az",
        cell: ({ getValue }) => <span className="tabular-nums">{getValue()} kişi</span>,
      }),
      h.display({
        id: "contents",
        header: "Modüller",
        cell: ({ row }) => {
          const has = PACKAGE_MODULES.filter((m) =>
            m.features.some((f) => row.original.features.includes(f)),
          );
          return (
            <span className="flex min-w-56 flex-col">
              <span>
                {has.length === PACKAGE_MODULES.length ? "Bütün modüller" : `${has.length} modül`}
              </span>
              <span className="line-clamp-2 text-[0.8125rem] text-foreground-muted">
                {has.map((m) => m.label).join(", ")}
              </span>
            </span>
          );
        },
      }),
      h.accessor((p) => (p.isActive ? "active" : "archived"), {
        id: "status",
        header: "Durum",
        filterFn: facetFilter,
        cell: ({ getValue }) =>
          getValue() === "active" ? (
            <Badge tone="success" dot>
              Satışta
            </Badge>
          ) : (
            <Badge dot>Arşivde</Badge>
          ),
      }),
      h.display({
        id: "actions",
        header: () => <span className="sr-only">İşlemler</span>,
        enableHiding: false,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex justify-end">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`${p.name} için işlemler`}>
                    <Ellipsis />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => navigate(`/paketler/${p.id}`)}>
                    <Pencil />
                    Düzenle
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => navigate(`/paketler/yeni?kaynak=${p.id}`)}>
                    <Copy />
                    Kopyasını oluştur
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void setActive(p, !p.isActive, hq.refresh)}>
                    {p.isActive ? <Archive /> : <ArchiveRestore />}
                    {p.isActive ? "Arşivle" : "Satışa geri al"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      }),
    ];
  }, [hq.refresh, navigate]);

  const addButton = (
    <Button asChild>
      <Link to="/paketler/yeni">
        <Plus />
        Yeni paket
      </Link>
    </Button>
  );

  return (
    <Page
      title="Paketler"
      description={
        tab === "kuponlar"
          ? "Kuponu burada bir kez tanımlayın, sonra istediğiniz firmaya kendi sayfasındaki Abonelik bölümünden gerekçesiyle verin."
          : "Firmanın panelinde hangi modüllerin açık olduğunu paket belirler. Fiyatlar çalışan başınadır; fiyat değişikliği mevcut abonelikleri etkilemez."
      }
      actions={tab === "kuponlar" ? <NewCoupon /> : addButton}
    >
      <Tabs
        value={tab}
        onValueChange={(t) => setQuery(t === "paketler" ? {} : { bolum: t }, { replace: true })}
      >
        <TabsList aria-label="Paket bölümleri">
          <TabsTrigger value="paketler" icon={<Layers />}>
            Paketler
          </TabsTrigger>
          <TabsTrigger value="kuponlar" icon={<Tag />}>
            İndirim kuponları
          </TabsTrigger>
        </TabsList>
        <TabsContent value="paketler" className="flex flex-col gap-4">
          {failed && (
            <Alert title="Paketler yüklenemedi">Bağlantınızı kontrol edip sayfayı yenileyin.</Alert>
          )}
          <DataTable
            caption="Paketler"
            data={plans ?? NO_PLANS}
            loading={!plans && !failed}
            columns={columns}
            getRowId={(p) => p.id}
            filters={[{ column: "status", title: "Durum", options: STATUS_OPTIONS }]}
            empty={{
              illustration: "people",
              title: "Henüz paket yok",
              description:
                "Başlangıç, Profesyonel ve Kurumsal gibi paketleri modülleri ve fiyatlarıyla tanımlayın.",
              action: addButton,
            }}
          />
        </TabsContent>
        <TabsContent value="kuponlar">
          <CouponList />
        </TabsContent>
      </Tabs>
    </Page>
  );
}

const NO_PLANS: Plan[] = [];
const STATUS_OPTIONS = [
  { value: "active", label: "Satışta" },
  { value: "archived", label: "Arşivde" },
];

async function setActive(p: Plan, active: boolean, refresh: () => void) {
  const { status } = await sendPlan(`/v1/hq/plans/${p.id}/active`, { active });
  if (status !== 200)
    return toast.error(PLAN_ERRORS[status] ?? "İşlem yapılamadı, tekrar deneyin.");
  refresh();
  toast.success(active ? `${p.name} yeniden satışta` : `${p.name} arşivlendi`, {
    description: active ? undefined : "Mevcut abonelikler sürer; yeni ödemede sunulmaz.",
  });
}
