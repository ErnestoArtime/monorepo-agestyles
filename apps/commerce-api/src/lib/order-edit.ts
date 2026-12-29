import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  generateEntityId,
  MedusaError,
  Modules,
  OrderEditWorkflowEvents,
} from "@medusajs/framework/utils";
import {
  beginOrderEditOrderWorkflow,
  cancelBeginOrderEditWorkflow,
  deleteReservationsByLineItemsWorkflow,
  orderEditUpdateItemQuantityWorkflow,
  updateOrderWorkflow,
  updateReservationsWorkflow,
} from "@medusajs/medusa/core-flows";
import { refreshOnlineAgentSale } from "./agent-online-sales";
import { AGESTYLES_EVENTS, emitAgestylesEventSafely } from "./notifications";
import { assertNotPaid, PAYMENT_STATE_FIELDS, type StoreOrder } from "./order-cancel";
import { parseContact, parseOrderNote, parseReduction, reductionSummary } from "./order-edit-rules";
import { withOrderLock } from "./order-lock";
import { chooseSettlement, currentSettlement, orderWithMetadata } from "./order-settlement";

type Link = {
  required_quantity?: number | string | null;
  inventory_item?: { id: string } | null;
  inventory_item_id?: string | null;
};
type Line = {
  id: string;
  title?: string | null;
  variant_title?: string | null;
  quantity: number;
  adjustments?: { id: string }[] | null;
  offer?: { inventory_item_link?: Link[] | null } | null;
};
type Address = Record<string, unknown> & { metadata?: Record<string, unknown> | null };
type EditedOrder = Omit<StoreOrder, "items"> & {
  items?: Line[];
  shipping_address?: Address | null;
  shipping_methods?: { name?: string | null; adjustments?: { id: string }[] | null }[] | null;
};
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: Record<string, unknown>[] }>;
};
type Actor = { sellerId: string; memberId: string };
type Sql = {
  raw(sql: string, bindings: Record<string, unknown>): Promise<{ rows: Record<string, any>[] }>;
};

const notAllowed = (message: string): never => {
  throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
};
const graph = (scope: MedusaContainer) =>
  scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph;

async function storeOrder(
  scope: MedusaContainer,
  sellerId: string,
  orderId: string,
  fields: string[],
) {
  const [{ data: sellers }, { data }] = await Promise.all([
    graph(scope).graph({
      entity: "order_seller",
      fields: ["seller_id"],
      filters: { order_id: orderId },
    }),
    graph(scope).graph({
      entity: "order",
      fields: ["id", "status", ...fields],
      filters: { id: orderId, is_draft_order: false },
    }),
  ]);
  // Someone else's order and one that does not exist look the same.
  if (sellers.length !== 1 || sellers[0].seller_id !== sellerId || !data[0])
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Pedido no encontrado.");
  return data[0] as unknown as EditedOrder;
}

// Note ------------------------------------------------------------------------------------------

const database = (scope: MedusaContainer) =>
  scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Sql;

export async function readOrderNote(scope: MedusaContainer, sellerId: string, orderId: string) {
  const { rows } = await database(scope).raw(
    `select n.note, n.updated_at,
      coalesce(nullif(trim(concat_ws(' ', m.first_name, m.last_name)), ''), m.email,
        case when n.updated_by like 'user%' then 'La administración de AgeStyles' end) as by
    from agestyles_order_note n left join member m on m.id = n.updated_by
    where n.order_id = :order and n.seller_id = :seller and n.deleted_at is null`,
    { order: orderId, seller: sellerId },
  );
  const [row] = rows;
  return row
    ? { note: row.note as string, by: (row.by as string) ?? null, at: row.updated_at as string }
    : null;
}

/** An empty note removes it. */
export async function saveOrderNote(
  scope: MedusaContainer,
  { sellerId, memberId }: Actor,
  orderId: string,
  body: unknown,
) {
  const note = parseOrderNote(body);
  await storeOrder(scope, sellerId, orderId, []);
  if (note)
    await database(scope).raw(
      `insert into agestyles_order_note (id, seller_id, order_id, note, updated_by)
      values (:id, :seller, :order, :note, :member)
      on conflict (order_id) where deleted_at is null
        do update set note = excluded.note, updated_by = excluded.updated_by, updated_at = now()`,
      {
        id: generateEntityId(undefined, "onote"),
        seller: sellerId,
        order: orderId,
        note,
        member: memberId,
      },
    );
  else
    await database(scope).raw(
      `delete from agestyles_order_note where order_id = :order and seller_id = :seller`,
      { order: orderId, seller: sellerId },
    );
  return readOrderNote(scope, sellerId, orderId);
}

// Address ---------------------------------------------------------------------------------------

const PICKUP = /recogida/i;

/**
 * Corrects who receives the order and where, until it is delivered. Medusa keeps the previous
 * address in the order's history with who changed it. The delivery is not priced again.
 */
export async function correctContact(
  scope: MedusaContainer,
  { sellerId, memberId }: Actor,
  orderId: string,
  body: unknown,
) {
  const changed = await withOrderLock(scope, orderId, async () => {
    const order = await storeOrder(scope, sellerId, orderId, [
      "shipping_address.*",
      "shipping_methods.name",
      "fulfillments.id",
      "fulfillments.canceled_at",
      "fulfillments.delivered_at",
    ]);
    if (order.status !== "pending") notAllowed("Este pedido ya está cerrado.");
    if (order.fulfillments?.some((f) => !f.canceled_at && f.delivered_at))
      notAllowed("Este pedido ya se ha entregado.");
    const pickup = Boolean(order.shipping_methods?.some(({ name }) => PICKUP.test(name ?? "")));
    const contact = parseContact(body, pickup);
    const before = order.shipping_address ?? {};
    const differs = (key: string) =>
      key in contact &&
      ((contact as Record<string, string>)[key] ?? "") !== (before[key] ?? "").toString().trim();
    if (!Object.keys(contact).some(differs)) return false;
    const metadata = { ...(before.metadata ?? {}) };
    // The point marked on the map belonged to the previous address.
    if (["address_1", "city"].some(differs)) delete metadata.location;
    await updateOrderWorkflow(scope).run({
      input: { id: orderId, user_id: memberId, shipping_address: { ...contact, metadata } },
    });
    return true;
  });
  if (changed)
    await emitAgestylesEventSafely(scope, AGESTYLES_EVENTS.ORDER_CHANGED, {
      order_id: orderId,
      summary: "Ha corregido los datos de entrega. Comprueba que están bien.",
      at: Date.now(),
    });
  return changed;
}

// Items -----------------------------------------------------------------------------------------

/**
 * Takes units out of an order that nobody has paid nor started to prepare. The order changes with
 * Medusa's order edit, which keeps the previous version; only the reservations of these lines are
 * touched. Medusa's own confirmation reserves again by variant, so another store's stock of the
 * same product could refuse it, and it opens a payment collection AgeStyles does not use.
 *
 * Quantities are the final ones: asking twice changes nothing the second time, but it does finish
 * freeing the units if the first attempt stopped halfway.
 */
export async function reduceOrder(
  scope: MedusaContainer,
  { sellerId, memberId }: Actor,
  orderId: string,
  body: unknown,
) {
  const summary = await withOrderLock(scope, orderId, async () => {
    const order = await storeOrder(scope, sellerId, orderId, [
      "metadata",
      "cart.metadata",
      "fulfillments.id",
      "fulfillments.canceled_at",
      "items.id",
      "items.title",
      "items.variant_title",
      "items.quantity",
      "items.adjustments.id",
      "items.offer.inventory_item_link.required_quantity",
      "items.offer.inventory_item_link.inventory_item.id",
      "shipping_methods.adjustments.id",
      ...PAYMENT_STATE_FIELDS,
    ]);
    if (order.status !== "pending") notAllowed("Este pedido ya está cerrado.");
    if (order.metadata?.pos_payment_method || order.cart?.metadata?.pos_payment_method)
      notAllowed("Una venta de mostrador no se puede cambiar.");
    if (order.fulfillments?.some((f) => !f.canceled_at))
      notAllowed("El pedido ya se está preparando. Vuelve a la etapa anterior para cambiarlo.");
    await assertNotPaid(
      scope,
      order as StoreOrder,
      "Este pedido tiene un cobro o un comprobante. Anúlalo o recházalo antes de cambiarlo.",
    );
    const lines = order.items ?? [];
    if (
      lines.some(({ adjustments }) => adjustments?.length) ||
      order.shipping_methods?.some(({ adjustments }) => adjustments?.length)
    )
      notAllowed("Este pedido lleva un cupón: cancélalo y pide al cliente que lo repita.");
    const changes = parseReduction(body, lines);
    const asked = await ownLines(
      scope,
      orderId,
      (body as { items: { id: string }[] }).items.map(({ id }) => id),
      lines,
    );
    if (changes.length) await editQuantities(scope, orderId, memberId, changes);
    await freeUnits(scope, asked, lines, changes);
    await settleAgain(scope, orderId, sellerId);
    await refreshOnlineAgentSale(scope, orderId);
    return changes.length ? reductionSummary(changes) : null;
  });
  if (summary)
    await emitAgestylesEventSafely(scope, AGESTYLES_EVENTS.ORDER_CHANGED, {
      order_id: orderId,
      summary,
      total: true,
      at: Date.now(),
    });
  return Boolean(summary);
}

/** A line already taken out is no longer in the order; its id counts only if it once was there. */
async function ownLines(scope: MedusaContainer, orderId: string, ids: string[], lines: Line[]) {
  const unknown = ids.filter((id) => !lines.some((line) => line.id === id));
  if (!unknown.length) return ids;
  const { rows } = await database(scope).raw(
    "select distinct item_id from order_item where order_id = :order and item_id = any(:ids)",
    { order: orderId, ids: unknown },
  );
  const former = new Set(rows.map(({ item_id: id }) => id as string));
  return ids.filter((id) => !unknown.includes(id) || former.has(id));
}

async function editQuantities(
  scope: MedusaContainer,
  orderId: string,
  memberId: string,
  changes: { id: string; quantity: number }[],
) {
  // Only this function edits orders, always under the order's lock: one still open is the rest of
  // an attempt that failed.
  const { data: open } = await graph(scope).graph({
    entity: "order_change",
    fields: ["id", "change_type"],
    filters: { order_id: orderId, status: ["pending", "requested"] },
  });
  if (open.some(({ change_type: type }) => type !== "edit"))
    notAllowed("Este pedido tiene otro cambio sin terminar.");
  if (open.length) await cancelBeginOrderEditWorkflow(scope).run({ input: { order_id: orderId } });
  const { result: change } = await beginOrderEditOrderWorkflow(scope).run({
    input: { order_id: orderId, created_by: memberId, internal_note: "AG-251" },
  });
  await orderEditUpdateItemQuantityWorkflow(scope).run({
    input: { order_id: orderId, items: changes.map(({ id, quantity }) => ({ id, quantity })) },
  });
  await (
    scope.resolve(Modules.ORDER) as unknown as {
      confirmOrderChange(input: { id: string; confirmed_by: string }): Promise<unknown>;
    }
  ).confirmOrderChange({ id: change.id, confirmed_by: memberId });
  // Mercur recalculates its own commission lines with it.
  await (
    scope.resolve(Modules.EVENT_BUS) as unknown as {
      emit(event: { name: string; data: Record<string, unknown> }): Promise<void>;
    }
  )
    .emit({
      name: OrderEditWorkflowEvents.CONFIRMED,
      data: { order_id: orderId, no_notification: true },
    })
    .catch(() => undefined);
}

/** Leaves reserved exactly what each line asks for now, and nothing for the lines taken out. */
async function freeUnits(
  scope: MedusaContainer,
  asked: string[],
  lines: Line[],
  changes: { id: string; quantity: number }[],
) {
  const quantityOf = (id: string) =>
    changes.find((change) => change.id === id)?.quantity ??
    Number(lines.find((line) => line.id === id)?.quantity ?? 0);
  const removed = asked.filter((id) => quantityOf(id) === 0);
  const kept = asked.filter((id) => quantityOf(id) > 0);
  if (removed.length)
    await deleteReservationsByLineItemsWorkflow(scope).run({ input: { ids: removed } });
  if (!kept.length) return;
  const reservations = await (
    scope.resolve(Modules.INVENTORY) as unknown as {
      listReservationItems(filters: object): Promise<
        {
          id: string;
          line_item_id: string;
          inventory_item_id: string;
          quantity: number | string;
        }[]
      >;
    }
  ).listReservationItems({ line_item_id: kept });
  const updates = reservations.flatMap((reservation) => {
    const link = lines
      .find((line) => line.id === reservation.line_item_id)
      ?.offer?.inventory_item_link?.find(
        (entry) =>
          (entry.inventory_item?.id ?? entry.inventory_item_id) === reservation.inventory_item_id,
      );
    const quantity = quantityOf(reservation.line_item_id) * Number(link?.required_quantity ?? 1);
    // Never more than what it had: this only frees units.
    return quantity < Number(reservation.quantity) ? [{ id: reservation.id, quantity }] : [];
  });
  if (updates.length) await updateReservationsWorkflow(scope).run({ input: { updates } });
}

/** The amount agreed in CUP was for the whole order: it is fixed again with today's rate. */
async function settleAgain(scope: MedusaContainer, orderId: string, sellerId: string) {
  const [settlement, { total }] = await Promise.all([
    currentSettlement(scope, orderId),
    orderWithMetadata(scope, orderId),
  ]);
  if (!settlement || Math.abs(settlement.usd - Number(total)) < 0.005) return;
  await (
    scope.resolve(Modules.ORDER) as unknown as {
      updateOrders(id: string, data: { metadata: Record<string, unknown> }): Promise<unknown>;
    }
  ).updateOrders(orderId, { metadata: { agestyles_settlement: "" } });
  // Without a rate now the buyer chooses the currency again.
  await chooseSettlement(scope, orderId, sellerId, "cup", false).catch(() => null);
}
