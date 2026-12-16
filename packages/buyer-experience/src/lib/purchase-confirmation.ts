// A deep link alone is not evidence of a successful checkout. The local receipt supports guests
// and remains in memory, scoped to the customer (or guest) who completed the purchase.
let receipt: { id: string; stores: number; customerId: string | null } | undefined;

export function rememberPurchase(id: string, stores: number, customerId: string | null = null) {
  receipt =
    id.trim() && Number.isSafeInteger(stores) && stores > 0
      ? { id, stores, customerId }
      : undefined;
}

export function confirmedStoreCount(id: string | undefined, customerId: string | null = null) {
  return receipt && receipt.id === id && receipt.customerId === customerId
    ? receipt.stores
    : undefined;
}
