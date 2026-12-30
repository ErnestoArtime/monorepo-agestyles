import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { productPage } from "../../../../../lib/product-page";

/** Public: what the page of a published product says of its colours, measures and stores (AG-256). */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const page = /^prod_[A-Za-z0-9]+$/.test(req.params.id)
    ? await productPage(req.scope, req.params.id)
    : null;
  if (!page) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Producto no encontrado.");
  res.setHeader("cache-control", "public, max-age=60");
  res.json(page);
}
