import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { readPublicPlans } from "../../../../lib/plan-billing";

/** Public price list for the «Planes» page (AG-82): plans, today's CUP price and the trial. */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  res.setHeader("cache-control", "public, max-age=300");
  res.json(await readPublicPlans(req.scope));
}
