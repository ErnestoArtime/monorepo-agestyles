const UNAVAILABLE = "No pude comprobar esa información. Puedes abrir Tienda o volver a intentarlo.";

export type ChatProduct = {
  id: string;
  title: string;
  handle: string;
  description?: string | null;
};
export type ChatOrder = {
  id: string;
  display_id?: number | null;
  status?: string;
  fulfillments?: Array<{
    shipped_at?: string | null;
    delivered_at?: string | null;
    canceled_at?: string | null;
  }>;
};
type OrderLookup = { id?: string; reference?: number };
type Topic = "precio" | "disponibilidad" | "características";
type PublicAiInput = {
  topic: Topic;
  candidates: Array<{ title: string; matchingWords: string[] }>;
};
type ChatDependencies = {
  findOrders: (buyerId: string, lookup: OrderLookup) => Promise<ChatOrder[]>;
  findProducts: (queries: string[]) => Promise<ChatProduct[]>;
  rank?: (facts: PublicAiInput) => Promise<number[]>;
};

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const irrelevant = new Set(
  "hola por favor gracias hay algun alguna algunos algunas me mi mis puedes quiero quisiera saber dime tienes tienen venden busco buscar muestra ver cual cuales que como de del el la lo las los un una unos unas es y o en con para producto productos catalogo cuanto cuesta cuestan precio precios costo stock disponibilidad disponible disponibles color colores talla tallas medida medidas material materiales caracteristicas informacion necesito comprar".split(
    " ",
  ),
);

function queryWords(message: string) {
  const withoutContact = normalize(message).replace(/\S+@\S+|https?:\/\/\S+/g, " ");
  return [
    ...new Set(
      (withoutContact.match(/[a-z0-9][a-z0-9-]{1,35}/g) ?? []).filter(
        (word) => /[a-z]/.test(word) && !irrelevant.has(word),
      ),
    ),
  ].slice(0, 5);
}

export function orderFilters(buyerId: string, lookup: OrderLookup) {
  return {
    customer_id: buyerId,
    is_draft_order: false,
    ...(lookup.id ? { id: lookup.id } : {}),
    ...(lookup.reference ? { display_id: String(lookup.reference) } : {}),
  };
}

function orderStatus(order: ChatOrder) {
  if (order.status === "canceled") return "Cancelado";
  const active = (order.fulfillments ?? []).filter((row) => row && !row.canceled_at);
  // A delivery record can be partial, so never mark the entire order delivered from a shipment.
  if (active.some((row) => row.delivered_at)) return "Tiene entregas registradas";
  if (active.some((row) => row.shipped_at)) return "Tiene envíos registrados";
  if (active.length) return "En preparación";
  if (order.status === "completed") return "Completado";
  if (order.status === "requires_action") return "Requiere atención";
  if (order.status === "pending") return "Pendiente";
  return "Consulta el detalle en Mis pedidos";
}

function publicText(value: string | null | undefined, max: number) {
  return (value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function parseProductRanks(value: unknown, count: number): number[] {
  if (typeof value !== "string" || value.length > 90) return [];
  try {
    const rows: unknown = JSON.parse(value);
    if (!Array.isArray(rows) || rows.length > 3) return [];
    if (!rows.every((row) => Number.isInteger(row) && row >= 0 && row < count)) return [];
    return [...new Set<number>(rows)];
  } catch {
    return [];
  }
}

export async function answerBuyerChat(
  message: string,
  buyerId: string | null,
  deps: ChatDependencies,
) {
  const plain = normalize(message);
  const id = message.match(/\border_[a-z0-9]{1,64}\b/i)?.[0];
  const orderContext = /\b(?:pedido|pedidos|orden|ordenes)\b/.test(plain);
  const reference = orderContext
    ? (plain.match(/#\s*(\d{1,9})\b/)?.[1] ??
      plain.match(/\b(?:pedido|orden)\s*(?:numero|nro\.?|no\.?)?\s+(\d{1,9})\b/)?.[1])
    : undefined;
  if (/^\s*#?\s*\d{1,9}\s*[?.!]*\s*$/.test(plain)) {
    return {
      answer:
        "¿Es la referencia de un producto o el número de un pedido? Escribe el nombre del producto o «mi pedido» seguido del número.",
    };
  }
  if (
    !id &&
    !reference &&
    !/\b(?:mi|mis)\b/.test(plain) &&
    /\bcomo\b.*\b(?:seguimiento|rastre\w*|ver el estado)\b/.test(plain) &&
    orderContext
  ) {
    return {
      answer:
        "Para hacer seguimiento, entra en Mi cuenta, abre Mis pedidos y selecciona la compra para ver su estado y los envíos.",
    };
  }
  const orderIntent =
    Boolean(id || reference) ||
    /\b(?:mis pedidos|mi pedido|mi orden|pedidos|seguimiento|rastrear|comprobante|estado del pedido)\b/.test(
      plain,
    ) ||
    (/\b(?:pedido|orden|compra)\b/.test(plain) &&
      /\b(?:donde|estado|llega|pague|envio|confirmad[oa]|cancelar|devolver)\b/.test(plain));

  if (orderIntent) {
    if (!buyerId) {
      return {
        answer:
          "Inicia sesión como cliente para consultar tus pedidos. No compartas tus datos aquí.",
        requiresLogin: true,
      };
    }
    try {
      const orders = (
        await deps.findOrders(buyerId, {
          ...(id ? { id } : {}),
          ...(!id && reference && Number(reference) > 0 ? { reference: Number(reference) } : {}),
        })
      )
        .slice(0, 4)
        .map((order) => ({
          id: order.id,
          label: order.display_id ? `Pedido #${order.display_id}` : "Pedido",
          status: orderStatus(order),
        }));
      if (!orders.length) {
        return {
          answer: "No encontré ese pedido en tu cuenta. Revisa la referencia en Mis pedidos.",
        };
      }
      return {
        answer: `${orders.map((order) => `${order.label}: ${order.status}.`).join("\n")}\nAbre Mis pedidos para ver los detalles y el seguimiento.`,
        orders,
      };
    } catch {
      return { answer: UNAVAILABLE };
    }
  }

  if (/\b(?:devoluciones|devolucion|garantia|reembolso|cancelacion)\b/.test(plain)) {
    return {
      answer:
        "No puedo confirmar las condiciones de una tienda. Revisa la ficha del producto o el detalle de tu pedido y usa el contacto de la tienda si está disponible.",
    };
  }
  if (
    /\b(?:formas? de pago|metodos? de pago|como (?:puedo )?pag[ao]r?|como (?:puedo )?comprar|como funciona el envio|costo de envio)\b/.test(
      plain,
    )
  ) {
    return {
      answer:
        "Elige una oferta en la ficha. Si esa tienda vende por Tienda, el carrito muestra las opciones para tu compra. Algunas tiendas atienden por WhatsApp. Verifica las condiciones de pago y entrega antes de confirmar.",
    };
  }

  const words = queryWords(message);
  const productNumber = plain.match(/#\s*(\d{1,5})\b/)?.[1];
  if (words.length && productNumber) words.push(productNumber);
  if (!words.length) {
    if (/\b(?:cuesta|precio|cuanto|disponible|disponibilidad)\b/.test(plain)) {
      return {
        answer:
          "¿De qué producto quieres saber el precio o la disponibilidad? Escribe su nombre o abre una de las fichas sugeridas para ver sus ofertas actuales.",
      };
    }
    return {
      answer:
        "Puedo ayudarte a buscar productos o consultar tus pedidos. Dime el nombre del producto o pregunta «¿Dónde está mi pedido?»",
    };
  }
  let products: ChatProduct[];
  try {
    const queries = [
      ...new Set([words.join(" "), ...[...words].sort((a, b) => b.length - a.length)]),
    ].slice(0, 3);
    products = (await deps.findProducts(queries))
      .filter((p) => Boolean(p.id && p.title && p.handle))
      .slice(0, 7);
  } catch {
    return { answer: UNAVAILABLE };
  }
  if (!products.length) {
    return {
      answer:
        "No encontré una ficha que coincida. Prueba con el nombre exacto o la marca del producto.",
    };
  }

  const topic: Topic = /\b(?:precio|cuesta|costo|vale)\b/.test(plain)
    ? "precio"
    : /\b(?:stock|disponible|disponibilidad|inventario)\b/.test(plain)
      ? "disponibilidad"
      : "características";
  if (deps.rank && products.length > 1) {
    try {
      // Only words already present in public titles can leave this service.
      const candidates = products.map((product) => {
        const title = publicText(product.title, 110);
        const publicTokens = new Set(normalize(title).match(/[a-z0-9][a-z0-9-]{1,35}/g) ?? []);
        return { title, matchingWords: words.filter((word) => publicTokens.has(word)) };
      });
      const indexes = await deps.rank({ topic, candidates });
      const selected = [...new Set(indexes)].filter(
        (i) => Number.isInteger(i) && i >= 0 && i < products.length,
      );
      products = [
        ...selected.map((i) => products[i]),
        ...products.filter((_, i) => !selected.includes(i)),
      ];
    } catch {
      // No provider failures change the available catalog facts.
    }
  }
  const matches = products.slice(0, 3);
  const lines = matches.map((p) => {
    const title = publicText(p.title, 125);
    const description = topic === "características" ? publicText(p.description, 210) : "";
    return description ? `${title}: ${description}` : title;
  });
  const footer =
    topic === "características"
      ? "Abre la ficha para ver características y ofertas. Si un dato no aparece allí, no puedo confirmarlo."
      : "Confirma el precio y la disponibilidad actuales en la ficha: pueden variar por vendedor y zona.";
  return {
    answer: `Encontré estas fichas en Tienda:\n${lines.join("\n")}\n${footer}`,
    products: matches.map((p) => ({ id: p.id, title: publicText(p.title, 125), handle: p.handle })),
  };
}
