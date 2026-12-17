export function checkoutAmounts(
  cart: {
    item_subtotal?: number | null;
    item_total?: number | null;
    shipping_total?: number | null;
    total?: number | null;
  },
  shippingCommitted: boolean,
  selectedAmounts: readonly (number | null | undefined)[],
) {
  const subtotal = cart.item_subtotal ?? cart.item_total ?? undefined;
  const shippingKnown =
    shippingCommitted &&
    selectedAmounts.length > 0 &&
    selectedAmounts.every((amount) => typeof amount === "number" && Number.isFinite(amount)) &&
    typeof cart.shipping_total === "number" &&
    Number.isFinite(cart.shipping_total);
  return {
    subtotal,
    shipping: shippingKnown ? (cart.shipping_total ?? undefined) : undefined,
    total:
      shippingKnown && typeof cart.total === "number" && Number.isFinite(cart.total)
        ? cart.total
        : undefined,
  };
}
