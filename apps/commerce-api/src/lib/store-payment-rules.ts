import { MedusaError } from "@medusajs/framework/utils";

export const ACCOUNT_CURRENCIES = ["CUP", "MLC", "USD"] as const;
export const MAX_ACCOUNTS = 3;
/** How long the receipt of a purchase may show the accounts to who bought without an account. */
const RECEIPT_HOURS = 24;

export type PaymentAccount = {
  holder: string;
  number: string;
  currency: (typeof ACCOUNT_CURRENCIES)[number];
  /** Where the buyer confirms the transfer. */
  phone: string | null;
};
export type StorePayment = { accepts_cash: boolean; accounts: PaymentAccount[] };

const invalid = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
};
const text = (value: unknown) =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";

/** What the store writes, checked. An error never repeats the number that was typed. */
export function parseStorePayment(body: unknown): StorePayment {
  const { accepts_cash, accounts } = (body ?? {}) as Record<string, unknown>;
  if (typeof accepts_cash !== "boolean") return invalid("Indica si aceptas efectivo.");
  if (!Array.isArray(accounts)) return invalid("Faltan las cuentas.");
  if (accounts.length > MAX_ACCOUNTS) return invalid(`Puedes poner hasta ${MAX_ACCOUNTS} cuentas.`);
  const parsed = accounts.map((entry, index): PaymentAccount => {
    const account = (entry ?? {}) as Record<string, unknown>;
    const which = accounts.length > 1 ? ` de la cuenta ${index + 1}` : "";
    const holder = text(account.holder);
    if (holder.length < 3 || holder.length > 80)
      return invalid(`Escribe el nombre completo del titular${which}.`);
    const typed = text(account.number);
    const number = typed.replace(/[\s-]/g, "");
    if (!/^[\d\s-]+$/.test(typed) || !/^\d{8,24}$/.test(number))
      return invalid(`El número${which} debe tener entre 8 y 24 cifras.`);
    const currency = ACCOUNT_CURRENCIES.find((code) => code === account.currency);
    if (!currency) return invalid(`Elige la moneda${which}.`);
    const phone = text(account.phone);
    const digits = phone.replace(/\D/g, "");
    if (phone && (!/^[+\d\s().-]+$/.test(phone) || digits.length < 8 || digits.length > 15))
      return invalid(`El teléfono de confirmación${which} no parece válido.`);
    return {
      holder,
      number,
      currency,
      phone: phone ? (phone.startsWith("+") ? "+" : "") + digits : null,
    };
  });
  if (new Set(parsed.map(({ number, currency }) => number + currency)).size < parsed.length)
    return invalid("Has puesto la misma cuenta dos veces.");
  return { accepts_cash, accounts: parsed };
}

export const samePayment = (a: StorePayment, b: StorePayment) => {
  const key = ({ accepts_cash, accounts }: StorePayment) =>
    JSON.stringify([
      accepts_cash,
      accounts.map(({ holder, number, currency, phone }) => [holder, number, currency, phone]),
    ]);
  return key(a) === key(b);
};

export type Receipt = {
  created_at: string | Date;
  customer_id?: string | null;
  /** Whether whoever bought has an account: then only its session sees it. */
  registered: boolean;
};

/**
 * Whether the page of a purchase just made may show the accounts. The id of its cart, which only
 * that device knows, is the proof of who bought without an account, and it stops being enough in a
 * day; a purchase made with an account needs its session.
 */
export function mayReadReceipt(receipt: Receipt, actorId: string | undefined, now = new Date()) {
  if (receipt.registered) return Boolean(actorId) && receipt.customer_id === actorId;
  const age = now.getTime() - new Date(receipt.created_at).getTime();
  return age >= 0 && age < RECEIPT_HOURS * 3600_000;
}
