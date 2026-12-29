import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import { parseStockAlert, storedStockAlert } from "./stock-alert-rules";

type Scope = Pick<MedusaContainer, "resolve">;
type Row = { id: string; metadata?: Record<string, unknown> | null };
const KEY = "agestyles_stock_alert";

async function sellers(scope: Scope, ids: string[]): Promise<Row[]> {
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as {
    graph(input: unknown): Promise<{ data: Row[] }>;
  };
  const { data } = await query.graph({
    entity: "seller",
    fields: ["id", "metadata"],
    filters: { id: ids },
  });
  return data;
}

/** Units at which each store wants to be told; 0 is only when something runs out. */
export async function readStockAlerts(scope: Scope, ids: string[]): Promise<Map<string, number>> {
  return new Map(
    (await sellers(scope, ids)).map(({ id, metadata }) => [id, storedStockAlert(metadata?.[KEY])]),
  );
}

export async function writeStockAlert(scope: Scope, sellerId: string, value: unknown) {
  const threshold = parseStockAlert(value);
  const [seller] = await sellers(scope, [sellerId]);
  if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró la tienda.");
  await updateSellersWorkflow(scope as MedusaContainer).run({
    input: {
      selector: { id: sellerId },
      update: { metadata: { ...(seller.metadata ?? {}), [KEY]: threshold } },
    },
  });
  return threshold;
}
