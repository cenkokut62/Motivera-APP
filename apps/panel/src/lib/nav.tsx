import { t } from "@motivera/ui/i18n";
import { FEATURE_PAGES, type PermissionKey, pageFeature } from "@motivera/shared";
import {
  Blocks,
  BookText,
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  CloudDownload,
  CreditCard,
  FileClock,
  Gavel,
  Activity,
  GraduationCap,
  MessageSquareText,
  OctagonAlert,
  Headphones,
  House,
  Layers,
  LayoutDashboard,
  LockKeyholeOpen,
  Megaphone,
  ShieldCheck,
  Zap,
} from "@motivera/ui/icons";
import type { ReactNode } from "react";
import { MODULE_ICONS } from "./module-icons";
import type { PanelState } from "./panel";

export type NavEntry = {
  to: string;
  label: string;
  icon: ReactNode;
  /** Shown when the person holds any of these. */
  permission?: PermissionKey | PermissionKey[];
  /** Owner-only page (billing, doc §14.3). */
  owner?: boolean;
  group?: string;
};

export const NAV: NavEntry[] = [
  { to: "", label: t("Genel bakış"), icon: <LayoutDashboard /> },
  {
    to: "talepler",
    label: t(FEATURE_PAGES.talepler.label),
    icon: <MODULE_ICONS.talepler />,
    group: t("İşlerim"),
  },
  {
    to: "onaylar",
    label: t(FEATURE_PAGES.onaylar.label),
    icon: <MODULE_ICONS.onaylar />,
    group: t("İşlerim"),
  },
  {
    to: "personel",
    label: t("Personel"),
    icon: <MODULE_ICONS.personel />,
    permission: "employees.view",
    group: t("İnsan kaynakları"),
  },
  { to: "organizasyon", label: t("Organizasyon"), icon: <Blocks />, group: t("İnsan kaynakları") },
  {
    to: "surecler",
    label: t(FEATURE_PAGES.surecler.label),
    icon: <MODULE_ICONS.surecler />,
    group: t("İnsan kaynakları"),
  },
  {
    to: "izin-takvimi",
    label: t(FEATURE_PAGES["izin-takvimi"].label),
    icon: <CalendarCheck />,
    group: t("İnsan kaynakları"),
  },
  {
    to: "takvim",
    label: t(FEATURE_PAGES.takvim.label),
    icon: <CalendarDays />,
    permission: "calendars.manage",
    group: t("İnsan kaynakları"),
  },
  {
    to: "zimmet",
    label: t(FEATURE_PAGES.zimmet.label),
    icon: <MODULE_ICONS.zimmet />,
    group: t("İnsan kaynakları"),
  },
  {
    to: "avanslar",
    label: t(FEATURE_PAGES.avanslar.label),
    icon: <MODULE_ICONS.avanslar />,
    permission: ["advances.view", "advances.manage"],
    group: t("İnsan kaynakları"),
  },
  {
    to: "disiplin",
    label: t(FEATURE_PAGES.disiplin.label),
    icon: <OctagonAlert />,
    permission: "employees.discipline.view",
    group: t("İnsan kaynakları"),
  },
  {
    to: "performans",
    label: t(FEATURE_PAGES.performans.label),
    icon: <Activity />,
    group: t("İnsan kaynakları"),
  },
  {
    to: "egitimler",
    label: t(FEATURE_PAGES.egitimler.label),
    icon: <GraduationCap />,
    permission: ["employees.training.view", "employees.training.edit"],
    group: t("İnsan kaynakları"),
  },
  {
    to: "anketler",
    label: t(FEATURE_PAGES.anketler.label),
    icon: <MessageSquareText />,
    group: t("İletişim"),
  },
  {
    to: "duyurular",
    label: t(FEATURE_PAGES.duyurular.label),
    icon: <Megaphone />,
    group: t("İletişim"),
  },
  {
    to: "evrak",
    label: t(FEATURE_PAGES.evrak.label),
    icon: <MODULE_ICONS.evrak />,
    group: t("İletişim"),
  },
  {
    to: "akislar",
    label: t(FEATURE_PAGES.akislar.label),
    icon: <Zap />,
    permission: ["flows.view", "flows.manage"],
    group: t("Onay kuralları"),
  },
  {
    to: "yonetmelikler",
    label: t(FEATURE_PAGES.yonetmelikler.label),
    icon: <Gavel />,
    permission: ["policies.view", "policies.manage"],
    group: t("Onay kuralları"),
  },
  {
    to: "raporlar",
    label: t(FEATURE_PAGES.raporlar.label),
    icon: <ChartColumn />,
    permission: [
      "employees.view",
      "employees.documents.view",
      "employees.leave.view",
      "employees.training.view",
      "employees.discipline.view",
      "advances.view",
      "flows.view",
      "policies.manage",
      "announcements.manage",
      "surveys.manage",
      "performance.manage",
      "checklists.manage",
      "assets.manage",
      "documents.manage",
      "members.view",
      "org.edit",
    ],
  },
  { to: "firma", label: t("Firma profili"), icon: <House />, group: t("Yönetim") },
  {
    to: "belge-tasarimi",
    label: t("Belge tasarımı"),
    icon: <Layers />,
    permission: "settings.edit",
    group: t("Yönetim"),
  },
  {
    to: "roller",
    label: t("Roller ve yetkiler"),
    icon: <ShieldCheck />,
    permission: "roles.view",
    group: t("Yönetim"),
  },
  { to: "abonelik", label: t("Abonelik"), icon: <CreditCard />, owner: true, group: t("Yönetim") },
  {
    to: "yasal-metinler",
    label: t("Yasal metinler"),
    icon: <BookText />,
    permission: "settings.edit",
    group: t("Yönetim"),
  },
  {
    to: "denetim",
    label: t("Denetim kayıtları"),
    icon: <FileClock />,
    permission: "audit.view",
    group: t("Yönetim"),
  },
  {
    to: "destek-erisimi",
    label: t("Destek erişimi"),
    icon: <LockKeyholeOpen />,
    permission: ["settings.edit", "audit.view"],
    group: t("Yönetim"),
  },
  {
    to: "veri-kopyasi",
    label: t("Veri kopyası"),
    icon: <CloudDownload />,
    owner: true,
    group: t("Yönetim"),
  },
  { to: "destek", label: t("Destek"), icon: <Headphones /> },
];

/** The firm's package does not contain this page. */
export const pageClosed = (panel: Pick<PanelState, "features">, page: string) => {
  const feature = pageFeature(page);
  return feature !== undefined && !panel.features.has(feature);
};

/** The menu of a person with these permissions; also what the role editor previews. */
export const visibleNav = (panel: Pick<PanelState, "features" | "permissions" | "isOwner">) =>
  NAV.filter(
    (n) =>
      // IBAN requests are decided in Onay kutusu, also in a package without flows.
      (!pageClosed(panel, n.to) ||
        (n.to === "onaylar" && panel.permissions.has("employees.payroll.edit"))) &&
      (!n.permission || [n.permission].flat().some((k) => panel.permissions.has(k))) &&
      (!n.owner || panel.isOwner),
  );
