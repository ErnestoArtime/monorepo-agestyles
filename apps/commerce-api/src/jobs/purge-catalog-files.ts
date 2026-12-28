import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import { catalogRequests } from "../lib/catalog-requests";

/** The files a store sent are deleted 60 days after its request is closed (AG-223). */
export default async function purgeCatalogFiles(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  try {
    const purged = await catalogRequests(container).purge();
    if (purged) logger.info(`Catalogue files removed from ${purged} old requests`);
  } catch (error) {
    logger.warn(
      `Catalogue file retention failed: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
}

export const config = { name: "agestyles-purge-catalog-files", schedule: "10 5 * * *" };
