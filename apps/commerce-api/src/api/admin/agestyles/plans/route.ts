import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import {
  decidePayment,
  listCollectedPayments,
  listPendingPayments,
  readBillingSettings,
  registerPayment,
  syncProductVisibility,
  writeBillingSettings,
} from "../../../../lib/plan-billing";
import { assignPlan, deletePlan, listStorePlans, savePlan } from "../../../../lib/plans";
import { isSellerId } from "../../../../lib/store-info";

/** Marketplace administration (AG-82): the plans and every store's plan (Medusa protects /admin). */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  res.json(await overview(req));
}

async function overview(req: AuthenticatedMedusaRequest) {
  const [plans, payments, billing, collected] = await Promise.all([
    listStorePlans(req.scope),
    listPendingPayments(req.scope),
    readBillingSettings(req.scope),
    listCollectedPayments(req.scope),
  ]);
  return { ...plans, payments, billing, collected };
}

/**
 * `{ action: "save_plan", plan }` creates or updates a plan;
 * `{ action: "assign", seller_id, plan_id, add, remove, limits, starts_at, ends_at, note }`
 * gives a store a plan (`plan_id: null` takes it off: the store keeps everything);
 * `{ action: "decide_payment", seller_id, payment_id, decision: "approve" | "reject", reason? }`;
 * `{ action: "register_payment", seller_id, plan_id, period, currency, method, reference, note,
 * request_id }` records one received in hand (AG-253);
 * `{ action: "delete_plan", plan_id }` deletes a plan no store has;
 * `{ action: "save_billing", usd_instructions, cup_instructions }` (how stores pay).
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const body = (req.body ?? {}) as {
    action?: unknown;
    plan?: unknown;
    plan_id?: unknown;
    seller_id?: unknown;
  };
  if (body.action === "save_plan") {
    await savePlan(req.scope, body.plan);
  } else if (body.action === "assign") {
    if (!isSellerId(body.seller_id)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid store id.");
    }
    await assignPlan(req.scope, body.seller_id, req.body);
    // A plan given by hand may end or lift the hiding of products right away.
    await syncProductVisibility(req.scope, body.seller_id);
  } else if (body.action === "decide_payment") {
    if (!isSellerId(body.seller_id)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Invalid store id.");
    }
    await decidePayment(req.scope, body.seller_id, req.body);
  } else if (body.action === "register_payment") {
    if (!isSellerId(body.seller_id)) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Elige la tienda que pagó.");
    }
    await registerPayment(req.scope, body.seller_id, req.body);
  } else if (body.action === "delete_plan") {
    await deletePlan(req.scope, body.plan_id);
  } else if (body.action === "save_billing") {
    await writeBillingSettings(req.scope, req.body);
  } else {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Unknown action.");
  }
  res.json(await overview(req));
}
