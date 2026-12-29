import type { InventoryMovement } from "./inventory-movements";

/** An online order in the history of a piece: it takes units without a movement (AG-249). */
export type ItemOrder = {
  order_id: string;
  display_id: number | null;
  quantity: number;
  created_at: string;
  canceled_at: string | null;
};
export type HistoryEntry =
  | { kind: "movement"; at: string; movement: InventoryMovement }
  | { kind: "order" | "canceled"; at: string; order: ItemOrder };

/**
 * Movements and orders of one piece, newest first. Until every movement is loaded, only the
 * orders of the time already shown: older ones would come out of place.
 */
export function pieceHistory(
  movements: InventoryMovement[],
  orders: ItemOrder[],
  { from, complete }: { from?: string; complete: boolean },
): HistoryEntry[] {
  const oldest = complete ? undefined : movements.at(-1)?.created_at;
  return [
    ...movements.map((movement) => ({
      kind: "movement" as const,
      at: movement.created_at,
      movement,
    })),
    ...orders
      .flatMap((order) => [
        { kind: "order" as const, at: order.created_at, order },
        ...(order.canceled_at ? [{ kind: "canceled" as const, at: order.canceled_at, order }] : []),
      ])
      .filter(({ at }) => (!from || at >= from) && (!oldest || at >= oldest)),
  ].sort((a, b) => b.at.localeCompare(a.at));
}
