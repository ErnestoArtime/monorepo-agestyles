import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import { queryGraph } from "./notifications";
import { parseHandle, pickHandle, storeSlug } from "./store-handle-rules";

/**
 * Addresses of the stores (AG-253). A changed address keeps leading to its store: the old ones
 * stay in the seller's metadata, which is public like the address itself, and nobody else gets
 * them.
 */
export const OLD_HANDLES_KEY = "agestyles_old_handles";

type Scope = Pick<MedusaContainer, "resolve">;
type Row = {
  id: string;
  handle?: string | null;
  status?: string | null;
  metadata?: Record<string, unknown> | null;
};

const oldHandles = ({ metadata }: Row) =>
  Array.isArray(metadata?.[OLD_HANDLES_KEY]) ? (metadata[OLD_HANDLES_KEY] as string[]) : [];

async function allStores(scope: Scope): Promise<Row[]> {
  const { data } = await queryGraph(scope).graph({
    entity: "seller",
    fields: ["id", "handle", "status", "metadata"],
    pagination: { take: 5000 },
  });
  return data as Row[];
}

const takenBy = (stores: Row[]) =>
  new Set(stores.flatMap((store) => [store.handle ?? "", ...oldHandles(store)]));

/** One change of address at a time in the whole marketplace. */
export const withHandles = <T>(scope: Scope, work: () => Promise<T>) =>
  scope.resolve(Modules.LOCKING).execute("agestyles-store-handle", work, { timeout: 15 });

/** The address a store called like this gets. Call it, and use it, inside `withHandles`. */
export async function freeHandle(scope: Scope, name: string, sellerId?: string) {
  const others = (await allStores(scope)).filter(({ id }) => id !== sellerId);
  return pickHandle(storeSlug(name), takenBy(others));
}

export async function changeHandle(scope: Scope, sellerId: string, value: unknown) {
  const handle = parseHandle(value);
  if (!handle)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "La dirección admite de 3 a 40 letras sin acentos, números y guiones.",
    );
  return withHandles(scope, async () => {
    const stores = await allStores(scope);
    const store = stores.find(({ id }) => id === sellerId);
    if (!store) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró la tienda.");
    if (store.handle === handle) return handle;
    if (takenBy(stores.filter(({ id }) => id !== sellerId)).has(handle))
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `La dirección @${handle} es o fue de otra tienda. Prueba con otra.`,
      );
    await updateSellersWorkflow(scope as MedusaContainer).run({
      input: {
        selector: { id: sellerId },
        update: {
          handle,
          metadata: {
            ...(store.metadata ?? {}),
            [OLD_HANDLES_KEY]: [
              ...new Set([...oldHandles(store), ...(store.handle ? [store.handle] : [])]),
            ].filter((old) => old !== handle),
          },
        },
      },
    });
    forwards = null;
    return handle;
  });
}

/** Old address → store of today. Kept a minute: a public page must not read every store. */
let forwards: { at: number; stores: Map<string, { id: string; handle: string }> } | null = null;

/** The open store that had this address before, for links and codes already shared. */
export async function storeByOldHandle(scope: Scope, value: unknown) {
  const handle = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[a-z0-9-]{1,120}$/.test(handle)) return null;
  if (!forwards || Date.now() - forwards.at > 60_000)
    forwards = {
      at: Date.now(),
      stores: new Map(
        (await allStores(scope)).flatMap((row) =>
          row.status === "open" && row.handle
            ? oldHandles(row).map((old) => [old, { id: row.id, handle: row.handle! }] as const)
            : [],
        ),
      ),
    };
  return forwards.stores.get(handle) ?? null;
}
