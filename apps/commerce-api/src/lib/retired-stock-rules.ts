/** Pure rules of what is lost when variants are retired or their product is deleted (AG-249). */
export type RetiredItem = {
  variant_id: string;
  inventory_item_id: string;
  seller_id: string;
  title: string;
  sku: string | null;
  levels: {
    location_id: string;
    location_name: string | null;
    stocked: number;
    reserved: number;
  }[];
};
export type StockActor = { id: string; email: string | null };

export const unitsText = (units: number) => (units === 1 ? "1 unidad" : `${units} unidades`);

/** Why it cannot go yet: its units are promised to somebody. */
export function openOrdersProblem(
  items: RetiredItem[],
  parcels: { quantity: number }[],
): string | null {
  const reserved = items
    .flatMap(({ levels }) => levels)
    .reduce((sum, level) => sum + level.reserved, 0);
  const units = reserved + parcels.reduce((sum, { quantity }) => sum + quantity, 0);
  return units > 0
    ? `Tiene ${unitsText(units)} en pedidos abiertos. Complétalos o cancélalos y vuelve a intentarlo.`
    : null;
}

/** One «baja» per place with units, so the history says where they went. */
export const retiredMovements = (items: RetiredItem[], actor: StockActor, reason: string) =>
  items.flatMap((item) =>
    item.levels
      .filter(({ stocked }) => stocked > 0)
      .map((level) => ({
        seller_id: item.seller_id,
        inventory_item_id: item.inventory_item_id,
        location_id: level.location_id,
        type: "baja" as const,
        delta: -level.stocked,
        quantity_before: level.stocked,
        quantity_after: 0,
        reason,
        actor_id: actor.id,
        actor_email: actor.email,
        title: item.title,
        sku: item.sku,
        location_name: level.location_name,
      })),
  );
