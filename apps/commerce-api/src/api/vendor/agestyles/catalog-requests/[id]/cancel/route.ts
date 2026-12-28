import type { MedusaResponse } from "@medusajs/framework/http";
import { changeOwnRequest } from "../../../../../../lib/catalog-requests";
import type { CommissionRequest } from "../../../../../../lib/vendor-commissions";

/** The store no longer needs it. One that was never sent is deleted with its files. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  await changeOwnRequest(req, (service, request) => service.cancel(request));
  res.json({ canceled: true });
}
