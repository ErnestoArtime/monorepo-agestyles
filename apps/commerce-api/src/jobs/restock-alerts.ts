import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { notifyRestocked, restockService } from "../lib/restock-alerts";
import { sellableVariants } from "../lib/storefront-catalog";

/** AG-164: every five minutes, tells the customers waiting for something that can be bought again. */
export default async function restockAlerts(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  try {
    await container.resolve(Modules.LOCKING).execute(
      "agestyles-notifications:restock",
      async () => {
        // Nobody waiting: do not read the whole offer list.
        if (!(await restockService(container).pendingRequests()).length) return;
        const notified = await notifyRestocked(container, await sellableVariants(container));
        if (notified > 0) logger.info(`Restock alerts: ${notified} customers told`);
      },
      { timeout: 1 },
    );
  } catch (error) {
    logger.warn(
      `Restock alerts skipped: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
}

export const config = { name: "agestyles-restock-alerts", schedule: "*/5 * * * *" };
