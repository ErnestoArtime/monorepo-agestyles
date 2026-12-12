// A deep link alone is not evidence that checkout succeeded. Keep only the last
// server receipt for this running app. After a restart, direct people to their orders.
let receipt: { id: string; stores: number } | undefined;

export function rememberPurchase(id: string, stores: number) {
  receipt = id.trim() && Number.isSafeInteger(stores) && stores > 0 ? { id, stores } : undefined;
}

export function confirmedStoreCount(id: string | undefined) {
  return receipt && receipt.id === id ? receipt.stores : undefined;
}
