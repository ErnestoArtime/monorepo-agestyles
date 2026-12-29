import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import type { ManualPaymentsService } from "@agestyles/manual-payments";
import {
  orderIds,
  orderPaymentStates,
  withCollectorNames,
} from "../../../../lib/order-payment-states";

type SellerRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: Record<string, string | undefined>;
  permissions_enforced?: boolean;
};

/**
 * `GET ?order_id=order_a,order_b`: how the payment of the store's orders is going (AG-179). A
 * verified manual payment does not change Medusa's `payment_status`, so without this the store
 * kept reading «Autorizado» after being paid. Only this store's proofs, with the reference, the
 * amount and why it was rejected or voided (AG-251): the money goes to its account and nobody else
 * can look for it there.
 * When the store itself recorded the payment it says who did it and when (AG-208).
 */
export async function GET(req: SellerRequest, res: MedusaResponse) {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  }
  const right = req.permissions?.orders;
  if (req.permissions_enforced !== true || !right || right === "none") {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite consultar pedidos.");
  }
  const service = req.scope.resolve<ManualPaymentsService>("agestylesManualPayments");
  res.json({
    order_payments: await withCollectorNames(
      req.scope.resolve(ContainerRegistrationKeys.QUERY) as never,
      await orderPaymentStates(service, orderIds(req.query.order_id), sellerId),
    ),
  });
}
