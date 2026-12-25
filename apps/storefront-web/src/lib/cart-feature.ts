import Medusa from "@medusajs/js-sdk";
import { createBuyerCartFeature, type BuyerCartStorage } from "@agestyles/features-buyer/cart";

/** The cart's API client. Loaded on demand (AG-159): most visits never touch the cart. */
export function createCartFeature(
  config: { apiUrl: string; publishableKey: string },
  storage: BuyerCartStorage,
  storageKey: string,
) {
  const sdk = new Medusa({
    baseUrl: config.apiUrl,
    publishableKey: config.publishableKey,
    // No cookies: the gateway answers cross-origin requests without credentials.
    auth: { type: "jwt", jwtTokenStorageMethod: "nostore" },
  });
  return createBuyerCartFeature(sdk.client, storage, storageKey);
}
