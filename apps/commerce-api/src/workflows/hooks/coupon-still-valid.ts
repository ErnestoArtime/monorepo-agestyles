import { completeCartWithSplitOrdersWorkflow } from "@mercurjs/core/workflows";
import { assertBuyerNotBlocked } from "../../lib/blocked-accounts";
import { validateCheckoutCoupons } from "../../lib/coupons";
import { assertStoresOpen } from "../../lib/store-closure";

type CartItem = { offer?: { seller_id?: string } | null };

// Mercur 2.4.1 supplies offer links, adjustments and customer.id before splitting the cart.
completeCartWithSplitOrdersWorkflow.hooks.validate(async ({ cart }, { container }) => {
  // A retry of a purchase already made must still get its order.
  if (!cart.completed_at) {
    // At the counter it is the store that sells, and it sees who is buying.
    if (!cart.metadata?.pos_payment_method) await assertBuyerNotBlocked(container, cart.email);
    await assertStoresOpen(
      container,
      (cart.items ?? []).map((item: CartItem) => item.offer?.seller_id),
    );
  }
  await validateCheckoutCoupons(container, cart);
});
