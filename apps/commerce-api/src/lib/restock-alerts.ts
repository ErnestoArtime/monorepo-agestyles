import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import {
  AGESTYLES_NOTIFICATIONS_MODULE,
  dedupeKey,
  type NotificationsService,
} from "@agestyles/notifications";
import {
  AGESTYLES_RESTOCK_ALERTS_MODULE,
  RestockValidationError,
  alertsByDefault,
  isProductId,
  isVariantId,
  parseRequestInput,
  parseWatchInput,
  summarizeDemand,
  type RestockAlertsService,
  type WatchMode,
} from "@agestyles/restock-alerts";
import {
  AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
  type InventoryMovementsService,
} from "@agestyles/inventory-movements";

// Self-contained on purpose (no relative imports), so the node test runner can load it.
type Scope = Pick<MedusaContainer, "resolve">;

type ProductRow = {
  id: string;
  title?: string | null;
  thumbnail?: string | null;
  status?: string | null;
  variants?: { id: string; title?: string | null }[] | null;
};

const PRODUCT_FIELDS = ["id", "title", "thumbnail", "status", "variants.id", "variants.title"];

export const restockService = (scope: Scope) =>
  scope.resolve<RestockAlertsService>(AGESTYLES_RESTOCK_ALERTS_MODULE);

async function findProducts(scope: Scope, filters: Record<string, unknown>): Promise<ProductRow[]> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as {
    graph(input: {
      entity: string;
      fields: string[];
      filters: Record<string, unknown>;
    }): Promise<{ data: ProductRow[] }>;
  };
  return (await query.graph({ entity: "product", fields: PRODUCT_FIELDS, filters })).data;
}

function asInvalidData<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof RestockValidationError)
      throw new MedusaError(MedusaError.Types.INVALID_DATA, error.message);
    throw error;
  }
}

type Offered = { product_id: string; variant_id: string; seller_id: string; items: string[] };

/** What the stores sell: the only products a store can see or change here. */
async function offered(scope: Scope, filters: Record<string, string>): Promise<Offered[]> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as {
    graph(input: { entity: string; fields: string[]; filters: Record<string, string> }): Promise<{
      data: (Omit<Offered, "items"> & {
        inventory_item_link?:
          { inventory_item_id: string }[] | { inventory_item_id: string } | null;
      })[];
    }>;
  };
  const { data } = await query.graph({
    entity: "offer",
    fields: ["product_id", "variant_id", "seller_id", "inventory_item_link.inventory_item_id"],
    filters,
  });
  return data.map(({ product_id, variant_id, seller_id, inventory_item_link }) => ({
    product_id,
    variant_id,
    seller_id,
    items: [inventory_item_link ?? []].flat().flatMap((link) => link?.inventory_item_id ?? []),
  }));
}

const variantsOf = (offers: Offered[]) => new Set(offers.map((offer) => offer.variant_id));

/**
 * The mode of each product in each store, by `seller:product`: what the store chose, what the
 * administration chose for all before AG-184, or the default (AG-256).
 */
async function modes(scope: Scope, offers: Offered[]) {
  const groups = new Map<string, Offered[]>();
  for (const offer of offers) {
    const key = `${offer.seller_id}:${offer.product_id}`;
    groups.set(key, [...(groups.get(key) ?? []), offer]);
  }
  const choices = new Map<string, WatchMode>();
  for (const row of await restockService(scope).choicesOf([
    ...new Set(offers.map((offer) => offer.product_id)),
  ]))
    choices.set(`${row.seller_id ?? ""}:${row.product_id}`, row.mode);
  const chosen = (group: Offered[]) =>
    choices.get(`${group[0]!.seller_id}:${group[0]!.product_id}`) ??
    choices.get(`:${group[0]!.product_id}`);
  // Only for what has one size and no choice: whether it ever had more than one unit.
  const single = [...groups.values()].filter(
    (group) => !chosen(group) && variantsOf(group).size === 1,
  );
  const items = [...new Set(single.flat().flatMap((offer) => offer.items))];
  const several = new Set(
    items.length
      ? (
          (await scope
            .resolve<InventoryMovementsService>(AGESTYLES_INVENTORY_MOVEMENTS_MODULE)
            .listInventoryMovements(
              {
                inventory_item_id: items,
                $or: [{ quantity_after: { $gt: 1 } }, { quantity_before: { $gt: 1 } }],
              } as never,
              { select: ["id", "inventory_item_id"], take: null } as never,
            )) as unknown as { inventory_item_id: string }[]
        ).map((row) => row.inventory_item_id)
      : [],
  );
  return new Map(
    [...groups].map(([key, group]) => [
      key,
      {
        /** Null when nobody decided it for this product. */
        chosen: chosen(group) ?? null,
        mode:
          chosen(group) ??
          (alertsByDefault(
            variantsOf(group).size,
            group.some((offer) => offer.items.some((id) => several.has(id))),
          )
            ? ("alerts" as const)
            : ("off" as const)),
      },
    ]),
  );
}

/** Public: whether a sold-out product offers «Avísame cuando vuelva», and for which options. */
export async function watchedResponse(scope: Scope, productId: unknown) {
  if (!isProductId(productId))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Producto no válido.");
  const [products, offers] = await Promise.all([
    findProducts(scope, { id: productId, status: "published" }),
    offered(scope, { product_id: productId }),
  ]);
  const byStore = await modes(scope, products.length ? offers : []);
  const alerting = variantsOf(
    offers.filter(({ seller_id }) => {
      const store = byStore.get(`${seller_id}:${productId}`);
      return store && store.mode !== "off";
    }),
  );
  const ids = (products[0]?.variants ?? []).flatMap(({ id }) => (alerting.has(id) ? [id] : []));
  return { product_id: productId, enabled: ids.length > 0, variant_ids: ids };
}

export async function pendingResponse(scope: Scope, customerId: string) {
  const rows = await restockService(scope).pendingOf(customerId);
  return { requests: rows.map(({ product_id, variant_id }) => ({ product_id, variant_id })) };
}

// A cancellation, a new request and an outgoing notification must agree on the same pending row.
function withCustomerLock<T>(scope: Scope, customerId: string, run: () => Promise<T>) {
  return scope
    .resolve(Modules.LOCKING)
    .execute("agestyles-restock:" + customerId, run, { timeout: 10 });
}

export async function requestResponse(scope: Scope, customerId: string, body: unknown) {
  const input = asInvalidData(() => parseRequestInput(body));
  const service = restockService(scope);
  const status = await watchedResponse(scope, input.product_id);
  if (!status.variant_ids.includes(input.variant_id)) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Este producto no ofrece avisos de reposición.",
    );
  }
  return withCustomerLock(scope, customerId, async () => {
    await service.request(customerId, input.product_id, input.variant_id);
    return pendingResponse(scope, customerId);
  });
}

export async function cancelResponse(scope: Scope, customerId: string, variantId: unknown) {
  if (!isVariantId(variantId))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Opción no válida.");
  return withCustomerLock(scope, customerId, async () => {
    await restockService(scope).cancel(customerId, variantId);
    return pendingResponse(scope, customerId);
  });
}

/** A store turns «Avísame cuando vuelva» on or off for one of its own products (AG-184). */
export async function setWatchedResponse(
  scope: Scope,
  sellerId: string,
  memberId: string | null,
  body: unknown,
) {
  const input = asInvalidData(() => parseWatchInput(body));
  if (!(await offered(scope, { seller_id: sellerId, product_id: input.product_id })).length)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado en esta tienda.");
  await restockService(scope).setWatched(sellerId, input.product_id, input.mode, memberId);
  return {
    product_id: input.product_id,
    enabled: input.mode !== "off",
    shown: input.mode === "shown",
  };
}

/**
 * For one store: each of its published products that is sold out, offers the alert or has been
 * asked for, with its demand. `sellable` are the variants this store can sell right now.
 */
export async function demandResponse(scope: Scope, sellerId: string, sellable: Set<string>) {
  const service = restockService(scope);
  const offers = await offered(scope, { seller_id: sellerId });
  if (!offers.length) return { products: [] };
  const variantIds = variantsOf(offers);
  const [products, byProduct, requests] = await Promise.all([
    findProducts(scope, {
      status: "published",
      id: [...new Set(offers.map((offer) => offer.product_id))],
    }),
    modes(scope, offers),
    service.everyRequest(),
  ]);
  // Only what this store sells: a size only another store has is not its demand.
  const own = requests.filter((row) => variantIds.has(row.variant_id));
  const demand = new Map(summarizeDemand(own).map((entry) => [entry.product_id, entry]));
  const rows = products.flatMap((product) => {
    const variants = product.variants ?? [];
    const ownVariants = variants.filter((v) => variantIds.has(v.id));
    const unavailable = ownVariants.filter((v) => !sellable.has(v.id));
    const soldOut = unavailable.length === ownVariants.length;
    const wanted = demand.get(product.id);
    const { chosen, mode } = byProduct.get(`${sellerId}:${product.id}`)!;
    // The default is not listed by itself: most of what a store sells has several sizes.
    if (!unavailable.length && (!chosen || chosen === "off") && !wanted) return [];
    return [
      {
        id: product.id,
        title: product.title?.trim() || "Producto",
        thumbnail: product.thumbnail ?? null,
        sold_out: soldOut,
        sold_out_options: unavailable.map((v) => v.title?.trim() || "Opción"),
        enabled: mode !== "off",
        shown: mode === "shown",
        waiting: wanted?.waiting ?? 0,
        total: wanted?.total ?? 0,
        recent: wanted?.recent ?? 0,
        last_request_at: wanted?.last_request_at ?? null,
        variants: (wanted?.variants ?? []).map((entry) => ({
          title: variants.find((variant) => variant.id === entry.variant_id)?.title ?? "Opción",
          waiting: entry.waiting,
        })),
      },
    ];
  });
  return {
    products: rows.sort(
      (a, b) => b.waiting - a.waiting || b.total - a.total || a.title.localeCompare(b.title, "es"),
    ),
  };
}

/**
 * Tells each waiting customer once that their option can be bought again. The request is closed
 * after the aviso is written; a retry in between is stopped by the dedupe key.
 */
export async function notifyRestocked(scope: Scope, sellable: Set<string>): Promise<number> {
  const service = restockService(scope);
  const ready = (await service.pendingRequests()).filter((row) => sellable.has(row.variant_id));
  if (!ready.length) return 0;
  const products = new Map(
    (await findProducts(scope, { id: [...new Set(ready.map((row) => row.product_id))] })).map(
      (product) => [product.id, product],
    ),
  );
  let notified = 0;
  for (const row of ready) {
    const product = products.get(row.product_id);
    if (product?.status !== "published") continue;
    if (!product.variants?.some((variant) => variant.id === row.variant_id)) continue;
    try {
      await withCustomerLock(scope, row.customer_id, async () => {
        const pending = await service.pendingOf(row.customer_id);
        if (!pending.some((item) => item.id === row.id)) return;
        const option =
          (product.variants?.length ?? 0) > 1
            ? product.variants?.find((variant) => variant.id === row.variant_id)?.title
            : null;
        await scope.resolve<NotificationsService>(AGESTYLES_NOTIFICATIONS_MODULE).notify({
          event_code: "product_back_in_stock",
          recipient_type: "customer",
          recipient_id: row.customer_id,
          params: {
            product: product.title,
            option,
            product_id: product.id,
            variant_id: row.variant_id,
          },
          dedupe_key: dedupeKey("product_back_in_stock", row.id, row.customer_id),
        });
        await service.markNotified(row.id);
        notified += 1;
      });
    } catch {
      scope
        .resolve(ContainerRegistrationKeys.LOGGER)
        .warn(`Restock request ${row.id} will be retried`);
    }
  }
  return notified;
}
