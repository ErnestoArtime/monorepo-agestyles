import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { ManualPaymentsService } from "@agestyles/manual-payments";
import {
  orderIds,
  orderPaymentStates,
  withCollectorNames,
} from "../../../../lib/order-payment-states";

/** The same payment state the store reads, for the administration's order list (AG-201). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve<ManualPaymentsService>("agestylesManualPayments");
  const states = await orderPaymentStates(service, orderIds(req.query.order_id));
  res.json({
    order_payments: await withCollectorNames(
      req.scope.resolve(ContainerRegistrationKeys.QUERY) as never,
      states,
    ),
  });
}
