import { adjustInventoryLevelsStep } from "@medusajs/medusa/core-flows";
import {
  createStep,
  createWorkflow,
  StepResponse,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";

// Replace only the upstream order modules. Run the real Admin workflow and
// nested commission workflow, including Medusa’s inventory step and compensation.
const begin = createStep(
  "fixture-begin-return",
  async (_, { container }) => new StepResponse({ return_id: container.resolve("receipt").id }),
);
export const beginReturnOrderWorkflow = createWorkflow(
  "fixture-begin",
  (input) => new WorkflowResponse(begin(input)),
);
const confirm = createStep(
  "fixture-confirm-return",
  async ({ return_id }, { container }) => {
    const receipt = container.resolve("receipt");
    receipt.receive(return_id);
    return new StepResponse(
      [
        {
          inventory_item_id: "stock",
          location_id: "shop-loc",
          adjustment: receipt.quantity,
        },
      ],
      return_id,
    );
  },
  async (id, { container }) => container.resolve("receipt").undo(id),
);
export const confirmReturnReceiveWorkflow = createWorkflow(
  "fixture-confirm",
  (input) => new WorkflowResponse(adjustInventoryLevelsStep(confirm(input))),
);
export const requestItemReturnWorkflow = { runAsStep() {} };
export const confirmReturnRequestWorkflow = requestItemReturnWorkflow;
export const beginReceiveReturnWorkflow = requestItemReturnWorkflow;
export const receiveItemReturnRequestWorkflow = requestItemReturnWorkflow;
