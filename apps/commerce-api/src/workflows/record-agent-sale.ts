import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { updateInventoryLevelsStep } from "@medusajs/medusa/core-flows";
import {
  AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
  type InventoryMovementsService,
} from "@agestyles/inventory-movements";
import {
  AGESTYLES_SALES_COMMISSIONS_MODULE,
  type SalesCommissionsService,
} from "@agestyles/sales-commissions";

export type AgentSaleWorkflowInput = {
  stock: { inventory_item_id: string; location_id: string; stocked_quantity: number }[];
  movements: Record<string, unknown>[];
  sale: Record<string, unknown>;
  entries: Record<string, unknown>[];
};

export const createSaleMovementsStep = createStep(
  "agestyles-create-agent-sale-movements",
  async (movements: Record<string, unknown>[], { container }) => {
    const service = container.resolve<InventoryMovementsService>(
      AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
    );
    const created = (await service.createInventoryMovements(movements as never)) as unknown as {
      id: string;
    }[];
    return new StepResponse(
      created,
      created.map((movement) => movement.id),
    );
  },
  async (ids, { container }) => {
    if (!ids?.length) return;
    await container
      .resolve<InventoryMovementsService>(AGESTYLES_INVENTORY_MOVEMENTS_MODULE)
      .deleteInventoryMovements(ids);
  },
);

// Medusa can only compensate a completed step. Persist the sale before attempting the ledger.
const createSaleStep = createStep(
  "agestyles-create-agent-sale",
  async (data: AgentSaleWorkflowInput["sale"], { container }) => {
    const service = container.resolve<SalesCommissionsService>(AGESTYLES_SALES_COMMISSIONS_MODULE);
    const sale = (await service.createAgentSales(data as never)) as unknown as { id: string };
    return new StepResponse(sale, sale.id);
  },
  async (id, { container }) => {
    if (id)
      await container
        .resolve<SalesCommissionsService>(AGESTYLES_SALES_COMMISSIONS_MODULE)
        .deleteAgentSales(id);
  },
);

const createEntriesStep = createStep(
  "agestyles-create-agent-sale-entries",
  async (
    { saleId, entries }: { saleId: string; entries: AgentSaleWorkflowInput["entries"] },
    { container },
  ) => {
    const service = container.resolve<SalesCommissionsService>(AGESTYLES_SALES_COMMISSIONS_MODULE);
    const created = entries.length
      ? ((await service.createCommissionEntries(
          entries.map((entry) => ({ ...entry, sale_id: saleId })) as never,
        )) as unknown as { id: string }[])
      : [];
    return new StepResponse(
      created,
      created.map((entry) => entry.id),
    );
  },
  async (ids, { container }) => {
    if (ids?.length)
      await container
        .resolve<SalesCommissionsService>(AGESTYLES_SALES_COMMISSIONS_MODULE)
        .deleteCommissionEntries(ids);
  },
);

/**
 * A sale registered by a sales agent: stock leaves the location, each line is
 * written to the inventory history as a `venta`, and the sale and its
 * commission entries are recorded. Any failure compensates the earlier steps.
 * Callers hold locks for the agent and every item/location involved.
 */
export const recordAgentSaleWorkflow = createWorkflow(
  "agestyles-record-agent-sale",
  (input: AgentSaleWorkflowInput) => {
    updateInventoryLevelsStep(input.stock);
    createSaleMovementsStep(input.movements);
    const sale = createSaleStep(input.sale);
    const entries = createEntriesStep({ saleId: sale.id, entries: input.entries });
    return new WorkflowResponse({ sale, entries });
  },
);
