import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  MedusaError,
  Modules,
  ProductStatus,
} from "@medusajs/framework/utils";
import { createProductsWorkflow } from "@mercurjs/core/workflows";
import { SENT_OPEN } from "../modules/catalog-requests/catalog-request-rules";
import { ownSku, parsePrepare, priceInUsd, rowSku, type PrepareRow } from "./catalog-prepare-rules";
import { catalogRequests } from "./catalog-requests";
import { queryGraph } from "./notifications";
import { productsLeft } from "./plans";
import { freeHandle } from "./product-handle";
import { applySale } from "./product-sale";
import { readStoreCurrency } from "./store-currency";

/** Marks the drafts of a request, so a retry finishes the ones left without their price. */
const REQUEST_KEY = "agestyles_catalog_request";
/** The gateway gives up after 30 s: what does not fit is answered as `pending` and sent again. */
const TIME_BUDGET = 15_000;

export type PrepareResult = {
  status: "created" | "exists" | "limit" | "error" | "pending";
  sku: string;
  message?: string;
};
type Found = { productId: string; variantId: string; resumable: boolean };

/** Products this store already has with those SKUs, and the SKUs other stores use. */
async function findSkus(
  scope: MedusaContainer,
  sellerId: string,
  requestId: string,
  skus: string[],
) {
  const graph = queryGraph(scope);
  const [{ data: variants }, { data: offers }] = await Promise.all([
    graph.graph({
      entity: "product_variant",
      fields: ["id", "sku", "product_id", "product.status", "product.metadata"],
      filters: { sku: skus },
    }) as Promise<{ data: Record<string, any>[] }>,
    // In production many SKUs live only on the store's offers (AG-29).
    graph.graph({
      entity: "offer",
      fields: ["sku", "variant_id", "product_id"],
      filters: { seller_id: sellerId, sku: skus },
    }) as Promise<{ data: Record<string, any>[] }>,
  ]);
  const { data: creations } = variants.length
    ? await graph.graph({
        entity: "product_change_action",
        fields: ["product_id"],
        filters: {
          action: "PRODUCT_ADD",
          product_id: variants.map((variant) => variant.product_id),
          product_change: { created_by: sellerId },
        },
      })
    : { data: [] };
  const mine = new Set(creations.map((row) => row.product_id));
  const own = new Map<string, Found>();
  const foreign = new Set<string>();
  for (const { id, sku, product_id, product } of variants) {
    if (!mine.has(product_id)) {
      foreign.add(sku);
      continue;
    }
    own.set(sku, {
      productId: product_id,
      variantId: id,
      resumable:
        product?.status === ProductStatus.DRAFT && product.metadata?.[REQUEST_KEY] === requestId,
    });
  }
  const priced = new Set(offers.map((offer) => offer.variant_id));
  for (const found of own.values()) if (priced.has(found.variantId)) found.resumable = false;
  for (const { sku, variant_id, product_id } of offers)
    if (!own.has(sku))
      own.set(sku, { productId: product_id, variantId: variant_id, resumable: false });
  return { own, foreign };
}

async function createDraft(
  scope: MedusaContainer,
  sellerId: string,
  requestId: string,
  row: PrepareRow,
  sku: string,
): Promise<Found> {
  const {
    result: [product],
  } = await createProductsWorkflow(scope).run({
    input: {
      created_by: sellerId,
      products: [
        {
          title: row.title,
          handle: await freeHandle(scope, row.title),
          ...(row.description ? { description: row.description } : {}),
          variants: [{ title: row.variant || "Única", sku }],
          metadata: { [REQUEST_KEY]: requestId },
          status: ProductStatus.DRAFT,
          seller_ids: [sellerId],
        },
      ],
    },
  });
  const { data } = await queryGraph(scope).graph({
    entity: "product_variant",
    fields: ["id"],
    filters: { product_id: product.id },
  });
  return { productId: product.id, variantId: data[0].id as string, resumable: true };
}

/**
 * Creates the rows of a store's catalogue as its own drafts, with price and first stock. The
 * store reviews and publishes them; publishing is what asks for its contact (AG-213). Sending the
 * same rows again creates nothing twice: every row has a stable SKU.
 */
export async function prepareProducts(
  scope: MedusaContainer,
  requestId: string,
  adminId: string,
  raw: unknown,
): Promise<{ results: PrepareResult[]; products_left: number | null }> {
  const { rows, currency } = parsePrepare(raw);
  const { seller_id: sellerId, status } = await catalogRequests(scope).find(requestId);
  if (!SENT_OPEN.includes(status))
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Esta solicitud ya está cerrada.");
  const rate =
    currency === "cup"
      ? ((await readStoreCurrency(scope, sellerId)).effective?.rate ?? null)
      : null;
  const prices = rows.map((row) => priceInUsd(row.price, currency, rate));
  const actor = {
    sellerId,
    memberId: adminId,
    label: "Administración de AgeStyles",
  };

  return scope.resolve(Modules.LOCKING).execute(
    `agestyles-catalog-products:${sellerId}`,
    async () => {
      const started = Date.now();
      const wanted = rows.map((row) => rowSku(sellerId, row));
      const [{ own, foreign }, room] = await Promise.all([
        findSkus(
          scope,
          sellerId,
          requestId,
          wanted.flatMap((sku) => [sku, ownSku(sellerId, sku)]),
        ),
        productsLeft(scope, sellerId),
      ]);
      let left = room;
      const results: PrepareResult[] = [];
      for (const [index, row] of rows.entries()) {
        const taken = !own.has(wanted[index]) && foreign.has(wanted[index]);
        const sku = taken ? ownSku(sellerId, wanted[index]) : wanted[index];
        if (Date.now() - started > TIME_BUDGET) {
          results.push({ status: "pending", sku });
          continue;
        }
        const price = prices[index];
        let draft = own.get(sku);
        if (draft && !(draft.resumable && price)) {
          results.push({ status: "exists", sku });
          continue;
        }
        if (!draft && left === 0) {
          results.push({ status: "limit", sku });
          continue;
        }
        try {
          if (!draft) {
            draft = await createDraft(scope, sellerId, requestId, row, sku);
            own.set(sku, draft);
            if (left !== null) left -= 1;
          }
          if (price) {
            await applySale(scope, actor, { id: draft.productId, title: row.title }, [
              {
                variant_id: draft.variantId,
                price,
                ...(row.stock ? { stock: row.stock } : {}),
              },
            ]);
            draft.resumable = false;
          }
          results.push({
            status: "created",
            sku,
            ...(taken
              ? { message: `El SKU ${wanted[index]} ya se usa: se guardó como ${sku}.` }
              : {}),
          });
        } catch (error) {
          scope
            .resolve(ContainerRegistrationKeys.LOGGER)
            .warn(
              `Catalogue request ${requestId}, SKU ${sku}: ${error instanceof Error ? error.message : "unknown error"}`,
            );
          results.push({
            status: "error",
            sku,
            message: draft
              ? "Se creó el borrador, pero faltan el precio o las existencias."
              : "No se pudo crear.",
          });
        }
      }
      return { results, products_left: left };
    },
    { timeout: 20 },
  );
}
