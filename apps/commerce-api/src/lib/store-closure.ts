import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { updateSellersWorkflow } from "@mercurjs/core/workflows";
import type { StoreClosure } from "@agestyles/domain/store-closure" with {
  "resolution-mode": "import",
};

/** «Cerrada por ahora» (AG-257), in the seller's metadata; the rules are in `@agestyles/domain`. */
export const CLOSURE_KEY = "agestyles_closure";

type Rules = {
  activeClosure(stored: unknown): StoreClosure | null;
  parseClosure(body: unknown): StoreClosure | null;
  closedMessage(closure: StoreClosure, store?: string | null): string;
  StoreClosureError: new (message?: string) => Error;
};
let rules: Promise<Rules> | undefined;
/** `@agestyles/domain` is ESM and this app compiles to CommonJS. */
export const closureRules = () =>
  (rules ??= import("@agestyles/domain/store-closure") as unknown as Promise<Rules>);

type Scope = Pick<MedusaContainer, "resolve">;
type Row = {
  id: string;
  name?: string | null;
  status?: string | null;
  metadata?: Record<string, unknown> | null;
};
type Graph = {
  graph(input: { entity: string; fields: string[]; filters: object }): Promise<{ data: any[] }>;
};
const graphOf = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

async function sellers(scope: Scope, ids: string[]): Promise<Row[]> {
  if (!ids.length) return [];
  const { data } = await graphOf(scope).graph({
    entity: "seller",
    fields: ["id", "name", "status", "metadata"],
    filters: { id: ids },
  });
  return data;
}

export async function readClosure(scope: Scope, sellerId: string) {
  const [seller] = await sellers(scope, [sellerId]);
  if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró la tienda.");
  return (await closureRules()).activeClosure(seller.metadata?.[CLOSURE_KEY]);
}

export async function writeClosure(scope: Scope, sellerId: string, body: unknown) {
  const { parseClosure, StoreClosureError } = await closureRules();
  let closure: StoreClosure | null;
  try {
    closure = parseClosure(body);
  } catch (error) {
    if (error instanceof StoreClosureError)
      throw new MedusaError(MedusaError.Types.INVALID_DATA, error.message);
    throw error;
  }
  await scope.resolve(Modules.LOCKING).execute(
    `agestyles-store-closure:${sellerId}`,
    async () => {
      const [seller] = await sellers(scope, [sellerId]);
      if (!seller) throw new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró la tienda.");
      await updateSellersWorkflow(scope as MedusaContainer).run({
        input: {
          selector: { id: sellerId },
          update: {
            metadata: {
              ...(seller.metadata ?? {}),
              // Medusa merges the metadata: an open store is written, not left out.
              [CLOSURE_KEY]: {
                closed: Boolean(closure),
                back_on: closure?.back_on ?? null,
                note: closure?.note ?? null,
                changed_at: new Date().toISOString(),
              },
            },
          },
        },
      });
    },
    { timeout: 10 },
  );
  return closure;
}

/** Stops a purchase in any store that is closed now, or that AgeStyles suspended (AG-253). Hiding the button is not the protection. */
export async function assertStoresOpen(scope: Scope, sellerIds: (string | null | undefined)[]) {
  const ids = [...new Set(sellerIds.filter((id): id is string => Boolean(id)))];
  const { activeClosure, closedMessage } = await closureRules();
  for (const { name, status, metadata } of await sellers(scope, ids)) {
    if (status === "suspended" || status === "terminated")
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${name ?? "Esta tienda"} no está vendiendo ahora. Quita sus productos para continuar.`,
      );
    const closure = activeClosure(metadata?.[CLOSURE_KEY]);
    if (closure) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, closedMessage(closure, name));
  }
}

export async function assertOfferStoreOpen(scope: Scope, offerId: unknown) {
  if (typeof offerId !== "string" || !offerId) return; // Medusa validates it
  const { data } = await graphOf(scope).graph({
    entity: "offer",
    fields: ["seller_id"],
    filters: { id: offerId },
  });
  await assertStoresOpen(scope, [data[0]?.seller_id]);
}

/** Adding units of a line that was already in the cart. */
export async function assertLineStoreOpen(scope: Scope, cartId: string, lineId: string) {
  const { data } = await graphOf(scope).graph({
    entity: "cart",
    fields: ["items.id", "items.offer.seller_id"],
    filters: { id: cartId },
  });
  const line = data[0]?.items?.find((item: { id: string }) => item.id === lineId);
  await assertStoresOpen(scope, [line?.offer?.seller_id]);
}
