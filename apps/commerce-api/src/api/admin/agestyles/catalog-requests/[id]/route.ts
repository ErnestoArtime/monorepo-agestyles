import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import {
  announceCatalog,
  catalogRequests,
  describeRequests,
  lockCatalog,
} from "../../../../../lib/catalog-requests";
import { sellerName } from "../../../../../lib/notifications";
import { productsLeft } from "../../../../../lib/plans";
import { readStoreCurrency } from "../../../../../lib/store-currency";

/** One request, with what is needed to prepare the store: its plan's room and its rate. */
export async function GET(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const request = await catalogRequests(req.scope).find(req.params.id);
  // Not sent yet: still private to the store.
  if (request.status === "draft")
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró la solicitud.");
  const [[catalog_request], store, left, currency] = await Promise.all([
    describeRequests(req.scope, [request]),
    sellerName(req.scope, request.seller_id),
    productsLeft(req.scope, request.seller_id),
    readStoreCurrency(req.scope, request.seller_id),
  ]);
  res.json({
    catalog_request: { ...catalog_request, store: store ?? "Tienda" },
    products_left: left,
    cup_per_usd: currency.effective?.rate ?? null,
  });
}

/** New state, message to the store, or both. */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  const service = catalogRequests(req.scope);
  const { seller_id: sellerId } = await service.find(req.params.id);
  const message = await lockCatalog(req.scope, sellerId, async () =>
    service.decide(await service.find(req.params.id), req.auth_context.actor_id, req.body),
  );
  if (message)
    await announceCatalog(req.scope, {
      request_id: req.params.id,
      kind: "update",
      message_id: message.id,
    });
  res.json({ saved: true });
}
