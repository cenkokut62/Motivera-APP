import { type PlanInput, type PlanRecord, planFromRecord } from "@motivera/shared";
import { bffPost, supabase } from "./supabase";

export interface Plan extends PlanInput {
  id: string;
  isActive: boolean;
}

export async function loadPlans(): Promise<Plan[]> {
  // "*": the page must also open in the minutes between a deploy and its migration.
  const { data, error } = await supabase.from("plans").select("*").order("monthly_price");
  if (error) throw error;
  return ((data ?? []) as PlanRecord[])
    .map(planFromRecord)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export const QUOTAS = [
  ["storageGb", "Depolama", "GB"],
  ["smsPerMonth", "SMS", "/ ay"],
  ["flowLimit", "Akış", "adet"],
] as const;

type Answer = { id?: string; error?: string; fields?: Record<string, string> };
export const PLAN_ERRORS: Record<number, string> = {
  0: "Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.",
  401: "Oturumunuz sona erdi. Yeniden giriş yapın.",
  403: "Paketleri yönetme yetkiniz yok.",
  404: "Paket bulunamadı. Sayfayı yenileyin.",
  409: "Bu adla bir paket zaten var.",
  502: "Polar'a ulaşılamadı; değişiklik kaydedilmedi. Biraz sonra tekrar deneyin.",
  503: "Ödeme altyapısı henüz bağlı değil (Polar anahtarı eksik).",
};

export async function sendPlan(path: string, body: unknown, method: "POST" | "PUT" = "POST") {
  const { data } = await supabase.auth.getSession();
  return bffPost<Answer>(path, body, data.session?.access_token, method);
}
