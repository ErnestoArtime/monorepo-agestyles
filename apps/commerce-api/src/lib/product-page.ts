import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { readHomeDelivery } from "./home-delivery";
import { colorPhotos } from "./product-photo-colors";
import { productBrand } from "./product-brands";
import { productMeasures, readSizeGuides } from "./size-guide-rules";
import { SIZE_GUIDES_KEY } from "./size-guides";
import { paymentMethods } from "./store-payment";

const MAX_STORES = 10;

/**
 * What a product's page says beyond Medusa's own data (AG-256): the photo of each colour, its
 * measures and, for each open store that sells it, how it is received, paid and measured. Only
 * these fields leave the server, never the product's or the store's whole metadata.
 */
export async function productPage(scope: Pick<MedusaContainer, "resolve">, productId: string) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as {
    graph(input: { entity: string; fields: string[]; filters: object }): Promise<{ data: any[] }>;
  };
  const [{ data: products }, { data: offers }, brand] = await Promise.all([
    query.graph({
      entity: "product",
      fields: ["id", "metadata"],
      filters: { id: productId, status: "published" },
    }),
    query.graph({ entity: "offer", fields: ["seller_id"], filters: { product_id: productId } }),
    productBrand(scope, productId),
  ]);
  if (!products[0]) return null;
  const ids = [...new Set(offers.map((offer) => offer.seller_id))].slice(0, MAX_STORES);
  const { data: sellers } = ids.length
    ? await query.graph({
        entity: "seller",
        fields: ["id", "metadata"],
        filters: { id: ids, status: "open" },
      })
    : { data: [] };
  return {
    color_photos: colorPhotos(products[0].metadata),
    measures: productMeasures(products[0].metadata),
    brand: brand?.name ?? null,
    stores: await Promise.all(
      sellers.map(async ({ id, metadata }) => {
        const [delivery, pays] = await Promise.all([
          readHomeDelivery(scope, id),
          paymentMethods(scope, id),
        ]);
        return {
          seller_id: id as string,
          delivery: delivery.offered,
          /** In USD, only when the store charges the same everywhere. */
          delivery_price: delivery.offered ? delivery.price : null,
          delivery_note: delivery.delivery_note,
          pickup: delivery.pickup,
          pickup_area: delivery.pickup ? delivery.area : null,
          pickup_note:
            delivery.pickup && !delivery.location_public
              ? delivery.pickup_reference
                ? `Referencia aproximada · ${delivery.pickup_reference}`
                : delivery.has_whatsapp
                  ? "Coordina la recogida por WhatsApp"
                  : "Coordina la recogida con la tienda"
              : null,
          pays,
          size_guides: readSizeGuides(metadata?.[SIZE_GUIDES_KEY]),
        };
      }),
    ),
  };
}
