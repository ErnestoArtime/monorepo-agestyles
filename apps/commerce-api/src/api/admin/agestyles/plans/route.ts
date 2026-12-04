import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { assignPlan, listStorePlans, savePlan } from "../../../../lib/plans";
import { isSellerId } from "../../../../lib/store-info";

/** Marketplace administration (AG-82): the plans and every store's plan (Medusa protects /admin). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await listStorePlans(req.scope));
}

/**
 * `{ action: "save_plan", plan }` creates or updates a plan;
 * `{ action: "assign", seller_id, plan_id, add, remove, limits, starts_at, ends_at, note }`
 * gives a store a plan (`plan_id: null` takes it off: the store keeps everything).
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as { action?: unknown; plan?: unknown; seller_id?: unknown };
  if (body.action === "save_plan") {
    await savePlan(req.scope, body.plan);
  } else if (body.action === "assign") {
    if (!isSellerId(body.seller_id)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid store id.");
    }
    await assignPlan(req.scope, body.seller_id, req.body);
  } else {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Unknown action.");
  }
  res.json(await listStorePlans(req.scope));
}
