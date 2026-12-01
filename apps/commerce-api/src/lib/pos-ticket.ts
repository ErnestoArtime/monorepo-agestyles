import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { z } from "zod";

export const posTicketSchema = z.object({
  cart: z.string().startsWith("cart_"),
  seller: z.string(),
  member: z.string(),
  location: z.string(),
  total: z.number().positive(),
  expires: z.number().int(),
});

export type PosTicket = z.infer<typeof posTicketSchema>;

function key() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is required for POS");
  return createHash("sha256").update("agestyles-pos-v1:").update(secret).digest();
}

// Cart IDs are kept server-side. The seller holds an opaque receipt reference.
export function sealPosTicket(ticket: PosTicket) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const bytes = Buffer.concat([cipher.update(JSON.stringify(ticket)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString("base64url");
}

export function openPosTicket(value: string) {
  try {
    const bytes = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return posTicketSchema.parse(
      JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString()),
    );
  } catch {
    return null;
  }
}
