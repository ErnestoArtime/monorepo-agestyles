import { MedusaError } from "@medusajs/framework/utils";

const MAX_PRICE = 1000;

/** `offered` with its price, checked. Outside the fixed mode the marketplace's rules set it. */
export function parseHomeDelivery(body: unknown, fixed: boolean) {
  const { offered, price } = (body ?? {}) as { offered?: unknown; price?: unknown };
  const invalid = (message: string): never => {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
  };
  if (typeof offered !== "boolean") return invalid("Indica si llevas pedidos a domicilio.");
  if (!offered || !fixed) return { offered, price: null };
  if (typeof price !== "number" || !Number.isFinite(price) || price < 0)
    return invalid("Escribe cuánto cobras por la entrega. Pon 0 si es gratis.");
  if (price > MAX_PRICE) return invalid(`La entrega no puede costar más de ${MAX_PRICE} USD.`);
  if (Math.abs(price * 100 - Math.round(price * 100)) > 1e-6)
    return invalid("El precio de la entrega admite como máximo dos decimales.");
  return { offered, price };
}
