/**
 * Short-lived cache of public API answers, in the memory of the single web process (AG-159).
 * The home page depends on its address (search, category, page), so Next.js renders it on every
 * visit; without this, each visit repeated every API request.
 *
 *  - Younger than `freshMs`: answered from memory.
 *  - Younger than `maxAgeMs`: answered from memory and refreshed in the background.
 *  - Older: the visit waits for the API, so nobody sees data older than `maxAgeMs`.
 *
 * Failures are never kept, and simultaneous visits share one request.
 */
type Entry = { value: unknown; at: number };
export type CachePolicy<T> = {
  freshMs: number;
  maxAgeMs: number;
  /** Answers that must not be kept, such as a page that carries an error message. */
  keep?: (value: T) => boolean;
};

export function createTimedCache({ maxEntries = 120, now = Date.now } = {}) {
  const entries = new Map<string, Entry>();
  const pending = new Map<string, Promise<unknown>>();

  function load<T>(key: string, loader: () => Promise<T>, policy: CachePolicy<T>): Promise<T> {
    const running = pending.get(key);
    if (running) return running as Promise<T>;
    const request = loader()
      .then((value) => {
        if (value !== undefined && value !== null && (policy.keep?.(value) ?? true)) {
          entries.delete(key);
          entries.set(key, { value, at: now() });
          if (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
        }
        return value;
      })
      .finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  }

  return async function cached<T>(
    key: string,
    loader: () => Promise<T>,
    policy: CachePolicy<T>,
  ): Promise<T> {
    const entry = entries.get(key);
    const age = entry ? now() - entry.at : Infinity;
    if (entry && age < policy.maxAgeMs) {
      if (age >= policy.freshMs) void load(key, loader, policy).catch(() => undefined);
      return entry.value as T;
    }
    return load(key, loader, policy);
  };
}

export const cached = createTimedCache();
