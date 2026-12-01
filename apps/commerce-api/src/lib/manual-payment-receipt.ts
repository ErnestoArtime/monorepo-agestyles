import { MedusaError } from "@medusajs/framework/utils";
import sharp from "sharp";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_RECEIPT_BASE64_LENGTH = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const FORMATS = new Set(["jpeg", "png", "webp"]);

export async function prepareReceiptImage(encoded: string): Promise<string> {
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > MAX_IMAGE_BYTES || bytes.toString("base64") !== encoded) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "El archivo supera 4 MB o no es válido.");
  }

  try {
    const image = sharp(bytes, { limitInputPixels: 24_000_000, failOn: "error" });
    const { format, pages } = await image.metadata();
    if (!format || !FORMATS.has(format) || (pages ?? 1) > 1) throw new Error("Unsupported image");
    const result = await image
      .rotate()
      .resize({ width: 1600, height: 2200, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "white" })
      .jpeg({ quality: 85 })
      .toBuffer();
    return result.toString("base64");
  } catch {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Elige una imagen JPG, PNG o WebP válida, de hasta 24 megapíxeles.",
    );
  }
}
