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
  isProductId,
  isVariantId,
  parseRequestInput,
  parseWatchInput,
  summarizeDemand,
  type RestockAlertsService,
} from "@agestyles/restock-alerts";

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

/** Public: whether a sold-out product offers «Avísame cuando vuelva». */
export async function watchedResponse(scope: Scope, productId: unknown) {
  if (!isProductId(productId))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Producto no válido.");
  const scopes = (await restockService(scope).watchScopes(productId)).get(productId);
  const inactive = { product_id: productId, enabled: false, variant_ids: [] as string[] };
  if (!scopes?.size) return inactive;
  const [products, offers] = await Promise.all([
    findProducts(scope, { id: productId, status: "published" }),
    offeredVariants(
      scope,
      scopes.has(null) ? undefined : [...scopes].filter((id): id is string => id !== null),
      productId,
    ),
  ]);
  const ids = (products[0]?.variants ?? [])
    .filter((v) => offers.get(productId)?.has(v.id))
    .map((v) => v.id);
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

/** The products a store sells: the only ones it can see or change here. */
async function offeredVariants(
  scope: Scope,
  sellerId: string | string[] | undefined,
  productId?: string,
) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as {
    graph(input: {
      entity: string;
      fields: string[];
      filters: Record<string, unknown>;
    }): Promise<{ data: { product_id: string; variant_id: string }[] }>;
  };
  const { data } = await query.graph({
    entity: "offer",
    fields: ["product_id", "variant_id"],
    filters: {
      ...(sellerId ? { seller_id: sellerId } : {}),
      ...(productId ? { product_id: productId } : {}),
    },
  });
  const offered = new Map<string, Set<string>>();
  for (const row of data)
    offered.set(row.product_id, (offered.get(row.product_id) ?? new Set()).add(row.variant_id));
  return offered;
}

/** A store turns «Avísame cuando vuelva» on or off for one of its own products (AG-184). */
export async function setWatchedResponse(
  scope: Scope,
  sellerId: string,
  memberId: string | null,
  body: unknown,
) {
  const input = asInvalidData(() => parseWatchInput(body));
  if (!(await offeredVariants(scope, sellerId, input.product_id)).size)
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado en esta tienda.");
  await restockService(scope).setWatched(sellerId, input.product_id, input.enabled, memberId);
  return { product_id: input.product_id, enabled: input.enabled };
}

/**
 * For one store: each of its published products that is sold out, offers the alert or has been
 * asked for, with its demand. `sellable` are the variants this store can sell right now.
 */
export async function demandResponse(scope: Scope, sellerId: string, sellable: Set<string>) {
  const service = restockService(scope);
  const offered = await offeredVariants(scope, sellerId);
  if (!offered.size) return { products: [] };
  const [products, watched, requests] = await Promise.all([
    findProducts(scope, { status: "published", id: [...offered.keys()] }),
    service.watchedProductIds(sellerId),
    service.everyRequest(),
  ]);
  const offering = new Set(watched);
  // Only what this store sells: a size only another store has is not its demand.
  const own = requests.filter((row) => offered.get(row.product_id)?.has(row.variant_id));
  const demand = new Map(summarizeDemand(own).map((entry) => [entry.product_id, entry]));
  const rows = products.flatMap((product) => {
    const variants = product.variants ?? [];
    const ownVariants = variants.filter((v) => offered.get(product.id)?.has(v.id));
    const unavailable = ownVariants.filter((v) => !sellable.has(v.id));
    const soldOut = unavailable.length === ownVariants.length;
    const wanted = demand.get(product.id);
    const enabled = offering.has(product.id);
    if (!unavailable.length && !enabled && !wanted) return [];
    return [
      {
        id: product.id,
        title: product.title?.trim() || "Producto",
        thumbnail: product.thumbnail ?? null,
        sold_out: soldOut,
        sold_out_options: unavailable.map((v) => v.title?.trim() || "Opción"),
        enabled,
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
