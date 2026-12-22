import { isNetworkError } from "@agestyles/api-client/network";

/**
 * Why a request failed, so each screen can say what happened and what to do about it instead of
 * asking to repeat something that will fail again.
 */
export type ErrorCause = "offline" | "busy" | "unavailable" | "session" | "stock" | "refused";

type Failure = { status?: unknown; message?: unknown; code?: unknown } | null | undefined;

const statusOf = (error: unknown) => Number((error as Failure)?.status) || 0;
const messageOf = (error: unknown) => {
  const message = (error as Failure)?.message;
  return typeof message === "string" ? message.trim() : "";
};

/** The Medusa SDK keeps the HTTP status and the message but drops the API error code. */
export function isStockError(error: unknown): boolean {
  if ((error as Failure)?.code === "insufficient_inventory") return true;
  const status = statusOf(error);
  return (
    status >= 400 &&
    status < 500 &&
    /out of stock|sufficient (?:inventory|stock)|not enough (?:inventory|stock)|required inventory/i.test(
      messageOf(error),
    )
  );
}

/** Null when nothing is known about the failure. */
export function errorCause(error: unknown): ErrorCause | null {
  if (isStockError(error)) return "stock";
  if (isNetworkError(error)) return "offline";
  const status = statusOf(error);
  if (status === 401) return "session";
  if (status === 429) return "busy";
  if (status >= 500) return "unavailable";
  return status >= 400 ? "refused" : null;
}

const ADVICE: Partial<Record<ErrorCause, string>> = {
  offline: "Comprueba tu conexión e inténtalo de nuevo.",
  busy: "Has hecho muchos intentos seguidos. Espera un minuto y vuelve a probar.",
  unavailable: "El servicio no responde en este momento. Inténtalo en unos minutos.",
};

/**
 * `fallback` says what failed and, after its first sentence, the usual advice. That advice is
 * replaced when the cause is known: «Revisa tus datos» does not help someone without connection.
 */
export function explainError(error: unknown, fallback: string): string {
  const cause = errorCause(error);
  const advice = cause && ADVICE[cause];
  if (!advice) return fallback;
  const what = fallback.split(/(?<=[.:])\s/)[0].replace(/:$/, ".");
  return `${what} ${advice}`;
}

const SPANISH =
  /[áéíóúñ¿¡]|\b(?:el|la|los|las|del|tu|tus|su|ya|para|con|una?|esta?|este|pedido)\b/i;
const ENGLISH =
  /\b(?:the|is|are|was|not|must|cannot|could|with|of|for|and|or|invalid|required|item|order|cart|already)\b/i;

/**
 * The API validates some forms in Spanish, and that text tells the person what to fix. Library
 * errors come in English and are never shown: null, so the caller uses its own words.
 */
export function apiMessage(error: unknown): string | null {
  const status = statusOf(error);
  const message = messageOf(error);
  if (status < 400 || status >= 500 || status === 401 || status === 404) return null;
  return message && message.length <= 300 && SPANISH.test(message) && !ENGLISH.test(message)
    ? message
    : null;
}
