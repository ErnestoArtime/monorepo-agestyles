import { apiMessage, explainError } from "@agestyles/api-client/error-cause";
export const COMMISSIONS = {
  agents: "/vendor/agestyles/sales-agents",
  rules: "/vendor/agestyles/commission-rules",
  sales: "/vendor/agestyles/agent-sales",
  balance: "/vendor/agestyles/commissions/balance",
  balances: "/vendor/agestyles/commissions/balances",
  withdrawals: "/vendor/agestyles/commission-withdrawals",
};

/** Manual sales one by one, in any plan (AG-252). */
export const MANUAL_SALES = "/vendor/agestyles/manual-sales";

export type ManualSaleRow = {
  id: string;
  seller: string;
  /** Who bought, when it was written down; absent in an older API. */
  customer?: string | null;
  created_at: string;
  payment_method: AgentSale["payment_method"];
  status: AgentSale["status"];
  total: number;
  lines: { title: string | null; sku: string | null; quantity: number; unit_price: number }[];
};

export type ManualSale = Omit<ManualSaleRow, "lines" | "customer"> & {
  has_agent: boolean;
  currency_code: string;
  note: string | null;
  lines: (ManualSaleRow["lines"][number] & { commission: number })[];
  customer: { key: string; name: string | null; phone: string | null } | null;
  reversed_at: string | null;
  reversed_by: string | null;
  restocked: boolean;
  can_cancel: boolean;
};

/** What the store owes one agent and what it has paid them (AG-252). */
export type AgentBalance = {
  agent_id: string;
  balance: number;
  requested: number;
  available: number;
  paid: number;
};

/** Public store web where buyers land with an agent's link (AG-06 phase 4). */
export const STORE_WEB_URL = (
  process.env.EXPO_PUBLIC_STORE_WEB_URL || "https://tienda.eav-labs.com"
).replace(/\/+$/, "");

export function agentLink(code: string) {
  return `${STORE_WEB_URL}/?gestor=${encodeURIComponent(code)}`;
}

export function reverseSalePath(id: string) {
  return `/vendor/agestyles/agent-sales/${id}/reverse`;
}

export type SalesAgent = {
  id: string;
  member_id: string;
  member_email: string | null;
  code: string;
  active: boolean;
};

export type CommissionRule = {
  id: string;
  product_id: string | null;
  kind: "percent" | "fixed";
  value: number | string;
  unit_threshold: number | null;
};

export type AgentSale = {
  id: string;
  agent_id: string;
  source?: "manual" | "online";
  order_id?: string | null;
  note?: string | null;
  payment_method: "cash" | "transfer" | "online";
  status: "pending" | "paid" | "reversed";
  total: number | string;
  created_at: string;
  lines: {
    title: string | null;
    sku: string | null;
    quantity: number;
    unit_price: number;
    commission?: number;
  }[];
};

export type Withdrawal = {
  id: string;
  agent_id: string;
  amount: number | string;
  status: "requested" | "paid" | "rejected";
  created_at: string;
  confirmed_at: string | null;
  note?: string | null;
};

export type Balance = {
  balance: number;
  requested: number;
  available: number;
  progress: {
    product_id: string;
    unit_threshold: number;
    units_sold: number;
    units_to_next: number | null;
  }[];
};

export const PAYMENT_LABEL: Record<AgentSale["payment_method"], string> = {
  cash: "Efectivo",
  transfer: "Transferencia",
  online: "Pedido online",
};

export const SALE_STATUS_LABEL: Record<AgentSale["status"], string> = {
  pending: "Pendiente de pago",
  paid: "Cobrada",
  reversed: "Anulada",
};

export const WITHDRAWAL_LABEL: Record<Withdrawal["status"], string> = {
  requested: "Pendiente",
  paid: "Entregado",
  rejected: "Rechazado",
};

export function money(value: number | string | null | undefined) {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "USD",
    currencyDisplay: "code",
  }).format(Number(value ?? 0));
}

export function shortDate(value: string) {
  return new Intl.DateTimeFormat("es-ES", { dateStyle: "medium" }).format(new Date(value));
}

export function ruleLabel(rule: CommissionRule) {
  const value = Number(rule.value);
  const base =
    rule.kind === "percent"
      ? `${new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 }).format(value)} % del precio`
      : `${money(value)} por unidad`;
  return rule.unit_threshold
    ? `${money(value)} cada ${rule.unit_threshold} unidades vendidas`
    : base;
}

export const lineTitle = (line: { title: string | null; sku: string | null; quantity: number }) =>
  `${line.quantity} × ${line.title || line.sku || "Artículo"}`;

/** A manual sale in plain text, to send it to who bought (AG-252). Nothing about commissions. */
export function manualSaleText(sale: ManualSale, store?: string) {
  return [
    `Compra del ${shortDate(sale.created_at)}${store ? ` · ${store}` : ""}`,
    "",
    ...sale.lines.map((line) => `${lineTitle(line)} · ${money(line.quantity * line.unit_price)}`),
    "",
    `Total: ${money(sale.total)}`,
    sale.status === "reversed" ? "Venta anulada" : `Pago: ${PAYMENT_LABEL[sale.payment_method]}`,
  ].join("\n");
}

/** The price of a unit as it was typed, or null when it is not one: «-3» took money off (AG-304). */
export const unitPrice = (typed: string) =>
  /^\d+([.,]\d{1,2})?$/.test(typed.trim()) ? Number(typed.trim().replace(",", ".")) : null;

/** Validation messages from the API are Spanish; anything else gets a generic message. */
export function commissionError(cause: unknown, fallback: string) {
  const status = (cause as { status?: number })?.status;
  const message = (cause as { message?: string })?.message;
  // «La comisión debe ser mayor que cero.»: what the API says about it is what helps (AG-304).
  const said = apiMessage(cause);
  if (said) return said;
  if (status === 400 && message && /saldo|comisi|gestor|venta|retiro|stock/i.test(message)) {
    return message;
  }
  if (status === 403) return "Tu rol no permite hacer esta operación.";
  if (status === 404) return "No se encontró el elemento en esta tienda.";
  return explainError(cause, fallback);
}
