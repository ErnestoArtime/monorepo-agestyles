import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/**
 * Orders bought without an account (AG-255). Knowing an email is not owning it, so the only proof
 * accepted is a link sent to that mailbox: the email and an expiry date, signed by the server.
 */
const DAY = 24 * 60 * 60 * 1000;
export const GUEST_LINK_MS = 30 * DAY;

const sign = (payload: string, secret: string) =>
  createHmac("sha256", Buffer.from(hkdfSync("sha256", secret, "", "agestyles-guest-orders", 32)))
    .update(payload)
    .digest();

export function guestToken(email: string, secret: string, now = Date.now()): string {
  const payload = Buffer.from(
    JSON.stringify([email.trim().toLowerCase(), now + GUEST_LINK_MS]),
  ).toString("base64url");
  return `${payload}.${sign(payload, secret).toString("base64url")}`;
}

/** The mailbox a link was sent to; null when it is not ours, was changed or has expired. */
export function guestTokenEmail(token: unknown, secret: string, now = Date.now()): string | null {
  if (typeof token !== "string" || token.length > 1000) return null;
  const [payload, signature, ...rest] = token.split(".");
  if (!payload || !signature || rest.length) return null;
  const given = Buffer.from(signature, "base64url");
  const expected = sign(payload, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const [email, expires] = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as [
    string,
    number,
  ];
  return expires > now ? email : null;
}

export type GuestOrder = {
  display_id: number;
  total: number;
  currency_code: string;
  seller?: { name?: string | null; metadata?: Record<string, unknown> | null } | null;
};

const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("es-ES", {
    style: "currency",
    currencyDisplay: "code",
    currency: currency.toUpperCase(),
  }).format(amount);

/** What someone without an account needs to keep of the purchase just made. */
export function guestPurchaseText(orders: GuestOrder[]) {
  const several = orders.length > 1;
  const numbers = orders.map(({ display_id }) => `#${display_id}`);
  const currencies = new Set(orders.map(({ currency_code }) => currency_code));
  const total = orders.reduce((sum, order) => sum + Number(order.total), 0);
  return {
    subject: several
      ? `Tus pedidos ${numbers.join(" y ")} en AgeStyles`
      : `Tu pedido ${numbers[0]} en AgeStyles`,
    heading: several ? "Hemos recibido tus pedidos" : "Hemos recibido tu pedido",
    paragraphs: [
      ...orders.map(({ display_id, seller, total, currency_code }) => {
        const phone = seller?.metadata?.whatsapp_phone;
        return [
          `Pedido #${display_id}`,
          seller?.name?.trim() || "Tienda",
          money(Number(total), currency_code),
          ...(typeof phone === "string" && phone.trim() ? [`WhatsApp ${phone.trim()}`] : []),
        ].join(" · ");
      }),
      ...(several && currencies.size === 1 ? [`Total: ${money(total, [...currencies][0])}`] : []),
      `Todavía no has pagado nada: acuerda el pago con ${several ? "cada tienda" : "la tienda"} y dale el número de pedido.`,
      "Crea una cuenta con este mismo correo desde el botón y verás aquí el estado de tu compra. No reenvíes este mensaje: el botón es solo para ti.",
    ],
  };
}

type Cancellable = {
  status?: string | null;
  fulfillments?: ({ canceled_at?: unknown } | null)[] | null;
};
/** When the buyer sees «Cancelar pedido»; `cancelOrder` checks it again under the order's lock. */
export const buyerMayCancel = (order: Cancellable, openProofs: number) =>
  order.status === "pending" &&
  !openProofs &&
  !(order.fulfillments ?? []).some((parcel) => parcel && !parcel.canceled_at);
