import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { watchedResponse } from "../../../../../lib/restock-alerts";

/** Public: whether this product offers «Avísame cuando vuelva» when it is sold out (AG-164). */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("cache-control", "public, max-age=30");
  res.json(await watchedResponse(req.scope, req.params.id));
}
