import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import { updateStoresWorkflow } from "@medusajs/medusa/core-flows";
import type { EffectiveRate, SellerCurrencySettings } from "@agestyles/domain/currency" with {
  "resolution-mode": "import",
};
import { readExchangeRate } from "./exchange-rate";
import { buildPublicRates } from "./currency-public";
import { basePrice, type OfferPrice } from "./product-sale-rules";

/**
 * AG-78: two currencies. The platform rate is the one of AG-54; a store may follow it with an
 * adjustment or fix its own inside a safety band, if the administration allows it. Everything
 * lives in metadata (seller `agestyles_currency`, base store `agestyles_currency_admin`).
 */
const SELLER_KEY = "agestyles_currency";
const ADMIN_KEY = "agestyles_currency_admin";

type Scope = Pick<MedusaContainer, "resolve">;
type Row = Record<string, unknown> & { id: string; metadata?: Record<string, unknown> | null };
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: unknown[] }>;
};
const graph = (scope: Scope) => scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
const domain = () => import("@agestyles/domain/currency");

async function baseStore(scope: Scope): Promise<Row> {
  const { data } = await graph(scope).graph({ entity: "store", fields: ["id", "metadata"] });
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Base store not found.");
  return data[0] as Row;
}

async function sellerRows(scope: Scope, ids?: string[]): Promise<Row[]> {
  const { data } = await graph(scope).graph({
    entity: "seller",
    fields: ["id", "metadata"],
    ...(ids ? { filters: { id: ids } } : {}),
  });
  return data as Row[];
}

export type CurrencyAdminSettings = { allow_store_rates: boolean };

export async function readCurrencyAdmin(scope: Scope): Promise<CurrencyAdminSettings> {
  const stored = (await baseStore(scope)).metadata?.[ADMIN_KEY] as
    Partial<CurrencyAdminSettings> | undefined;
  return { allow_store_rates: stored?.allow_store_rates !== false };
}

export async function writeCurrencyAdmin(
  scope: Scope,
  body: unknown,
): Promise<CurrencyAdminSettings> {
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (typeof input.allow_store_rates !== "boolean") {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Indica si las tiendas pueden fijar su tasa.",
    );
  }
  const store = await baseStore(scope);
  const settings = { allow_store_rates: input.allow_store_rates };
  await updateStoresWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: store.id },
      update: { metadata: { ...(store.metadata ?? {}), [ADMIN_KEY]: settings } },
    },
  });
  return settings;
}

const platformRate = async (scope: Scope) =>
  (await readExchangeRate(scope as MedusaContainer))?.rate ?? null;

export type StoreCurrencyView = {
  platform_rate: number | null;
  allow_store_rates: boolean;
  settings: SellerCurrencySettings;
  effective: EffectiveRate | null;
  band_pct: number;
};

export async function readStoreCurrency(
  scope: Scope,
  sellerId: string,
): Promise<StoreCurrencyView> {
  const [rules, admin, rate, [seller]] = await Promise.all([
    domain(),
    readCurrencyAdmin(scope),
    platformRate(scope),
    sellerRows(scope, [sellerId]),
  ]);
  if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  const settings = rules.normalizeSellerCurrency(seller.metadata?.[SELLER_KEY]);
  return {
    platform_rate: rate,
    allow_store_rates: admin.allow_store_rates,
    settings,
    effective: rules.effectiveRate(rate, settings, admin.allow_store_rates),
    band_pct: rules.RATE_BAND_PCT,
  };
}

export async function writeStoreCurrency(
  scope: Scope,
  sellerId: string,
  body: unknown,
): Promise<StoreCurrencyView> {
  const [rules, admin, rate, [seller]] = await Promise.all([
    domain(),
    readCurrencyAdmin(scope),
    platformRate(scope),
    sellerRows(scope, [sellerId]),
  ]);
  if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Store not found.");
  const checked = rules.validateSellerCurrency(
    (body && typeof body === "object" ? body : {}) as Partial<SellerCurrencySettings>,
    rate,
    admin.allow_store_rates,
  );
  if (!checked.ok) throw new MedusaError(MedusaError.Types.INVALID_DATA, checked.error);
  // The fixed CUP prices of offers are edited apart; saving the rate keeps them.
  const cupPrices = rules.normalizeSellerCurrency(seller.metadata?.[SELLER_KEY]).cup_prices ?? {};
  await updateSellersWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: sellerId },
      update: {
        metadata: {
          ...(seller.metadata ?? {}),
          [SELLER_KEY]: { ...checked.settings, cup_prices: cupPrices },
        },
      },
    },
  });
  return readStoreCurrency(scope, sellerId);
}

export type OfferCupRow = {
  offer_id: string;
  product_id: string | null;
  title: string;
  thumbnail: string | null;
  variant: string | null;
  usd: number | null;
  cup_price: number | null;
};

/** The store's offers with their USD price and fixed CUP price (AG-78, `cup_price`). */
export async function listOfferCupPrices(scope: Scope, sellerId: string): Promise<OfferCupRow[]> {
  const [rules, [seller], { data }] = await Promise.all([
    domain(),
    sellerRows(scope, [sellerId]),
    graph(scope).graph({
      entity: "offer",
      fields: [
        "id",
        "product_id",
        "product.title",
        "product.thumbnail",
        "product_variant.title",
        "prices.amount",
        "prices.currency_code",
        "prices.min_quantity",
        "prices.max_quantity",
        "prices.price_rules.attribute",
      ],
      filters: { seller_id: sellerId },
    }),
  ]);
  const fixed = rules.normalizeSellerCurrency(seller?.metadata?.[SELLER_KEY]).cup_prices ?? {};
  return (
    data as {
      id: string;
      product_id?: string | null;
      product?: { title?: string; thumbnail?: string | null } | null;
      product_variant?: { title?: string } | null;
      prices?: OfferPrice[];
    }[]
  ).map((offer) => {
    const usd = basePrice(offer.prices ?? []);
    return {
      offer_id: offer.id,
      product_id: offer.product_id ?? null,
      title: offer.product?.title ?? "Producto",
      thumbnail: offer.product?.thumbnail ?? null,
      variant: offer.product_variant?.title ?? null,
      usd: usd ? Number(usd.amount) : null,
      cup_price: fixed[offer.id] ?? null,
    };
  });
}

/**
 * Sets or clears (null) the fixed CUP price of the store's own offers, all of them or none
 * (AG-250): saving one by one wrote over each other.
 */
export async function setOfferCupPrices(
  scope: Scope,
  sellerId: string,
  prices: { offer_id: unknown; cup_price: unknown }[],
): Promise<OfferCupRow[]> {
  const rules = await domain();
  const invalid = (message: string) => new MedusaError(MedusaError.Types.INVALID_DATA, message);
  if (!prices.length || prices.length > rules.MAX_CUP_PRICES) throw invalid("Elige el artículo.");
  await scope.resolve(Modules.LOCKING).execute(
    `agestyles-cup-prices:${sellerId}`,
    async () => {
      const own = new Set((await listOfferCupPrices(scope, sellerId)).map((row) => row.offer_id));
      const [seller] = await sellerRows(scope, [sellerId]);
      const stored = rules.normalizeSellerCurrency(seller?.metadata?.[SELLER_KEY]);
      const next = { ...(stored.cup_prices ?? {}) };
      for (const { offer_id: id, cup_price: price } of prices) {
        if (typeof id !== "string" || !id) throw invalid("Elige el artículo.");
        if (!own.has(id))
          throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ese artículo no es de tu tienda.");
        if (price === null || price === "") {
          delete next[id];
          continue;
        }
        const value = Math.round(
          Number(typeof price === "string" ? price.replace(",", ".") : price),
        );
        if (!(value >= 1 && value <= rules.MAX_CUP_PRICE))
          throw invalid(`El precio en CUP debe estar entre 1 y ${rules.MAX_CUP_PRICE}.`);
        next[id] = value;
      }
      if (Object.keys(next).length > rules.MAX_CUP_PRICES)
        throw invalid(`Puedes fijar hasta ${rules.MAX_CUP_PRICES} precios en CUP.`);
      await updateSellersWorkflow(scope as MedusaContainer).run({
        input: {
          selector: { id: sellerId },
          update: {
            metadata: {
              ...(seller?.metadata ?? {}),
              [SELLER_KEY]: { ...stored, cup_prices: next },
            },
          },
        },
      });
    },
    { timeout: 15 },
  );
  return listOfferCupPrices(scope, sellerId);
}

export type { PublicCurrencyRates } from "./currency-public";

/** What the buyer apps need to show prices in CUP: the platform rate and each store's own. */
export async function publicCurrencyRates(scope: Scope) {
  const [admin, exchange, sellers] = await Promise.all([
    readCurrencyAdmin(scope),
    readExchangeRate(scope as MedusaContainer),
    sellerRows(scope),
  ]);
  return buildPublicRates(exchange, admin.allow_store_rates, sellers);
}
