import { money, ORDER_STATUS, shortDate } from "./admin";

export const CUSTOMERS = "/vendor/agestyles/customers";

/** One buyer of the selected store (AG-227), as the API calculates it from its orders. */
export type StoreCustomer = {
  key: string;
  name: string | null;
  phone: string | null;
  orders: number;
  spent: number;
  currency_code: string;
  last_order_at: string | null;
  note: string | null;
  /** Added by the store, which can correct or delete it (AG-252); absent in an older API. */
  by_hand?: boolean;
};

/** A customer as the till shows it. */
export type SaleCustomer = Pick<StoreCustomer, "key" | "name" | "phone">;

/** «Rosa · +53 5123 4567», or whatever is known. */
export const saleCustomerName = ({ name, phone }: Omit<SaleCustomer, "key">) =>
  [name, phone].filter(Boolean).join(" · ") || "Comprador sin nombre";

/** Up to five whose name or phone has what was typed. */
export function findCustomers<T extends SaleCustomer>(customers: T[], typed: string): T[] {
  const plain = (text: string) =>
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const text = plain(typed.trim());
  if (!text) return [];
  const digits = /^[+\d\s().-]+$/.test(text) ? text.replace(/\D/g, "") : "";
  return customers
    .filter(
      ({ name, phone }) =>
        plain(name ?? "").includes(text) || (digits.length >= 3 && !!phone?.includes(digits)),
    )
    .slice(0, 5);
}

/** Why a new customer cannot be saved yet; empty when it can. The server applies the same. */
export function customerProblem({ name, phone }: { name: string; phone: string }) {
  if (!name.trim()) return "Escribe el nombre del cliente.";
  const digits = phone.replace(/\D/g, "").replace(/^00/, "");
  return /^[+\d\s().-]+$/.test(phone.trim()) && digits.length >= 8 && digits.length <= 15
    ? ""
    : "Escribe un teléfono válido para el cliente, como 5123 4567.";
}

export type CustomerDetail = {
  customer: StoreCustomer;
  orders: {
    id: string;
    display_id: number | null;
    status: string;
    /** As Pedidos says it; absent in an older API (AG-304). */
    stage?: string;
    payment?: string;
    created_at: string;
    currency_code: string;
    total: number;
  }[];
  /** Absent in an older API. */
  manual_sales?: {
    id: string;
    status: string;
    created_at: string;
    currency_code: string;
    total: number;
    title: string;
  }[];
};

const ORDER_STAGE: Record<string, string> = {
  pending: "Sin preparar",
  preparing: "En preparación",
  ready: "Listo",
  dispatched: "Despachado",
  partial: "Entrega parcial",
  delivered: "Entregado",
  canceled: "Cancelado",
};
const ORDER_PAYMENT: Record<string, string> = {
  due: "Por cobrar",
  review: "Comprobante por revisar",
  rejected: "Comprobante rechazado",
  paid: "Cobrado",
};
/** «Entregado · Cobrado». The order's own status stays «pending» all its life (AG-304). */
export const customerOrderStatus = (order: CustomerDetail["orders"][number]) =>
  (order.stage
    ? [ORDER_STAGE[order.stage], ORDER_PAYMENT[order.payment ?? ""]]
    : // «pending» alone would say less than nothing.
      [order.status === "pending" ? "" : ORDER_STATUS[order.status]]
  )
    .filter(Boolean)
    .join(" · ");

export const customerName = ({ name }: StoreCustomer) => name || "Comprador sin nombre";

/** «2 compras · última compra 28 dic 2026». */
export const customerActivity = ({ orders, last_order_at }: StoreCustomer) =>
  orders
    ? `${orders} ${orders === 1 ? "compra" : "compras"} · última compra ${shortDate(last_order_at)}`
    : "Todavía no ha comprado";

export const customerSpent = ({ orders, spent, currency_code }: StoreCustomer) =>
  orders ? money(spent, currency_code) : undefined;
