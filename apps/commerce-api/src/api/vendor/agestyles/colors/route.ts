import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { readColorList } from "../../../../lib/color-list";
import { COLOR_NAME, offeredColors } from "../../../../lib/color-rules";

type StoreRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: { products?: string };
  permissions_enforced?: boolean;
};

/** Colours to choose from for a new product. Reading never creates the list. */
export async function GET(req: StoreRequest, res: MedusaResponse) {
  if (!req.seller_context?.seller_id || !req.auth_context?.actor_id)
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  if (
    req.permissions_enforced !== true ||
    !["edit", "manage"].includes(req.permissions?.products ?? "")
  )
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Tu rol no permite gestionar productos.");
  const list = await readColorList(req.scope);
  res.json({ name: list?.name ?? COLOR_NAME, colors: offeredColors(list) });
}
