import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import type { ManualPaymentsService } from "@agestyles/manual-payments";

type SellerRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: Record<string, string | undefined>;
  permissions_enforced?: boolean;
};

/**
 * `GET ?order_id=order_a,order_b`: how the payment of the store's orders is going (AG-179). A
 * verified manual payment does not change Medusa's `payment_status`, so without this the store
 * kept reading «Autorizado» after being paid. Only this store's proofs, and only their state:
 * the buyer's reference and receipt stay with the administration.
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
  const ids = String(req.query.order_id ?? "")
    .split(",")
    .filter((id) => /^order_[A-Za-z0-9]+$/.test(id))
    .slice(0, 100);
  if (!ids.length) return res.json({ order_payments: [] });
  const service = req.scope.resolve<ManualPaymentsService>("agestylesManualPayments");
  const proofs = (await service.listManualPayments(
    { order_id: ids, seller_id: sellerId },
    { select: ["id", "order_id", "status", "created_at"], order: { created_at: "ASC" } },
  )) as unknown as { order_id: string; status: string }[];
  // The last proof decides, but a verified one always wins over a later rejected attempt.
  const byOrder = new Map<string, string>();
  for (const { order_id, status } of proofs) {
    if (byOrder.get(order_id) !== "verified") byOrder.set(order_id, status);
  }
  res.json({
    order_payments: [...byOrder].map(([order_id, status]) => ({ order_id, status })),
  });
}
