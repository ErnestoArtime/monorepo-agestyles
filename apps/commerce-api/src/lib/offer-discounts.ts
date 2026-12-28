import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  PriceListStatus,
  PriceListType,
} from "@medusajs/framework/utils";
import { deletePriceListsWorkflow } from "@medusajs/medusa/core-flows";
import { createSellerPriceListsWorkflow, updateOffersWorkflow } from "@mercurjs/core/workflows";
import type { OfferDiscount, OfferSale } from "@agestyles/domain/discounts" with {
  "resolution-mode": "import",
};
import {
  basePrice,
  CURRENCY,
  quantityPrices,
  withTiers,
  type OfferPrice,
} from "./product-sale-rules";
import { clearCatalogCache } from "./storefront-catalog";

/**
 * AG-225: sales with dates and quantity prices of a store's offers, with nothing of our own to
 * charge them. A sale is a Medusa price list (`sale`, with dates) linked to the store whose price
 * carries the `offer_id` rule every Mercur offer price has; a quantity price is one more price of
 * the offer with `min_quantity`. Medusa picks the lowest one that applies whenever it prices the
 * catalog or a cart, so orders, commissions and reports get the amount from there.
 */
type Scope = Pick<MedusaContainer, "resolve">;
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Record<string, any>[] }>;
};
type Sale = OfferSale & { offer_id: string; list_id: string };
export type DiscountRow = OfferDiscount & {
  product_id: string;
  variant_id: string;
  prices: OfferPrice[];
  /** Every sale of the offer that has not ended: a new one replaces them. */
  list_ids: string[];
};

const loadRules = () => import("@agestyles/domain/discounts");
const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
const iso = (value: string | Date) => new Date(value).toISOString();

/** Sales running or still to start, of the whole marketplace or of some price sets. */
export async function currentSales(scope: Scope, priceSetIds?: string[]): Promise<Sale[]> {
  if (priceSetIds && !priceSetIds.length) return [];
  const { data } = await graphOf(scope).graph({
    entity: "price_list",
    fields: [
      "id",
      "starts_at",
      "ends_at",
      "metadata",
      "prices.amount",
      "prices.currency_code",
      "prices.price_rules.attribute",
      "prices.price_rules.value",
    ],
    filters: {
      status: PriceListStatus.ACTIVE,
      type: PriceListType.SALE,
      ends_at: { $gt: new Date() },
      ...(priceSetIds ? { prices: { price_set_id: priceSetIds } } : {}),
    },
  });
  return data.flatMap((list) => {
    const price = (list.prices ?? [])[0];
    const offerId = price?.price_rules?.find(
      (rule: { attribute: string }) => rule.attribute === "offer_id",
    )?.value;
    const before = Number(list.metadata?.normal_price);
    // Only the lists made here: one sale of one offer, with the price it had.
    if (!offerId || price.currency_code !== CURRENCY || !(before > 0)) return [];
    return [
      {
        list_id: list.id as string,
        offer_id: offerId as string,
        amount: Number(price.amount),
        before,
        starts_at: list.starts_at ? iso(list.starts_at) : null,
        ends_at: iso(list.ends_at),
        ...(list.metadata?.hide_end === true ? { hide_end: true as const } : {}),
      },
    ];
  });
}

/** Normal price, sale and quantity prices of some offers; those without a price are left out. */
export async function readDiscounts(
  scope: Scope,
  filters: { product_id?: string; seller_id?: string; id?: string[] },
): Promise<DiscountRow[]> {
  const { data: offers } = await graphOf(scope).graph({
    entity: "offer",
    fields: [
      "id",
      "product_id",
      "variant_id",
      "product_variant.price_set.id",
      "prices.id",
      "prices.amount",
      "prices.currency_code",
      "prices.min_quantity",
      "prices.max_quantity",
      "prices.price_rules.attribute",
      "prices.price_rules.value",
    ],
    filters,
  });
  const sets = offers.map((offer) => offer.product_variant?.price_set?.id).filter(Boolean);
  const [{ saleIsLive }, sales] = await Promise.all([
    loadRules(),
    currentSales(scope, [...new Set(sets as string[])]),
  ]);
  return offers.flatMap((offer) => {
    const prices = ((offer.prices ?? []) as OfferPrice[]).filter(Boolean);
    const base = basePrice(prices);
    if (!base) return [];
    // The running one first, then the next to start.
    const own = sales
      .filter((sale) => sale.offer_id === offer.id)
      .sort(
        (a, b) =>
          Number(saleIsLive(b)) - Number(saleIsLive(a)) ||
          (a.starts_at ?? "").localeCompare(b.starts_at ?? ""),
      );
    const sale = own[0];
    return [
      {
        offer_id: offer.id,
        product_id: offer.product_id,
        variant_id: offer.variant_id,
        price: Number(base.amount),
        sale: sale
          ? {
              amount: sale.amount,
              before: sale.before,
              starts_at: sale.starts_at,
              ends_at: sale.ends_at,
              ...(sale.hide_end ? { hide_end: true as const } : {}),
            }
          : null,
        tiers: quantityPrices(prices).map((price) => ({
          min_quantity: Number(price.min_quantity),
          amount: Number(price.amount),
        })),
        prices,
        list_ids: own.map(({ list_id }) => list_id),
      },
    ];
  });
}

/** The same of one product, as its store sees it. */
export async function productDiscounts(scope: Scope, sellerId: string, productId: string) {
  const rows = await readDiscounts(scope, { product_id: productId, seller_id: sellerId });
  return rows.map(({ variant_id, offer_id, price, sale, tiers }) => ({
    variant_id,
    offer_id,
    price,
    sale,
    tiers,
  }));
}

/** What buyers may know: nothing about a sale that has not started, nor its internal ids. */
export async function publicDiscounts(
  scope: Scope,
  filters: { product_id?: string; id?: string[] },
): Promise<OfferDiscount[]> {
  const { saleIsLive } = await loadRules();
  return (await readDiscounts(scope, filters)).flatMap(({ offer_id, price, sale, tiers }) => {
    const live = sale && saleIsLive(sale) ? sale : null;
    return live || tiers.length ? [{ offer_id, price, sale: live, tiers }] : [];
  });
}

export type DiscountChange =
  | {
      action: "sale";
      variant_ids: string[];
      amount?: number;
      percent?: number;
      starts_on?: string;
      ends_on?: string;
      hide_end?: boolean;
    }
  | { action: "end_sale"; variant_ids: string[] }
  | {
      action: "tiers";
      variant_ids: string[];
      tiers: { min_quantity: number; amount?: number; percent?: number }[];
    };

/** Applies one change to some variants of the store's own product. A repeated tap changes nothing. */
export async function changeDiscounts(
  scope: Scope,
  actor: { sellerId: string; memberId: string },
  productId: string,
  change: DiscountChange,
) {
  const container = scope as MedusaContainer;
  const rules = await loadRules();
  try {
    await scope.resolve(Modules.LOCKING).execute(
      // The same lock as the normal price: neither may change while the other is checked.
      `agestyles-sale:${actor.sellerId}:${productId}`,
      async () => {
        const all = await readDiscounts(scope, {
          product_id: productId,
          seller_id: actor.sellerId,
        });
        const rows = [...new Set(change.variant_ids)].map((id) => {
          const row = all.find(({ variant_id }) => variant_id === id);
          if (!row) throw new rules.DiscountError("Pon primero el precio normal de la variante.");
          return row;
        });
        const lists = rows.flatMap(({ list_ids }) => list_ids);
        if (change.action === "tiers") {
          const offers = rows.map((row) => ({
            id: row.offer_id,
            prices: withTiers(row.prices, rules.parseTiers(change.tiers, row.price)),
          }));
          await updateOffersWorkflow(container).run({
            input: { offers, updated_by: actor.memberId } as never,
          });
        } else {
          if (change.action === "sale") {
            const period = rules.parseSalePeriod(change);
            const data = rows.map((row) => {
              // Replacing a sale keeps the price it started from: raising it first gains nothing.
              const normal = Math.min(row.price, row.sale?.before ?? row.price);
              return {
                title: "Rebaja",
                description: "Rebaja de una oferta, creada desde Negocio",
                type: PriceListType.SALE,
                status: PriceListStatus.ACTIVE,
                ...(period.starts_at ? { starts_at: period.starts_at } : {}),
                ends_at: period.ends_at,
                metadata: { normal_price: normal, ...(change.hide_end ? { hide_end: true } : {}) },
                prices: [
                  {
                    variant_id: row.variant_id,
                    amount: rules.parseReducedPrice(change, normal),
                    currency_code: CURRENCY,
                    rules: { offer_id: row.offer_id },
                  },
                ],
              };
            });
            await createSellerPriceListsWorkflow(container).run({
              input: { seller_id: actor.sellerId, price_lists_data: data } as never,
            });
          }
          // After creating the new one, so the price never goes back to normal in between.
          if (lists.length)
            await deletePriceListsWorkflow(container).run({ input: { ids: lists } });
        }
        clearCatalogCache();
      },
      { timeout: 30 },
    );
  } catch (error) {
    if (error instanceof rules.DiscountError)
      throw new MedusaError(MedusaError.Types.INVALID_DATA, error.message);
    throw error;
  }
}
