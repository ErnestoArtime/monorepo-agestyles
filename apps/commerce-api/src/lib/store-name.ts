import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import { notifyAdmins, notifySafely, queryGraph, sellerName } from "./notifications";

/**
 * The name of a store (AG-257). A mistake when signing up was forever. The administration approved
 * the store with another name, so it is told of the change; its address stays the same, because
 * links and codes already shared use it.
 */
type Scope = Pick<MedusaContainer, "resolve">;

export function parseStoreName(value: unknown): string {
  const name = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (name.length < 2 || name.length > 100 || !/[\p{L}\p{N}]/u.test(name))
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "El nombre de la tienda debe tener entre 2 y 100 caracteres.",
    );
  return name;
}

const taken = (name: string) =>
  new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `Ya hay una tienda que se llama «${name}». Elige otro nombre, por ejemplo añadiendo tu barrio.`,
  );

export async function renameStore(scope: Scope, sellerId: string, value: unknown) {
  const name = parseStoreName(value);
  return scope.resolve(Modules.LOCKING).execute(
    // One for all the stores: two of them could choose the same name at once.
    "agestyles-store-name",
    async () => {
      const before = await sellerName(scope, sellerId);
      if (before === null)
        throw new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró la tienda.");
      if (before === name) return name;
      // «Bodega Ana» and «bodega ana» would be told apart by nobody.
      const { data } = await queryGraph(scope).graph({
        entity: "seller",
        fields: ["id", "name"],
        filters: { name: { $ilike: name.replace(/[\\%_]/g, "\\$&") } },
      });
      if (data.some(({ id }) => id !== sellerId)) throw taken(name);
      try {
        await updateSellersWorkflow(scope as MedusaContainer).run({
          input: { selector: { id: sellerId }, update: { name } },
        });
      } catch (error) {
        if (/already exists/i.test((error as Error)?.message ?? "")) throw taken(name);
        throw error;
      }
      await notifySafely("store renamed", () =>
        notifyAdmins(scope, {
          event_code: "admin_store_renamed",
          params: { store: name, before },
          key: ["store_renamed", sellerId, new Date().toISOString()],
        }),
      );
      return name;
    },
    { timeout: 10 },
  );
}

const PROFILE = new Set(["description", "logo", "banner"]);

/**
 * Mercur's own route also takes the name, the address and the whole metadata of the store, where
 * the rules of AgeStyles do not look. From here only the profile is changed.
 */
export function profileOnly(req: MedusaRequest, _res: MedusaResponse, next: MedusaNextFunction) {
  const other = Object.keys((req.body as object | undefined) ?? {}).some(
    (key) => !PROFILE.has(key),
  );
  next(
    other
      ? new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Desde el perfil solo se cambian el logo, la portada y la descripción.",
        )
      : undefined,
  );
}
