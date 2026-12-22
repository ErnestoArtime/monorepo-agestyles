/** The order may exist: the server never gave a clear answer. */
export class UnconfirmedOrderError extends Error {
  constructor() {
    super("No se recibió la confirmación del pedido.");
    this.name = "UnconfirmedOrderError";
  }
}

/** A 4xx is the server's own refusal; no answer, a timeout, a conflict or a 5xx prove nothing. */
function refused(cause: unknown) {
  const status = (cause as { status?: number } | null)?.status;
  return (
    typeof status === "number" && status >= 400 && status < 500 && ![408, 409, 429].includes(status)
  );
}

/**
 * Pays and completes a cart over an unreliable connection. Completing the same cart again returns
 * the same order group, so a lost answer is asked for again. A new payment session, on the other
 * hand, is rejected once the order exists: after an unconfirmed attempt the cart is read first.
 */
export async function placeOrder<T>(
  steps: {
    isCompleted: () => Promise<boolean>;
    pay: () => Promise<unknown>;
    complete: () => Promise<T>;
  },
  unconfirmed: boolean,
  wait: (ms: number) => Promise<unknown> = (ms) => new Promise((done) => setTimeout(done, ms)),
): Promise<T> {
  if (unconfirmed) {
    const completed = await steps.isCompleted().catch(() => {
      throw new UnconfirmedOrderError();
    });
    if (!completed) await steps.pay();
  } else {
    await steps.pay();
  }
  for (const delay of [1000, 3000, 0]) {
    try {
      return await steps.complete();
    } catch (cause) {
      if (refused(cause)) throw cause;
      if (delay) await wait(delay);
    }
  }
  throw new UnconfirmedOrderError();
}
