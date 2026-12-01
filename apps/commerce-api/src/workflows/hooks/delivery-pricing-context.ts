import { StepResponse } from "@medusajs/framework/workflows-sdk";
import { listShippingOptionsForCartWithPricingWorkflow } from "@medusajs/medusa/core-flows";
import { cartDeliveryContext } from "../../lib/delivery";

/**
 * Gives the delivery provider each store's amounts for the cart being priced (AG-77). It runs
 * for every cart, so a failure here must never block checkout: without the context only the
 * calculated delivery options become unavailable.
 */
listShippingOptionsForCartWithPricingWorkflow.hooks.setCalculatedShippingPricingContext(
  async ({ input }, { container }) => {
    try {
      return new StepResponse({
        agestyles_delivery: await cartDeliveryContext(container, input.cart_id),
      });
    } catch {
      return new StepResponse({});
    }
  },
);
