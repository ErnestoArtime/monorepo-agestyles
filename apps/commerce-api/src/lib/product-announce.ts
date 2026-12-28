import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import type { AnnounceItem } from "@agestyles/ai-studio";
import { publicDiscounts } from "./offer-discounts";
import { lowestPrice } from "./product-aids-rules";
import type { OfferPrice } from "./product-sale-rules";
import { readStoreCurrency } from "./store-currency";

type OfferRow = {
  id: string;
  product_id: string;
  prices?: OfferPrice[] | null;
  product?: {
    title: string;
    description?: string | null;
    handle?: string | null;
    status?: string;
  } | null;
};

/** Shared links go to this address, which shows the product's photo and price in the chat. */
const LINKS = "https://catalogo.eav-labs.com";

/**
 * Name, price and link of products this store sells, for «Texto para anunciar» (AG-228). The
 * price is the offer's, in USD and in CUP with the store's own rate, exactly as Tienda shows it.
 */
export async function announceItems(
  scope: Pick<MedusaContainer, "resolve">,
  sellerId: string,
  productIds: string[],
): Promise<AnnounceItem[]> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as {
    graph(input: {
      entity: string;
      fields: string[];
      filters: Record<string, unknown>;
    }): Promise<{ data: unknown[] }>;
  };
  const [{ data }, currency, { priceLines }, reduced] = await Promise.all([
    query.graph({
      entity: "offer",
      fields: [
        "id",
        "product_id",
        "product.title",
        "product.description",
        "product.handle",
        "product.status",
        "prices.id",
        "prices.amount",
        "prices.currency_code",
        "prices.min_quantity",
        "prices.max_quantity",
        "prices.price_rules.attribute",
        "prices.price_rules.value",
      ],
      filters: { seller_id: sellerId, product_id: productIds },
    }),
    readStoreCurrency(scope, sellerId),
    import("@agestyles/domain/currency"),
    // What Tienda charges today, also with a sale running (AG-225).
    Promise.all(productIds.map((id) => publicDiscounts(scope, { product_id: id }))),
  ]);
  const sales = new Map(
    reduced
      .flat()
      .flatMap(({ offer_id, sale }) => (sale ? [[offer_id, sale.amount] as const] : [])),
  );
  return productIds.map((id) => {
    const offers = (data as OfferRow[]).filter((offer) => offer.product_id === id);
    const product = offers[0]?.product;
    if (!product) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado en esta tienda.");
    }
    if (product.status !== "published" || !product.handle) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `«${product.title}» no está publicado: su enlace no se abriría.`,
      );
    }
    const lowest = lowestPrice(offers, sales);
    const lines = priceLines(
      lowest?.usd,
      "usd",
      currency.effective?.rate,
      currency.settings.rounding,
      // A fixed CUP price is that of the normal price.
      lowest && !sales.has(lowest.offerId)
        ? currency.settings.cup_prices?.[lowest.offerId]
        : undefined,
    );
    return {
      title: product.title,
      description: product.description,
      price: lines
        ? `${lowest!.from ? "Desde" : "Precio:"} ${[lines.primary, lines.secondary && `(${lines.secondary})`].filter(Boolean).join(" ")}`
        : null,
      link: `${LINKS}/productos/${encodeURIComponent(product.handle)}`,
    };
  });
}
