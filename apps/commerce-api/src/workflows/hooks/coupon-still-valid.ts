import { MedusaError } from "@medusajs/framework/utils";
import { completeCartWithSplitOrdersWorkflow } from "@mercurjs/core/workflows";
import { brokenCoupons } from "../../lib/coupons";

/**
 * A purchase is not completed with a coupon that stopped applying (AG-203): its minimum was only
 * checked when the code was typed, so taking products out afterwards kept the discount. The apps
 * take it off as the cart changes; this covers any other way in.
 */
completeCartWithSplitOrdersWorkflow.hooks.validate(async ({ input }, { container }) => {
  const [broken] = await brokenCoupons(container, input.cart_id);
  if (broken)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `El cupón ${broken.code} ya no se puede usar en esta compra. ${broken.message} Quítalo del carrito para continuar.`,
    );
});
