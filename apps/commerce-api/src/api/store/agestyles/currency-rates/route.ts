import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { publicCurrencyRates } from "../../../../lib/store-currency";

/** Public: the platform rate and the effective rate of each store that has its own (AG-78). */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("cache-control", "public, max-age=120");
  res.json(await publicCurrencyRates(req.scope));
}
