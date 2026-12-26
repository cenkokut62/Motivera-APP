import { msg, t } from "@motivera/ui/i18n";
export type Audience = "all" | "departments" | "locations" | "employees";

export const AUDIENCES: Record<
  Audience,
  { label: string; empty: string; missing: string; count: string }
> = {
  all: { label: t("Tüm firma"), empty: "", missing: "", count: "" },
  departments: {
    label: t("Seçili bölümler"),
    empty: t("Henüz bölüm yok."),
    missing: t("En az bir bölüm seçin"),
    count: msg("{count} bölüm"),
  },
  locations: {
    label: t("Seçili lokasyonlar"),
    empty: t("Henüz lokasyon yok."),
    missing: t("En az bir lokasyon seçin"),
    count: msg("{count} lokasyon"),
  },
  employees: {
    label: t("Seçili kişiler"),
    empty: t("Görebildiğiniz personel yok."),
    missing: t("En az bir kişi seçin"),
    count: msg("{count} kişi"),
  },
};

/** Short text for a list row: "Tüm firma", "2 bölüm"; no targets left means nobody sees it. */
export function audienceText(audience: Audience, count: number): string {
  if (audience === "all") return AUDIENCES.all.label;
  return count === 0
    ? t("Hedefi kalmadı, kimse görmüyor")
    : t(AUDIENCES[audience].count, { count });
}

export function matches(name: string, search: string): boolean {
  return name.toLocaleLowerCase("tr").includes(search.trim().toLocaleLowerCase("tr"));
}
