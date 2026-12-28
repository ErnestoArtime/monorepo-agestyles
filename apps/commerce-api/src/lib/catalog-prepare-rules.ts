import { createHash } from "node:crypto";
import { MedusaError } from "@medusajs/framework/utils";
import { z } from "zod";

/** Pure rules of «Preparar la tienda» (AG-223): the rows of a store's catalogue. */
export const MAX_ROWS = 20;

const rowSchema = z
  .object({
    sku: z.string().trim().max(100),
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(5000),
    variant: z.string().trim().max(200),
    price: z.number().positive().max(1_000_000_000).nullable(),
    stock: z.number().int().min(0).max(100_000).nullable(),
  })
  .strict();
const bodySchema = z
  .object({
    currency: z.enum(["usd", "cup"]),
    rows: z.array(rowSchema).min(1).max(MAX_ROWS),
  })
  .strict();
export type PrepareRow = z.infer<typeof rowSchema>;

export function parsePrepare(raw: unknown) {
  const parsed = bodySchema.safeParse(raw ?? {});
  if (!parsed.success)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Revisa las filas: nombre, precio y existencias.",
    );
  return parsed.data;
}

/** Prices are kept in USD. Null when it would be less than a cent. */
export function priceInUsd(
  price: number | null,
  currency: "usd" | "cup",
  rate: number | null,
): number | null {
  if (price === null) return null;
  if (currency === "cup" && !rate)
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "No hay una tasa de cambio para pasar los precios de CUP a USD.",
    );
  const usd = Math.round((currency === "cup" ? price / rate! : price) * 100) / 100;
  return usd >= 0.01 ? usd : null;
}

const plain = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * The SKU a row always gets, so preparing the same file again finds what it already created. A
 * row without one takes it from the store, the name and the variant.
 */
export function rowSku(sellerId: string, row: Pick<PrepareRow, "sku" | "title" | "variant">) {
  if (row.sku) return row.sku;
  const seed = JSON.stringify([sellerId, plain(row.title), plain(row.variant)]);
  return `AS-${createHash("sha256").update(seed).digest("hex").slice(0, 10).toUpperCase()}`;
}

/** Variant SKUs are unique in the whole marketplace: used when another store has the same. */
export const ownSku = (sellerId: string, sku: string) =>
  `${sku}-${sellerId.slice(-5).toUpperCase()}`;
