import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { memberRecipient, notificationsService } from "../../../../../lib/notifications";

type SellerRequest = AuthenticatedMedusaRequest & { seller_context?: { seller_id?: string } };
type SellerModule = {
  listSellerMembers(filters: { member_id: string }): Promise<{ seller_id: string }[]>;
};

/** Unread of each store this person works in now, for the store switcher (AG-257). */
export async function GET(req: SellerRequest, res: MedusaResponse) {
  const { recipient_id: memberId } = await memberRecipient(req);
  const stores = await req.scope
    .resolve<SellerModule>("seller")
    .listSellerMembers({ member_id: memberId });
  res.json({
    unread: await notificationsService(req.scope).unreadByStore(
      memberId,
      stores.map(({ seller_id }) => seller_id),
    ),
  });
}
