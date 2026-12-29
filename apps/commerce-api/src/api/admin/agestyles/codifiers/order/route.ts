import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import { sameMembers } from "../../../../../lib/codifier-rules";
import { codifierList, invalid, requireAdministrator } from "../../../../../lib/codifiers";
import { clearCatalogCache } from "../../../../../lib/storefront-catalog";

type Sql = { raw(sql: string, bindings: Record<string, unknown>): Promise<unknown> };
type Body = { list?: unknown; ids?: unknown };

/**
 * `{ list, ids }`: the values of a list of sizes or colours, in their new order. Without `list`,
 * the types of size themselves (AG-254). Everything is written at once.
 */
export async function POST(req: AuthenticatedMedusaRequest<Body>, res: MedusaResponse) {
  requireAdministrator(req);
  const { list, ids } = req.body ?? {};
  if (!Array.isArray(ids) || !ids.length || !ids.every((id) => typeof id === "string"))
    return invalid("Indica el orden de la lista.");
  await req.scope.resolve(Modules.LOCKING).execute(
    "agestyles-codifier-order",
    async () => {
      let current: string[];
      if (typeof list === "string") {
        const { values } = await codifierList(req.scope, list, ["size", "color"]);
        current = values.map(({ id }) => id);
      } else {
        const { data } = await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({
          entity: "product_attribute",
          fields: ["id", "metadata"],
          filters: { product_id: null },
        });
        current = data.flatMap((row) =>
          (row.metadata as Record<string, unknown> | null)?.agestyles_codifier === "size"
            ? [row.id as string]
            : [],
        );
      }
      if (!sameMembers(ids, current))
        invalid("La lista ha cambiado mientras la ordenabas. Actualízala y repítelo.");
      const table = typeof list === "string" ? "product_attribute_value" : "product_attribute";
      await (req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Sql).raw(
        `update ${table} t set rank = o.place - 1, updated_at = now()
          from unnest(cast(:ids as text[])) with ordinality as o(id, place) where t.id = o.id`,
        { ids },
      );
    },
    { timeout: 15 },
  );
  clearCatalogCache();
  res.json({ ids });
}
