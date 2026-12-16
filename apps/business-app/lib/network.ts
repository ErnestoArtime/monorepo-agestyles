import { isNetworkError } from "@agestyles/api-client/network";

export { isNetworkError };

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
