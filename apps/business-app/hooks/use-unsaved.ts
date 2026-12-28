import { useCallback, useEffect, useState } from "react";

/**
 * Whether a form differs from what was loaded. `loaded` turns true with the data; call `reset`
 * together with the setters that fill the form, so the new values become the starting point.
 */
export function useUnsaved(values: unknown, loaded: boolean) {
  const now = JSON.stringify(values);
  const [start, setStart] = useState<string | null>(null);
  useEffect(() => {
    if (loaded && start === null) setStart(now);
  }, [loaded, now, start]);
  const reset = useCallback(() => setStart(null), []);
  return { dirty: start !== null && start !== now, reset };
}
