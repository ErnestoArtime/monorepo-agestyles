import { MedusaError } from "@medusajs/framework/utils";
import { phoneKey } from "./store-customers-rules";

/** Pure rules of what a store may correct in an order (AG-251); `order-edit` applies them. */
export const MAX_ORDER_NOTE = 1000;

const invalid = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
};

export function parseOrderNote(body: unknown): string {
  const note = (body as { note?: unknown } | undefined)?.note;
  if (typeof note !== "string") return invalid("Escribe la nota.");
  if (note.trim().length > MAX_ORDER_NOTE)
    invalid(`La nota admite hasta ${MAX_ORDER_NOTE} caracteres.`);
  return note.trim();
}

export type ContactInput = {
  first_name: string;
  last_name: string;
  phone: string;
  address_1?: string;
  address_2?: string;
  city?: string;
};

/** `pickup`: the buyer comes for it, so there is only a person and a phone to correct. */
export function parseContact(body: unknown, pickup: boolean): ContactInput {
  const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const text = (key: string, label: string, max: number, required: boolean) => {
    const value = typeof raw[key] === "string" ? (raw[key] as string).trim() : "";
    if (required && !value) invalid(`Falta ${label}.`);
    if (value.length > max) invalid(`${label[0].toUpperCase()}${label.slice(1)}: máximo ${max}.`);
    return value;
  };
  const phone = text("phone", "el teléfono", 30, true);
  if (!/^[+\d\s().-]+$/.test(phone) || !phoneKey(phone))
    invalid("Escribe un teléfono válido, como 5123 4567.");
  const person = {
    first_name: text("first_name", "el nombre", 80, true),
    last_name: text("last_name", "los apellidos", 80, false),
    phone,
  };
  if (pickup) return person;
  return {
    ...person,
    address_1: text("address_1", "la dirección", 200, true),
    address_2: text("address_2", "los datos de la dirección", 200, false),
    city: text("city", "el municipio", 80, true),
  };
}

type Line = { id: string; title?: string | null; variant_title?: string | null; quantity: number };

/**
 * The quantities the store asks for against those of the order: only fewer units, never more, and
 * something must be left. Empty when the order is already like that.
 */
export function parseReduction(body: unknown, lines: Line[]) {
  const asked = (body as { items?: unknown } | undefined)?.items;
  if (!Array.isArray(asked) || !asked.length || asked.length > 200)
    return invalid("Indica qué artículos cambian.");
  const wanted = new Map<string, number>();
  for (const entry of asked as { id?: unknown; quantity?: unknown }[]) {
    const { id, quantity } = entry ?? {};
    if (typeof id !== "string" || wanted.has(id)) return invalid("Revisa los artículos.");
    if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 0)
      return invalid("La cantidad debe ser un número entero.");
    const line = lines.find((item) => item.id === id);
    // Asked again after losing the answer: the line is already out.
    if (!line && quantity === 0) continue;
    if (!line) return invalid("Ese artículo ya no está en el pedido. Actualízalo.");
    if (quantity > Number(line.quantity))
      invalid("Solo se pueden quitar unidades. Para añadir, el cliente hace otro pedido.");
    wanted.set(id, quantity);
  }
  if (lines.every((line) => (wanted.get(line.id) ?? Number(line.quantity)) === 0))
    invalid("El pedido se quedaría vacío. Si no puedes servirlo, cancélalo.");
  return lines.flatMap((line) => {
    const quantity = wanted.get(line.id);
    return quantity === undefined || quantity === Number(line.quantity)
      ? []
      : [{ id: line.id, quantity, removed: Number(line.quantity) - quantity, line }];
  });
}

/** «Ha quitado 1 × Guayabera (L).» */
export function reductionSummary(changes: ReturnType<typeof parseReduction>) {
  const names = changes.map(({ removed, line }) => {
    const variant = /^default/i.test(line.variant_title ?? "") ? "" : line.variant_title;
    return `${removed} × ${line.title ?? "Artículo"}${variant ? ` (${variant})` : ""}`;
  });
  return `Ha quitado ${names.slice(0, 5).join(", ")}${names.length > 5 ? " y otros" : ""}.`;
}
