import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http";

/**
 * Medusa and Mercur answer `metadata` whole to whoever asks for it, and a store's keeps its plan,
 * what it paid and the administration's notes. Buyers only need its WhatsApp (AG-248).
 */
const PUBLIC_SELLER_KEYS = ["whatsapp_phone"];
/** Why and by whom a product was withdrawn or archived is between its store and AgeStyles. */
const PRIVATE_PRODUCT_KEYS = [
  "agestyles_withdrawn",
  "agestyles_archived_at",
  "agestyles_request_id",
];

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => !!value && typeof value === "object";

function clean(value: unknown, kind: string): void {
  if (Array.isArray(value)) return value.forEach((entry) => clean(entry, kind));
  if (!isObject(value) || value instanceof Date) return;
  const { metadata } = value;
  if (isObject(metadata)) {
    if (/^sellers?$/.test(kind))
      value.metadata = Object.fromEntries(
        PUBLIC_SELLER_KEYS.filter((key) => key in metadata).map((key) => [key, metadata[key]]),
      );
    else if (/^products?$/.test(kind))
      value.metadata = Object.fromEntries(
        Object.entries(metadata).filter(([key]) => !PRIVATE_PRODUCT_KEYS.includes(key)),
      );
  }
  for (const [key, entry] of Object.entries(value))
    if (key !== "metadata" && isObject(entry)) clean(entry, key);
}

/** Copy of an answer without what is private in the metadata of its stores and products. */
export function withoutPrivateMetadata<T>(body: T): T {
  const copy = JSON.parse(JSON.stringify(body)) as T;
  clean(copy, "");
  return copy;
}

/** Only the answers that may carry it: the others are not walked. */
export function publicMetadataOnly(
  req: MedusaRequest,
  res: MedusaResponse,
  next: MedusaNextFunction,
) {
  const fields = String((req.query as { fields?: unknown }).fields ?? "");
  if (/metadata|\*/.test(fields) || /^\/store\/sellers/.test(req.originalUrl ?? "")) {
    const json = res.json.bind(res);
    res.json = ((body: unknown) => json(withoutPrivateMetadata(body))) as typeof res.json;
  }
  next();
}
