/** Demo seed only. Mercur 2.4.1 links every created inventory item to the first
 * seller in an offer workflow invocation. Never pass a mixed-seller batch. */
export function groupSeedOffersBySeller<T extends { seller_id: string; sku: string }>(
  offers: readonly T[],
): T[][] {
  const grouped = new Map<string, T[]>();
  const identities = new Set<string>();
  for (const offer of offers) {
    if (!offer.seller_id || !offer.sku) throw new Error("Invalid demo seed offer identity");
    const identity = JSON.stringify([offer.seller_id, offer.sku]);
    if (identities.has(identity)) throw new Error("Duplicate demo seed offer identity");
    identities.add(identity);
    const batch = grouped.get(offer.seller_id) ?? [];
    batch.push(offer);
    grouped.set(offer.seller_id, batch);
  }
  return [...grouped.values()];
}
