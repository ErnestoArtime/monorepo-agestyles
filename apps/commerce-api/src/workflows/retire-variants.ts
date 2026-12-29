import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { deleteProductsWorkflow } from "@medusajs/medusa/core-flows";
import {
  confirmProductChangeWorkflow,
  deleteOffersWorkflow,
  recordProductAuditChangeWorkflow,
  stageProductChangeWorkflow,
} from "@mercurjs/core/workflows";
import {
  AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
  type InventoryMovementsService,
} from "@agestyles/inventory-movements";
import type { retiredMovements } from "../lib/retired-stock-rules";

type Movements = ReturnType<typeof retiredMovements>;
type Retired = { movements: Movements; offer_ids: string[] };

/**
 * The «baja» of what is about to disappear. The item goes with its variant, so only the history is
 * written; if a later step fails it is taken back and nothing was lost.
 */
const recordRetiredStockStep = createStep(
  "agestyles-record-retired-stock",
  async (movements: Movements, { container }) => {
    if (!movements.length) return new StepResponse([] as string[], [] as string[]);
    const service = container.resolve<InventoryMovementsService>(
      AGESTYLES_INVENTORY_MOVEMENTS_MODULE,
    );
    const created = await service.createInventoryMovements(movements);
    const ids = created.map(({ id }) => id);
    return new StepResponse(ids, ids);
  },
  async (ids, { container }) => {
    if (!ids?.length) return;
    await container
      .resolve<InventoryMovementsService>(AGESTYLES_INVENTORY_MOVEMENTS_MODULE)
      .deleteInventoryMovements(ids);
  },
);

/** A change of the sheet applied at once that retires variants. */
export const stageRetiringVariantsWorkflow = createWorkflow(
  "agestyles-stage-retiring-variants",
  (input: Retired & { change: Record<string, unknown> }) => {
    recordRetiredStockStep(input.movements);
    const change = stageProductChangeWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => input.change as never),
    });
    when({ input }, ({ input }) => input.offer_ids.length > 0).then(() => {
      deleteOffersWorkflow.runAsStep({
        input: transform({ input }, ({ input }) => ({ ids: input.offer_ids })),
      });
    });
    return new WorkflowResponse(change);
  },
);

/** The same when the administration approves the request of a store. */
export const confirmRetiringVariantsWorkflow = createWorkflow(
  "agestyles-confirm-retiring-variants",
  (input: Retired & { change_id: string; confirmed_by: string }) => {
    recordRetiredStockStep(input.movements);
    confirmProductChangeWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => ({
        ids: [input.change_id],
        confirmed_by: input.confirmed_by,
      })),
    });
    when({ input }, ({ input }) => input.offer_ids.length > 0).then(() => {
      deleteOffersWorkflow.runAsStep({
        input: transform({ input }, ({ input }) => ({ ids: input.offer_ids })),
      });
    });
    return new WorkflowResponse(void 0);
  },
);

/** Deletes a product nobody ever bought. Who did it stays in its changes. */
export const deleteUnsoldProductWorkflow = createWorkflow(
  "agestyles-delete-unsold-product",
  (input: Retired & { product_id: string; seller_id: string; note: string }) => {
    recordRetiredStockStep(input.movements);
    recordProductAuditChangeWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => ({
        actor_id: input.seller_id,
        changes: [
          {
            product_id: input.product_id,
            internal_note: input.note,
            actions: [{ product_id: input.product_id, action: "PRODUCT_DELETE", details: {} }],
          },
        ],
      })) as never,
    });
    deleteProductsWorkflow.runAsStep({
      input: transform({ input }, ({ input }) => ({ ids: [input.product_id] })),
    });
    when({ input }, ({ input }) => input.offer_ids.length > 0).then(() => {
      deleteOffersWorkflow.runAsStep({
        input: transform({ input }, ({ input }) => ({ ids: input.offer_ids })),
      });
    });
    return new WorkflowResponse(void 0);
  },
);
