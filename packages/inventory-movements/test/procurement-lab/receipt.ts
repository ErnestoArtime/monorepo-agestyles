import { applyMovement, MAX_QUANTITY, parseMovementInput } from "../../src/rules.ts";

// AG-119: one already authorised purchase line. No storage or auth in the model.
type Scope = {
  seller_id: string;
  inventory_item_id: string;
  location_id: string;
  currency: "CUP" | "USD";
};

type Line = Scope & {
  supplier: { seller_id: string; id: string };
  order_id: string;
  line_id: string;
  status: "confirmed" | "partial" | "received" | "cancelled";
  ordered: number;
  received: number;
  unitMinor: bigint;
};

type Stock = Scope & { stocked: number; reserved: number; valueMinor: bigint | null };
type Command = { receipt_id: string; quantity: number };
type Previous = { fingerprint: string; result: { received: number; after: number } };

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function units(value: number) {
  return Number.isSafeInteger(value) && value >= 0;
}

function money(value: bigint) {
  check(typeof value === "bigint" && value >= 0n, "invalid amount");
}

export function previewReceipt(
  seller: string,
  line: Line,
  stock: Stock,
  command: Command,
  previous?: Previous,
) {
  const { receipt_id, quantity } = command;
  const { seller_id, inventory_item_id, location_id, currency, supplier, order_id, line_id } = line;
  const ids = [
    seller_id,
    inventory_item_id,
    location_id,
    supplier.id,
    order_id,
    line_id,
    receipt_id,
  ];
  check(
    ids.every((id) => typeof id === "string" && id.length > 0 && id === id.trim()),
    "invalid id",
  );
  check(
    seller_id === seller && seller_id === stock.seller_id && seller_id === supplier.seller_id,
    "seller mismatch",
  );
  check(
    stock.inventory_item_id === inventory_item_id && stock.location_id === location_id,
    "stock mismatch",
  );
  check(
    (currency === "CUP" || currency === "USD") && stock.currency === currency,
    "currency mismatch",
  );
  money(line.unitMinor);
  check(units(quantity) && quantity > 0 && quantity <= MAX_QUANTITY, "invalid quantity");
  const fingerprint = JSON.stringify([...ids, currency, line.unitMinor.toString(), quantity]);
  // Look up by (seller_id, receipt_id) BEFORE rejecting an already closed line.
  if (previous) {
    check(previous.fingerprint === fingerprint, "receipt conflict");
    return { kind: "replay", result: previous.result } as const;
  }
  check(
    units(line.ordered) &&
      units(line.received) &&
      line.ordered <= MAX_QUANTITY &&
      (line.status === "confirmed"
        ? line.received === 0
        : line.status === "partial" && line.received > 0),
    "invalid or closed line",
  );
  check(quantity <= line.ordered - line.received, "overdelivery");
  check(
    units(stock.stocked) &&
      units(stock.reserved) &&
      stock.reserved <= stock.stocked &&
      units(stock.stocked + quantity),
    "invalid stock",
  );
  check(stock.valueMinor !== null, "opening valuation required");
  money(stock.valueMinor);
  check(stock.stocked > 0 || stock.valueMinor === 0n, "orphan value");
  const input = parseMovementInput({ inventory_item_id, location_id, type: "alta", quantity });
  const effect = applyMovement(input, stock);
  const received = line.received + quantity;
  return {
    kind: "apply",
    record: { fingerprint, result: { received, after: effect.after } },
    line: { ...line, received, status: received === line.ordered ? "received" : "partial" },
    movement: { ...input, ...effect },
    stock: {
      ...stock,
      stocked: effect.after,
      valueMinor: stock.valueMinor + line.unitMinor * BigInt(quantity),
    },
  } as const;
}

// Hypothesis only: moving weighted average, nearest minor unit, ties up.
// Carry the remainder in inventory; the last unit absorbs the residual.
export function previewMargin(
  stock: Stock,
  sold: number,
  currency: Scope["currency"],
  revenueMinor: bigint,
) {
  check(
    (currency === "CUP" || currency === "USD") && stock.currency === currency,
    "currency mismatch",
  );
  check(units(stock.stocked) && units(sold) && sold > 0 && sold <= stock.stocked, "invalid sale");
  check(stock.valueMinor !== null, "opening valuation required");
  money(stock.valueMinor);
  money(revenueMinor);
  const total = BigInt(stock.stocked);
  const costMinor = (stock.valueMinor * BigInt(sold) + total / 2n) / total;
  return {
    costMinor,
    grossMinor: revenueMinor - costMinor,
    residualMinor: stock.valueMinor - costMinor,
  };
}
