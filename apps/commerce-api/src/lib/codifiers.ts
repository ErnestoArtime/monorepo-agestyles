import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils";
import { usageSummary, type UsageRow } from "./codifier-rules";

type Sql = {
  raw<T>(sql: string, bindings: Record<string, unknown>): Promise<{ rows: T[] }>;
};
const database = (scope: MedusaContainer) =>
  scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Sql;

export type CodifierKind = "size" | "brand" | "color";
export type CodifierList = {
  id: string;
  name: string;
  product_id: string | null;
  metadata: Record<string, unknown> | null;
  values: { id: string; name: string; handle: string | null }[];
};

export function requireAdministrator(req: AuthenticatedMedusaRequest<unknown>) {
  if (req.auth_context?.actor_type !== "user" || !req.auth_context.actor_id)
    throw new MedusaError(MedusaError.Types.FORBIDDEN, "Solo Administración.");
}

export const refuse = (message: string): never => {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
};
export const invalid = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
};

/** One of the shared lists of Codificadores: never the attribute of a single product. */
export async function codifierList(
  scope: MedusaContainer,
  id: string,
  kinds: CodifierKind[],
): Promise<CodifierList> {
  const { data } = await scope.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "product_attribute",
    fields: ["id", "name", "product_id", "metadata", "values.id", "values.name", "values.handle"],
    filters: { id },
  });
  const list = data[0] as unknown as CodifierList | undefined;
  if (
    !list ||
    list.product_id ||
    !kinds.includes(list.metadata?.agestyles_codifier as CodifierKind)
  )
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Esa lista ya no está en Codificadores.");
  return list;
}

/**
 * Every product that depends on a value of the list: linked to it (Mercur), sold by it (the option
 * of its variants) or asking for it in a change still waiting for review.
 */
const ATTRIBUTE_USAGE = `
  select distinct v.id as value_id, p.id as product_id
  from product_attribute_value v
  join lateral (
    select l.product_id from product_attribute_value_link l
      where l.product_attribute_value_id = v.id and l.deleted_at is null
    union
    select o.product_id from product_product_option_value ov
      join product_product_option o on o.id = ov.product_product_option_id and o.deleted_at is null
      where ov.product_option_value_id = v.product_option_value_id and ov.deleted_at is null
    union
    select c.product_id from product_change c
      join product_change_action a on a.product_change_id = c.id and a.deleted_at is null
      where c.status = 'pending' and c.deleted_at is null
        and strpos(a.details::text, '"' || v.id || '"') > 0
  ) used on true
  join product p on p.id = used.product_id and p.deleted_at is null
  where v.attribute_id = :list and v.deleted_at is null`;

export async function attributeUsage(scope: MedusaContainer, list: string) {
  const { rows } = await database(scope).raw<UsageRow>(ATTRIBUTE_USAGE, { list });
  return usageSummary(rows);
}

/** Products saved with a family, whatever version of it they keep. */
export async function familyUsage(scope: MedusaContainer, family: string) {
  const { rows } = await database(scope).raw<{ count: number }>(
    `select count(*)::int as count from product p
     where p.deleted_at is null and (p.metadata->>'catalog_family_id' = :family
       or p.metadata->>'catalog_family_version_id' in
         (select id from agestyles_catalog_family_version where family_id = :family))`,
    { family },
  );
  return rows[0]?.count ?? 0;
}

/**
 * Medusa has its own guard, which also counts deleted products: it undoes the operation, and here
 * its message is put in Spanish.
 */
export async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (/associated with products|in use on one or more/i.test((error as Error)?.message ?? ""))
      refuse(
        "Todavía depende de ella algún producto, aunque esté eliminado. Puedes dejar de ofrecerla.",
      );
    throw error;
  }
}
