/**
 * Client for «Avísame cuando vuelva» (AG-164): whether a sold-out product offers the alert, and
 * the signed-in customer's requests. Errors are mapped to Spanish, never shown raw.
 */
import type { Fetcher } from "./notifications";

export type RestockRequest = { product_id: string; variant_id: string };

const base = "/store/agestyles/restock-alerts";

export async function offersRestockAlert(
  fetcher: Fetcher,
  productId: string,
  variantId?: string,
): Promise<boolean> {
  const result = await fetcher<{ enabled: boolean; variant_ids?: string[] }>(
    `/store/agestyles/restock-status/${encodeURIComponent(productId)}`,
  );
  return (
    result.enabled === true &&
    (!variantId || !result.variant_ids || result.variant_ids.includes(variantId))
  );
}

export async function listRestockRequests(fetcher: Fetcher): Promise<RestockRequest[]> {
  return (await fetcher<{ requests: RestockRequest[] }>(base)).requests;
}

export async function requestRestockAlert(
  fetcher: Fetcher,
  request: RestockRequest,
): Promise<RestockRequest[]> {
  return (await fetcher<{ requests: RestockRequest[] }>(base, { method: "POST", body: request }))
    .requests;
}

export async function cancelRestockAlert(
  fetcher: Fetcher,
  variantId: string,
): Promise<RestockRequest[]> {
  return (
    await fetcher<{ requests: RestockRequest[] }>(`${base}/${encodeURIComponent(variantId)}`, {
      method: "DELETE",
    })
  ).requests;
}

export const RESTOCK_COPY = {
  ask: "Avísame cuando vuelva",
  waiting: "Te avisaremos",
  signedOut: "Inicia sesión para que podamos avisarte.",
  asked: "Te avisaremos cuando vuelva a estar disponible",
  canceled: "Ya no te avisaremos de este producto",
  failed: "No se pudo guardar el aviso. Inténtalo de nuevo.",
} as const;
