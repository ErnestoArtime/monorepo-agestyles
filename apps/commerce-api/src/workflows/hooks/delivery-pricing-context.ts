import { StepResponse } from "@medusajs/framework/workflows-sdk";
import { listShippingOptionsForCartWithPricingWorkflow } from "@medusajs/medusa/core-flows";
import { cartDeliveryContext } from "../../lib/delivery";

/** Gives the delivery provider each store's amounts for the cart being priced (AG-77). */
listShippingOptionsForCartWithPricingWorkflow.hooks.setCalculatedShippingPricingContext(
  async ({ input }, { container }) =>
    new StepResponse({
      agestyles_delivery: await cartDeliveryContext(container, input.cart_id),
    }),
);
