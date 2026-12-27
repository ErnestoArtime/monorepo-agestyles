import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { ManualPaymentsService } from "@agestyles/manual-payments";
import { orderIds, orderPaymentStates } from "../../../../lib/order-payment-states";

/** The same payment state the store reads, for the administration's order list (AG-201). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service = req.scope.resolve<ManualPaymentsService>("agestylesManualPayments");
  res.json({ order_payments: await orderPaymentStates(service, orderIds(req.query.order_id)) });
}
