import { MedusaError } from "@medusajs/framework/utils";

const MAX_PRICE = 1000;
export const NO_PLACE =
  "Para ofrecer recogida, pon el municipio y una referencia, o elige no publicar la ubicación.";

const text = (value: unknown, max: number, label: string) => {
  if (value !== undefined && value !== null && typeof value !== "string")
    throw new MedusaError(MedusaError.Types.INVALID_DATA, `${label} debe ser un texto.`);
  const clean = (value ?? "").trim().replace(/\s+/g, " ");
  if (clean.length > max)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `${label} admite como máximo ${max} caracteres.`,
    );
  return clean || null;
};

/**
 * «Entrega y recogida» (AG-257): whether orders can be picked up, where, and a note about the
 * delivery. Null from the apps from before, which only decide the delivery.
 */
export function parsePickup(body: unknown, offered: boolean) {
  const input = (body ?? {}) as Record<string, unknown>;
  if (input.pickup === undefined) return null;
  const invalid = (message: string): never => {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
  };
  if (typeof input.pickup !== "boolean") return invalid("Indica si se puede recoger en tu tienda.");
  if (!input.pickup && !offered)
    return invalid("Elige al menos una forma de entregar: recogida o domicilio.");
  const place = {
    pickup: input.pickup,
    location_public: input.location_public !== false,
    area: text(input.area, 80, "El municipio o barrio"),
    reference: text(input.reference, 160, "La referencia"),
    delivery_note: text(input.delivery_note, 160, "La nota de envío"),
  };
  if (place.pickup && place.location_public && !(place.area && place.reference))
    return invalid(NO_PLACE);
  return place;
}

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
