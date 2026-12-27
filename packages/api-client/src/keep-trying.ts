/**
 * Repeats something until it works or is stopped: 4 s, 8 s, 16 s and then every 30 s. For a check
 * that must recover by itself, such as a session that could not be verified without connection.
 */
export function keepTrying(run: () => Promise<boolean>, delays = [4000, 8000, 16000, 30000]) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const next = (attempt: number) => {
    timer = setTimeout(
      () => {
        void run()
          .catch(() => false)
          .then((worked) => {
            if (!stopped && !worked) next(attempt + 1);
          });
      },
      delays[Math.min(attempt, delays.length - 1)],
    );
  };
  next(0);
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
