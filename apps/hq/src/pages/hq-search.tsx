import { GlobalSearch, type GlobalSearchItem, useSearchRecords } from "@motivera/ui";
import { useSupportState } from "@motivera/ui/support";
import {
  CalendarCheck,
  Headphones,
  House,
  Layers,
  Mail,
  Megaphone,
  SlidersHorizontal,
} from "@motivera/ui/icons";
import { useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router";
import type { HqState } from "../lib/hq";
import { loadPlans } from "../lib/plans";
import { supabase } from "../lib/supabase";

const PAGE_ROWS = 1000;

/** One answer of the API holds at most 1000 rows. */
async function loadFirms(hq: HqState): Promise<GlobalSearchItem[]> {
  const out: GlobalSearchItem[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await supabase
      .from("tenants")
      .select("id, name, slug, status")
      .order("name")
      .order("id")
      .range(from, from + PAGE_ROWS - 1);
    if (error) throw error;
    for (const t of data) {
      out.push({
        key: `firm-${t.id}`,
        group: "Firmalar",
        label: t.name,
        detail: `panel.motivera.app/${t.slug}`,
        icon: <House />,
        to: `/firmalar/${t.id}`,
      });
      if (t.status !== "anonymized") out.push(...firmActions(hq, t));
    }
    if (data.length < PAGE_ROWS) return out;
  }
}

/** What the person may do to a firm. The address only opens the window; saving stays a click there. */
function firmActions(hq: HqState, firm: { id: string; name: string }): GlobalSearchItem[] {
  return (
    [
      ["hq.tenants.care", "Takip görevi ekle", <CalendarCheck />, "bolum=takip&islem=gorev"],
      ["hq.tenants.mail", "Sahibine e-posta yaz", <Mail />, "bolum=iletisim&islem=eposta"],
      ["hq.tenants.manage", "Durumunu değiştir", <SlidersHorizontal />, "islem=durum"],
    ] as const
  )
    .filter(([key]) => hq.permissions.has(key))
    .map(([key, label, icon, query]) => ({
      key: `do-${key}-${firm.id}`,
      group: "İşlemler",
      label,
      detail: firm.name,
      icon,
      to: `/firmalar/${firm.id}?${query}`,
    }));
}

/** Pages, actions, firms, support tickets and packages. The typed text never leaves the browser. */
export function HqSearch({ hq, pages }: { hq: HqState; pages: GlobalSearchItem[] }) {
  const navigate = useNavigate();
  const { tickets } = useSupportState();
  const load = useCallback(() => {
    const lists: Promise<GlobalSearchItem[]>[] = [];
    if (hq.permissions.has("hq.tenants.view")) lists.push(loadFirms(hq));
    if (hq.permissions.has("hq.plans.manage"))
      lists.push(
        loadPlans().then((plans) =>
          plans.map((p) => ({
            key: `plan-${p.id}`,
            group: "Paketler",
            label: p.name,
            icon: <Layers />,
            to: `/paketler/${p.id}`,
          })),
        ),
      );
    return lists;
  }, [hq]);
  const { records, ...state } = useSearchRecords(load);
  // On the page of a firm its own actions come first.
  const { pathname } = useLocation();
  const firmId = /^\/firmalar\/([^/]+)/.exec(pathname)?.[1];
  const here = useMemo(
    () => (firmId ? records.filter((r) => r.group === "İşlemler" && r.key.endsWith(firmId)) : []),
    [records, firmId],
  );
  const write = useMemo<GlobalSearchItem[]>(
    () =>
      hq.permissions.has("hq.announcements.manage") && hq.permissions.has("hq.tenants.view")
        ? [
            {
              key: "do-announce",
              group: "İşlemler",
              label: "Firmalara duyuru yaz",
              icon: <Megaphone />,
              to: "/duyurular?islem=yeni",
            },
          ]
        : [],
    [hq],
  );
  const items = useMemo(
    () => [
      ...pages,
      ...write,
      ...here,
      ...records.filter((r) => !here.includes(r)),
      ...(tickets ?? []).map((t): GlobalSearchItem => ({
        key: `ticket-${t.id}`,
        group: "Destek kayıtları",
        label: t.subject,
        detail: `#${t.number}, ${t.tenant_name}`,
        icon: <Headphones />,
        to: `/destek/${t.id}`,
      })),
    ],
    [pages, write, here, records, tickets],
  );
  return (
    <GlobalSearch
      {...state}
      items={items}
      suggestions={[...here, ...pages.slice(0, 6)]}
      placeholder="Firma, işlem veya sayfa ara"
      onPick={(to) => navigate(to)}
    />
  );
}
