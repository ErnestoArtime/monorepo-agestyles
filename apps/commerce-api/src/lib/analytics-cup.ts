/**
 * AG-78: the store's online sales of a period in CUP. An order agreed in CUP counts with its own
 * frozen rate and amount; every other order is only an «equivalent» at today's rate. The two are
 * kept apart and never presented as one figure of the same kind. Agreeing is not collecting
 * (AG-252): `paid` is the part of `agreed` whose payment is confirmed. Every figure includes the
 * delivery, in both currencies.
 */
import { lineAmount } from "./analytics";

type CupOrder = {
  status?: string | null;
  total?: number;
  payment?: string;
  items?: Parameters<typeof lineAmount>[0][];
  metadata?: Record<string, unknown> | null;
};

export type CupSummary = {
  rate: number | null;
  basis: string | null;
  agreed: { count: number; usd: number; cup: number };
  paid: { count: number; usd: number; cup: number };
  equivalent: { count: number; usd: number; cup: number | null };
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
    agreed: { count: 0, usd: 0, cup: 0 },
    paid: { count: 0, usd: 0, cup: 0 },
    equivalent: { count: 0, usd: 0, cup: effective ? 0 : null },
  };
  for (const order of orders) {
    if (order.status === "canceled" || order.status === "draft") continue;
    const frozen = readSettlement(order.metadata);
    if (frozen) {
      for (const group of order.payment === "paid"
        ? [summary.agreed, summary.paid]
        : [summary.agreed]) {
        group.count += 1;
        group.usd = round(group.usd + frozen.usd);
        group.cup += frozen.amount;
      }
    } else {
      const usd =
        order.total ?? (order.items ?? []).reduce((sum, item) => sum + lineAmount(item), 0);
      summary.equivalent.count += 1;
      summary.equivalent.usd = round(summary.equivalent.usd + usd);
      if (effective && summary.equivalent.cup !== null) {
        summary.equivalent.cup += cupToCharge(usd, effective.rate, rounding) ?? 0;
      }
    }
  }
  return summary;
}
