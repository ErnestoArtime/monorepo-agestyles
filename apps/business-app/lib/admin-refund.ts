import type { BusinessOrder } from "./order-details";

/**
 * What the store still has to give back after a return: what was paid less what the order is worth
 * now (AG-304). Nobody writes down when it does, so this stays on the order until the payment is
 * voided or Medusa itself has the refund.
 */
export function refundDue(order: BusinessOrder) {
  const paid = order.payment;
  if (
    !paid ||
    order.proof !== "verified" ||
    order.voided ||
    order.status === "canceled" ||
    order.total == null ||
    /refunded/.test(order.payment_status ?? "")
  )
    return null;
  const settlement = order.metadata?.agestyles_settlement as
    { currency?: string; rate?: number } | undefined;
  const cup = paid.currency_code.toLowerCase() === "cup";
  const sameCurrency = paid.currency_code.toLowerCase() === order.currency_code?.toLowerCase();
  // Pesos are worth what the buyer agreed for that order, never the rate of today.
  const rate = sameCurrency ? 1 : cup ? Number(settlement?.rate) : 0;
  if (!(rate > 0)) return null;
  const worth = Number(order.total) * rate;
  const amount = Math.round((paid.amount - worth) * (cup ? 1 : 100)) / (cup ? 1 : 100);
  // Less than that is the rounding of the change.
  return amount >= (cup ? Math.max(1, rate * 0.01) : 0.01)
    ? { amount, paid: paid.amount, currency: paid.currency_code }
    : null;
}
