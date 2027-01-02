import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { queryGraph } from "../lib/notifications";
import { currentSales } from "../lib/offer-discounts";
import { readPublicationEvidence } from "../lib/product-publication";
import { readRatings } from "../lib/reviews";
import { catalogIndex } from "../lib/storefront-catalog";

/**
 * Keeps Tienda's catalog ready (AG-360): reading it takes seconds, and with few visits nearly each
 * one used to wait for it. More often than the age at which a list is no longer served.
 */
export default async function warmCatalog(container: MedusaContainer) {
  try {
    const query = queryGraph(container);
    const [{ data: keys }, { data: regions }] = await Promise.all([
      query.graph({
        entity: "api_key",
        fields: ["token", "revoked_at"],
        filters: { type: "publishable" },
      }),
      query.graph({ entity: "region", fields: ["id"] }),
    ]);
    for (const { token, revoked_at } of keys as { token: string; revoked_at?: unknown }[]) {
      if (revoked_at) continue;
      for (const { id } of regions as { id: string }[])
        await catalogIndex(
          id,
          token,
          () => currentSales(container),
          () => readRatings(container, "product"),
          (ids) => readPublicationEvidence(container, ids),
        );
    }
  } catch (error) {
    container
      .resolve(ContainerRegistrationKeys.LOGGER)
      .warn(`Catalog warm-up skipped: ${error instanceof Error ? error.message : "unknown error"}`);
  }
}

export const config = { name: "agestyles-warm-catalog", schedule: "*/5 * * * *" };
