import { dateLocale, t } from "@motivera/ui/i18n";
import { Avatar, GlobalSearch, type GlobalSearchItem, useSearchRecords } from "@motivera/ui";
import { SupportContext } from "@motivera/ui/support";
import { Headphones, Megaphone, Zap } from "@motivera/ui/icons";
import { useCallback, useContext, useMemo } from "react";
import { useNavigate } from "react-router";
import { recordLink } from "../lib/asked-record";
import { MODULE_ICONS } from "../lib/module-icons";
import type { PanelState } from "../lib/panel";
import { supabase } from "../lib/supabase";
import { supportMode } from "../lib/support-mode";
import { STATUS_LABEL } from "./announcements";
import { type MyRequest, requestState } from "./request-state";

const PAGE_ROWS = 1000;

/** Every employee the person may read; one answer of the API holds at most 1000 rows. */
async function loadEmployees(panel: PanelState): Promise<GlobalSearchItem[]> {
  const out: GlobalSearchItem[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await supabase
      .from("employees")
      .select("id, first_name, last_name, employee_no, title")
      .eq("tenant_id", panel.tenantId)
      .order("first_name")
      .order("id")
      .range(from, from + PAGE_ROWS - 1);
    if (error) throw error;
    for (const e of data)
      out.push({
        key: `employee-${e.id}`,
        group: t("Personel"),
        label: `${e.first_name} ${e.last_name}`,
        detail: [e.employee_no, e.title].filter(Boolean).join(", "),
        // The photo comes by card id from PanelPhotos; initials without one.
        icon: <Avatar name={`${e.first_name} ${e.last_name}`} id={e.id} size={32} />,
        avatar: true,
        to: `/${panel.slug}/personel/${e.id}`,
      });
    if (data.length < PAGE_ROWS) return out;
  }
}

async function loadFlows(panel: PanelState): Promise<GlobalSearchItem[]> {
  const { data, error } = await supabase
    .from("flows")
    .select("id, name")
    .is("archived_at", null)
    .eq("tenant_id", panel.tenantId)
    .order("name");
  if (error) throw error;
  return data.map((f) => ({
    key: `flow-${f.id}`,
    group: t("Akışlar"),
    label: f.name as string,
    icon: <Zap />,
    to: `/${panel.slug}/akislar/${f.id}`,
  }));
}

const dateFmt = new Intl.DateTimeFormat(dateLocale(), { dateStyle: "long" });

async function rows<T>(fn: string, panel: PanelState): Promise<T[]> {
  const { data, error } = await supabase.rpc(fn, { p_tenant_id: panel.tenantId });
  if (error) throw error;
  return (data as T[] | null) ?? [];
}

async function loadRequests(panel: PanelState): Promise<GlobalSearchItem[]> {
  return (await rows<MyRequest>("my_requests", panel)).map((r) => ({
    key: `request-${r.id}`,
    group: t("Taleplerim"),
    label: r.flow_name,
    detail: `${dateFmt.format(new Date(r.started_at))}, ${requestState(r).label}`,
    icon: <MODULE_ICONS.talepler />,
    to: recordLink(`/${panel.slug}/talepler`, r.id),
  }));
}

async function loadAssets(panel: PanelState, manage: boolean): Promise<GlobalSearchItem[]> {
  type Asset = { tag: string; name: string; category: string | null; serial_no: string | null };
  const [mine, all] = await Promise.all([
    rows<Asset & { asset_id: string }>("my_assets", panel),
    manage ? rows<Asset & { id: string; holder_name: string | null }>("list_assets", panel) : [],
  ]);
  return [
    ...mine.map((a) => ({ ...a, id: a.asset_id, holder: t("Sizde") })),
    ...all.map((a) => ({ ...a, holder: a.holder_name })),
  ].map((a) => ({
    key: `asset-${a.id}`,
    group: t("Zimmet"),
    label: a.name,
    detail: [a.tag, a.holder].filter(Boolean).join(", "),
    keywords: [a.serial_no, a.category].filter(Boolean).join(" "),
    icon: <MODULE_ICONS.zimmet />,
    to: recordLink(`/${panel.slug}/zimmet`, a.id),
  }));
}

async function loadDocuments(panel: PanelState, manage: boolean): Promise<GlobalSearchItem[]> {
  type Doc = { id: string; title: string; category: string | null; status?: string };
  const lists = await Promise.all([
    rows<Doc>("my_documents", panel),
    manage ? rows<Doc>("list_documents", panel) : [],
  ]);
  return lists.flat().map((d) => ({
    key: `document-${d.id}`,
    group: t("Evrak"),
    label: d.title,
    detail: [d.category, d.status === "archived" && t("arşivde")].filter(Boolean).join(", "),
    icon: <MODULE_ICONS.evrak />,
    to: recordLink(`/${panel.slug}/evrak`, d.id),
  }));
}

async function loadAnnouncements(panel: PanelState, manage: boolean): Promise<GlobalSearchItem[]> {
  type Item = { id: string; title: string; published_at: string | null; status?: string };
  const lists = await Promise.all([
    rows<Item>("my_announcements", panel),
    manage ? rows<Item>("list_announcements", panel) : [],
  ]);
  return lists.flat().map((a) => ({
    key: `announcement-${a.id}`,
    group: t("Duyurular"),
    label: a.title,
    detail: [
      a.published_at && dateFmt.format(new Date(a.published_at)),
      a.status && t(STATUS_LABEL[a.status] ?? a.status),
    ]
      .filter(Boolean)
      .join(", "),
    icon: <Megaphone />,
    to: recordLink(`/${panel.slug}/duyurular`, a.id),
  }));
}

/** Pages, people, flows, requests, assets, documents, announcements and support tickets. The typed text never leaves the browser. */
export function PanelSearch({ panel, pages }: { panel: PanelState; pages: GlobalSearchItem[] }) {
  const navigate = useNavigate();
  const tickets = useContext(SupportContext)?.tickets;
  const load = useCallback(() => {
    // A support session records every page it opens; a search would show names without a record.
    if (panel.locked || supportMode) return [];
    const { permissions: may, features: has } = panel;
    const lists = [loadRequests(panel)];
    if (may.has("employees.view")) lists.push(loadEmployees(panel));
    if (has.has("flows") && (may.has("flows.view") || may.has("flows.manage")))
      lists.push(loadFlows(panel));
    if (has.has("assets")) lists.push(loadAssets(panel, may.has("assets.manage")));
    if (has.has("documents")) lists.push(loadDocuments(panel, may.has("documents.manage")));
    if (has.has("announcements"))
      lists.push(loadAnnouncements(panel, may.has("announcements.manage")));
    return lists;
  }, [panel]);
  const { records, ...state } = useSearchRecords(load);
  const items = useMemo(
    () => [
      ...pages,
      ...records,
      ...(tickets ?? []).map((ticket): GlobalSearchItem => ({
        key: `ticket-${ticket.id}`,
        group: t("Destek kayıtları"),
        label: ticket.subject,
        detail: `#${ticket.number}`,
        icon: <Headphones />,
        to: `/${panel.slug}/destek/${ticket.id}`,
      })),
    ],
    [pages, records, tickets, panel.slug],
  );
  return (
    <GlobalSearch
      {...state}
      items={items}
      suggestions={pages.slice(0, 6)}
      placeholder={
        supportMode || panel.locked
          ? t("Sayfa ara")
          : panel.permissions.has("employees.view")
            ? t("Kişi, sayfa veya kayıt ara")
            : t("Sayfa veya kayıt ara")
      }
      onPick={(to) => navigate(to)}
    />
  );
}
