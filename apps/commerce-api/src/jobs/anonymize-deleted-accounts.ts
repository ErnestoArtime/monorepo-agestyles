import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { finishDeletedAccounts } from "../lib/account-deletion";

/** Orders on their way when the buyer deleted the account lose the delivery data once finished. */
export default async function anonymizeDeletedAccounts(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  try {
    const orders = await container
      .resolve(Modules.LOCKING)
      .execute("agestyles-deleted-accounts", () => finishDeletedAccounts(container), {
        timeout: 1,
      });
    if (orders) logger.info(`Deleted accounts: ${orders} finished orders anonymized`);
  } catch (error) {
    logger.warn(
      `Deleted accounts not finished: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
}

export const config = { name: "agestyles-anonymize-deleted-accounts", schedule: "50 4 * * *" };
