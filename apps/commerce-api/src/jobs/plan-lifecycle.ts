import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { runPlanLifecycle } from "../lib/plan-billing";

/**
 * AG-82: once a day, every store with a plan gets its products shown or hidden as its plan says
 * (month by month without paying) and the notice that is due (a week before the end, then one
 * per month without paying).
 */
export default async function planLifecycle(container: MedusaContainer) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);
  try {
    await container.resolve(Modules.LOCKING).execute(
      "agestyles-plans:lifecycle",
      async () => {
        const { hidden, shown, notices } = await runPlanLifecycle(container);
        if (hidden || shown || notices) {
          logger.info(`Plans: ${hidden} products hidden, ${shown} shown, ${notices} notices`);
        }
      },
      { timeout: 1 },
    );
  } catch (error) {
    logger.warn(
      `Plan lifecycle skipped: ${error instanceof Error ? error.message : "unknown error"}`,
    );
  }
}

export const config = { name: "agestyles-plan-lifecycle", schedule: "20 7 * * *" };
