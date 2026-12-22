export type Audience = "all" | "departments" | "locations" | "employees";

export const AUDIENCES: Record<Audience, { label: string; empty: string; unit: string }> = {
  all: { label: "Tüm firma", empty: "", unit: "" },
  departments: { label: "Seçili bölümler", empty: "Henüz bölüm yok.", unit: "bölüm" },
  locations: { label: "Seçili lokasyonlar", empty: "Henüz lokasyon yok.", unit: "lokasyon" },
  employees: { label: "Seçili kişiler", empty: "Görebildiğiniz personel yok.", unit: "kişi" },
};

/** Short text for a list row: "Tüm firma", "2 bölüm"; no targets left means nobody sees it. */
export function audienceText(audience: Audience, count: number): string {
  if (audience === "all") return AUDIENCES.all.label;
  return count === 0 ? "Hedefi kalmadı, kimse görmüyor" : `${count} ${AUDIENCES[audience].unit}`;
}

export function matches(name: string, search: string): boolean {
  return name.toLocaleLowerCase("tr").includes(search.trim().toLocaleLowerCase("tr"));
}
