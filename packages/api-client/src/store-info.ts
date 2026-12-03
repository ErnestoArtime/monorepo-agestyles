import type { StoreInfo } from "@agestyles/domain/store-info";
import type { StoreTemplate } from "@agestyles/domain/store-template";
import type { StoreClient } from "./transport";

export type { StoreInfo, DayHours, OpenStatus, SocialKey } from "@agestyles/domain/store-info";
export {
  addressLine,
  defaultHours,
  DAYS,
  emailHref,
  emptyStoreInfo,
  fulfillmentSummary,
  hasStoreInfo,
  hoursSummary,
  mapsHref,
  phoneHref,
  SOCIAL_KEYS,
  SOCIAL_LABEL,
  storeOpenStatus,
  whatsappHref,
} from "@agestyles/domain/store-info";

/**
 * The public information of an open store (AG-55), by seller id (Tienda) or handle (Catálogo).
 * Null when the store published nothing or it cannot be read: the apps then hide the section.
 */
export async function getPublicStoreInfo(
  client: StoreClient,
  by: { sellerId?: string; handle?: string },
): Promise<StoreInfo | null> {
  return (await getPublicStorePage(client, by)).info;
}

/**
 * Information and chosen look (AG-80) of an open store in one request. `template` is null when
 * the store is not public or it cannot be read: the page then uses the default look.
 */
export async function getPublicStorePage(
  client: StoreClient,
  by: { sellerId?: string; handle?: string },
): Promise<{ info: StoreInfo | null; template: StoreTemplate | null }> {
  try {
    const result = await client.fetch<{
      info: StoreInfo | null;
      template?: StoreTemplate | null;
    }>("/store/agestyles/store-info", {
      query: by.sellerId ? { seller_id: by.sellerId } : { handle: by.handle ?? "" },
    });
    return { info: result.info ?? null, template: result.template ?? null };
  } catch {
    return { info: null, template: null };
  }
}
