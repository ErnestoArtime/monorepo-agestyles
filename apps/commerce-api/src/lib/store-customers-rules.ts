import { MedusaError } from "@medusajs/framework/utils";

/** Pure rules of «Clientes» (AG-227); `store-customers` applies them. */
export const PAGE_SIZE = 25;
export const MAX_NOTE = 500;
const MAX_NAME = 80;

const invalid = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
};

/**
 * Who a buyer is for a store: the phone in international digits, with +53 when it was typed
 * without a prefix, so the same person is one entry however it was written. `BUYER_KEY` in
 * `store-customers` does the same in SQL.
 */
export function phoneKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const digits = value.replace(/[^0-9]/g, "").replace(/^00/, "");
  if (digits.length === 8) return `53${digits}`;
  return digits.length >= 9 && digits.length <= 15 ? digits : null;
}

export const isBuyerKey = (value: unknown): value is string =>
  typeof value === "string" && /^(\d{9,15}|cus_[A-Za-z0-9]+)$/.test(value);

export function parseNote(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return invalid("La nota no es válida.");
  const note = value.trim();
  if (note.length > MAX_NOTE) invalid(`La nota admite hasta ${MAX_NOTE} caracteres.`);
  return note || null;
}

export function parseNewCustomer(body: unknown) {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const name = typeof raw.name === "string" ? raw.name.trim().replace(/\s+/g, " ") : "";
  if (!name) invalid("Escribe el nombre.");
  if (name.length > MAX_NAME) invalid(`El nombre admite hasta ${MAX_NAME} caracteres.`);
  const phone = typeof raw.phone === "string" ? raw.phone.trim() : "";
  const key = /^[+\d\s().-]+$/.test(phone) ? phoneKey(phone) : null;
  if (!key) return invalid("Escribe un teléfono válido, como 5123 4567.");
  return { name, key, note: parseNote(raw.note) };
}

/** What the store may correct of somebody it added by hand; what is not sent stays (AG-252). */
export function parseCustomerEdit(body: unknown, current: { name: string | null; key: string }) {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const { name, key } = parseNewCustomer({
    name: raw.name ?? current.name,
    phone: raw.phone ?? current.key,
  });
  return { name, key };
}

/** The buyer of a manual sale: somebody of the list by `key`, or a new name and phone. */
export function parseSaleCustomer(value: unknown): { key: string; name?: string } | null {
  if (value === undefined || value === null) return null;
  const { key } = value as { key?: unknown };
  if (isBuyerKey(key)) return { key };
  const { name, key: phone } = parseNewCustomer(value);
  return { key: phone, name };
}

export type CustomerListQuery = {
  q: string;
  digits: string;
  sort: "last" | "spent";
  offset: number;
};

export function parseListQuery(raw: Record<string, unknown>): CustomerListQuery {
  const q = typeof raw.q === "string" ? raw.q.trim().slice(0, 60) : "";
  const digits = q.replace(/[^0-9]/g, "");
  const offset = Number(raw.offset);
  return {
    q: q
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase(),
    // Only a search written as a phone looks at phones: «talla 38» is not one.
    digits: /^[+\d\s().-]+$/.test(q) && digits.length >= 3 ? digits : "",
    sort: raw.sort === "spent" ? "spent" : "last",
    offset: Number.isInteger(offset) && offset > 0 ? Math.min(offset, 1_000_000) : 0,
  };
}

export type StoreCustomer = {
  key: string;
  name: string | null;
  /** International number, or null when the buyer gave none. */
  phone: string | null;
  orders: number;
  spent: number;
  currency_code: string;
  last_order_at: string | null;
  note: string | null;
  /** The store wrote it down, so it can correct or delete it (AG-252). */
  by_hand: boolean;
};

function csvCell(value: string) {
  // Neutralise spreadsheet formulas and quote separators, quotes and line breaks.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** `;`-separated with BOM for Spanish spreadsheets, like the other exports. */
export function customersToCsv(customers: StoreCustomer[]): string {
  const rows = customers.map((customer) => [
    customer.name ?? "",
    customer.phone?.replace("+", "") ?? "",
    String(customer.orders),
    customer.spent.toFixed(2),
    customer.currency_code.toUpperCase(),
    customer.last_order_at?.slice(0, 10) ?? "",
    customer.note ?? "",
  ]);
  const header = [
    "Nombre",
    "Teléfono",
    "Pedidos",
    "Total gastado",
    "Moneda",
    "Última compra (UTC)",
    "Nota",
  ];
  return `\uFEFF${[header, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n")}\r\n`;
}
