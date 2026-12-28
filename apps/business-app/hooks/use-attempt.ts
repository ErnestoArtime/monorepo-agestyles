import { useMemo, useRef } from "react";

/** The mark of one attempt. */
export const newAttemptId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(10, "0")}`;

/**
 * Marks a write with the attempt it belongs to (AG-195). While the same data is sent again after
 * a failure the mark does not change, so the server recognises it and does not record it twice;
 * `done` starts a new one, because recording the same thing again later is a different write.
 */
export function useAttempt() {
  const current = useRef<{ body: string; id: string } | null>(null);
  return useMemo(
    () => ({
      mark<T extends object>(body: T): T & { request_id: string } {
        const text = JSON.stringify(body);
        if (current.current?.body !== text)
          current.current = {
            body: text,
            id: newAttemptId(),
          };
        return { ...body, request_id: current.current.id };
      },
      done() {
        current.current = null;
      },
    }),
    [],
  );
}
