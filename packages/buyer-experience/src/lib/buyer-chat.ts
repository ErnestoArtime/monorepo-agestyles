export const BUYER_CHAT_MAX_LENGTH = 600;

export type BuyerChatAnswer = {
  answer: string;
  products: { id: string; title: string; handle?: string }[];
  orders: { id: string; label: string; status: string }[];
  requiresLogin: boolean;
};

type FetchChat = (
  path: string,
  init: { method: "POST"; body: { message: string }; signal: AbortSignal },
) => Promise<unknown>;

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function cardId(value: unknown): value is string {
  return typeof value === "string" && /^[\w-]{1,120}$/.test(value);
}

export function readBuyerChatAnswer(value: unknown): BuyerChatAnswer {
  const data = record(value);
  if (!data || typeof data.answer !== "string" || !data.answer.trim()) {
    throw new Error("La respuesta del asistente no es válida.");
  }
  const products: BuyerChatAnswer["products"] = [];
  const orders: BuyerChatAnswer["orders"] = [];
  for (const item of Array.isArray(data.products) ? data.products.slice(0, 5) : []) {
    const product = record(item);
    if (
      product &&
      cardId(product.id) &&
      typeof product.title === "string" &&
      product.title.trim()
    ) {
      products.push({ id: product.id, title: product.title.slice(0, 180) });
    }
  }
  for (const item of Array.isArray(data.orders) ? data.orders.slice(0, 5) : []) {
    const order = record(item);
    if (
      order &&
      cardId(order.id) &&
      typeof order.label === "string" &&
      order.label.trim() &&
      typeof order.status === "string" &&
      order.status.trim()
    ) {
      orders.push({
        id: order.id,
        label: order.label.slice(0, 100),
        status: order.status.slice(0, 100),
      });
    }
  }
  return {
    answer: data.answer.trim().slice(0, 4000),
    products,
    orders,
    requiresLogin: data.requiresLogin === true,
  };
}

/** A question only: previous turns, account IDs, and credentials are never included in the body. */
export async function askBuyerChat(fetchChat: FetchChat, question: string, signal: AbortSignal) {
  const message = question.trim();
  if (!message || message.length > BUYER_CHAT_MAX_LENGTH) {
    throw new Error("Escribe una pregunta de hasta 600 caracteres.");
  }
  const result = await fetchChat("/store/agestyles/buyer-chat", {
    method: "POST",
    body: { message },
    signal,
  });
  return readBuyerChatAnswer(result);
}
