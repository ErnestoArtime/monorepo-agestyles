import { MedusaError } from "@medusajs/framework/utils";

const MAX_UNITS = 1_000_000;
export type FirstEntryInput = {
  /** One of them says which piece it is. */
  inventory_item_id: string | null;
  variant_id: string | null;
  /** Null lets the store's only warehouse be it. */
  location_id: string | null;
  quantity: number;
  request_id: string;
};
const invalid = (message: string): never => {
  throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
};

/** Nothing is assumed: without a number somebody wrote there is no entry (AG-259). */
export function parseFirstEntry(body: Record<string, unknown>): FirstEntryInput {
  const text = (key: string) => {
    const value = body[key];
    return typeof value === "string" && value.trim() ? value.trim() : null;
  };
  const inventory_item_id = text("inventory_item_id");
  const variant_id = text("variant_id");
  if (!!inventory_item_id === !!variant_id) invalid("Elige el artículo de inventario.");
  const { quantity } = body;
  if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 1)
    return invalid("Escribe cuántas unidades entran: un número entero mayor que cero.");
  if (quantity > MAX_UNITS) invalid("La cantidad debe ser un número entero entre 1 y 1.000.000.");
  const request_id = text("request_id");
  if (!request_id || !/^[\w-]{8,64}$/.test(request_id))
    return invalid("No se pudo identificar el intento. Actualiza la app y repítelo.");
  return { inventory_item_id, variant_id, location_id: text("location_id"), quantity, request_id };
}

/** Where it goes; null when the store has no warehouse and one has to be made. */
export function entryLocation(owned: string[], asked: string | null): string | null {
  if (asked) {
    if (!owned.includes(asked))
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ese almacén no es de tu tienda.");
    return asked;
  }
  if (owned.length > 1) invalid("Elige el almacén al que entran las unidades.");
  return owned[0] ?? null;
}
