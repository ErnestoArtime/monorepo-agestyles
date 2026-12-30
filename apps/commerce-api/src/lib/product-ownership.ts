import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";

type SellerModule = {
  listSellerMembers(filters: {
    seller_id: string;
    member_id: string;
  }): Promise<
    { seller_id: string; member_id: string; is_owner: boolean; role_id?: string | null }[]
  >;
};
type AuthModule = {
  listAuthIdentities(filters: {
    app_metadata: Record<string, unknown>;
  }): Promise<{ app_metadata?: Record<string, unknown> | null }[]>;
};

/** Whether this store member is also an administrator of the whole marketplace (AG-248). */
export async function isMarketplaceAdmin(scope: MedusaContainer, memberId: string) {
  if (!memberId) return false;
  const identities = await (
    scope.resolve(Modules.AUTH) as unknown as AuthModule
  ).listAuthIdentities({ app_metadata: { member_id: memberId } });
  return identities.some(
    ({ app_metadata }) => app_metadata?.member_id === memberId && !!app_metadata.user_id,
  );
}

/** The owner of the store or its «Administración»: both run the store. */
export async function runsStore(scope: MedusaContainer, sellerId: string, memberId: string) {
  const members = await scope.resolve<SellerModule>("seller").listSellerMembers({
    seller_id: sellerId,
    member_id: memberId,
  });
  return members.some(
    (row) =>
      row.member_id === memberId &&
      row.seller_id === sellerId &&
      (row.is_owner === true || row.role_id === "role_seller_administration"),
  );
}

/** An offer alone never grants control of the master product. Unrestricted live products
 * are shared, even when only their original creator has an offer today: those are changed at once
 * only by the administration of the marketplace. */
export async function productAccess(
  scope: MedusaContainer,
  sellerId: string,
  memberId: string,
  productId: string,
) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY);
  const filters = { product_id: productId };
  const [
    manager,
    admin,
    {
      data: [product],
    },
    { data: links },
    { data: offers },
    { data: creations },
  ] = await Promise.all([
    runsStore(scope, sellerId, memberId),
    isMarketplaceAdmin(scope, memberId),
    query.graph({ entity: "product", fields: ["status"], filters: { id: productId } }),
    query.graph({ entity: "product_seller", fields: ["seller_id"], filters }),
    query.graph({ entity: "offer", fields: ["seller_id"], filters }),
    query.graph({
      entity: "product_change_action",
      fields: ["product_change.created_by"],
      filters: { ...filters, action: "PRODUCT_ADD" },
    }),
  ]);
  const draft = product?.status === "draft" || product?.status === "proposed";
  const exclusive =
    !!product &&
    (links.length > 0 || (draft && creations.length > 0)) &&
    links.every((row) => row.seller_id === sellerId) &&
    offers.every((row) => row.seller_id === sellerId) &&
    creations.every((row) => row.product_change?.created_by === sellerId);
  return {
    exclusive,
    draft,
    status: product?.status,
    direct: !!product && (admin || (manager && exclusive)),
  };
}

/**
 * Whether the store works with this product: it sells it, or it is its own and still has no price.
 * The offer is born with the first price, so asking only for it left out the new drafts (AG-271).
 */
export async function worksWithProduct(
  scope: MedusaContainer,
  sellerId: string,
  memberId: string,
  productId: string,
) {
  const access = await productAccess(scope, sellerId, memberId, productId);
  if (access.exclusive || access.direct) return true;
  const { data } = await scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "offer",
    fields: ["seller_id"],
    filters: { product_id: productId },
  });
  return data.some((row) => row.seller_id === sellerId);
}
