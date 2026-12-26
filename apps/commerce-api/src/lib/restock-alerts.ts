import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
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
  return { product_id: productId, enabled: await restockService(scope).isWatched(productId) };
}

export async function pendingResponse(scope: Scope, customerId: string) {
  const rows = await restockService(scope).pendingOf(customerId);
  return { requests: rows.map(({ product_id, variant_id }) => ({ product_id, variant_id })) };
}

export async function requestResponse(scope: Scope, customerId: string, body: unknown) {
  const input = asInvalidData(() => parseRequestInput(body));
  const service = restockService(scope);
  const [product] = (await service.isWatched(input.product_id))
    ? await findProducts(scope, { id: input.product_id })
    : [];
  if (
    product?.status !== "published" ||
    !product.variants?.some((variant) => variant.id === input.variant_id)
  ) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      "Este producto no ofrece avisos de reposición.",
    );
  }
  await service.request(customerId, input.product_id, input.variant_id);
  return pendingResponse(scope, customerId);
}

export async function cancelResponse(scope: Scope, customerId: string, variantId: unknown) {
  if (!isVariantId(variantId))
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Opción no válida.");
  await restockService(scope).cancel(customerId, variantId);
  return pendingResponse(scope, customerId);
}

export async function setWatchedResponse(scope: Scope, userId: string | null, body: unknown) {
  const input = asInvalidData(() => parseWatchInput(body));
  const [product] = await findProducts(scope, { id: input.product_id });
  if (!product) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado.");
  await restockService(scope).setWatched(input.product_id, input.enabled, userId);
  return { product_id: input.product_id, enabled: input.enabled };
}

/**
 * For the administration: every published product that is sold out, offers the alert or has been
 * asked for, with its demand. `sellable` are the variants some store can sell right now.
 */
export async function demandResponse(scope: Scope, sellable: Set<string>) {
  const service = restockService(scope);
  const [products, watched, requests] = await Promise.all([
    findProducts(scope, { status: "published" }),
    service.watchedProductIds(),
    service.everyRequest(),
  ]);
  const offering = new Set(watched);
  const demand = new Map(summarizeDemand(requests).map((entry) => [entry.product_id, entry]));
  const rows = products.flatMap((product) => {
    const variants = product.variants ?? [];
    const soldOut = !variants.some((variant) => sellable.has(variant.id));
    const wanted = demand.get(product.id);
    const enabled = offering.has(product.id);
    if (!soldOut && !enabled && !wanted) return [];
    return [
      {
        id: product.id,
        title: product.title?.trim() || "Producto",
        thumbnail: product.thumbnail ?? null,
        sold_out: soldOut,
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
    const option =
      (product.variants?.length ?? 0) > 1
        ? product.variants?.find((variant) => variant.id === row.variant_id)?.title
        : null;
    await scope.resolve<NotificationsService>(AGESTYLES_NOTIFICATIONS_MODULE).notify({
      event_code: "product_back_in_stock",
      recipient_type: "customer",
      recipient_id: row.customer_id,
      params: { product: product.title, option, product_id: product.id },
      dedupe_key: dedupeKey("product_back_in_stock", row.id, row.customer_id),
    });
    await service.markNotified(row.id);
    notified += 1;
  }
  return notified;
}
