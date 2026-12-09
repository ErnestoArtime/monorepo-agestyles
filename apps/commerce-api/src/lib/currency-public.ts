import type { EffectiveRate } from "@agestyles/domain/currency" with {
  "resolution-mode": "import",
};

export type PublicCurrencyRates = {
  platform: {
    rate: number;
    source: string;
    updated_at: string;
    source_updated_at: string | null;
  } | null;
  /** Only stores whose rate or rounding differs from the platform's defaults. */
  stores: Record<string, { rate: number; basis: EffectiveRate["basis"]; rounding: number }>;
  /** Fixed CUP price per unit of an offer, set by its store (offer id → CUP). */
  offer_prices: Record<string, number>;
};

type Exchange = {
  rate: number;
  source: string;
  updated_at: string;
  source_updated_at: string | null;
} | null;
type SellerRow = { id: string; metadata?: Record<string, unknown> | null };

/** Pure: the public rates from the platform rate, the administration switch and the stores. */
export async function buildPublicRates(
  exchange: Exchange,
  allowStoreRates: boolean,
  sellers: SellerRow[],
): Promise<PublicCurrencyRates> {
  const rules = await import("@agestyles/domain/currency");
  const stores: PublicCurrencyRates["stores"] = {};
  const offerPrices: Record<string, number> = {};
  if (exchange) {
    for (const seller of sellers) {
      const stored = seller.metadata?.agestyles_currency;
      if (!stored) continue;
      const settings = rules.normalizeSellerCurrency(stored);
      Object.assign(offerPrices, settings.cup_prices);
      const effective = rules.effectiveRate(exchange.rate, settings, allowStoreRates);
      if (!effective) continue;
      if (
        effective.basis === "platform" &&
        settings.rounding === rules.DEFAULT_SELLER_CURRENCY.rounding
      )
        continue;
      stores[seller.id] = {
        rate: effective.rate,
        basis: effective.basis,
        rounding: settings.rounding,
      };
    }
  }
  return {
    platform: exchange
      ? {
          rate: exchange.rate,
          source: exchange.source,
          updated_at: exchange.updated_at,
          source_updated_at: exchange.source_updated_at,
        }
      : null,
    stores,
    offer_prices: offerPrices,
  };
}
