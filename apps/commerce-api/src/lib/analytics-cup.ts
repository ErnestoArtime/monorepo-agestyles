/**
 * AG-78: the store's online sales of a period in CUP. An order paid in CUP counts with its own
 * frozen rate and amount; every other order is only an «equivalent» at today's rate. The two are
 * kept apart and never presented as one figure of the same kind.
 */
type CupOrder = {
  status?: string | null;
  items?: { unit_price?: number | string | null; quantity?: number | string | null }[];
  metadata?: Record<string, unknown> | null;
};

export type CupSummary = {
  rate: number | null;
  basis: string | null;
  paid: { count: number; usd: number; cup: number };
  equivalent: { count: number; usd: number; cup: number | null };
};

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const round = (value: number) => Math.round(value * 100) / 100;

export function buildCupSummary(
  orders: CupOrder[],
  effective: { rate: number; basis: string } | null,
  rounding: number,
  readSettlement: (metadata: unknown) => { amount: number; usd: number } | null,
  cupToCharge: (usd: number, rate: number, rounding: number) => number | null,
): CupSummary {
  const summary: CupSummary = {
    rate: effective?.rate ?? null,
    basis: effective?.basis ?? null,
    paid: { count: 0, usd: 0, cup: 0 },
    equivalent: { count: 0, usd: 0, cup: effective ? 0 : null },
  };
  for (const order of orders) {
    if (order.status === "canceled" || order.status === "draft") continue;
    const usd = (order.items ?? []).reduce(
      (sum, item) => sum + num(item.unit_price) * num(item.quantity),
      0,
    );
    const frozen = readSettlement(order.metadata);
    if (frozen) {
      summary.paid.count += 1;
      summary.paid.usd = round(summary.paid.usd + usd);
      summary.paid.cup += frozen.amount;
    } else {
      summary.equivalent.count += 1;
      summary.equivalent.usd = round(summary.equivalent.usd + usd);
      if (effective && summary.equivalent.cup !== null) {
        summary.equivalent.cup += cupToCharge(usd, effective.rate, rounding) ?? 0;
      }
    }
  }
  return summary;
}
