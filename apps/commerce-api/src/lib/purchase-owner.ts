import type { SellerRequest } from "./vendor-inventory-movements";

export async function purchaseOwner(req: SellerRequest, enabledSellers: string | undefined) {
  const seller = req.seller_context?.seller_id,
    actor = req.auth_context?.actor_id;
  if (
    req.auth_context?.actor_type !== "member" ||
    !seller ||
    !actor ||
    !enabledSellers
      ?.split(",")
      .map((s) => s.trim())
      .includes(seller)
  )
    return null;
  const module = req.scope.resolve<{
    listSellerMembers(filter: {
      seller_id: string;
      member_id: string;
    }): Promise<{ seller_id: string; member_id: string; is_owner: boolean }[]>;
  }>("seller");
  const memberships = await module.listSellerMembers({ seller_id: seller, member_id: actor });
  return memberships.some(
    (m) => m.is_owner === true && m.seller_id === seller && m.member_id === actor,
  )
    ? { seller, actor }
    : null;
}
