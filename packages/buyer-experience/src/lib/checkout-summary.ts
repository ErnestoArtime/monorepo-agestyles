export function checkoutAmounts(
  cart: {
    item_subtotal?: number | null;
    item_total?: number | null;
    shipping_total?: number | null;
    total?: number | null;
  },
  shippingCommitted: boolean,
  /** Price of the chosen option of each store; empty while a store is missing. */
  selectedAmounts: readonly (number | null | undefined)[],
) {
  const subtotal = cart.item_subtotal ?? cart.item_total ?? undefined;
  const shippingKnown =
    shippingCommitted &&
    selectedAmounts.length > 0 &&
    selectedAmounts.every((amount) => typeof amount === "number" && Number.isFinite(amount)) &&
    typeof cart.shipping_total === "number" &&
    Number.isFinite(cart.shipping_total);
  // Chosen but not saved yet: the options' own prices, so the summary answers at once. The total
  // still waits for the server, which applies discounts and taxes.
  const chosen =
    selectedAmounts.length > 0 &&
    selectedAmounts.every((amount) => typeof amount === "number" && Number.isFinite(amount))
      ? selectedAmounts.reduce<number>((sum, amount) => sum + (amount ?? 0), 0)
      : undefined;
  return {
    subtotal,
    shipping: shippingKnown
      ? (cart.shipping_total ?? undefined)
      : shippingCommitted
        ? undefined
        : chosen,
    total:
      shippingKnown && typeof cart.total === "number" && Number.isFinite(cart.total)
        ? cart.total
        : undefined,
  };
}
