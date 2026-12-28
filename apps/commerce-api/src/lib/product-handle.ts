import { randomBytes } from "node:crypto";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, toHandle } from "@medusajs/framework/utils";

/**
 * The product's public address. Medusa takes it from the name and refuses a repeated one, so a
 * second «Camiseta deportiva», even from another store, could not be created (AG-180).
 */
export async function freeHandle(
  scope: Pick<MedusaContainer, "resolve">,
  wanted: string,
): Promise<string> {
  const base = toHandle(wanted) || "producto";
  const query = scope.resolve(ContainerRegistrationKeys.QUERY);
  const { data } = await query.graph({
    entity: "product",
    fields: ["id"],
    filters: { handle: base },
    withDeleted: true,
  } as never);
  return data.length ? `${base}-${randomBytes(3).toString("hex")}` : base;
}
