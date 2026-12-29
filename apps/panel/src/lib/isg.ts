/**
 * The longest intervals the law allows, by the workplace's hazard class (read from the official texts on
 * 2026-12-30). They are suggestions on screen; nothing is enforced by them.
 *
 * Health examination: İşyeri Hekimi ve Diğer Sağlık Personelinin Görev, Yetki, Sorumluluk ve Eğitimleri
 * Hakkında Yönetmelik, art. 9(2)(c)(3). Repeat training: Çalışanların İş Sağlığı ve Güvenliği Eğitimlerinin
 * Usul ve Esasları Hakkında Yönetmelik (RG 2026-04-02, 33212), art. 14(1).
 */
import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Hazard = "low" | "medium" | "high";

export const EXAM_YEARS: Record<Hazard, number> = { low: 5, medium: 3, high: 1 };
export const TRAINING_MONTHS: Record<Hazard, number> = { low: 36, medium: 24, high: 12 };

/** `2024-02-29` plus one year is the last day of February. */
export function addYears(date: string, years: number) {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return new Date(Date.UTC(y + years, m - 1, Math.min(d, last))).toISOString().slice(0, 10);
}

/** The firm's hazard class from its profile; undefined until read, or when the firm has not chosen one. */
export function useHazard(tenantId: string) {
  const [hazard, setHazard] = useState<Hazard>();
  useEffect(() => {
    let live = true;
    void supabase
      .from("tenant_profiles")
      .select("hazard_class")
      .eq("tenant_id", tenantId)
      .maybeSingle()
      .then(({ data }) => {
        const value = (data as { hazard_class?: string } | null)?.hazard_class;
        if (live && value && value in EXAM_YEARS) setHazard(value as Hazard);
      });
    return () => {
      live = false;
    };
  }, [tenantId]);
  return hazard;
}
