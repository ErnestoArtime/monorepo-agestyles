import type { IProductModuleService } from "@medusajs/framework/types";
import { Modules } from "@medusajs/framework/utils";
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { removeProductOptionsFromProductStep } from "@medusajs/medusa/core-flows";
import {
  addProductAttributesToProductWorkflow,
  stageProductChangeWorkflow,
} from "@mercurjs/core/workflows";
import { DEFAULT_OPTION, type SizePlan } from "../lib/variant-size-list";

type Input = SizePlan & { product_id: string; change: Record<string, unknown> };

/**
 * Medusa's own step does not bring back the options of a variant when something fails later, and
 * the product was left with two options and no way to edit it.
 */
const sizeOnlyVariantStep = createStep(
  "agestyles-size-only-variant",
  async ({ product_id, list_option_id, variant }: Input, { container }) => {
    if (!variant) return new StepResponse(void 0);
    const products = container.resolve<IProductModuleService>(Modules.PRODUCT);
    // For a moment the product has both options and Medusa asks its variant for both.
    await products.updateProductVariants(variant.id, { options: variant.options });
    return new StepResponse(void 0, { product_id, list_option_id, variant_id: variant.id });
  },
  async (done, { container }) => {
    if (!done) return;
    const products = container.resolve<IProductModuleService>(Modules.PRODUCT);
    await products.removeProductOptionFromProduct({
      product_id: done.product_id,
      product_option_id: done.list_option_id,
    });
    await products.updateProductVariants(done.variant_id, {
      options: { [DEFAULT_OPTION]: DEFAULT_OPTION },
    });
  },
);

/**
 * Mercur gives a product created without sizes an internal option, and never lets it have others
 * later (AG-272). The size list takes its place and the rest of the edit goes in the same workflow,
 * so a product is not left with sizes and no variant of them.
 */
export const giveSizesWorkflow = createWorkflow("agestyles-give-sizes", (input: Input) => {
  addProductAttributesToProductWorkflow.runAsStep({
    input: transform({ input }, ({ input }) => ({
      product_id: input.product_id,
      add: [{ id: input.list_id, value_ids: input.value_ids }],
    })) as never,
  });
  sizeOnlyVariantStep(input);
  removeProductOptionsFromProductStep(
    transform({ input }, ({ input }) =>
      input.default_option_ids.map((id) => ({
        product_id: input.product_id,
        product_option_id: id,
      })),
    ),
  );
  const change = stageProductChangeWorkflow.runAsStep({
    input: transform({ input }, ({ input }) => input.change as never),
  });
  return new WorkflowResponse(change);
});
