import { createWorkflow, transform, WorkflowResponse } from "@medusajs/framework/workflows-sdk";
import { updateInventoryLevelsStep } from "@medusajs/medusa/core-flows";
import { createSaleMovementsStep, type AgentSaleWorkflowInput } from "./record-agent-sale";
import {
  createSaleEntriesStep,
  updateSaleStep,
  type SettleAgentSaleInput,
} from "./settle-agent-sale";

export type CancelManualSaleInput = SettleAgentSaleInput &
  Pick<AgentSaleWorkflowInput, "stock" | "movements">;

/**
 * The reverse of `record-agent-sale` (AG-252): the units go back, written in the history of the
 * stock, the sale is marked and its commission debited. All of it or nothing. Callers hold the
 * locks of the agent and of every item and location, and have read the sale inside them.
 */
export const cancelManualSaleWorkflow = createWorkflow(
  "agestyles-cancel-manual-sale",
  (input: CancelManualSaleInput) => {
    updateInventoryLevelsStep(input.stock);
    createSaleMovementsStep(input.movements);
    const sale = updateSaleStep(
      transform(input, ({ sale_id, previous, next }) => ({ sale_id, previous, next })),
    );
    createSaleEntriesStep(transform(input, ({ sale_id, entries }) => ({ sale_id, entries })));
    return new WorkflowResponse(sale);
  },
);
