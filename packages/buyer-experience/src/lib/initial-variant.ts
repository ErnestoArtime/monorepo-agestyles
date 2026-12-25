type Offered = {
  variant_id: string;
  in_stock?: boolean;
  inventory_quantity?: number;
};

/**
 * The variant a product opens on: the one asked for, or the first that some store can sell now.
 * Opening on a sold-out size showed «Agotado» and no price while others were available (AG-161).
 */
export function initialVariant<V extends { id: string }>(
  variants: V[] | null | undefined,
  offers: Offered[] | null,
  wanted?: string,
): V | undefined {
  const sellable = new Set(
    (offers ?? [])
      .filter((offer) => offer.in_stock !== false && offer.inventory_quantity !== 0)
      .map((offer) => offer.variant_id),
  );
  return (
    variants?.find((variant) => variant.id === wanted) ??
    variants?.find((variant) => sellable.has(variant.id)) ??
    variants?.[0]
  );
}
