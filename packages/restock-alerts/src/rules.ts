/**
 * Pure rules for «avísame cuando vuelva» (AG-164): input validation and the demand summary.
 * No Medusa imports, so it is testable with `node`.
 */

/** One account cannot flood the table: at most this many products waited for at once. */
export const MAX_PENDING_PER_CUSTOMER = 100;
export const RECENT_DAYS = 30;

export class RestockValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RestockValidationError";
  }
}

export const isProductId = (value: unknown): value is string =>
  typeof value === "string" && /^prod_[A-Za-z0-9]{8,40}$/.test(value);
export const isVariantId = (value: unknown): value is string =>
  typeof value === "string" && /^variant_[A-Za-z0-9]{8,40}$/.test(value);

export function parseRequestInput(body: unknown): { product_id: string; variant_id: string } {
  const item = (body ?? {}) as Record<string, unknown>;
  if (!isProductId(item.product_id) || !isVariantId(item.variant_id)) {
    throw new RestockValidationError("Indica el producto y la opción que esperas.");
  }
  return { product_id: item.product_id, variant_id: item.variant_id };
}

/**
 * What a store chose for a sold-out product: `shown` keeps it in the lists with the alert,
 * `alerts` only offers the alert on its page and `off` nothing.
 */
export type WatchMode = "shown" | "alerts" | "off";

/** Apps from before AG-256 only send `enabled`, and for them on meant «kept on show». */
export function parseWatchInput(body: unknown): { product_id: string; mode: WatchMode } {
  const item = (body ?? {}) as Record<string, unknown>;
  if (!isProductId(item.product_id) || typeof item.enabled !== "boolean") {
    throw new RestockValidationError("Indica el producto y si se ofrece el aviso.");
  }
  return {
    product_id: item.product_id,
    mode: !item.enabled ? "off" : item.shown === false ? "alerts" : "shown",
  };
}

/**
 * The alert when the store said nothing: on for what can come back, several sizes or a product
 * that once had more than one unit. A single piece will not, so its page shows similar ones.
 */
export const alertsByDefault = (sizes: number, hadSeveralUnits: boolean) =>
  sizes > 1 || hadSeveralUnits;

export type RestockRequestRecord = {
  id: string;
  product_id: string;
  variant_id: string;
  customer_id: string;
  notified_at: Date | string | null;
  canceled_at: Date | string | null;
  created_at: Date | string;
};

export type ProductDemand = {
  product_id: string;
  /** Different customers waiting now. */
  waiting: number;
  /** Different customers who ever asked, also those already told or who changed their mind. */
  total: number;
  /** Different customers who asked in the last 30 days. */
  recent: number;
  last_request_at: string;
  /** Customers waiting for each option (size, colour), the most wanted first. */
  variants: { variant_id: string; waiting: number }[];
};

/** How much each product is wanted, counting people and not taps; the most waited for first. */
export function summarizeDemand(
  rows: RestockRequestRecord[],
  now: Date = new Date(),
): ProductDemand[] {
  const since = now.getTime() - RECENT_DAYS * 24 * 60 * 60 * 1000;
  const products = new Map<
    string,
    {
      waiting: Set<string>;
      total: Set<string>;
      recent: Set<string>;
      last: number;
      variants: Map<string, Set<string>>;
    }
  >();
  for (const row of rows) {
    const entry = products.get(row.product_id) ?? {
      waiting: new Set<string>(),
      total: new Set<string>(),
      recent: new Set<string>(),
      last: 0,
      variants: new Map<string, Set<string>>(),
    };
    products.set(row.product_id, entry);
    const at = new Date(row.created_at).getTime();
    entry.total.add(row.customer_id);
    entry.last = Math.max(entry.last, at);
    if (at >= since) entry.recent.add(row.customer_id);
    if (row.notified_at || row.canceled_at) continue;
    entry.waiting.add(row.customer_id);
    const variant = entry.variants.get(row.variant_id) ?? new Set<string>();
    entry.variants.set(row.variant_id, variant.add(row.customer_id));
  }
  return [...products]
    .map(([product_id, entry]) => ({
      product_id,
      waiting: entry.waiting.size,
      total: entry.total.size,
      recent: entry.recent.size,
      last_request_at: new Date(entry.last).toISOString(),
      variants: [...entry.variants]
        .map(([variant_id, customers]) => ({ variant_id, waiting: customers.size }))
        .sort((a, b) => b.waiting - a.waiting),
    }))
    .sort((a, b) => b.waiting - a.waiting || b.total - a.total);
}
