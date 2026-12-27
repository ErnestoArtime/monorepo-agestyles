import { completeCartWithSplitOrdersWorkflow } from "@mercurjs/core/workflows";
import { validateCheckoutCoupons } from "../../lib/coupons";

// Mercur 2.4.1 supplies offer links, adjustments and customer.id before splitting the cart.
completeCartWithSplitOrdersWorkflow.hooks.validate(async ({ cart }, { container }) => {
  await validateCheckoutCoupons(container, cart);
});
