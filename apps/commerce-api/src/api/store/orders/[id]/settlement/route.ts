import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import { z } from "zod";
import { orderSellerId } from "../../../../../lib/notifications";
import { chooseSettlement, currentSettlement } from "../../../../../lib/order-settlement";

/** AG-78: the buyer's choice of paying in USD or CUP for one of their own orders. */
export const AUTHENTICATE = true;

const bodySchema = z.object({ currency: z.enum(["usd", "cup"]) });

type ManualPayments = { listForOrder(orderId: string): Promise<{ status: string }[]> };

async function ownOrder(req: AuthenticatedMedusaRequest) {
  const actorId = req.auth_context?.actor_id;
  if (!actorId) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Authentication is required.");
  }
  const orderService = req.scope.resolve(Modules.ORDER) as unknown as {
    retrieveOrder(
      id: string,
      config?: Record<string, unknown>,
    ): Promise<{ id: string; customer_id: string }>;
  };
  const order = await orderService
    .retrieveOrder(req.params.id, { select: ["id", "customer_id"] })
    .catch(() => null);
  if (!order || order.customer_id !== actorId) {
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${req.params.id} was not found.`);
  }
  return order;
}

export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const order = await ownOrder(req);
  res.json({ settlement: await currentSettlement(req.scope, order.id) });
}

export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const order = await ownOrder(req);
  const parsed = bodySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "currency must be usd or cup.");
  }
  const sellerId = await orderSellerId(req.scope, order.id);
  if (!sellerId) {
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Este pedido no admite elegir moneda.");
  }
  const payments = req.scope.resolve("agestylesManualPayments") as unknown as ManualPayments;
  const proofs = await payments.listForOrder(order.id);
  const hasOpenProof = proofs.some((p) => p.status === "pending" || p.status === "verified");
  const settlement = await chooseSettlement(
    req.scope,
    order.id,
    sellerId,
    parsed.data.currency,
    hasOpenProof,
  );
  res.json({ settlement });
}
