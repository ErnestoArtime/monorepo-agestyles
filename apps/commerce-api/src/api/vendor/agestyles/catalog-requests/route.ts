import type { MedusaResponse } from "@medusajs/framework/http";
import {
  catalogManager,
  catalogRequests,
  describeRequests,
  lockCatalog,
} from "../../../../lib/catalog-requests";
import type { CatalogRequestRecord } from "../../../../modules/catalog-requests/service";
import type { CommissionRequest } from "../../../../lib/vendor-commissions";

/** The store's requests, newest first: the open one, if any, and the finished ones. */
export async function GET(req: CommissionRequest, res: MedusaResponse) {
  const { sellerId } = await catalogManager(req);
  const requests = (await catalogRequests(req.scope).listCatalogRequests(
    { seller_id: sellerId },
    { order: { created_at: "DESC" }, take: 10 },
  )) as unknown as CatalogRequestRecord[];
  res.json({ catalog_requests: await describeRequests(req.scope, requests) });
}

/** Creates the store's request or rewrites it while it is not sent; files go one by one after. */
export async function POST(req: CommissionRequest, res: MedusaResponse) {
  const { sellerId, memberId } = await catalogManager(req);
  const request = await lockCatalog(req.scope, sellerId, () =>
    catalogRequests(req.scope).saveDraft(sellerId, memberId, req.body),
  );
  const [catalog_request] = await describeRequests(req.scope, [request]);
  res.json({ catalog_request });
}
