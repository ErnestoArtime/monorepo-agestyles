import { isNetworkError } from "@agestyles/api-client/network";

export { isNetworkError };

/** Waits before each new attempt: 1 s, then 3 s. */
export const RETRY_DELAYS_MS = [1000, 3000];

/**
 * Runs a request again when the connection drops. Only for idempotent ones (a GET, or a write
 * marked with its attempt, AG-195): any other write is never repeated automatically.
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

/** Stops waiting for an answer: a very weak signal can leave a request open for minutes. */
export function withTimeout<T>(run: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(Object.assign(new Error("Request timed out"), { name: "TimeoutError" })),
      ms,
    );
  });
  return Promise.race([run, limit]).finally(() => clearTimeout(timer));
}

/**
 * Whether a write that failed may be saved all the same: its answer never came, or came from a
 * server that broke or gave up halfway. A refusal (4xx) is certain.
 */
export function mayBeSaved(cause: unknown): boolean {
  const status = (cause as { status?: unknown } | null)?.status;
  return isNetworkError(cause) || typeof status !== "number" || status === 408 || status >= 500;
}
