import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import {
  AiStudioError,
  MAX_CATALOG_BYTES,
  prepareCatalog,
  providersFor,
  readCatalog,
} from "@agestyles/ai-studio";
import { finishAiRequest, reserveAdminReading, textProviders } from "../../../../lib/ai-studio";

/** The file as it arrives: Medusa's parsers only take JSON, text and forms. */
async function readBytes(req: AuthenticatedMedusaRequest): Promise<Buffer> {
  // Before reading: stopping halfway would cut the connection without an answer.
  if (Number(req.headers["content-length"]) > MAX_CATALOG_BYTES) {
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "El archivo supera los 10 MB.");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_CATALOG_BYTES) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "El archivo supera los 10 MB.");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function readerError(error: unknown): unknown {
  if (!(error instanceof AiStudioError)) return error;
  if (error.code === "invalid_input") {
    return new MedusaError(MedusaError.Types.INVALID_DATA, error.message);
  }
  return new MedusaError(
    MedusaError.Types.NOT_ALLOWED,
    error.code === "not_configured"
      ? "La IA que lee documentos no está configurada en el servidor."
      : error.rateLimited
        ? "La IA está muy solicitada. Espera un minuto y vuelve a intentarlo."
        : "La IA no pudo leer este documento. Prueba con menos páginas o con fotos más nítidas.",
  );
}

/**
 * «Leer un catálogo» (AG-228): the body is the PDF or photo of a price list, and the answer its
 * rows with the columns of the catalog import. Nothing is saved, neither the file nor the rows.
 * `/admin` routes require an administration session.
 */
export async function POST(req: AuthenticatedMedusaRequest, res: MedusaResponse) {
  try {
    const document = prepareCatalog([await readBytes(req)]);
    const providers = textProviders();
    if (!providersFor(providers, document.files).length) {
      throw new AiStudioError("No provider reads documents.", "not_configured");
    }
    const { id, left } = await reserveAdminReading(req);
    try {
      const { reading, provider, model } = await readCatalog(document, providers, (url, init) =>
        fetch(url, init),
      );
      await finishAiRequest(req, id, { status: "ok", provider, model });
      res.json({ ...reading, left });
    } catch (error) {
      await finishAiRequest(req, id, {
        status: "failed",
        error: (error as { attempts?: string[] }).attempts?.join(",") ?? (error as Error).message,
      });
      throw error;
    }
  } catch (error) {
    throw readerError(error);
  }
}
