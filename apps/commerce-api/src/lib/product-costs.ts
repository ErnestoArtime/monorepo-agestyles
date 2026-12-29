import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError } from "@medusajs/framework/utils";
import { PRODUCT_COSTS_MODULE } from "../modules/product-costs";
import { isMarketplaceAdmin, runsStore } from "./product-ownership";

export type CostInput = { variant_id: string; amount: number | null };
type Row = { id: string; variant_id: string; cents: number };
type Service = {
  listProductCosts(filters: Record<string, unknown>, config?: { take: null }): Promise<Row[]>;
  createProductCosts(rows: Record<string, unknown>[]): Promise<Row[]>;
  updateProductCosts(rows: Record<string, unknown>[]): Promise<Row[]>;
  deleteProductCosts(ids: string[]): Promise<unknown>;
};
const costs = (scope: MedusaContainer) => scope.resolve(PRODUCT_COSTS_MODULE) as unknown as Service;

/** What things cost is between the store's owner, its administration and AgeStyles. */
export async function seesCosts(scope: MedusaContainer, sellerId: string, memberId: string) {
  return (
    (await runsStore(scope, sellerId, memberId)) || (await isMarketplaceAdmin(scope, memberId))
  );
}

export async function readCosts(scope: MedusaContainer, sellerId: string, variantIds: string[]) {
  if (!variantIds.length) return [];
  const rows = await costs(scope).listProductCosts(
    { seller_id: sellerId, variant_id: variantIds },
    { take: null },
  );
  return rows.map(({ variant_id, cents }) => ({ variant_id, amount: Number(cents) / 100 }));
}

/** Checked before anything of the sheet is written. */
export function parseCosts(rows: CostInput[], known: { id: string }[]) {
  const ids = new Set(known.map(({ id }) => id));
  const seen = new Set<string>();
  return rows.map(({ variant_id, amount }) => {
    const cents = amount === null ? null : Math.round(amount * 100);
    if (!ids.has(variant_id) || seen.has(variant_id))
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Una de las variantes ya no pertenece a este producto.",
      );
    seen.add(variant_id);
    if (
      cents !== null &&
      (!(cents >= 0 && cents <= 100_000_000) || Math.abs(amount! * 100 - cents) > 1e-6)
    )
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "Escribe en «Te costó» un importe entre 0 y 1.000.000, con dos decimales como máximo.",
      );
    return { variant_id, cents };
  });
}

/** Called inside the product's lock, so a variant never gets two. */
export async function saveCosts(
  scope: MedusaContainer,
  actor: { sellerId: string; memberId: string },
  rows: ReturnType<typeof parseCosts>,
) {
  if (!rows.length) return;
  const service = costs(scope);
  const saved = new Map(
    (
      await service.listProductCosts(
        { seller_id: actor.sellerId, variant_id: rows.map(({ variant_id }) => variant_id) },
        { take: null },
      )
    ).map((row) => [row.variant_id, row]),
  );
  const create = rows.filter((row) => row.cents !== null && !saved.has(row.variant_id));
  const update = rows.filter((row) => row.cents !== null && saved.has(row.variant_id));
  const remove = rows.flatMap((row) => {
    const previous = saved.get(row.variant_id);
    return row.cents === null && previous ? [previous.id] : [];
  });
  if (create.length)
    await service.createProductCosts(
      create.map((row) => ({ ...row, seller_id: actor.sellerId, updated_by: actor.memberId })),
    );
  if (update.length)
    await service.updateProductCosts(
      update.map((row) => ({
        id: saved.get(row.variant_id)!.id,
        cents: row.cents,
        updated_by: actor.memberId,
      })),
    );
  if (remove.length) await service.deleteProductCosts(remove);
}
