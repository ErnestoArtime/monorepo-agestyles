import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { renderEmail } from "@agestyles/notifications";
import { mayEmail } from "./email-throttle";
import {
  guestPurchaseText,
  guestToken,
  guestTokenEmail,
  type GuestOrder,
} from "./guest-orders-rules";
import { emailEnabled, queryGraph } from "./notifications";

type Scope = Pick<MedusaContainer, "resolve">;
type Customer = { id: string; email?: string | null; has_account?: boolean };
type SellerModule = {
  updateOrderGroups(data: { id: string; customer_id: string }[]): Promise<unknown>;
};
type OrderModule = {
  updateOrders(
    data: { id: string; customer_id: string; metadata: Record<string, unknown> }[],
  ): Promise<unknown>;
};

function secret() {
  const value = process.env.JWT_SECRET;
  if (!value) throw new Error("JWT_SECRET is required to sign the links of guest orders.");
  return value;
}

/** Opens «Mis pedidos», which keeps the token until there is a session. */
function linkFor(email: string) {
  const base = process.env.AGESTYLES_STORE_WEB_URL?.trim().replace(/\/+$/, "");
  if (!base?.startsWith("https://")) return undefined;
  // After the «#»: the browser never sends it, so it stays out of every log.
  return `${base}/account/orders#vincular=${guestToken(email, secret())}`;
}

async function customers(scope: Scope, filters: Record<string, unknown>): Promise<Customer[]> {
  const { data } = await queryGraph(scope).graph({
    entity: "customer",
    fields: ["id", "email", "has_account"],
    filters,
  });
  return data as Customer[];
}

const guestsOf = (scope: Scope, email: string) =>
  customers(scope, { email: [...new Set([email, email.toLowerCase()])], has_account: false });

async function account(scope: Scope, customerId: string | undefined) {
  const [customer] = customerId ? await customers(scope, { id: customerId }) : [];
  if (!customer?.has_account || !customer.email)
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Vuelve a entrar en tu cuenta.");
  return { id: customer.id, email: customer.email };
}

/** The receipt of a purchase without account. Nothing when the buyer has one: it is in the app. */
export async function emailGuestPurchase(scope: Scope, groupId: string) {
  if (!emailEnabled()) return;
  const { data } = await queryGraph(scope).graph({
    entity: "order_group",
    fields: [
      "id",
      "customer_id",
      "orders.display_id",
      "orders.total",
      "orders.currency_code",
      "orders.seller.name",
      "orders.seller.metadata",
    ],
    filters: { id: groupId },
  });
  const group = data[0] as { customer_id?: string | null; orders?: GuestOrder[] } | undefined;
  if (!group?.customer_id || !group.orders?.length) return;
  const [customer] = await customers(scope, { id: group.customer_id });
  if (!customer?.email || customer.has_account) return;
  const notifications = scope.resolve(Modules.NOTIFICATION);
  if (!(await mayEmail(notifications, customer.email, "guest-purchase"))) return;
  const url = linkFor(customer.email);
  const key = `guest-purchase:${groupId}`;
  await notifications.createNotifications({
    to: customer.email,
    channel: "email",
    template: "guest-purchase",
    trigger_type: "order_group.created",
    idempotency_key: key,
    provider_data: { idempotency_key: key },
    content: renderEmail({
      ...guestPurchaseText(group.orders),
      button: url ? { label: "Crear cuenta para seguir este pedido", url } : undefined,
    }),
  });
}

/**
 * Sends the link to the account's own mailbox. The answer is the same with or without orders:
 * whoever registered with an email that is not theirs must not learn that it bought something.
 */
export async function sendGuestOrdersLink(scope: Scope, customerId: string | undefined) {
  const { email } = await account(scope, customerId);
  const url = linkFor(email);
  if (!url || !emailEnabled())
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Ahora no podemos enviar correos. Inténtalo más tarde.",
    );
  const guests = await guestsOf(scope, email);
  if (!guests.length) return;
  const { data: groups } = await queryGraph(scope).graph({
    entity: "order_group",
    fields: ["id"],
    filters: { customer_id: guests.map(({ id }) => id) },
    pagination: { take: 1 },
  });
  const notifications = scope.resolve(Modules.NOTIFICATION);
  if (!groups.length || !(await mayEmail(notifications, email, "guest-orders-link"))) return;
  await notifications.createNotifications({
    to: email,
    channel: "email",
    template: "guest-orders-link",
    trigger_type: "guest_orders.link",
    content: renderEmail({
      subject: "Vincula tus pedidos de AgeStyles",
      heading: "Vincula los pedidos que hiciste sin cuenta",
      paragraphs: [
        "Pulsa el botón y entra en tu cuenta para ver en «Mis pedidos» lo que compraste con este correo.",
        "Si no lo has pedido tú, no pulses el botón: nadie verá tus pedidos.",
      ],
      button: { label: "Vincular mis pedidos", url },
    }),
  });
}

/**
 * Moves to the account the orders bought without one with its email. It needs both the session of
 * that account and the link sent to its mailbox. Repeating it moves what is left, or nothing.
 */
export async function claimGuestOrders(
  scope: Scope,
  customerId: string | undefined,
  token: unknown,
): Promise<number> {
  const { id, email } = await account(scope, customerId);
  const proven = guestTokenEmail(token, secret());
  if (!proven)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "El enlace no es válido o ha caducado. Pide otro desde Mis pedidos.",
    );
  if (proven !== email.toLowerCase())
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "El enlace es de otro correo. Entra con la cuenta que usa ese correo.",
    );
  return scope.resolve(Modules.LOCKING).execute(
    `agestyles-guest-orders:${id}`,
    async () => {
      const guests = (await guestsOf(scope, email)).map((guest) => guest.id);
      if (!guests.length) return 0;
      const query = queryGraph(scope);
      const [{ data: orders }, { data: groups }] = await Promise.all([
        query.graph({
          entity: "order",
          fields: ["id", "customer_id", "seller.id"],
          filters: { customer_id: guests },
        }),
        query.graph({
          entity: "order_group",
          fields: ["id", "cart_id"],
          filters: { customer_id: guests },
        }),
      ]);
      const linked_at = new Date().toISOString();
      if (orders.length) {
        const sellers = new Set(
          orders.flatMap(({ seller }) => (seller as { id?: string } | null)?.id ?? []),
        );
        // What Mercur links when an account buys: the store knows its customer.
        if (sellers.size)
          await scope.resolve(ContainerRegistrationKeys.LINK).create(
            [...sellers].map((seller_id) => ({
              seller: { seller_id },
              [Modules.CUSTOMER]: { customer_id: id },
            })),
          );
        await (scope.resolve(Modules.ORDER) as unknown as OrderModule).updateOrders(
          orders.map((order) => ({
            id: order.id as string,
            customer_id: id,
            metadata: { agestyles_linked: { from: order.customer_id, to: id, at: linked_at } },
          })),
        );
      }
      // Their carts keep the email and the address: deleting the account has to reach them.
      if (groups.length)
        await scope
          .resolve(Modules.CART)
          .updateCarts(groups.map((group) => ({ id: group.cart_id as string, customer_id: id })));
      // Last: while a purchase is not moved, the link can be used again to finish.
      if (groups.length)
        await scope
          .resolve<SellerModule>("seller")
          .updateOrderGroups(groups.map((group) => ({ id: group.id as string, customer_id: id })));
      return groups.length;
    },
    { timeout: 15 },
  );
}
