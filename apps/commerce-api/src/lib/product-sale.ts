import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  ProductStatus,
} from "@medusajs/framework/utils";
import {
  batchLinksWorkflow,
  deleteInventoryItemWorkflow,
  linkProductsToSalesChannelWorkflow,
  updateProductsWorkflow,
  updateProductVariantsWorkflow,
} from "@medusajs/medusa/core-flows";
import {
  createOffersWorkflow,
  linkSellersToProductWorkflow,
  updateOffersWorkflow,
} from "@mercurjs/core/workflows";
import { MercurModules } from "@mercurjs/types";
import { ARCHIVED_KEY } from "./product-lifecycle-rules";
import { saleTitle } from "./sale-title";
import { firstPublicationPatch, readPublicationEvidence } from "./product-publication";
import { clearCatalogCache } from "./storefront-catalog";
import { requireSalesContact } from "./store-info";
import { ensureStoreWarehouse } from "./store-warehouse";
import { withReceiptRestock } from "./catalog-restock";
import { recordInventoryMovementWorkflow } from "../workflows/record-inventory-movement";
import {
  availableByLocation,
  type StockLevel,
  basePrice,
  CURRENCY,
  summarizeOffers,
  unpricedDraftStock,
  withBasePrice,
  type OfferPrice as Price,
  type SaleInput,
} from "./product-sale-rules";

/**
 * Selling a product from Negocio (AG-180): the price of each variant and the first stock of those
 * that never had any. In Mercur a price belongs to the store's offer, so a product without one can
 * be published and still not be for sale: no screen created it. Later stock goes through
 * «Movimientos», never through here.
 */

type Scope = Pick<MedusaContainer, "resolve">;
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Record<string, any>[] }>;
};
type SaleVariant = {
  id: string;
  title: string;
  sku: string | null;
  offer: { id: string; sku: string; prices: Price[] } | null;
  /** Inventory item of this store: the offer's, or the one the variant already had. */
  item: { id: string; levels: StockLevel[] } | null;
};

const invalid = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
};
const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

const variantStockFields = [
  "id",
  "title",
  "sku",
  "inventory_items.inventory_item_id",
  "inventory_items.inventory.location_levels.location_id",
  "inventory_items.inventory.location_levels.stocked_quantity",
  "inventory_items.inventory.location_levels.reserved_quantity",
];

async function saleVariants(scope: Scope, sellerId: string, productId: string) {
  const graph = graphOf(scope);
  const [{ data: variants }, { data: offers }, { data: owned }] = await Promise.all([
    graph.graph({
      entity: "product_variant",
      fields: variantStockFields,
      filters: { product_id: productId },
    }),
    graph.graph({
      entity: "offer",
      fields: [
        "id",
        "sku",
        "variant_id",
        "prices.id",
        "prices.amount",
        "prices.currency_code",
        "prices.min_quantity",
        "prices.max_quantity",
        "prices.price_rules.attribute",
        "prices.price_rules.value",
        "inventory_item_link.inventory_item_id",
        "inventory_item_link.inventory_item.location_levels.location_id",
        "inventory_item_link.inventory_item.location_levels.stocked_quantity",
        "inventory_item_link.inventory_item.location_levels.reserved_quantity",
      ],
      filters: { product_id: productId, seller_id: sellerId },
    }),
    graph.graph({
      entity: "inventory_item_seller",
      fields: ["inventory_item_id"],
      filters: { seller_id: sellerId },
    }),
  ]);
  const own = new Set(owned.map((row) => row.inventory_item_id));
  return variants.map<SaleVariant>((variant) => {
    const offer = offers.find((row) => row.variant_id === variant.id);
    const offered = [offer?.inventory_item_link ?? []].flat().filter(Boolean);
    const linked = (variant.inventory_items ?? []).filter((link: any) =>
      own.has(link?.inventory_item_id),
    );
    const item =
      offered.length === 1
        ? { id: offered[0].inventory_item_id, levels: offered[0].inventory_item?.location_levels }
        : !offer && linked.length === 1
          ? { id: linked[0].inventory_item_id, levels: linked[0].inventory?.location_levels }
          : null;
    return {
      id: variant.id,
      title: variant.title,
      sku: variant.sku ?? null,
      offer: offer
        ? { id: offer.id, sku: offer.sku, prices: (offer.prices ?? []).filter(Boolean) }
        : null,
      item: item && { id: item.id, levels: (item.levels ?? []).filter(Boolean) },
    };
  });
}

/**
 * Price and units of all the store's offers, for its list of products. The public offers leave
 * out the drafts, so one with its price already saved looked as if it had none (AG-247).
 */
export async function storeOffers(scope: Scope, sellerId: string) {
  const graph = graphOf(scope);
  const [{ data: offers }, { data: locations }, { data: products }, { data: items }] =
    await Promise.all([
      graph.graph({
        entity: "offer",
        fields: [
          "product_id",
          "variant_id",
          "sku",
          "prices.amount",
          "prices.currency_code",
          "prices.min_quantity",
          "prices.max_quantity",
          "prices.price_rules.attribute",
          "prices.price_rules.value",
          "inventory_item_link.inventory_item.location_levels.location_id",
          "inventory_item_link.inventory_item.location_levels.stocked_quantity",
          "inventory_item_link.inventory_item.location_levels.reserved_quantity",
        ],
        filters: { seller_id: sellerId },
      }),
      graph.graph({
        entity: "stock_location_seller",
        fields: ["stock_location_id"],
        filters: { seller_id: sellerId },
      }),
      graph.graph({
        entity: "product_seller",
        fields: ["product_id"],
        filters: { seller_id: sellerId },
      }),
      graph.graph({
        entity: "inventory_item_seller",
        fields: ["inventory_item_id"],
        filters: { seller_id: sellerId },
      }),
    ]);
  const allowed = new Set(locations.map((row) => row.stock_location_id));
  const summary = summarizeOffers(offers as Parameters<typeof summarizeOffers>[0], allowed);
  // Stock can precede the first offer. Read all assigned variants in one batch (AG-258).
  const ids = products.map((row) => row.product_id).filter(Boolean);
  if (!ids.length || !items.length || !allowed.size) return summary;
  const { data } = await graph.graph({
    entity: "product_variant",
    fields: [...variantStockFields, "product_id", "product.status"],
    filters: { product_id: ids },
  });
  return summary.concat(
    unpricedDraftStock(
      data as Parameters<typeof unpricedDraftStock>[0],
      new Set(summary.map((row) => row.variant_id)),
      new Set(items.map((row) => row.inventory_item_id)),
      allowed,
    ),
  );
}

/** Price and stock of each variant, for the store's own product sheet. */
export async function readSale(scope: Scope, sellerId: string, productId: string) {
  const [variants, { data: locations }] = await Promise.all([
    saleVariants(scope, sellerId, productId),
    graphOf(scope).graph({
      entity: "stock_location_seller",
      fields: ["stock_location_id"],
      filters: { seller_id: sellerId },
    }),
  ]);
  const allowed = new Set(locations.map((row) => row.stock_location_id));
  return variants.map((variant) => {
    const price = variant.offer && basePrice(variant.offer.prices);
    return {
      variant_id: variant.id,
      price: price ? Number(price.amount) : null,
      // Null while the variant has no inventory: that is when the first stock can be written.
      available: variant.item
        ? Object.values(availableByLocation(variant.item.levels, allowed)).reduce(
            (sum, qty) => sum + qty,
            0,
          )
        : null,
      /** Units promised in open orders: what is ordered keeps the size it was bought with. */
      reserved: (variant.item?.levels ?? [])
        .filter((level) => allowed.has(level.location_id))
        .reduce((sum, level) => sum + Number(level.reserved_quantity ?? 0), 0),
      /** No warehouse of the store has a level of it: its first units are still to be written. */
      needs_entry: !(variant.item?.levels ?? []).some((level) => allowed.has(level.location_id)),
      // Where its stock changes from the sheet; with several warehouses that is done in Inventario.
      stock_at:
        variant.item && locations.length === 1
          ? {
              inventory_item_id: variant.item.id,
              location_id: locations[0].stock_location_id as string,
            }
          : null,
    };
  });
}

/** `label` stands for whoever is not in the store's team, such as the administration. */
type Actor = { sellerId: string; memberId: string; label?: string };

async function firstStock(
  scope: Scope,
  { sellerId, memberId, label }: Actor,
  item: { id: string; title: string; sku: string },
  location: { id: string; name: string | null },
  quantity: number,
) {
  const { data: members } = await graphOf(scope).graph({
    entity: "member",
    fields: ["email"],
    filters: { id: memberId },
  });
  // Through the history like any other entry, so stock and movements never disagree.
  const entry = {
    seller_id: sellerId,
    inventory_item_id: item.id,
    location_id: location.id,
    type: "alta" as const,
    delta: quantity,
    quantity_before: 0,
    quantity_after: quantity,
    reason: "Existencias iniciales",
    actor_id: memberId,
    actor_email: label ?? members[0]?.email ?? null,
    title: item.title,
    sku: item.sku,
    location_name: location.name,
  };
  await withReceiptRestock(scope as MedusaContainer, entry, async (restockCandidate) => {
    await recordInventoryMovementWorkflow(scope as MedusaContainer).run({
      input: { ...entry, restockCandidate },
    });
  });
}

async function createOffer(
  scope: Scope,
  actor: Actor,
  product: { id: string; title: string },
  variant: SaleVariant,
  input: SaleInput,
) {
  const container = scope as MedusaContainer;
  const graph = graphOf(scope);
  const [{ data: profiles }, location] = await Promise.all([
    graph.graph({ entity: "shipping_profile", fields: ["id", "type"] }),
    ensureStoreWarehouse(scope, actor.sellerId),
  ]);
  const profile = profiles.find((row) => row.type === "default") ?? profiles[0];
  if (!profile) invalid("AgeStyles aún no tiene configurados los envíos. Escríbenos.");
  const existing = variant.item;
  const sku = variant.sku?.trim() || `AS-${variant.id.slice(-8).toUpperCase()}`;
  // Inventory SKUs are unique across stores: two shops with «001» must not block each other.
  const { data: sameSku } = existing
    ? { data: [] }
    : await graph.graph({ entity: "inventory_item", fields: ["id"], filters: { sku } });
  const itemSku = sameSku.length ? `${sku}-${variant.id.slice(-5)}` : sku;
  const { result } = await createOffersWorkflow(container).run({
    input: {
      offers: [
        {
          seller_id: actor.sellerId,
          created_by: actor.memberId,
          sku,
          variant_id: variant.id,
          shipping_profile_id: profile.id,
          manage_inventory: true,
          prices: [{ amount: input.price, currency_code: CURRENCY }],
          inventory_items: [
            existing
              ? // Mercur always creates an item; this one is replaced below by the one with stock.
                {}
              : {
                  sku: itemSku,
                  title: product.title,
                  stock_levels: [{ location_id: location.id, stocked_quantity: 0 }],
                },
          ],
        } as never,
      ],
    },
  });
  const offerId = result[0].id;
  const { data: links } = await graph.graph({
    entity: "offer",
    fields: ["inventory_item_link.inventory_item_id"],
    filters: { id: offerId },
  });
  const created = [links[0]?.inventory_item_link ?? []].flat()[0]?.inventory_item_id as string;
  const itemId = existing?.id ?? created;
  const offerLink = (id: string) => ({
    [MercurModules.OFFER]: { offer_id: offerId },
    [Modules.INVENTORY]: { inventory_item_id: id },
  });
  const variantLink = (id: string) => ({
    [Modules.PRODUCT]: { variant_id: variant.id },
    [Modules.INVENTORY]: { inventory_item_id: id },
  });
  await batchLinksWorkflow(container).run({
    input: {
      create: [
        // Cart and order quotes read the stock from different sides: both must be the same item.
        existing
          ? { ...offerLink(itemId), data: { required_quantity: 1 } }
          : { ...variantLink(itemId), data: { required_quantity: 1 } },
      ],
      delete: existing ? [offerLink(created)] : [],
    },
  });
  if (existing) await deleteInventoryItemWorkflow(container).run({ input: [created] });
  else
    await updateProductVariantsWorkflow(container).run({
      input: { product_variants: [{ id: variant.id, manage_inventory: true }] },
    });
  if (!existing && input.stock)
    await firstStock(
      scope,
      actor,
      { id: itemId, title: saleTitle(product.title, variant.title), sku: itemSku },
      location,
      input.stock,
    );
}

/** Called before saving anything: a new price or publishing needs a contact (AG-213). */
export async function requireContactToOffer(
  scope: Scope,
  sellerId: string,
  productId: string,
  rows: SaleInput[],
  publish: boolean,
) {
  if (!publish) {
    if (!rows.length) return;
    const variants = await saleVariants(scope, sellerId, productId);
    const offered = new Set(variants.filter(({ offer }) => offer).map(({ id }) => id));
    if (rows.every((row) => offered.has(row.variant_id))) return;
  }
  await requireSalesContact(scope, sellerId);
}

/** Applies prices and first stock. Prices are the store's own and take effect at once. */
export async function applySale(
  scope: Scope,
  actor: Actor,
  product: { id: string; title: string },
  rows: SaleInput[],
) {
  if (!rows.length) return;
  await scope.resolve(Modules.LOCKING).execute(
    `agestyles-sale:${actor.sellerId}:${product.id}`,
    async () => {
      // Read inside the lock: a second tap must not create a second offer.
      const variants = await saleVariants(scope, actor.sellerId, product.id);
      const changes = rows.map((row) => {
        const variant = variants.find(({ id }) => id === row.variant_id);
        if (!variant) return invalid("La variante ya no existe. Actualiza la ficha.");
        if (row.stock && (variant.item || variant.offer))
          invalid(
            "La variante ya tiene inventario. Actualiza la ficha y registra las existencias en Movimientos.",
          );
        return { row, variant };
      });
      for (const { row, variant } of changes) {
        if (!variant.offer) {
          await createOffer(scope, actor, product, variant, row);
          continue;
        }
        if (Number(basePrice(variant.offer.prices)?.amount) === row.price) continue;
        await updateOffersWorkflow(scope as MedusaContainer).run({
          input: {
            offers: [
              { id: variant.offer.id, prices: withBasePrice(variant.offer.prices, row.price) },
            ],
            updated_by: actor.memberId,
          } as never,
        });
      }
    },
    { timeout: 30 },
  );
}

/** Puts a draft on sale: only with a price, and only for this store (a master product is shared). */
export async function publishProduct(scope: Scope, sellerId: string, productId: string) {
  const container = scope as MedusaContainer;
  const graph = graphOf(scope);
  const variants = await saleVariants(scope, sellerId, productId);
  if (!variants.some((variant) => variant.offer && basePrice(variant.offer.prices)))
    invalid("Pon el precio de al menos una variante antes de publicar.");
  const [{ data: products }, { data: channels }, { data: sellers }] = await Promise.all([
    graph.graph({
      entity: "product",
      fields: ["id", "status", "metadata", "created_at", "sales_channels.id"],
      filters: { id: productId },
    }),
    graph.graph({ entity: "store", fields: ["default_sales_channel_id"] }),
    graph.graph({
      entity: "product_seller",
      fields: ["seller_id"],
      filters: { product_id: productId },
    }),
  ]);
  const product = products[0];
  if (product?.status !== ProductStatus.DRAFT) invalid("Este producto no es un borrador.");
  const evidence = (await readPublicationEvidence(scope, [productId])).get(productId);
  if (!sellers.length)
    await linkSellersToProductWorkflow(container).run({
      input: { id: productId, add: [sellerId] } as never,
    });
  const channel = channels[0]?.default_sales_channel_id;
  if (channel && !(product.sales_channels ?? []).some((row: { id: string }) => row?.id === channel))
    await linkProductsToSalesChannelWorkflow(container).run({
      input: { id: channel, add: [productId] },
    });
  await updateProductsWorkflow(container).run({
    input: {
      selector: { id: productId },
      // Publishing an archived one also takes it out of the archive.
      update: {
        status: ProductStatus.PUBLISHED,
        metadata: { [ARCHIVED_KEY]: "", ...firstPublicationPatch(product, evidence) },
      },
    },
  });
  clearCatalogCache();
}
