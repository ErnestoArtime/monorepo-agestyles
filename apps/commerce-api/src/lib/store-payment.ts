import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { notifySafely, notifySellerMembers, queryGraph, sellerName } from "./notifications";
import {
  mayReadReceipt,
  parseStorePayment,
  samePayment,
  type PaymentAccount,
  type StorePayment,
} from "./store-payment-rules";

/**
 * «Cómo te pagan» (AG-257): cash and up to three accounts. Whoever changes them moves where the
 * buyers' money goes, so only who runs the store or the marketplace may, every change stays
 * written and the owner is told. Buyers see them in an order they already placed, never before.
 */
type Scope = Pick<MedusaContainer, "resolve">;
type Row = StorePayment & {
  id: string;
  created_at: string | Date;
  changed_by_type: "member" | "user";
  changed_by: string;
};
export type PaymentAuthor = { type: "member" | "user"; id: string };

const service = (scope: Scope) =>
  scope.resolve("agestylesStorePayment") as unknown as {
    listStorePayments(filters: { seller_id: string }, config: object): Promise<Row[]>;
    createStorePayments(data: object): Promise<Row>;
    deleteStorePayments(filters: { seller_id: string }): Promise<void>;
  };

const rows = (scope: Scope, sellerId: string, take: number) =>
  service(scope).listStorePayments(
    { seller_id: sellerId },
    { order: { created_at: "DESC", id: "DESC" }, take },
  );

const visible = ({ holder, number, currency, phone }: PaymentAccount): PaymentAccount => ({
  holder,
  number,
  currency,
  phone,
});

async function current(scope: Scope, sellerId: string): Promise<StorePayment> {
  const [row] = await rows(scope, sellerId, 1);
  return { accepts_cash: row?.accepts_cash ?? false, accounts: (row?.accounts ?? []).map(visible) };
}

async function authorName(scope: Scope, { changed_by_type, changed_by }: Row) {
  if (changed_by_type === "user") return "Administración de AgeStyles";
  const { data } = await queryGraph(scope).graph({
    entity: "member",
    fields: ["first_name", "last_name", "email"],
    filters: { id: changed_by },
  });
  const { first_name, last_name, email } = (data[0] ?? {}) as Record<string, string | null>;
  return [first_name, last_name].filter(Boolean).join(" ") || email || "Alguien del equipo";
}

/** Public: only how it can be paid. The accounts are seen in an order already placed. */
export async function paymentMethods(scope: Scope, sellerId: string) {
  const { accepts_cash, accounts } = await current(scope, sellerId);
  return { cash: accepts_cash, transfer: accounts.length > 0 };
}

/** For who runs the store: what is in force and the last changes, without the old numbers. */
export async function readStorePayment(scope: Scope, sellerId: string) {
  const changes = await rows(scope, sellerId, 5);
  return {
    accepts_cash: changes[0]?.accepts_cash ?? false,
    accounts: (changes[0]?.accounts ?? []).map(visible),
    changes: await Promise.all(
      changes.map(async (row) => ({
        id: row.id,
        at: row.created_at,
        by: await authorName(scope, row),
      })),
    ),
  };
}

export async function writeStorePayment(
  scope: Scope,
  sellerId: string,
  author: PaymentAuthor,
  body: unknown,
) {
  const next = parseStorePayment(body);
  const saved = await scope.resolve(Modules.LOCKING).execute(
    `agestyles-store-payment:${sellerId}`,
    async () => {
      // A second tap, or saving without changing anything, neither writes nor alarms the owner.
      if (samePayment(await current(scope, sellerId), next)) return null;
      return service(scope).createStorePayments({
        seller_id: sellerId,
        ...next,
        changed_by_type: author.type,
        changed_by: author.id,
      });
    },
    { timeout: 10 },
  );
  if (saved) await notifySafely("store payment", () => tellOwners(scope, sellerId, saved));
  return readStorePayment(scope, sellerId);
}

/** Without the accounts: it also travels by email and to the phone. */
async function tellOwners(scope: Scope, sellerId: string, row: Row) {
  const owners = await scope
    .resolve<{
      listSellerMembers(filters: object): Promise<{ member_id: string; is_owner: boolean }[]>;
    }>("seller")
    .listSellerMembers({ seller_id: sellerId, is_owner: true });
  const params = { store: await sellerName(scope, sellerId), by: await authorName(scope, row) };
  for (const { member_id } of owners)
    await notifySellerMembers(scope, {
      event_code: "seller_payment_details_changed",
      seller_id: sellerId,
      target_member_id: member_id,
      params,
      key: ["store_payment", row.id],
    });
}

/** With the store goes who owned its accounts. */
export const forgetStorePayment = (scope: Scope, sellerId: string) =>
  service(scope).deleteStorePayments({ seller_id: sellerId });

const UNPAYABLE = ["canceled", "archived", "draft"];
type OrderRow = {
  id: string;
  status?: string | null;
  seller?: { id: string; name?: string | null } | null;
};

/** The accounts of the stores of these orders, by order. A cancelled one has nothing to pay. */
async function forOrders(scope: Scope, orders: OrderRow[]) {
  const entries = await Promise.all(
    orders
      .filter(({ status, seller }) => seller?.id && !UNPAYABLE.includes(status ?? ""))
      .map(async ({ id, seller }) => {
        const payment = await current(scope, seller!.id);
        return payment.accepts_cash || payment.accounts.length
          ? { order_id: id, seller_id: seller!.id, seller_name: seller!.name ?? null, ...payment }
          : null;
      }),
  );
  return entries.filter((entry) => entry !== null);
}

const notFound = () => new MedusaError(MedusaError.Types.NOT_FOUND, "No se encontró el pedido.");

/** One order of the signed-in buyer; another's does not exist for them. */
export async function paymentForOrder(scope: Scope, orderId: string, customerId?: string) {
  const { data } = await queryGraph(scope).graph({
    entity: "order",
    fields: ["id", "status", "customer_id", "seller.id", "seller.name"],
    filters: { id: orderId },
  });
  const order = data[0] as (OrderRow & { customer_id?: string | null }) | undefined;
  if (!customerId || !order || order.customer_id !== customerId) throw notFound();
  return (await forOrders(scope, [order]))[0] ?? null;
}

/** The purchase just made with this cart, for the confirmation page. */
export async function paymentForCart(scope: Scope, cartId: unknown, customerId?: string) {
  if (typeof cartId !== "string" || !/^cart_[a-z0-9]{20,40}$/i.test(cartId)) throw notFound();
  const query = scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as {
    graph(input: object): Promise<{ data: Record<string, unknown>[] }>;
  };
  const { data: groups } = await query.graph({
    entity: "order_group",
    fields: [
      "id",
      "created_at",
      "customer_id",
      "orders.id",
      "orders.status",
      "orders.seller.id",
      "orders.seller.name",
    ],
    filters: { cart_id: cartId },
  });
  const group = groups[0] as
    { created_at: string; customer_id?: string | null; orders?: OrderRow[] } | undefined;
  if (!group) throw notFound();
  const { data: customers } = group.customer_id
    ? await query.graph({
        entity: "customer",
        fields: ["id", "has_account"],
        filters: { id: group.customer_id },
      })
    : { data: [] };
  const registered = Boolean(customers[0]?.has_account);
  if (!mayReadReceipt({ ...group, registered }, customerId)) throw notFound();
  return forOrders(scope, group.orders ?? []);
}
