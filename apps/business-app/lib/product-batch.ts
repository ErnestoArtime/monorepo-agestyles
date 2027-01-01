import type { StoreOffer } from "./offer-skus";
import type { SellerProduct } from "./product-edit";

/** Changing several products at once (AG-250): the final prices are worked out here and shown. */
export type PriceKind = "percent" | "amount" | "fixed";
export type PriceChange = { kind: PriceKind; down: boolean; value: string };
export type PriceRow = { variant_id: string; from: number | null; to: number };
export type ProductPrices = { id: string; title: string; rows: PriceRow[] };

const MAX_PRICE = 1_000_000;
const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const text = (value: number) => value.toFixed(2).replace(".", ",");

/** The typed number, or what is wrong with it. */
export function batchValue({ kind, value }: PriceChange): number | string {
  const amount = Number(value.trim().replace(",", "."));
  if (!value.trim() || !Number.isFinite(amount) || amount <= 0)
    return kind === "percent" ? "Escribe el porcentaje." : "Escribe el importe en USD.";
  if (kind === "percent") return amount > 500 ? "El porcentaje máximo es 500." : amount;
  if (amount > MAX_PRICE) return "El importe es demasiado alto.";
  return Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6
    ? "Escribe como máximo dos decimales."
    : amount;
}

/**
 * The new price of every variant. What is sent are these amounts, never the percentage, so doing
 * it again after a cut leaves the same price.
 */
export function pricePlan(
  products: SellerProduct[],
  offers: StoreOffer[],
  change: PriceChange,
): { plan: ProductPrices[]; unpriced: number; problem: string | null } {
  const value = batchValue(change);
  if (typeof value === "string") return { plan: [], unpriced: 0, problem: value };
  const known = new Map(offers.map((offer) => [offer.variant_id, offer.price]));
  let unpriced = 0;
  let problem: string | null = null;
  const plan = products.flatMap((product) => {
    const rows = (product.variants ?? []).flatMap(({ id }) => {
      const from = known.get(id) ?? null;
      if (from === null && change.kind !== "fixed") {
        unpriced += 1;
        return [];
      }
      const step = change.kind === "percent" ? ((from ?? 0) * value) / 100 : value;
      const to =
        change.kind === "fixed" ? value : cents((from ?? 0) + (change.down ? -step : step));
      if (!(to >= 0.01 && to <= MAX_PRICE))
        problem ??= `El precio de «${product.title}» quedaría en ${text(to)} USD.`;
      return to === from ? [] : [{ variant_id: id, from, to }];
    });
    return rows.length ? [{ id: product.id, title: product.title, rows }] : [];
  });
  return {
    plan,
    unpriced,
    problem:
      problem ??
      (plan.length
        ? null
        : unpriced
          ? "Ninguno tiene precio todavía."
          : "No cambia ningún precio."),
  };
}

const range = (values: number[]) => {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  return low === high ? text(low) : `${text(low)}–${text(high)}`;
};

/** «10,00–12,00 → 11,00–13,20 USD» */
export function priceLine({ rows }: ProductPrices): string {
  const before = rows.flatMap(({ from }) => (from === null ? [] : [from]));
  return `${before.length ? range(before) : "sin precio"} → ${range(rows.map(({ to }) => to))} USD`;
}

export type BatchFailure = { id: string; message: string };

/**
 * One product after another. A failure does not stop the others, but without connection the rest
 * would only wait for nothing: they are left for «Reintentar».
 */
export async function runBatch(
  ids: string[],
  job: (id: string) => Promise<unknown>,
  {
    onProgress,
    explain,
    isOffline,
  }: {
    onProgress: (done: number) => void;
    explain: (cause: unknown) => string;
    isOffline: (cause: unknown) => boolean;
  },
): Promise<BatchFailure[]> {
  const failed: BatchFailure[] = [];
  for (const [index, id] of ids.entries()) {
    try {
      await job(id);
    } catch (cause) {
      const message = explain(cause);
      failed.push({ id, message });
      if (isOffline(cause)) {
        failed.push(...ids.slice(index + 1).map((other) => ({ id: other, message })));
        break;
      }
    }
    onProgress(index + 1);
  }
  return failed;
}
