/**
 * Format a price amount with currency code
 * Note: Medusa stores prices in major units (e.g., dollars, euros)
 * so no conversion is needed
 */
// Reusing ICU formatters avoids allocating one for each row and each animation frame.
const FORMATTER_LIMIT = 16;
const formatters = new Map<string, Intl.NumberFormat>();

function priceFormatter(currency: string) {
  const existing = formatters.get(currency);
  if (existing) return existing;
  const formatter = new Intl.NumberFormat("es-ES", {
    style: "currency",
    currencyDisplay: "code",
    currency,
  });
  if (formatters.size >= FORMATTER_LIMIT) {
    const oldest = formatters.keys().next().value;
    if (oldest !== undefined) formatters.delete(oldest);
  }
  formatters.set(currency, formatter);
  return formatter;
}

export function formatPrice(amount: number | undefined, currencyCode: string | undefined): string {
  if (amount === undefined || !currencyCode) {
    return "—";
  }

  return priceFormatter(currencyCode.toUpperCase()).format(amount);
}

/**
 * What one cart line costs. Medusa computes `subtotal`/`total` per line, but a cart that comes
 * back from some steps without them showed «$0.00» on every line while the cart total was right;
 * the unit price times the quantity is the same amount before discounts.
 */
export function lineAmount(
  item: {
    subtotal?: unknown;
    total?: unknown;
    unit_price?: unknown;
    quantity?: unknown;
  },
  field: "subtotal" | "total" = "subtotal",
): number {
  const computed = Number(item[field]);
  if (Number.isFinite(computed) && computed > 0) return computed;
  const unit = Number(item.unit_price);
  const quantity = Number(item.quantity);
  return Number.isFinite(unit) && Number.isFinite(quantity) ? unit * quantity : 0;
}
