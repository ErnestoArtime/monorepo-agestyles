import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { catalogRequests } from "../../../../lib/catalog-requests";
import { queryGraph } from "../../../../lib/notifications";
import { SENT_OPEN } from "../../../../modules/catalog-requests/catalog-request-rules";
import type { CatalogRequestRecord } from "../../../../modules/catalog-requests/service";

/** Catalogues to prepare (AG-223): the open ones first in line, or all with `status=all`. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const all = req.query.status === "all";
  const service = catalogRequests(req.scope);
  const requests = (await service.listCatalogRequests(
    { status: all ? [...SENT_OPEN, "ready", "rejected", "canceled"] : SENT_OPEN },
    { order: { sent_at: all ? "DESC" : "ASC" }, take: 200 },
  )) as unknown as CatalogRequestRecord[];
  const [files, waiting, sellers] = await Promise.all([
    service.filesOf(requests.map(({ id }) => id)),
    service.countWaiting(),
    requests.length
      ? queryGraph(req.scope)
          .graph({
            entity: "seller",
            fields: ["id", "name"],
            filters: { id: [...new Set(requests.map(({ seller_id }) => seller_id))] },
          })
          .then(({ data }) => data)
      : ([] as Record<string, unknown>[]),
  ]);
  const names = new Map(sellers.map((seller) => [seller.id, seller.name] as const));
  res.json({
    waiting,
    catalog_requests: requests.map(({ id, seller_id, status, sent_at, links }) => ({
      id,
      status,
      sent_at,
      store: names.get(seller_id) ?? "Tienda",
      files: files.filter((file) => file.request_id === id).length,
      links: links.length,
    })),
  });
}
