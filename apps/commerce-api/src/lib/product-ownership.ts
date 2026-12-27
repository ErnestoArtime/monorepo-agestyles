import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

type SellerModule = {
  listSellerMembers(filters: {
    seller_id: string;
    member_id: string;
  }): Promise<{ seller_id: string; member_id: string; is_owner: boolean }[]>;
};
export async function isStoreOwner(scope: MedusaContainer, sellerId: string, memberId: string) {
  const members = await scope.resolve<SellerModule>("seller").listSellerMembers({
    seller_id: sellerId,
    member_id: memberId,
  });
  return members.some(
    (row) => row.member_id === memberId && row.seller_id === sellerId && row.is_owner === true,
  );
}

/** An offer alone never grants control of the master product. Unrestricted live products
 * are shared, even when only their original creator has an offer today. */
export async function productAccess(
  scope: MedusaContainer,
  sellerId: string,
  memberId: string,
  productId: string,
) {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY);
  const filters = { product_id: productId };
  const [
    owner,
    {
      data: [product],
    },
    { data: links },
    { data: offers },
    { data: creations },
  ] = await Promise.all([
    isStoreOwner(scope, sellerId, memberId),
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
  return { exclusive, draft, status: product?.status, direct: owner && exclusive };
}
