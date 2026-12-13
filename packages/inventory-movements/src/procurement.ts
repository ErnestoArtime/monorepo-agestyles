// AG-122. Pure domain rules. Scope and stored records come from the server, never from JSON.
import { MAX_QUANTITY } from "./rules.ts";

type Access = {
  seller_id: string;
  managePurchases: boolean;
  viewCosts: boolean;
  editInventory: boolean;
  ownsLevel: (item: string, location: string) => boolean;
};
type Supplier = Readonly<{
  id: string;
  seller_id: string;
  reference: string;
  name: string;
  contact: string | null;
  archived: boolean;
}>;
type Item = Readonly<{
  inventory_item_id: string;
  location_id: string;
  ordered: number;
  unitMinor: bigint;
}>;
type Draft = Readonly<{
  seller_id: string;
  order_id: string;
  supplier_id: string;
  currency: "USD" | "CUP";
  status: "draft";
  items: readonly Item[];
}>;
type Purchase = ReturnType<typeof confirmPurchase>;
type Progress = {
  status: "confirmed" | "partial" | "received" | "cancelled" | "closed";
  received: readonly number[];
};
type Order = Omit<Purchase, "status" | "received"> & Progress;

function access(scope: Access, seller: string) {
  if (!scope.managePurchases || !scope.viewCosts) throw new Error("forbidden");
  if (!seller || scope.seller_id !== seller) throw new Error("not found");
}

function fields(data: unknown, keys: string[]) {
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).some((k) => !keys.includes(k))
  )
    throw new Error("invalid fields");
  return data as Record<string, unknown>;
}

function label(value: unknown, limit = 120) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > limit)
    throw new Error("invalid text");
  return value.trim();
}

export function saveSupplier(
  scope: Access,
  id: string,
  existing: readonly Supplier[],
  input: unknown,
): Supplier {
  access(scope, scope.seller_id);
  const data = fields(input, ["name", "reference", "contact", "archived"]);
  const reference = label(data.reference, 48).toUpperCase();
  const key = label(id);
  for (const other of existing) {
    if (other.id === key) access(scope, other.seller_id);
    else if (other.seller_id === scope.seller_id && other.reference === reference)
      throw new Error("duplicate supplier");
  }
  if (data.archived !== undefined && typeof data.archived !== "boolean")
    throw new Error("invalid archive flag");
  const current = existing.find((s) => s.id === key);
  return Object.freeze({
    id: key,
    seller_id: scope.seller_id,
    reference,
    name: label(data.name),
    contact: data.contact == null ? null : label(data.contact, 160),
    archived: data.archived ?? current?.archived ?? false,
  });
}

function checkLevel(scope: Access, item: Item) {
  if (!scope.ownsLevel(item.inventory_item_id, item.location_id)) throw new Error("not found");
  if (
    !Number.isSafeInteger(item.ordered) ||
    item.ordered < 1 ||
    item.ordered > MAX_QUANTITY ||
    typeof item.unitMinor !== "bigint" ||
    item.unitMinor <= 0n
  )
    throw new Error("invalid line");
}

export function draftPurchase(
  scope: Access,
  id: string,
  supplier: Supplier,
  input: unknown,
): Draft {
  access(scope, supplier.seller_id);
  if (supplier.archived) throw new Error("archived supplier");
  const { currency, lines } = fields(input, ["currency", "lines"]);
  if (currency !== "CUP" && currency !== "USD") throw new Error("invalid currency");
  if (!Array.isArray(lines) || !lines.length || lines.length > 500)
    throw new Error("invalid lines");
  const seen = new Set<string>();
  const items = lines.map((raw) => {
    const row = fields(raw, ["inventory_item_id", "location_id", "ordered", "unitMinor"]);
    if (
      typeof row.unitMinor !== "string" ||
      !/^[1-9][0-9]{0,17}$/.test(row.unitMinor) ||
      typeof row.ordered !== "number"
    )
      throw new Error("invalid line");
    const item = {
      inventory_item_id: label(row.inventory_item_id),
      location_id: label(row.location_id),
      ordered: row.ordered,
      unitMinor: BigInt(row.unitMinor),
    };
    checkLevel(scope, item);
    const key = JSON.stringify([item.inventory_item_id, item.location_id]);
    if (seen.has(key)) throw new Error("duplicate level");
    seen.add(key);
    return Object.freeze(item);
  });
  return Object.freeze({
    seller_id: scope.seller_id,
    order_id: label(id),
    supplier_id: supplier.id,
    currency,
    status: "draft",
    items: Object.freeze(items),
  });
}

export function confirmPurchase(scope: Access, draft: Draft, supplier: Supplier) {
  access(scope, draft.seller_id);
  access(scope, supplier.seller_id);
  if (supplier.id !== draft.supplier_id) throw new Error("not found");
  if (draft.status !== "draft" || supplier.archived) throw new Error("cannot confirm");
  const items = draft.items.map((item) => {
    checkLevel(scope, item);
    return Object.freeze({ ...item });
  });
  return Object.freeze({
    ...draft,
    items: Object.freeze(items),
    supplier: Object.freeze({
      id: supplier.id,
      seller_id: supplier.seller_id,
      name: supplier.name,
      reference: supplier.reference,
    }),
    status: "confirmed" as const,
    received: Object.freeze(items.map(() => 0)),
    totalMinor: items.reduce((sum, item) => sum + item.unitMinor * BigInt(item.ordered), 0n),
  });
}

export function receiptLine(scope: Access, order: Order, index: number) {
  access(scope, order.seller_id);
  if (!scope.editInventory) throw new Error("forbidden");
  if (order.status !== "confirmed" && order.status !== "partial") throw new Error("closed order");
  const item = order.items[index];
  if (!Number.isSafeInteger(index) || !item) throw new Error("not found");
  checkLevel(scope, item);
  const received = order.received[index];
  if (received >= item.ordered) throw new Error("closed line");
  return {
    ...item,
    order_id: order.order_id,
    seller_id: order.seller_id,
    supplier: order.supplier,
    currency: order.currency,
    line_id: String(index + 1),
    received,
    status: received === 0 ? ("confirmed" as const) : ("partial" as const),
  };
}

// Only consume a server-computed delta after the receipt ledger has excluded replays.
export function applyReceiptQuantity(
  scope: Access,
  order: Order,
  index: number,
  quantity: number,
): Order {
  const item = receiptLine(scope, order, index);
  if (!Number.isSafeInteger(quantity) || quantity <= 0 || item.received + quantity > item.ordered)
    throw new Error("invalid quantity");
  const received = order.received.map((n, i) => (i === index ? n + quantity : n));
  const complete = order.items.every((line, i) => line.ordered === received[i]);
  return Object.freeze({
    ...order,
    received: Object.freeze(received),
    status: complete ? "received" : "partial",
  });
}

export function closePurchase(scope: Access, order: Order): Order {
  access(scope, order.seller_id);
  if (order.status !== "confirmed" && order.status !== "partial") throw new Error("closed order");
  return Object.freeze({ ...order, status: order.status === "partial" ? "closed" : "cancelled" });
}
