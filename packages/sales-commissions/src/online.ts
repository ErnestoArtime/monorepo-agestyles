/**
 * Online purchases attributed to a sales agent (AG-06 phase 4) and reversals.
 *
 * - The buyer enters the agent's code at checkout; it is stored in the cart metadata
 *   under `AGENT_CODE_METADATA_KEY`, and Mercur copies the cart metadata to every
 *   seller order it splits from the cart.
 * - Only the order of the agent's own store is attributed; other stores' orders of
 *   the same cart are ignored.
 * - The sale is recorded as `pending` when the order is placed and earns commission
 *   when the payment is confirmed. A canceled order reverses it.
 * - Reversing never edits the ledger: it appends `reversed` entries that cancel what
 *   the sale earned (and only what was not reversed already), so it is idempotent.
 */
// Local copy (same as rules.ts) so Node's test runner can load this file directly.
function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export const AGENT_CODE_METADATA_KEY = "agestyles_agent_code";

export type OrderItemInput = {
  id?: string;
  product_id?: string | null;
  variant_id?: string | null;
  title?: string | null;
  product_title?: string | null;
  variant_sku?: string | null;
  quantity?: number | string | null;
  unit_price?: number | string | null;
  /** Coupon and promotion discounts of the whole line. */
  adjustments?: ({ amount?: number | string | null } | null)[] | null;
};

export type OnlineSaleLine = {
  item_id?: string;
  product_id: string;
  variant_id: string | null;
  title: string | null;
  sku: string | null;
  quantity: number;
  unit_price: number;
  /** What the buyer did not pay of this line (AG-214); absent without a discount. */
  discount?: number;
};

/** Sale lines from the order items; items without a product (e.g. custom lines) are skipped. */
export function onlineSaleLines(items: OrderItemInput[]): OnlineSaleLine[] {
  const lines: OnlineSaleLine[] = [];
  for (const item of items) {
    const quantity = Number(item.quantity);
    const unitPrice = roundMoney(Number(item.unit_price));
    if (!item.product_id || !Number.isSafeInteger(quantity) || quantity < 1) continue;
    if (!Number.isFinite(unitPrice) || unitPrice < 0) continue;
    const discount = roundMoney(
      Math.min(
        quantity * unitPrice,
        (item.adjustments ?? []).reduce((sum, row) => sum + (Number(row?.amount) || 0), 0),
      ),
    );
    lines.push({
      ...(item.id ? { item_id: item.id } : {}),
      product_id: item.product_id,
      variant_id: item.variant_id ?? null,
      title: item.product_title ?? item.title ?? null,
      sku: item.variant_sku ?? null,
      quantity,
      unit_price: unitPrice,
      ...(discount > 0 ? { discount } : {}),
    });
  }
  return lines;
}

export function saleTotal(
  lines: { quantity: number; unit_price: number; discount?: number }[],
): number {
  return roundMoney(
    lines.reduce((sum, line) => sum + line.quantity * line.unit_price - (line.discount ?? 0), 0),
  );
}

export type LedgerEntry = {
  kind: "earned" | "reversed" | "withdrawn";
  amount: number | string;
  product_id?: string | null;
  units?: number | null;
};

export type ReversalEntry = {
  kind: "reversed";
  amount: number;
  product_id: string | null;
  units: number | null;
};

/**
 * Entries that cancel what a sale earned and was not reversed yet, one per product.
 * Returns nothing when the sale earned nothing or is already fully reversed.
 */
export function reversalEntries(saleEntries: LedgerEntry[]): ReversalEntry[] {
  const pending = new Map<string, { amount: number; units: number }>();
  for (const entry of saleEntries) {
    if (entry.kind === "withdrawn") continue;
    const key = entry.product_id ?? "";
    const current = pending.get(key) ?? { amount: 0, units: 0 };
    const amount = Math.abs(Number(entry.amount));
    const units = Math.abs(Number(entry.units ?? 0));
    const sign = entry.kind === "earned" ? 1 : -1;
    pending.set(key, {
      amount: current.amount + sign * amount,
      units: current.units + sign * units,
    });
  }
  const reversals: ReversalEntry[] = [];
  for (const [productId, { amount, units }] of pending) {
    const rounded = roundMoney(amount);
    if (rounded <= 0) continue;
    reversals.push({
      kind: "reversed",
      amount: rounded,
      product_id: productId || null,
      units: units > 0 ? units : null,
    });
  }
  return reversals;
}

export const MAX_REVERSAL_NOTE = 300;

/** Optional note of a manager's reversal of a sale. */
export function parseReversalNote(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const note = (body as Record<string, unknown>).note;
  if (typeof note !== "string") return null;
  const trimmed = note.trim().slice(0, MAX_REVERSAL_NOTE);
  return trimmed || null;
}

export type CreditedLine = OnlineSaleLine & {
  commission: number;
  original_quantity?: number;
  original_commission?: number;
  original_discount?: number;
};

export type SaleReturn = {
  id: string;
  status: string;
  items: { item_id: string; received_quantity: number | string | null }[];
};

/**
 * Prorate the original award (including threshold awards) or discount across its own units.
 * Round cumulative cents only once, so splitting a receipt cannot create a penny.
 * Never reprice using today's rules or recalculate awards on other sales.
 */
function remainingShare(amount: number, quantity: number, received: number) {
  const cents = Math.round(amount * 100);
  return (cents - Math.round((cents * received) / quantity)) / 100;
}

/**
 * Reconcile confirmed receipts against an online sale. Net lines feed reports and
 * future unit thresholds. The original quantities and commissions are immutable.
 * Ledger entries are cumulative per product, even when variants have different prices.
 */
export function receivedSaleAdjustment(
  lines: CreditedLine[],
  receipts: SaleReturn[],
  ledger: LedgerEntry[],
  legacyItems: OrderItemInput[] = [],
) {
  const quantities = new Map<string, number>();
  const seen = new Set<string>();
  for (const receipt of receipts) {
    if (!["received", "partially_received"].includes(receipt.status) || seen.has(receipt.id))
      continue;
    seen.add(receipt.id);
    for (const item of receipt.items ?? []) {
      const units = Number(item.received_quantity);
      if (!Number.isSafeInteger(units) || units < 0)
        throw new Error("Cantidad recibida no válida.");
      if (units) quantities.set(item.item_id, (quantities.get(item.item_id) ?? 0) + units);
    }
  }
  if (!quantities.size) return null;

  const items = onlineSaleLines(legacyItems);
  const changed = new Set<string>();
  const net = lines.map((line) => {
    const quantity = line.original_quantity ?? line.quantity;
    const commission = line.original_commission ?? line.commission;
    const discount = line.original_discount ?? line.discount;
    let itemId = line.item_id;
    if (!itemId) {
      // Sales recorded before AG-192 have no item_id. Never guess between two lines.
      const matches = items.filter(
        (item) =>
          item.product_id === line.product_id &&
          item.variant_id === line.variant_id &&
          item.unit_price === line.unit_price &&
          item.quantity === quantity,
      );
      if (matches.length !== 1 || !matches[0].item_id)
        throw new Error("No se pudo identificar la línea de venta original.");
      itemId = matches[0].item_id;
    }
    const received = quantities.get(itemId) ?? 0;
    if (received > quantity) throw new Error("La recepción supera las unidades vendidas.");
    if (quantity - received >= line.quantity) return { ...line, item_id: itemId };
    changed.add(line.product_id);
    return {
      ...line,
      item_id: itemId,
      original_quantity: quantity,
      original_commission: commission,
      quantity: quantity - received,
      commission: remainingShare(commission, quantity, received),
      ...(discount
        ? {
            original_discount: discount,
            discount: remainingShare(discount, quantity, received),
          }
        : {}),
    };
  });
  if (!changed.size) return null;

  // Debit only the part still earned in the ledger above the new net commission.
  // Withdrawals are independent: a negative balance offsets future earnings.
  const entries = reversalEntries(ledger).flatMap((entry) => {
    if (!entry.product_id || !changed.has(entry.product_id)) return [];
    const product = net.filter((line) => line.product_id === entry.product_id);
    const amount = roundMoney(
      entry.amount - product.reduce((sum, line) => sum + line.commission, 0),
    );
    if (amount <= 0) return [];
    const units = product.reduce(
      (sum, line) => sum + ((line.original_commission ?? line.commission) > 0 ? line.quantity : 0),
      0,
    );
    return [{ ...entry, amount, units: Math.max(0, (entry.units ?? 0) - units) || null }];
  });
  return {
    lines: net,
    entries,
    total: saleTotal(net),
    status: net.every((line) => line.quantity === 0) ? "reversed" : "paid",
  };
}
