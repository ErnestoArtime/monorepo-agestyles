import type { StoreClient } from "./transport";

export {
  priceLines,
  cupToCharge,
  fixedCupFor,
  type DisplayCurrency,
} from "@agestyles/domain/currency";

/** Public rates (AG-78): the platform's and the effective one of stores that have their own. */
export type CurrencyRates = {
  platform: {
    rate: number;
    source: string;
    updated_at: string;
    source_updated_at: string | null;
  } | null;
  stores: Record<
    string,
    { rate: number; basis: "platform" | "platform_adjusted" | "store"; rounding: number }
  >;
  /** Fixed CUP price per unit of an offer, set by its store (offer id → CUP). */
  offer_prices?: Record<string, number>;
};

export async function getCurrencyRates(client: StoreClient): Promise<CurrencyRates | null> {
  try {
    return await client.fetch<CurrencyRates>("/store/agestyles/currency-rates");
  } catch {
    return null;
  }
}
