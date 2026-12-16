/**
 * A request that never reached the server (no signal, DNS, timeout) has no HTTP status; those
 * are the only failures worth retrying or reporting as «Sin conexión» (AG-126). Server answers
 * (4xx/5xx) keep their own messages.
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
