import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework";
import { catalogRequests, type CatalogEvent } from "../lib/catalog-requests";
import {
  AGESTYLES_EVENTS,
  notifyAdmins,
  notifySellerMembers,
  sellerName,
  withNotificationRetries,
} from "../lib/notifications";

/** «Trae tu catálogo» (AG-223): requests and answers → administration; its news → the store. */
async function notifyCatalogRequests({ event, container }: SubscriberArgs<CatalogEvent>) {
  const { request_id: requestId, kind, message_id: messageId } = event.data;
  const service = catalogRequests(container);
  // It may have been deleted with its store before a late delivery.
  const [request] = await service.listCatalogRequests({ id: requestId });
  if (!request) return;
  if (kind !== "update") {
    await notifyAdmins(container, {
      event_code: kind === "sent" ? "admin_catalog_request" : "admin_catalog_reply",
      params: { store: await sellerName(container, request.seller_id), request_id: requestId },
      key: [event.name, kind, messageId ?? requestId],
    });
    return;
  }
  const message = (await service.messagesOf([requestId])).find(({ id }) => id === messageId);
  if (!message) return;
  await notifySellerMembers(container, {
    event_code: "seller_catalog_request_updated",
    seller_id: request.seller_id,
    params: { status: message.status, message: message.body },
    key: [event.name, message.id],
  });
}

export default withNotificationRetries("notify-catalog-requests", notifyCatalogRequests);

export const config: SubscriberConfig = {
  event: AGESTYLES_EVENTS.CATALOG_REQUEST,
  context: { subscriberId: "agestyles-notify-catalog-requests" },
};
