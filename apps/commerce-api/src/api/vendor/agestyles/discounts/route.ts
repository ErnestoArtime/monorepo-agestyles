import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { readDiscounts } from "../../../../lib/offer-discounts";

type StoreRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: { offers?: string };
  permissions_enforced?: boolean;
};

/** The sale of each reduced product of the store, for the label in «Productos» (AG-225). */
export async function GET(req: StoreRequest, res: MedusaResponse) {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id) {
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  }
  if (
    req.permissions_enforced !== true ||
    !["view", "edit", "manage"].includes(req.permissions?.offers ?? "")
  ) {
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite ver los precios.");
  }
  const rows = await readDiscounts(req.scope, { seller_id: sellerId });
  res.json({
    sales: rows.flatMap(({ product_id, price, sale }) =>
      sale && sale.amount < price
        ? [{ product_id, starts_at: sale.starts_at, ends_at: sale.ends_at }]
        : [],
    ),
  });
}
