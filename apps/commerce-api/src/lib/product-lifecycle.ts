import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows";
import {
  cancelProductChangeWorkflow,
  recordProductAuditChangeWorkflow,
} from "@mercurjs/core/workflows";
import {
  AGESTYLES_SALES_COMMISSIONS_MODULE,
  type SalesCommissionsService,
} from "@agestyles/sales-commissions";
import {
  AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
  type InventoryMovementsService,
} from "@agestyles/inventory-movements";
import { deleteUnsoldProductWorkflow } from "../workflows/retire-variants";
import { wasOrdered } from "./product-orders";
import { ARCHIVED_KEY, lifecycleStep, type LifecycleAction } from "./product-lifecycle-rules";
import { offersOf, stockActor, withRetiredStock } from "./retired-stock";
import { retiredMovements } from "./retired-stock-rules";
import { clearCatalogCache } from "./storefront-catalog";

type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
  }): Promise<{ data: Record<string, any>[] }>;
};
type Actor = { sellerId: string; memberId: string };

const refuse = (message: string): never => {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
};

/**
 * Hiding, archiving and deleting from the sheet (AG-249). A hidden product is a draft; an archived
 * one is a draft with a date. Open orders go on as they are. Called inside the product's lock.
 */
export async function applyLifecycle(
  scope: MedusaContainer,
  actor: Actor,
  productId: string,
  action: LifecycleAction,
): Promise<{ product_status: string | null; archived: boolean; deleted: boolean }> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
  const [{ data: products }, offers, { data: links }] = await Promise.all([
    query.graph({
      entity: "product",
      fields: ["id", "status", "metadata", "variants.id"],
      filters: { id: productId },
    }),
    offersOf(scope, { product_id: productId }),
    query.graph({
      entity: "product_seller",
      fields: ["seller_id"],
      filters: { product_id: productId },
    }),
  ]);
  const product = products[0];
  if (!product) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado.");
  if ([...offers, ...links].some(({ seller_id }) => seller_id !== actor.sellerId))
    refuse("Otra tienda también vende este producto, así que no se puede ocultar ni eliminar.");
  const variantIds = ((product.variants ?? []) as { id: string }[]).map(({ id }) => id);

  if (action === "delete") {
    await deleteUnsold(scope, actor, productId, variantIds, offers);
    clearCatalogCache();
    return { product_status: null, archived: false, deleted: true };
  }

  const step = lifecycleStep(
    { status: String(product.status), archived: !!product.metadata?.[ARCHIVED_KEY] },
    action,
  );
  if ("problem" in step) return refuse(step.problem);
  if (step.changes) {
    const { data: created } = await query.graph({
      entity: "product_change_action",
      fields: ["id"],
      filters: {
        product_id: productId,
        action: "PRODUCT_ADD",
        product_change: { created_by: actor.sellerId },
      },
    });
    const { email } = await stockActor(scope, "member", actor.memberId);
    await recordProductAuditChangeWorkflow(scope).run({
      input: {
        actor_id: actor.sellerId,
        changes: [
          {
            product_id: productId,
            internal_note: `${action} · ${email ?? actor.memberId}`,
            actions: [
              // A store only sees the drafts Mercur knows it created: without this, hiding one
              // that AgeStyles assigned to it would make it disappear from Negocio too.
              ...(created.length
                ? []
                : [{ product_id: productId, action: "PRODUCT_ADD", details: {} }]),
              {
                product_id: productId,
                action: "STATUS_CHANGE",
                details: { status: step.status, previous_status: product.status },
              },
            ],
          },
        ],
      } as never,
    });
    await updateProductsWorkflow(scope).run({
      input: {
        products: [
          {
            id: productId,
            status: step.status as "draft",
            ...(step.archived === undefined
              ? {}
              : // Medusa merges the metadata: an empty value removes the key.
                { metadata: { [ARCHIVED_KEY]: step.archived ? new Date().toISOString() : "" } }),
          },
        ],
      },
    });
  }
  clearCatalogCache();
  return {
    product_status: step.status,
    archived: action === "archive",
    deleted: false,
  };
}

async function deleteUnsold(
  scope: MedusaContainer,
  actor: Actor,
  productId: string,
  variantIds: string[],
  offers: { id: string }[],
) {
  await withRetiredStock(scope, variantIds, async (items) => {
    const itemIds = items.map(({ inventory_item_id }) => inventory_item_id);
    const [ordered, agentSales, manual] = await Promise.all([
      wasOrdered(scope, productId),
      scope
        .resolve<SalesCommissionsService>(AGESTYLES_SALES_COMMISSIONS_MODULE)
        .listAgentSales({ seller_id: actor.sellerId }, { select: ["id", "lines"], take: null }),
      itemIds.length
        ? scope
            .resolve<InventoryMovementsService>(AGESTYLES_INVENTORY_MOVEMENTS_MODULE)
            .listInventoryMovements({ inventory_item_id: itemIds, type: "venta" }, { take: 1 })
        : [],
    ]);
    const sold = (agentSales as unknown as { lines?: { product_id?: string }[] | null }[]).some(
      ({ lines }) => (lines ?? []).some((line) => line.product_id === productId),
    );
    if (ordered || sold || manual.length)
      refuse(
        "Este producto ya se vendió y su historial no se puede perder. Archívalo: deja de verse y lo recuperas cuando quieras.",
      );
    const by = await stockActor(scope, "member", actor.memberId);
    // Its request waiting for a review has nothing left to change.
    const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;
    const { data: pending } = await query.graph({
      entity: "product_change",
      fields: ["id"],
      filters: { product_id: productId, status: "pending" },
    });
    for (const { id } of pending)
      await cancelProductChangeWorkflow(scope).run({ input: { id, canceled_by: actor.memberId } });
    await deleteUnsoldProductWorkflow(scope).run({
      input: {
        movements: retiredMovements(items, by, "Producto eliminado"),
        offer_ids: offers.map(({ id }) => id),
        product_id: productId,
        seller_id: actor.sellerId,
        note: `delete · ${by.email ?? by.id}`,
      },
    });
  });
}
