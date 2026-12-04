/**
 * Format a price amount with currency code
 * Note: Medusa stores prices in major units (e.g., dollars, euros)
 * so no conversion is needed
 */
export function formatPrice(amount: number | undefined, currencyCode: string | undefined): string {
  if (amount === undefined || !currencyCode) {
    return "N/A";
  }

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currencyCode.toUpperCase(),
  }).format(amount);
}

/**
 * What one cart line costs. Medusa computes `subtotal`/`total` per line, but a cart that comes
 * back from some steps without them showed «$0.00» on every line while the cart total was right;
 * the unit price times the quantity is the same amount before discounts.
 */
export function lineAmount(
  item: { subtotal?: unknown; total?: unknown; unit_price?: unknown; quantity?: unknown },
  field: "subtotal" | "total" = "subtotal",
): number {
  const computed = Number(item[field]);
  if (Number.isFinite(computed) && computed > 0) return computed;
  const unit = Number(item.unit_price);
  const quantity = Number(item.quantity);
  return Number.isFinite(unit) && Number.isFinite(quantity) ? unit * quantity : 0;
}
