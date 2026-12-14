/**
 * Unstable connections (AG-126). A request that never reached the server (no signal, DNS,
 * timeout) has no HTTP status; those are the only failures worth retrying or reporting as
 * «Sin conexión». Server answers (4xx/5xx) keep their own messages.
 */
export function isNetworkError(cause: unknown) {
  if (!cause || typeof cause !== "object") return false;
  const status = (cause as { status?: unknown }).status;
  if (typeof status === "number" && status > 0) return false;
  const message = String((cause as { message?: unknown }).message ?? "");
  return (
    cause instanceof TypeError ||
    /network request failed|failed to fetch|load failed|networkerror|timed? ?out|aborted/i.test(
      message,
    )
  );
}

/** Waits before each new attempt: 1 s, then 3 s. */
export const RETRY_DELAYS_MS = [1000, 3000];

/**
 * Runs a read again when the connection drops. Only for idempotent requests (GET): a payment,
 * an order or any write is never repeated automatically.
 */
export async function withNetworkRetry<T>(
  run: () => Promise<T>,
  delays = RETRY_DELAYS_MS,
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run();
    } catch (cause) {
      if (attempt >= delays.length || !isNetworkError(cause)) throw cause;
      await wait(delays[attempt]);
    }
  }
}
