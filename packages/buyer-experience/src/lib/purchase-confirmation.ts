import type { DeviceOrder } from "./device-orders";

// A deep link alone is not evidence of a successful checkout. The local receipt supports guests
// and remains in memory, scoped to the customer (or guest) who completed the purchase.
type PlacedOrder = { display_id?: number | null; seller?: { id: string } | null };
/** What the buyer owes and how they get it, for whoever has no account to look it up. */
export type PurchaseSummary = {
  total: number;
  currency: string;
  pickup: boolean;
  /** The stores whose part is picked up there. */
  pickups?: string[];
  email?: string | null;
};
type Receipt = {
  id: string;
  stores: number;
  customerId: string | null;
  numbers: Record<string, number>;
  summary?: PurchaseSummary;
};
let receipt: Receipt | undefined;

/**
 * After a reload, the purchase this device kept (AG-255) is as good as what was in memory: only a
 * purchase confirmed here is ever written there.
 */
export function restorePurchase({ groupId, stores, total, currency, email }: DeviceOrder) {
  const pickups = stores.flatMap(({ id, pickup }) => (pickup ? [id] : []));
  rememberPurchase(
    groupId,
    stores.length,
    null,
    stores.map(({ id, number }) => ({ display_id: number, seller: { id } })),
    total !== null && currency
      ? { total, currency, email, pickups, pickup: pickups.length === stores.length }
      : undefined,
  );
}

/** Order number of each store: the one its team sees, so both speak of the same order. */
export const orderNumbers = (orders: readonly PlacedOrder[] = []): Record<string, number> =>
  Object.fromEntries(
    orders.flatMap(({ display_id, seller }) =>
      seller?.id && typeof display_id === "number" ? [[seller.id, display_id]] : [],
    ),
  );

export function rememberPurchase(
  id: string,
  stores: number,
  customerId: string | null = null,
  orders: readonly PlacedOrder[] = [],
  summary?: PurchaseSummary,
) {
  receipt =
    id.trim() && Number.isSafeInteger(stores) && stores > 0
      ? { id, stores, customerId, numbers: orderNumbers(orders), summary }
      : undefined;
}

const receiptOf = (id: string | undefined, customerId: string | null) =>
  receipt && receipt.id === id && receipt.customerId === customerId ? receipt : undefined;

export function confirmedStoreCount(id: string | undefined, customerId: string | null = null) {
  return receiptOf(id, customerId)?.stores;
}

export function confirmedOrderNumbers(id: string | undefined, customerId: string | null = null) {
  return receiptOf(id, customerId)?.numbers ?? {};
}

export function confirmedSummary(id: string | undefined, customerId: string | null = null) {
  return receiptOf(id, customerId)?.summary;
}
