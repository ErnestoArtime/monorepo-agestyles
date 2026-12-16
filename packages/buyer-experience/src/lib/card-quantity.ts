type Line = {
  id: string;
  quantity: number;
  product_id?: string | null;
  variant?: { product_id?: string | null; product?: { id: string } | null } | null;
  metadata?: Record<string, unknown> | null;
};

/** A direct offer identifies a store and variant. Never edit a different offer of the same product. */
export function cardQuantity(
  items: readonly Line[] | null | undefined,
  productId: string,
  offerId?: string,
) {
  let quantity = 0;
  let lineId: string | undefined;
  for (const item of items ?? []) {
    const matches = offerId
      ? item.metadata?.offer_id === offerId
      : (item.product_id ?? item.variant?.product_id ?? item.variant?.product?.id) === productId;
    if (!matches || item.quantity <= 0) continue;
    lineId = quantity === 0 ? item.id : undefined;
    quantity += item.quantity;
  }
  return { quantity, lineId };
}
