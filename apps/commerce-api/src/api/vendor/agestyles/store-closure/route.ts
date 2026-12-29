import type { MedusaResponse } from "@medusajs/framework/http";
import { isMarketplaceAdmin } from "../../../../lib/product-ownership";
import { readClosure, writeClosure } from "../../../../lib/store-closure";
import { managedStore } from "../../../../lib/store-manager";
import { resolveCommissionActor, type CommissionRequest } from "../../../../lib/vendor-commissions";

/** Whether the store is closed for now (AG-257); the whole team reads it. */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const { sellerId, memberId, isManager } = await resolveCommissionActor(req);
  res.json({
    closure: await readClosure(req.scope, sellerId),
    can_edit: isManager || (await isMarketplaceAdmin(req.scope, memberId)),
  });
}

export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const { sellerId } = await managedStore(req);
  res.json({
    closure: await writeClosure(req.scope, sellerId, req.body),
    can_edit: true,
  });
}
