import { type CardExport, type CouponInput, TERMS_VERSION } from "@motivera/shared";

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

/** What we read of a Polar subscription, from a webhook or an API answer. */
export interface PolarSubscriptionData {
  id?: string;
  status?: string;
  product_id?: string;
  seats?: number | null;
  current_period_end?: string | null;
  cancel_at_period_end?: boolean;
  discount_id?: string | null;
  /** What starts with the next renewal. */
  pending_update?: { seats?: number | null } | null;
  modified_at?: string | null;
  created_at?: string;
  metadata?: Record<string, unknown>;
  customer?: { external_id?: string | null };
}

/** A payment as HQ sees it: no name, address or card of the customer. Amounts in kuruş, tax included. */
export interface CardOrder {
  id: string;
  at: string;
  status: string;
  reason: string;
  amount: number;
  refunded: number;
  invoice: string | null;
  /** When Polar charges the card again after a failure; null when it does not. */
  retryAt: string | null;
}

export interface CardBilling {
  orders: CardOrder[];
  /** The bank's word for the last failed charge of an open payment; "unknown" when Polar gives none. */
  declined: string | null;
  /** What the firm answered in Polar when it canceled by itself. */
  leaving: { reason: string | null; comment: string | null } | null;
}

/** An answer other than 2xx. The message names the call and the fields, never the data. */
export class PolarError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/**
 * When a new seat count starts and is paid. prorate: now, the difference on the next invoice; invoice: now, the
 * difference charged at once; next_period: from the next renewal; keep: the count stays, a scheduled one is dropped.
 */
export type SeatChange = "prorate" | "invoice" | "next_period" | "keep";

/** More seats: on the next monthly invoice, but charged at once when that invoice is up to a year away. */
export const growth = (interval: "month" | "year"): SeatChange =>
  interval === "month" ? "prorate" : "invoice";

export interface Polar {
  /** Checkout session URL (expires in 24 h). The tenant id becomes the Polar customer's external id. */
  createCheckout(c: {
    productId: string;
    seats: number;
    /** The buyer can change the count on Polar's form, not below this. */
    minSeats: number;
    tenantId: string;
    email: string;
    successUrl: string;
    returnUrl: string;
    /** Origin of the page that embeds the checkout (panel); its events go only there. */
    embedOrigin: string;
    ip?: string;
    /** The firm's coupon; the buyer cannot change it. */
    discountId?: string;
  }): Promise<string>;
  /**
   * Customer portal URL (manage card, seats, cancel, invoices) for the customer that owns the
   * subscription. Not by external id: Polar reuses an existing customer when the billing e-mail is
   * already known, so that customer may carry another tenant's external id or none.
   */
  portalUrl(subscriptionId: string, returnUrl: string): Promise<string>;
  /** Sets the seat count of a seat-based subscription. */
  updateSeats(
    subscriptionId: string,
    seats: number,
    change: SeatChange,
  ): Promise<PolarSubscriptionData>;
  /** What the subscription pays per seat (kuruş; its own price, not today's) and its paid period. */
  seatPrice(
    subscriptionId: string,
  ): Promise<{ unitPrice: number | null; periodStart: string; periodEnd: string }>;
  /** Payments of the given subscriptions, newest first; the current one also tells why it fails or ends. */
  cardBilling(subscriptionIds: string[], currentId: string | null): Promise<CardBilling>;
  /** Ends the subscription after the paid period (true) or lets it go on (false). Never ends it at once. */
  setCancelAtPeriodEnd(subscriptionId: string, cancel: boolean): Promise<PolarSubscriptionData>;
  /** Returns the new discount id. It has no code, so nobody can type it at a checkout. */
  createDiscount(coupon: CouponInput): Promise<string>;
  /** The discount from the next payment on; null takes it away. */
  setDiscount(subscriptionId: string, discountId: string | null): Promise<void>;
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
  /** The newest card payments of every firm, for HQ's ledger. */
  recentOrders(): Promise<(CardOrder & { subscriptionId: string })[]>;
  /** Every card sale and finished refund between two instants; throws rather than returning a part. */
  period(from: string, to: string): Promise<CardExport>;
}

interface PolarOrder {
  id: string;
  created_at: string;
  status: string;
  billing_reason: string;
  total_amount: number;
  refunded_amount: number;
  refunded_tax_amount: number;
  invoice_number?: string | null;
  next_payment_attempt_at?: string | null;
  subscription_id: string | null;
  net_amount: number;
  tax_amount: number;
  currency: string;
  billing_name?: string | null;
  tax_id?: [string, string] | null;
}

interface PolarRefund {
  created_at: string;
  status: string;
  amount: number;
  tax_amount: number;
  currency: string;
  order_id: string;
  subscription_id: string | null;
}

/** A Polar order as HQ sees it: no name, address or card of the customer. */
const cardOrder = (o: PolarOrder): CardOrder => ({
  id: o.id,
  at: o.created_at,
  status: o.status,
  reason: o.billing_reason,
  amount: o.total_amount,
  // Polar counts the refunded tax apart.
  refunded: o.refunded_amount + o.refunded_tax_amount,
  invoice: o.invoice_number ?? null,
  retryAt: o.next_payment_attempt_at ?? null,
});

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

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetchFn(`${base}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
        // Seat prices use the 2027-01 shape (tiers, minimum_units); older versions expect seat_tiers.
        "polar-version": "2027-01",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      // Field and message of validation errors only: Polar echoes request data in `input`.
      const detail = await res
        .json()
        .then((b: unknown) =>
          Array.isArray((b as { detail?: unknown }).detail)
            ? (b as { detail: { loc?: unknown[]; msg?: string }[] }).detail
                .map((d) => `${(d.loc ?? []).join(".")}: ${d.msg}`)
                .join("; ")
            : "",
        )
        .catch(() => "");
      throw new PolarError(
        `polar ${method} ${path.split(/[/?]/)[2]}: ${res.status}${detail ? ` (${detail})` : ""}`,
        res.status,
      );
    }
    return (await res.json()) as T;
  }

  /** All pages of a list, up to 50; more than that is an error, since a part would pass for the whole. */
  async function pages<T>(path: string, done?: (item: T) => boolean): Promise<T[]> {
    const all: T[] = [];
    for (let page = 1; page <= 50; page++) {
      const { items } = await call<{ items: T[] }>("GET", `${path}&limit=100&page=${page}`);
      all.push(...items);
      if (items.length < 100 || (done && items.some(done))) return all;
    }
    throw new Error("too many pages");
  }

  return {
    async createCheckout(c) {
      const checkout = await call<{ url: string }>("POST", "/v1/checkouts/", {
        products: [c.productId],
        seats: c.seats,
        min_seats: c.minSeats,
        external_customer_id: c.tenantId,
        customer_email: c.email,
        // Copied to the order and subscription: proof of the accepted sales contract version.
        metadata: { tenant_id: c.tenantId, terms_version: TERMS_VERSION },
        success_url: c.successUrl,
        return_url: c.returnUrl,
        // Turkish checkout; needs "Localized Checkout" on in the Polar organization settings.
        locale: "tr",
        embed_origin: c.embedOrigin,
        ...(c.ip && { customer_ip_address: c.ip }),
        ...(c.discountId && { discount_id: c.discountId }),
      });
      return checkout.url;
    },

    async portalUrl(subscriptionId, returnUrl) {
      const sub = await call<{ customer_id: string }>(
        "GET",
        `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`,
      );
      // Seat-based purchases make the customer a team; its portal session needs a member, the owner.
      const owners = await call<{ items: { id: string }[] }>(
        "GET",
        `/v1/customers/${encodeURIComponent(sub.customer_id)}/members?role=owner&limit=1`,
      );
      const session = await call<{ customer_portal_url: string }>(
        "POST",
        "/v1/customer-sessions/",
        {
          customer_id: sub.customer_id,
          ...(owners.items[0] && { member_id: owners.items[0].id }),
          return_url: returnUrl,
        },
      );
      // The portal picks ?locale= first, then the customer's saved locale, then the browser.
      const url = new URL(session.customer_portal_url);
      url.searchParams.set("locale", "tr");
      return url.toString();
    },

    updateSeats(subscriptionId, seats, change) {
      return call<PolarSubscriptionData>(
        "PATCH",
        `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`,
        change === "keep" ? { pending_update: null } : { seats, proration_behavior: change },
      );
    },

    async seatPrice(subscriptionId) {
      const s = await call<{
        current_period_start: string;
        current_period_end: string;
        prices: { amount_type: string; tiers?: { tiers: { unit_amount: number }[] } }[];
      }>("GET", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`);
      const price = s.prices.find((p) => p.amount_type === "seat_based");
      return {
        unitPrice: price?.tiers?.tiers[0]?.unit_amount ?? null,
        periodStart: s.current_period_start,
        periodEnd: s.current_period_end,
      };
    },

    async recentOrders() {
      // shortcut: the newest 100 payments of all firms; page when a month holds more.
      const list = await call<{ items: PolarOrder[] }>(
        "GET",
        "/v1/orders/?limit=100&sorting=-created_at",
      );
      return list.items
        .filter((o) => o.status !== "draft" && o.subscription_id)
        .map((o) => ({ ...cardOrder(o), subscriptionId: o.subscription_id! }));
    },

    async period(from, to) {
      const window = new URLSearchParams({ created_after: from, created_before: to });
      const sold = await pages<PolarOrder>(`/v1/orders/?sorting=created_at&${window}`);
      // Refunds take no date filter: newest first until one is older than the month.
      const back = await pages<PolarRefund>(
        "/v1/refunds/?sorting=-created_at&succeeded=true",
        (r) => Date.parse(r.created_at) < Date.parse(from),
      );
      const inside = (at: string) =>
        Date.parse(at) >= Date.parse(from) && Date.parse(at) < Date.parse(to);
      const refunds = back.filter((r) => r.status === "succeeded" && inside(r.created_at));
      const orders = sold.filter(
        (o) =>
          inside(o.created_at) && ["paid", "refunded", "partially_refunded"].includes(o.status),
      );
      // A refund of an earlier month's sale still needs that invoice's number.
      const known = new Set(sold.map((o) => o.id));
      const earlier = await Promise.all(
        [...new Set(refunds.map((r) => r.order_id))]
          .filter((id) => !known.has(id))
          .map((id) => call<PolarOrder>("GET", `/v1/orders/${id}`)),
      );
      const row = (o: PolarOrder) => ({
        id: o.id,
        at: o.created_at,
        subscriptionId: o.subscription_id,
        invoice: o.invoice_number ?? null,
        billingName: o.billing_name ?? null,
        taxId: o.tax_id?.[0] ?? null,
        currency: o.currency,
        net: o.net_amount,
        tax: o.tax_amount,
        total: o.total_amount,
      });
      return {
        orders: orders.map(row),
        earlier: earlier.map(row),
        refunds: refunds.map((r) => ({
          at: r.created_at,
          orderId: r.order_id,
          subscriptionId: r.subscription_id,
          currency: r.currency,
          amount: r.amount,
          tax: r.tax_amount,
        })),
      };
    },

    async cardBilling(ids, currentId) {
      if (ids.length === 0) return { orders: [], declined: null, leaving: null };
      // shortcut: the newest 100 payments, eight years of monthly ones; page when a firm has more.
      const query = new URLSearchParams({ limit: "100", sorting: "-created_at" });
      for (const id of ids) query.append("subscription_id", id);
      const [list, sub] = await Promise.all([
        call<{ items: PolarOrder[] }>("GET", `/v1/orders/?${query}`),
        currentId
          ? call<{
              status: string;
              cancel_at_period_end: boolean;
              customer_cancellation_reason: string | null;
              customer_cancellation_comment: string | null;
            }>("GET", `/v1/subscriptions/${encodeURIComponent(currentId)}`)
          : null,
      ]);
      const orders = list.items.filter((o) => o.status !== "draft");
      const open = orders.find((o) => o.status === "pending" && o.subscription_id === currentId);
      let declined: string | null = null;
      if (open) {
        // The list is worth showing without the bank's word (the key may lack payments:read).
        const failed = await call<{ items: { decline_reason?: string | null }[] }>(
          "GET",
          `/v1/payments/?order_id=${encodeURIComponent(open.id)}&status=failed&limit=1&sorting=-created_at`,
        ).catch((err: Error) => {
          console.warn("polar: decline reason not read", err.message);
          return null;
        });
        declined = failed?.items[0] ? (failed.items[0].decline_reason ?? "unknown") : null;
        if (!failed && sub?.status === "past_due") declined = "unknown";
      }
      const ends = sub && (sub.cancel_at_period_end || sub.status === "canceled");
      return {
        orders: orders.map(cardOrder),
        declined,
        leaving:
          ends && (sub.customer_cancellation_reason || sub.customer_cancellation_comment)
            ? {
                reason: sub.customer_cancellation_reason,
                comment: sub.customer_cancellation_comment,
              }
            : null,
      };
    },

    async setCancelAtPeriodEnd(subscriptionId, cancel) {
      return call("PATCH", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
        cancel_at_period_end: cancel,
      });
    },

    async createDiscount({ name, percent, duration, months }) {
      const discount = await call<{ id: string }>("POST", "/v1/discounts/", {
        name,
        type: "percentage",
        basis_points: percent * 100,
        duration: duration === "months" ? "repeating" : duration,
        ...(duration === "months" && { duration_in_months: months }),
      });
      return discount.id;
    },

    async setDiscount(subscriptionId, discountId) {
      await call("PATCH", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
        discount_id: discountId,
      });
    },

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
