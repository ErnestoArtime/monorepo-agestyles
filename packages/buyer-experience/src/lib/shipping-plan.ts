export type QuoteOption = {
  id: string;
  amount?: number | null;
  delivery_unavailable?: string | null;
  insufficient_inventory?: boolean;
};

export function shippingOptionAvailable(option: QuoteOption) {
  return !option.delivery_unavailable && option.insufficient_inventory !== true;
}

export function shippingPlan(
  quote: {
    key: string;
    revision: number;
    sellerIds: unknown;
    options: Record<string, QuoteOption[]>;
  } | null,
  key: string,
  revision: number,
  selected: Record<string, string>,
) {
  if (!quote || quote.key !== key || quote.revision !== revision) return null;
  if (!Array.isArray(quote.sellerIds) || !quote.sellerIds.length) return null;
  const plan: QuoteOption[] = [];
  for (const sellerId of new Set<unknown>(quote.sellerIds)) {
    if (typeof sellerId !== "string" || !sellerId || !Object.hasOwn(quote.options, sellerId)) {
      return null;
    }
    const options = quote.options[sellerId];
    const option = Array.isArray(options)
      ? options.find((item) => item.id === selected[sellerId] && shippingOptionAvailable(item))
      : undefined;
    if (!option) return null;
    plan.push(option);
  }
  return plan;
}
