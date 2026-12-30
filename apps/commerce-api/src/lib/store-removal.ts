import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows";
import {
  MERCHANT_ONBOARDING_MODULE,
  type MerchantOnboardingService,
} from "@agestyles/merchant-onboarding";
import {
  AGESTYLES_SALES_COMMISSIONS_MODULE,
  type SalesCommissionsService,
} from "@agestyles/sales-commissions";
import { catalogRequests } from "./catalog-requests";
import { deleteOffersWorkflow, deleteSellersWorkflow } from "@mercurjs/core/workflows";
import { forgetStorePayment } from "./store-payment";

/**
 * Deleting a store from the administration. Only a store that never received an order can be
 * deleted: orders, payments and commissions must keep their history, so a store with orders is
 * closed for good instead («Cerrar definitivamente», Mercur's terminate, which can be undone).
 * Deleting removes the store's offers, leaves its own products as drafts (nobody else sells
 * them, so they would be orphans in the catalog) and then deletes the store with Mercur's
 * workflow. The person must type the store's name to confirm.
 */
type Scope = Pick<MedusaContainer, "resolve">;
type Row = Record<string, any>;
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
    pagination?: { take?: number };
  }): Promise<{ data: Row[] }>;
};
const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

async function findSeller(scope: Scope, sellerId: string) {
  const { data } = await graphOf(scope).graph({
    entity: "seller",
    fields: ["id", "name", "status"],
    filters: { id: sellerId },
  });
  if (!data[0]) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Esa tienda no existe.");
  return data[0];
}

/** Whether a store can be deleted, and why not. */
export async function storeRemovalCheck(scope: Scope, sellerId: string) {
  const seller = await findSeller(scope, sellerId);
  const { data: orders } = await graphOf(scope).graph({
    entity: "order_seller",
    fields: ["order_id"],
    filters: { seller_id: sellerId },
    pagination: { take: 1000 },
  });
  const { data: offers } = await graphOf(scope).graph({
    entity: "offer",
    fields: ["id"],
    filters: { seller_id: sellerId },
    pagination: { take: 5000 },
  });
  const [, sales] = await scope
    .resolve<SalesCommissionsService>(AGESTYLES_SALES_COMMISSIONS_MODULE)
    .listAndCountAgentSales({ seller_id: sellerId }, { take: 1 });
  const history = [
    orders.length ? `${orders.length} ${orders.length === 1 ? "pedido" : "pedidos"}` : null,
    sales ? `${sales} ${sales === 1 ? "venta registrada" : "ventas registradas"}` : null,
  ].filter(Boolean);
  return {
    store: { id: String(seller.id), name: String(seller.name ?? ""), status: seller.status },
    orders: orders.length,
    offers: offers.length,
    can_delete: !history.length,
    reason:
      history.length === 0
        ? null
        : `Tiene ${history.join(" y ")}: si se elimina se pierde su historial. Ciérrala definitivamente.`,
  };
}

const plain = (text: unknown) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();

/** Deletes a store without orders, after its name is typed to confirm. */
export async function deleteStore(scope: Scope, sellerId: string, body: unknown) {
  const check = await storeRemovalCheck(scope, sellerId);
  const typed = (body as { confirm_name?: unknown } | undefined)?.confirm_name;
  if (!check.store.name || plain(typed) !== plain(check.store.name)) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Escribe el nombre exacto de la tienda para confirmar.",
    );
  }
  if (!check.can_delete) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, check.reason ?? "No se puede eliminar.");
  }

  // 1. Its offers leave the catalog.
  const { data: offers } = await graphOf(scope).graph({
    entity: "offer",
    fields: ["id"],
    filters: { seller_id: sellerId },
    pagination: { take: 5000 },
  });
  if (offers.length) {
    await deleteOffersWorkflow(scope as MedusaContainer).run({
      input: { ids: offers.map((offer) => String(offer.id)) },
    });
  }

  // 2. The products it created and nobody else sells go back to drafts.
  const { data: actions } = await graphOf(scope).graph({
    entity: "product_change_action",
    fields: ["product_id"],
    filters: { action: "PRODUCT_ADD", product_change: { created_by: sellerId } },
  });
  const ids = [...new Set(actions.map((row) => row.product_id).filter(Boolean))] as string[];
  let drafted = 0;
  if (ids.length) {
    const { data: others } = await graphOf(scope).graph({
      entity: "offer",
      fields: ["product_id"],
      filters: { product_id: ids },
    });
    const shared = new Set(others.map((offer) => String(offer.product_id)));
    const { data: products } = await graphOf(scope).graph({
      entity: "product",
      fields: ["id", "status"],
      filters: { id: ids.filter((id) => !shared.has(id)) },
    });
    const published = products.filter((product) => product.status !== "draft");
    if (published.length) {
      await updateProductsWorkflow(scope as MedusaContainer).run({
        input: {
          products: published.map((product) => ({
            id: String(product.id),
            status: "draft" as const,
          })),
        },
      });
    }
    drafted = published.length;
  }

  // 3. The store itself.
  await deleteSellersWorkflow(scope as MedusaContainer).run({ input: { ids: [sellerId] } });
  await forgetStorePayment(scope, sellerId);

  // 4. Its owner may apply again: the request stayed as sent, for a store that is gone (AG-203).
  const onboarding = scope.resolve<MerchantOnboardingService>(MERCHANT_ONBOARDING_MODULE);
  const applications = await onboarding.listStoreApplications({ seller_id: sellerId });
  for (const { id } of applications)
    await onboarding.updateStoreApplications({
      id,
      seller_id: null,
      handle: null,
      rejected_at: null,
      rejection_reason: null,
    });
  // 5. The catalogue files it sent (AG-223).
  await catalogRequests(scope).eraseStore(sellerId);
  return {
    deleted: true,
    name: check.store.name,
    offers: offers.length,
    products_drafted: drafted,
  };
}
