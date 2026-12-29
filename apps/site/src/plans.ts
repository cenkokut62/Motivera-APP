import type { PublicPlan } from "@motivera/shared";

const URL = process.env.PLANS_URL ?? "https://api.motivera.app/v1/plans";

/** The packages HQ keeps, re-read every five minutes; a price change needs no deploy. */
export async function loadPlans(): Promise<PublicPlan[]> {
  try {
    const res = await fetch(URL, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`plans answered ${res.status}`);
    return ((await res.json()) as { plans: PublicPlan[] }).plans;
  } catch (err) {
    // At build (and in dev) there is no earlier page to keep: cards without amounts. In production a
    // throw keeps the last good page.
    const building = process.env.NEXT_PHASE === "phase-production-build";
    if (building || process.env.NODE_ENV !== "production") return [];
    throw err;
  }
}
