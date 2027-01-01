import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";
import type { ManualPaymentsService } from "@agestyles/manual-payments";
import {
  ORDER_PAGE,
  parseOrderListQuery,
  type ExportedOrder,
  type OrderListQuery,
  type OrderPayment,
  type OrderStage,
} from "./order-list-rules";
import { orderPaymentStates } from "./order-payment-states";

/**
 * The orders of one store, or of all of them for the administration (AG-254: seller `""`), with
 * their stage and payment (AG-251), so that searching, filtering,
 * counting and exporting look at all of them and not at the page on screen. The stage says the
 * same as `orderDeliveryStatus` in Negocio, which reads the same fulfillments.
 */
type Scope = Pick<MedusaContainer, "resolve">;
type Row = Record<string, any>;
type Sql = { raw(sql: string, bindings?: Record<string, unknown>): Promise<{ rows: Row[] }> };
type Graph = {
  graph(input: {
    entity: string;
    fields: string[];
    filters: Record<string, unknown>;
  }): Promise<{ data: Row[] }>;
};

const database = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Sql;

export const plain = (value: string) =>
  `translate(lower(coalesce(${value}, '')), 'áàéèíìóòúùüñç', 'aaeeiioouuunc')`;

const ORDERS = `
  with mine as (
    select o.id, o.display_id, o.version, o.status, o.created_at, o.currency_code, o.email,
      o.metadata, a.phone, nullif(trim(concat_ws(' ', a.first_name, a.last_name)), '') as name,
      coalesce((s.totals->>'current_order_total')::numeric, 0) as total,
      link.seller_id, shop.name as seller_name
    from order_order_seller_seller link
    left join seller shop on shop.id = link.seller_id
    join "order" o on o.id = link.order_id
    left join order_address a on a.id = o.shipping_address_id
    left join order_summary s
      on s.order_id = o.id and s.version = o.version and s.deleted_at is null
    where (:seller = '' or link.seller_id = :seller) and link.deleted_at is null and o.deleted_at is null
      and o.is_draft_order = false and o.status <> 'draft'
      and (cast(:from as date) is null
        or (o.created_at at time zone 'America/Havana')::date >= cast(:from as date))
      and (cast(:to as date) is null or (o.created_at at time zone 'America/Havana')::date <= cast(:to as date))
      and (:q = '' or o.display_id = cast(:number as int)
        or exists (select 1 from agestyles_manual_payment p
          where p.order_id = o.id and p.deleted_at is null
            and (lower(p.reference) = :q
              or (cast(:number as int) is null and strpos(lower(p.reference), :q) > 0)))
        or (:seller = '' and cast(:number as int) is null
          and (o.id = :id or strpos(${plain("shop.name")}, :q) > 0))
        or strpos(${plain("concat_ws(' ', a.first_name, a.last_name)")}, :q) > 0
        or (:digits <> ''
          and strpos(regexp_replace(coalesce(a.phone, ''), '[^0-9]', '', 'g'), :digits) > 0)
        or (cast(:number as int) is null and (strpos(lower(coalesce(o.email, '')), :q) > 0 or exists (
          select 1 from order_item oi join order_line_item li on li.id = oi.item_id
          where oi.order_id = o.id and oi.version = o.version and oi.deleted_at is null
            and strpos(${plain("concat_ws(' ', li.title, li.variant_title)")}, :q) > 0))))
  ), parcels as (
    select link.order_id, f.id, f.packed_at, f.shipped_at, f.delivered_at
    from mine join order_fulfillment link on link.order_id = mine.id and link.deleted_at is null
    join fulfillment f on f.id = link.fulfillment_id
    where f.canceled_at is null and f.deleted_at is null
  ), delivered as (
    select p.order_id, fi.line_item_id, sum(fi.quantity) as quantity
    from parcels p join fulfillment_item fi on fi.fulfillment_id = p.id and fi.deleted_at is null
    where p.delivered_at is not null group by p.order_id, fi.line_item_id
  ), waiting as (
    select mine.id as order_id,
      bool_or(oi.quantity > coalesce(d.quantity, 0)) as remaining
    from mine join order_item oi
      on oi.order_id = mine.id and oi.version = mine.version and oi.deleted_at is null
    join order_line_item li on li.id = oi.item_id and li.requires_shipping
    left join delivered d on d.order_id = mine.id and d.line_item_id = li.id
    where oi.quantity > 0 group by mine.id
  ), moved as (
    select order_id, bool_or(delivered_at is not null) as delivered,
      bool_or(shipped_at is not null) as shipped, bool_or(packed_at is not null) as packed
    from parcels group by order_id
  ), proofs as (
    select p.order_id, bool_or(p.status = 'verified') as verified,
      bool_or(p.status = 'pending') as pending,
      bool_or(p.status = 'rejected' and p.voided_at is null) as rejected
    from mine join agestyles_manual_payment p on p.order_id = mine.id and p.deleted_at is null
      and (p.seller_id = mine.seller_id or p.seller_id is null)
    group by p.order_id
  ), listed as (
    select mine.*,
      case when mine.status = 'canceled' then 'canceled'
        when m.order_id is null then 'pending'
        when m.delivered and not coalesce(w.remaining, false) then 'delivered'
        when m.delivered then 'partial'
        when m.shipped then 'dispatched'
        when m.packed then 'ready'
        else 'preparing' end as stage,
      case when mine.status = 'canceled' then 'none'
        when p.verified or mine.total <= 0 or mine.metadata->>'pos_payment_method' <> ''
          or exists (
            select 1 from payment_collection pc where pc.status = 'completed' and pc.id in (
              select payment_collection_id from order_payment_collection
                where order_id = mine.id and deleted_at is null
              union all select cp.payment_collection_id from order_cart oc
                join cart_payment_collection cp on cp.cart_id = oc.cart_id and cp.deleted_at is null
                where oc.order_id = mine.id and oc.deleted_at is null)) then 'paid'
        when p.pending then 'review'
        when p.rejected then 'rejected'
        else 'due' end as payment
    from mine left join moved m on m.order_id = mine.id
    left join waiting w on w.order_id = mine.id
    left join proofs p on p.order_id = mine.id
  )`;

const IN_STAGE =
  "(cast(:stages as text) = '' or stage = any(string_to_array(cast(:stages as text), ',')))";
const IN_PAYMENT =
  "(cast(:payments as text) = '' or payment = any(string_to_array(cast(:payments as text), ',')))";

const bindings = (seller: string, query: OrderListQuery) => ({
  seller,
  q: query.q.replace(/^#\s*/, ""),
  id: query.id,
  number: query.number,
  digits: query.digits,
  from: query.from,
  to: query.to,
  stages: query.stages?.join(",") ?? "",
  payments: query.payments?.join(",") ?? "",
});

const PAGE_FIELDS = [
  "id",
  "items.id",
  "items.title",
  "items.variant_title",
  "items.quantity",
  "items.requires_shipping",
  "fulfillments.id",
  "fulfillments.packed_at",
  "fulfillments.shipped_at",
  "fulfillments.delivered_at",
  "fulfillments.canceled_at",
  "fulfillments.items.line_item_id",
  "fulfillments.items.quantity",
  "shipping_methods.id",
  "shipping_methods.name",
];

/** Orders of each stage and of each payment, and what is still to be collected. */
async function countOrders(scope: Scope, values: ReturnType<typeof bindings>) {
  const { rows } = await database(scope).raw(
    `${ORDERS}
    select stage, payment, count(*)::int as orders, sum(total) as total,
      max(currency_code) as currency from listed group by stage, payment`,
    values,
  );
  return rows as {
    stage: OrderStage;
    payment: OrderPayment;
    orders: number;
    total: string;
    currency: string;
  }[];
}

const tally = (rows: Awaited<ReturnType<typeof countOrders>>, by: "stage" | "payment") => {
  const counts: Record<string, number> = {};
  for (const row of rows) counts[row[by]] = (counts[row[by]] ?? 0) + Number(row.orders);
  return counts;
};

export async function listOrders(scope: Scope, seller: string, raw: Record<string, unknown>) {
  const query = parseOrderListQuery(raw);
  const values = bindings(seller, query);
  const [groups, { rows }] = await Promise.all([
    countOrders(scope, values),
    database(scope).raw(
      `${ORDERS}
      select id, display_id, status, created_at, currency_code, email, name, total, stage, payment, seller_id, seller_name
      from listed where ${IN_STAGE} and ${IN_PAYMENT}
      order by (display_id = cast(:number as int)) desc nulls last, created_at desc, id desc
      limit :limit offset :offset`,
      { ...values, limit: ORDER_PAGE, offset: query.offset },
    ),
  ]);
  const inStage = ({ stage }: { stage: OrderStage }) =>
    !query.stages || query.stages.includes(stage);
  const inPayment = ({ payment }: { payment: OrderPayment }) =>
    !query.payments || query.payments.includes(payment);
  const ids = rows.map(({ id }) => id as string);
  const [{ data }, proofs] = ids.length
    ? await Promise.all([
        (scope.resolve(ContainerRegistrationKeys.QUERY) as unknown as Graph).graph({
          entity: "order",
          fields: PAGE_FIELDS,
          filters: { id: ids },
        }),
        orderPaymentStates(
          scope.resolve<ManualPaymentsService>("agestylesManualPayments"),
          ids,
          seller || undefined,
        ),
      ])
    : [{ data: [] as Row[] }, []];
  const details = new Map(data.map((order) => [order.id as string, order]));
  const proof = new Map(proofs.map((entry) => [entry.order_id, entry.status]));
  return {
    orders: rows.map(({ name, seller_id, seller_name, ...order }) => ({
      ...details.get(order.id),
      ...order,
      seller: { id: seller_id, name: seller_name },
      total: Number(order.total),
      buyer_name: name,
      payment_status: order.payment === "paid" && !proof.has(order.id) ? "captured" : "authorized",
      proof: proof.get(order.id),
    })),
    count: groups.filter((row) => inStage(row) && inPayment(row)).reduce((n, r) => n + r.orders, 0),
    // Each filter counts what the others leave, so a number always says what its button opens.
    stages: tally(groups.filter(inPayment), "stage"),
    payments: tally(groups.filter(inStage), "payment"),
    limit: ORDER_PAGE,
    offset: query.offset,
  };
}

/** Stage and payment of some orders of a store, with the same rules as its list (AG-304). */
export async function orderStates(scope: Scope, seller: string, ids: string[]) {
  if (!ids.length) return new Map<string, { stage: OrderStage; payment: OrderPayment }>();
  const { rows } = await database(scope).raw(
    `${ORDERS} select id, stage, payment from listed
    where id = any(string_to_array(cast(:ids as text), ','))`,
    { ...bindings(seller, parseOrderListQuery({})), ids: ids.join(",") },
  );
  return new Map(
    rows.map(({ id, stage, payment }) => [
      id as string,
      { stage: stage as OrderStage, payment: payment as OrderPayment },
    ]),
  );
}

/** What the store has to do now, for its summary. */
export async function pendingOrders(scope: Scope, seller: string) {
  const rows = await countOrders(scope, bindings(seller, parseOrderListQuery({})));
  const { to_prepare, to_deliver, to_collect } = {
    to_prepare: parseOrderListQuery({ stage: "to_prepare" }).stages!,
    to_deliver: parseOrderListQuery({ stage: "to_deliver" }).stages!,
    to_collect: parseOrderListQuery({ payment: "to_collect" }).payments!,
  };
  const count = (chosen: typeof rows) => chosen.reduce((n, { orders }) => n + orders, 0);
  const due = rows.filter(({ payment }) => to_collect.includes(payment));
  return {
    orders: count(rows),
    to_prepare: count(rows.filter(({ stage }) => to_prepare.includes(stage))),
    to_deliver: count(rows.filter(({ stage }) => to_deliver.includes(stage))),
    to_collect: count(due),
    /** Delivered and still not paid: what is easiest to forget. */
    delivered_unpaid: count(due.filter(({ stage }) => stage === "delivered")),
    to_review: count(rows.filter(({ payment }) => payment === "review")),
    amount: Math.round(due.reduce((sum, { total }) => sum + Number(total), 0) * 100) / 100,
    currency_code: due[0]?.currency ?? "usd",
  };
}

export async function exportOrders(
  scope: Scope,
  seller: string,
  raw: Record<string, unknown>,
  limit: number,
) {
  const { rows } = await database(scope).raw(
    `${ORDERS}
    select display_id, created_at, name, phone, seller_name, total, currency_code, stage, payment,
      metadata->'agestyles_settlement'->>'amount' as cup,
      (select string_agg(concat(trim_scale(oi.quantity), ' × ', li.title,
          case when coalesce(li.variant_title, '') in ('', 'Default', 'Default variant') then ''
            else ' (' || li.variant_title || ')' end), ', ' order by li.created_at, li.id)
        from order_item oi join order_line_item li on li.id = oi.item_id
        where oi.order_id = listed.id and oi.version = listed.version
          and oi.deleted_at is null and oi.quantity > 0) as items
    from listed where ${IN_STAGE} and ${IN_PAYMENT}
    order by created_at desc, id desc limit :limit`,
    { ...bindings(seller, parseOrderListQuery(raw)), limit },
  );
  return rows as unknown as ExportedOrder[];
}

/** The money of each order since a day of La Habana, with the payment the list shows (AG-252). */
export async function orderMoney(scope: Scope, seller: string, from: string) {
  const { rows } = await database(scope).raw(
    `${ORDERS} select id, created_at, total, payment from listed`,
    bindings(seller, parseOrderListQuery({ from })),
  );
  return rows.map(({ id, created_at, total, payment }) => ({
    id: id as string,
    created_at: new Date(created_at),
    total: Number(total),
    payment: payment as OrderPayment,
  }));
}
