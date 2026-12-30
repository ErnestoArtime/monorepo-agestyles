import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { cancelProductChangeWorkflow } from "@mercurjs/core/workflows";
import type { CurrentProduct } from "./product-changes";
import { dropVacatedValues } from "./product-option-values";

type Action = { action?: string | null; details?: Record<string, any> | null };
type Change = { id: string; status: string; actions?: Action[] | null };

/** The sizes and colours a request brought to the product, which only it was going to use. */
export function requestedOptions(actions: Action[]): NonNullable<CurrentProduct["variants"]> {
  return actions.flatMap(({ action, details }) => {
    const options =
      action === "VARIANT_ADD"
        ? details?.variant?.options
        : action === "VARIANT_UPDATE"
          ? details?.fields?.options
          : null;
    return options
      ? [
          {
            id: "",
            options: Object.entries(options as Record<string, string>).map(([title, value]) => ({
              value,
              option: { title },
            })),
          },
        ]
      : [];
  });
}

/**
 * Takes back what this store sent to review (AG-250 C6). False when there was nothing waiting:
 * a second tap, or AgeStyles decided first.
 */
export async function withdrawRequest(
  scope: MedusaContainer,
  sellerId: string,
  memberId: string,
  productId: string,
): Promise<boolean> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY);
  const read = async (filters: Record<string, unknown>) =>
    (
      await query.graph({
        entity: "product_change",
        fields: ["id", "status", "actions.action", "actions.details"],
        filters,
      })
    ).data as unknown as Change[];
  const pending = await read({ product_id: productId, created_by: sellerId, status: "pending" });
  let withdrawn = false;
  for (const { id } of pending)
    // With the key of who approves it: only one of the two decides.
    await scope.resolve(Modules.LOCKING).execute(
      `agestyles-product-change:${id}`,
      async () => {
        const [change] = await read({ id });
        if (change?.status !== "pending") return;
        await cancelProductChangeWorkflow(scope).run({ input: { id, canceled_by: memberId } });
        withdrawn = true;
        // Already withdrawn: a size left in the list is not worth an error.
        await dropVacatedValues(scope, productId, requestedOptions(change.actions ?? [])).catch(
          (error) =>
            scope.resolve(ContainerRegistrationKeys.LOGGER).error("Unused option values", error),
        );
      },
      { timeout: 15 },
    );
  return withdrawn;
}
