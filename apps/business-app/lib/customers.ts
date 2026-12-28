import { money, shortDate } from "./admin";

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
};

export type CustomerDetail = {
  customer: StoreCustomer;
  orders: {
    id: string;
    display_id: number | null;
    status: string;
    created_at: string;
    currency_code: string;
    total: number;
  }[];
};

export const customerName = ({ name }: StoreCustomer) => name || "Comprador sin nombre";

/** «2 pedidos · última compra 28 dic 2026». */
export const customerActivity = ({ orders, last_order_at }: StoreCustomer) =>
  orders
    ? `${orders} ${orders === 1 ? "pedido" : "pedidos"} · última compra ${shortDate(last_order_at)}`
    : "Todavía no ha comprado";

export const customerSpent = ({ orders, spent, currency_code }: StoreCustomer) =>
  orders ? money(spent, currency_code) : undefined;
