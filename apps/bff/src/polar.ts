/** One Polar product of a package: one billing interval, one seat-based price in TRY. */
export interface PolarProduct {
  name: string;
  description: string | null;
  interval: "month" | "year";
  /** Per seat, kuruş. */
  seatPrice: number;
  minSeats: number;
  planId: string;
}

export interface Polar {
  /** Returns the new product id. */
  createProduct(p: PolarProduct): Promise<string>;
  /** name: the full product name (productName). price replaces the price; subscriptions keep theirs. */
  updateProduct(
    id: string,
    p: {
      name?: string;
      description?: string | null;
      price?: { seatPrice: number; minSeats: number };
      archived?: boolean;
    },
  ): Promise<void>;
}

/** Polar product name: the package name plus its interval. */
export function productName(name: string, interval: "month" | "year") {
  return `${name} (${interval === "month" ? "Aylık" : "Yıllık"})`;
}

function seatPrice(amount: number, minSeats: number) {
  return {
    amount_type: "seat_based",
    price_currency: "try",
    tiers: { type: "volume", tiers: [{ unit_amount: amount, bound: null }] },
    minimum_units: minSeats,
  };
}

/** Polar REST client; server "sandbox" targets sandbox-api.polar.sh (test cards, no real charges). */
export function createPolar(
  accessToken: string | undefined,
  server: string | undefined,
  fetchFn: typeof fetch = fetch,
): Polar | null {
  if (!accessToken) return null;
  const base = server === "sandbox" ? "https://sandbox-api.polar.sh" : "https://api.polar.sh";

  async function call<T>(method: string, path: string, body: unknown): Promise<T> {
    const res = await fetchFn(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    // Status only: Polar error bodies can echo request data.
    if (!res.ok) throw new Error(`polar ${method} ${path.split("/")[2]}: ${res.status}`);
    return (await res.json()) as T;
  }

  return {
    async createProduct(p) {
      const product = await call<{ id: string }>("POST", "/v1/products/", {
        name: productName(p.name, p.interval),
        description: p.description,
        recurring_interval: p.interval,
        prices: [seatPrice(p.seatPrice, p.minSeats)],
        metadata: { plan_id: p.planId, interval: p.interval },
      });
      return product.id;
    },

    async updateProduct(id, p) {
      await call("PATCH", `/v1/products/${id}`, {
        ...(p.name !== undefined && { name: p.name }),
        ...(p.description !== undefined && { description: p.description }),
        ...(p.price && { prices: [seatPrice(p.price.seatPrice, p.price.minSeats)] }),
        ...(p.archived !== undefined && { is_archived: p.archived }),
      });
    },
  };
}
