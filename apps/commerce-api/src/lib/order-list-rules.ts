import { MedusaError } from "@medusajs/framework/utils";

/** Pure rules of the store's order list (AG-251); `order-list` applies them. */
export const ORDER_STAGES = [
  "pending",
  "preparing",
  "ready",
  "dispatched",
  "partial",
  "delivered",
  "canceled",
] as const;
export type OrderStage = (typeof ORDER_STAGES)[number];

/** What the person looks for: a group of stages, or one of them. */
const STAGE_GROUPS: Record<string, readonly OrderStage[]> = {
  to_prepare: ["pending", "preparing"],
  to_deliver: ["ready", "dispatched", "partial"],
};

/**
 * `review` is a proof nobody has checked, `rejected` one that did not pass and `due` nothing at
 * all. The three are money still to be collected.
 */
export const ORDER_PAYMENTS = ["due", "review", "rejected", "paid", "none"] as const;
export type OrderPayment = (typeof ORDER_PAYMENTS)[number];
const PAYMENT_GROUPS: Record<string, readonly OrderPayment[]> = {
  to_collect: ["due", "review", "rejected"],
};

export const ORDER_PAGE = 20;

const invalid = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
};

export type OrderListQuery = {
  q: string;
  /** As typed: the identifiers of the orders have capitals. */
  id: string;
  number: number | null;
  digits: string;
  from: string | null;
  to: string | null;
  stages: readonly OrderStage[] | null;
  payments: readonly OrderPayment[] | null;
  offset: number;
};

function civilDate(value: unknown): string | null {
  if (value === undefined || value === "") return null;
  const day = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
  const parsed = new Date(`${day}T00:00:00Z`);
  if (!day || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day)
    return invalid("La fecha no es válida.");
  return day;
}

function oneOf<T extends string>(
  value: unknown,
  groups: Record<string, readonly T[]>,
  options: readonly T[],
  message: string,
): readonly T[] | null {
  if (value === undefined || value === "" || value === "all") return null;
  if (typeof value !== "string") return invalid(message);
  if (Object.prototype.hasOwnProperty.call(groups, value)) return groups[value];
  return options.includes(value as T) ? [value as T] : invalid(message);
}

export function parseOrderListQuery(raw: Record<string, unknown>): OrderListQuery {
  const typed = typeof raw.q === "string" ? raw.q.trim().slice(0, 60) : "";
  const digits = typed.replace(/[^0-9]/g, "");
  const number = /^#?\s*\d{1,9}$/.test(typed) ? Number(digits) : null;
  const from = civilDate(raw.from);
  const to = civilDate(raw.to);
  if (from && to && from > to) invalid("La fecha de inicio es posterior a la de fin.");
  const offset = Number(raw.offset);
  return {
    id: typed,
    q: typed
      .normalize("NFD")
      .replace(/[\u0300-\u036F]/g, "")
      .toLowerCase(),
    number,
    // «23» is an order; from four digits on it can also be part of a phone.
    digits: /^[+\d\s().-]+$/.test(typed) && digits.length >= 4 ? digits : "",
    from,
    to,
    stages: oneOf(raw.stage, STAGE_GROUPS, ORDER_STAGES, "Esa etapa no existe."),
    payments: oneOf(raw.payment, PAYMENT_GROUPS, ORDER_PAYMENTS, "Ese estado de pago no existe."),
    offset: Number.isInteger(offset) && offset > 0 ? Math.min(offset, 1_000_000) : 0,
  };
}

/** `tienda` of the administration's lists: one store, or "" for all of them (AG-254). */
export function storeFilter(value: unknown): string {
  if (value === undefined || value === "") return "";
  return typeof value === "string" && /^sel_[A-Za-z0-9]+$/.test(value)
    ? value
    : invalid("Esa tienda no existe.");
}

/** «#23», «#23 y #24» or «#23, #24 y #25»; null when none is known. */
export function orderNumbers(orders?: ({ display_id?: number | null } | null)[] | null) {
  const numbers = (orders ?? [])
    .flatMap((order) => order?.display_id ?? [])
    .sort((a, b) => a - b)
    .map((number) => `#${number}`);
  return numbers.length > 1
    ? `${numbers.slice(0, -1).join(", ")} y ${numbers[numbers.length - 1]}`
    : (numbers[0] ?? null);
}

const STAGE_LABEL: Record<OrderStage, string> = {
  pending: "Sin preparar",
  preparing: "En preparación",
  ready: "Listo",
  dispatched: "Despachado",
  partial: "Entrega parcial",
  delivered: "Entregado",
  canceled: "Cancelado",
};
const PAYMENT_LABEL: Record<OrderPayment, string> = {
  due: "Por cobrar",
  review: "Comprobante por revisar",
  rejected: "Comprobante rechazado",
  paid: "Cobrado",
  none: "",
};

export type ExportedOrder = {
  display_id: number;
  created_at: Date | string;
  name: string | null;
  phone: string | null;
  items: string | null;
  total: number | string;
  currency_code: string;
  cup: number | string | null;
  stage: OrderStage;
  payment: OrderPayment;
  seller_name?: string | null;
};

export function cell(value: string) {
  // Neutralise spreadsheet formulas and quote separators, quotes and line breaks.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const havana = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Havana",
  dateStyle: "short",
  timeStyle: "short",
});

/** `;`-separated with BOM for Spanish spreadsheets, like the other exports. */
export function ordersToCsv(orders: ExportedOrder[], stores = false): string {
  const header = [
    "Pedido",
    "Fecha (La Habana)",
    ...(stores ? ["Tienda"] : []),
    "Cliente",
    "Teléfono",
    "Artículos",
    "Total",
    "Moneda",
    "Acordado en CUP",
    "Entrega",
    "Pago",
  ];
  const rows = orders.map((order) => [
    String(order.display_id),
    havana.format(new Date(order.created_at)),
    ...(stores ? [order.seller_name ?? ""] : []),
    order.name ?? "",
    (order.phone ?? "").replace(/^\+/, ""),
    order.items ?? "",
    Number(order.total).toFixed(2),
    order.currency_code.toUpperCase(),
    order.cup == null ? "" : String(Number(order.cup)),
    STAGE_LABEL[order.stage],
    PAYMENT_LABEL[order.payment],
  ]);
  return `\uFEFF${[header, ...rows].map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}
