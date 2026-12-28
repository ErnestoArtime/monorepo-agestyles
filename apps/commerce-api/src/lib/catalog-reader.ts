import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { AiStudioError, prepareCatalog, providersFor, readCatalog } from "@agestyles/ai-studio";
import { finishAiRequest, reserveAdminReading, textProviders } from "./ai-studio";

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
 * «Leer con IA» (AG-228): the PDF or photo of a store's price list becomes rows with the columns
 * of the catalog import. The rows are not saved: a person checks them before creating anything.
 */
export async function readDocument(req: AuthenticatedMedusaRequest, bytes: Buffer) {
  try {
    const document = prepareCatalog([bytes]);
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
      return { ...reading, left };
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
