import type { AuthenticatedMedusaRequest } from "@medusajs/framework/http";
import type { MedusaContainer } from "@medusajs/framework/types";
import {
  ContainerRegistrationKeys,
  generateEntityId,
  MedusaError,
} from "@medusajs/framework/utils";
import { orderStates } from "./order-list";
import {
  isBuyerKey,
  PAGE_SIZE,
  parseListQuery,
  parseCustomerEdit,
  parseNewCustomer,
  parseNote,
  type StoreCustomer,
} from "./store-customers-rules";

/**
 * «Clientes» (AG-227): the buyers of one store, calculated from its own orders and joined with
 * what the store wrote about them. Every query is limited to the selected store and returns only
 * the name and the phone its orders already show; never an email nor anything of other stores.
 */
type Scope = Pick<MedusaContainer, "resolve">;
type Row = Record<string, any>;
type Sql = {
  raw(sql: string, bindings?: Record<string, unknown>): Promise<{ rows: Row[] }>;
};
const database = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Sql;

const DIGITS = `regexp_replace(regexp_replace(coalesce(a.phone, ''), '[^0-9]', '', 'g'), '^00', '')`;
/** `phoneKey` in SQL, over an order `o` and its delivery address `a`. */
export const BUYER_KEY = `coalesce(case
    when length(${DIGITS}) = 8 then '53' || ${DIGITS}
    when length(${DIGITS}) between 9 and 15 then ${DIGITS}
  end, o.customer_id)`;

/** The store's orders with their buyer. Those of a deleted account have lost the email. */
const STORE_ORDERS = `
  select ${BUYER_KEY} as buyer_key, o.id, o.display_id, o.status, o.created_at, o.currency_code,
    coalesce((s.totals->>'current_order_total')::numeric, 0) as total,
    nullif(trim(concat_ws(' ', a.first_name, a.last_name)), '') as name
  from order_order_seller_seller link
  join "order" o on o.id = link.order_id
  left join order_address a on a.id = o.shipping_address_id
  left join order_summary s on s.order_id = o.id and s.version = o.version and s.deleted_at is null
  where link.seller_id = :seller and link.deleted_at is null and o.deleted_at is null
    and o.is_draft_order = false and o.email is not null`;

/** Its manual sales with a customer (AG-252). An online sale of an agent is already an order. */
const MANUAL_SALES = `
  select buyer_key, id, status, created_at, currency_code, total, lines, null::text as name
  from agestyles_agent_sale
  where seller_id = :seller and source = 'manual' and buyer_key is not null
    and deleted_at is null`;

/** `customers`: who each `buyer_key` of the store is. */
export const CUSTOMERS = `
  with bought as (
    select buyer_key, count(*)::int as orders, sum(total) as spent, max(currency_code) as currency,
      max(created_at) as last_order_at,
      (array_agg(name order by created_at desc) filter (where name is not null))[1] as name
    from (
      select buyer_key, total, currency_code, created_at, name from (${STORE_ORDERS}) store_order
        where buyer_key is not null and status not in ('canceled', 'draft')
      union all select buyer_key, total, currency_code, created_at, name
        from (${MANUAL_SALES}) manual_sale where status = 'paid'
    ) purchase group by buyer_key
  ), customers as (
    select coalesce(b.buyer_key, c.buyer_key) as buyer_key, coalesce(c.name, b.name) as name,
      coalesce(b.orders, 0) as orders, coalesce(b.spent, 0) as spent,
      coalesce(b.currency, 'usd') as currency, b.last_order_at, c.note,
      c.name is not null as by_hand,
      coalesce(b.last_order_at, c.created_at) as recent
    from bought b full join (
      select * from agestyles_store_customer where seller_id = :seller and deleted_at is null
    ) c on c.buyer_key = b.buyer_key
  )`;

const customer = (row: Record<string, any>): StoreCustomer => ({
  key: row.buyer_key,
  name: row.name ?? null,
  phone: /^\d/.test(row.buyer_key) ? `+${row.buyer_key}` : null,
  orders: Number(row.orders),
  spent: Math.round(Number(row.spent) * 100) / 100,
  currency_code: row.currency,
  last_order_at: row.last_order_at ? new Date(row.last_order_at).toISOString() : null,
  note: row.note ?? null,
  by_hand: !!row.by_hand,
});

export async function listCustomers(
  scope: Scope,
  seller: string,
  raw: Record<string, unknown>,
  limit = PAGE_SIZE,
) {
  const { q, digits, sort, offset } = parseListQuery(raw);
  const { rows } = await database(scope).raw(
    `${CUSTOMERS}
    select *, count(*) over () as found from customers
    where :q = ''
      or strpos(translate(lower(coalesce(name, '')), 'áàéèíìóòúùüñç', 'aaeeiioouuunc'), :q) > 0
      or (:digits <> '' and buyer_key ~ '^[0-9]' and strpos(buyer_key, :digits) > 0)
    order by ${sort === "spent" ? "spent desc, " : ""}recent desc, buyer_key
    limit :limit offset :offset`,
    { seller, q, digits, limit, offset },
  );
  return { customers: rows.map(customer), count: Number(rows[0]?.found ?? 0), limit, offset };
}

async function findCustomer(scope: Scope, seller: string, key: string) {
  const { rows } = isBuyerKey(key)
    ? await database(scope).raw(`${CUSTOMERS} select * from customers where buyer_key = :key`, {
        seller,
        key,
      })
    : { rows: [] };
  // Somebody who never bought here looks the same as somebody who does not exist.
  if (!rows[0])
    throw new MedusaError(MedusaError.Types.NOT_FOUND, "Ese cliente no es de tu tienda.");
  return customer(rows[0]);
}

export async function customerDetail(scope: Scope, seller: string, key: string) {
  const found = await findCustomer(scope, seller, key);
  const [{ rows }, { rows: sales }] = await Promise.all([
    database(scope).raw(
      `select id, display_id, status, created_at, currency_code, total
      from (${STORE_ORDERS}) store_order where buyer_key = :key
      order by created_at desc limit 100`,
      { seller, key },
    ),
    database(scope).raw(
      `select id, status, created_at, currency_code, total, lines
      from (${MANUAL_SALES}) manual_sale where buyer_key = :key
      order by created_at desc limit 100`,
      { seller, key },
    ),
  ]);
  const states = await orderStates(
    scope,
    seller,
    rows.map(({ id }) => id),
  );
  return {
    customer: found,
    orders: rows.map((row) => ({
      id: row.id,
      // What Pedidos says of it: the internal status stays «pending» once delivered (AG-304).
      ...states.get(row.id),
      display_id: row.display_id,
      status: row.status,
      created_at: new Date(row.created_at).toISOString(),
      currency_code: row.currency_code,
      total: Number(row.total),
    })),
    manual_sales: sales.map((row) => ({
      id: row.id,
      status: row.status,
      created_at: new Date(row.created_at).toISOString(),
      currency_code: row.currency_code,
      total: Number(row.total),
      title: (row.lines ?? [])
        .map((line: Row) => `${line.quantity} × ${line.title ?? line.sku ?? "Producto"}`)
        .join(", "),
    })),
  };
}

const newId = () => generateEntityId(undefined, "scus");

/** Adds somebody by hand. Pressing twice leaves one; a phone already saved is not overwritten. */
export async function addCustomer(scope: Scope, seller: string, body: unknown) {
  const { name, key, note } = parseNewCustomer(body);
  const db = database(scope);
  const { rows } = await db.raw(
    `insert into agestyles_store_customer (id, seller_id, buyer_key, name, note)
    values (:id, :seller, :key, :name, :note)
    on conflict (seller_id, buyer_key) where deleted_at is null
      do update set name = excluded.name, updated_at = now(),
        note = coalesce(excluded.note, agestyles_store_customer.note)
      where agestyles_store_customer.name is null
        or (agestyles_store_customer.name = excluded.name
          and agestyles_store_customer.note is not distinct from excluded.note)
    returning id`,
    { id: newId(), seller, key, name, note },
  );
  if (!rows.length)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Ya tienes un cliente con ese teléfono. Búscalo en la lista.",
    );
  return customerDetail(scope, seller, key);
}

/**
 * Who bought in a manual sale. A new one is written down; one already known keeps its name. A
 * customer deleted while the sale waited on the phone never stops it: null.
 */
export async function saleCustomer(
  scope: Scope,
  seller: string,
  chosen: { key: string; name?: string } | null,
): Promise<string | null> {
  if (!chosen) return null;
  if (!chosen.name)
    return findCustomer(scope, seller, chosen.key).then(
      ({ key }) => key,
      (error) => {
        if (error instanceof MedusaError && error.type === MedusaError.Types.NOT_FOUND) return null;
        throw error;
      },
    );
  await database(scope).raw(
    `insert into agestyles_store_customer (id, seller_id, buyer_key, name)
    values (:id, :seller, :key, :name)
    on conflict (seller_id, buyer_key) where deleted_at is null
      do update set name = coalesce(agestyles_store_customer.name, excluded.name),
        updated_at = now()`,
    { id: newId(), seller, key: chosen.key, name: chosen.name },
  );
  return chosen.key;
}

/** The customer of a manual sale, to show who bought. */
export async function saleBuyer(scope: Scope, seller: string, key: string) {
  const { name, phone } = await findCustomer(scope, seller, key).catch(() => ({
    name: null,
    phone: /^\d/.test(key) ? `+${key}` : null,
  }));
  return { key, name, phone };
}

type Transaction = Sql & { transaction<T>(run: (trx: Sql) => Promise<T>): Promise<T> };

/**
 * Corrects the name or the phone of somebody added by hand (AG-252). The manual sales follow the
 * new phone in the same transaction. The phone of online orders is not the store's to change.
 */
export async function editCustomer(scope: Scope, seller: string, key: string, body: unknown) {
  const current = await customerDetail(scope, seller, key);
  requireByHand(current.customer);
  const next = parseCustomerEdit(body, current.customer);
  if (next.key !== key && current.orders.length)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Ese es el teléfono de sus pedidos en línea y no se puede cambiar. Añádelo como otro cliente.",
    );
  await (database(scope) as Transaction).transaction(async (trx) => {
    if (next.key !== key) {
      const { rows } = await trx.raw(
        `${CUSTOMERS} select 1 from customers where buyer_key = :key`,
        {
          seller,
          key: next.key,
        },
      );
      if (rows.length)
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "Ya tienes un cliente con ese teléfono. Búscalo en la lista.",
        );
    }
    await trx.raw(
      `update agestyles_store_customer set name = :name, buyer_key = :next, updated_at = now()
      where seller_id = :seller and buyer_key = :key and deleted_at is null`,
      { seller, key, next: next.key, name: next.name },
    );
    await trx.raw(
      `update agestyles_agent_sale set buyer_key = :next, updated_at = now()
      where seller_id = :seller and buyer_key = :key and buyer_key <> :next`,
      { seller, key, next: next.key },
    );
  });
  return customerDetail(scope, seller, next.key);
}

/**
 * Deletes what the store wrote about somebody it added by hand: name, phone and note. Its manual
 * sales stay in the accounts without a customer. Whoever also bought online is still in the list,
 * as any other buyer.
 */
export async function removeCustomer(scope: Scope, seller: string, key: string) {
  requireByHand(await findCustomer(scope, seller, key));
  await (database(scope) as Transaction).transaction(async (trx) => {
    await trx.raw(
      `delete from agestyles_store_customer where seller_id = :seller and buyer_key = :key`,
      { seller, key },
    );
    await trx.raw(
      `update agestyles_agent_sale set buyer_key = null, updated_at = now()
      where seller_id = :seller and buyer_key = :key`,
      { seller, key },
    );
  });
}

function requireByHand(found: StoreCustomer) {
  if (!found.by_hand)
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Este cliente viene de sus pedidos: solo puedes cambiar la nota.",
    );
}

/** The latest customers, to choose one in the till also without connection (AG-252). */
export async function tillCustomers(scope: Scope, seller: string) {
  const { customers } = await listCustomers(scope, seller, {}, 300);
  return customers.map(({ key, name, phone }) => ({ key, name, phone }));
}

export async function saveNote(scope: Scope, seller: string, key: string, body: unknown) {
  const note = parseNote((body as { note?: unknown } | undefined)?.note);
  await findCustomer(scope, seller, key);
  await database(scope).raw(
    `insert into agestyles_store_customer (id, seller_id, buyer_key, note)
    values (:id, :seller, :key, :note)
    on conflict (seller_id, buyer_key) where deleted_at is null
      do update set note = excluded.note, updated_at = now()`,
    { id: newId(), seller, key, note },
  );
  return customerDetail(scope, seller, key);
}

export type CustomersRequest = AuthenticatedMedusaRequest & {
  seller_context?: { seller_id?: string };
  permissions?: Record<string, string | undefined>;
  permissions_enforced?: boolean;
};

/** The selected store, for whoever may see its orders (or, to write, manage them). */
export function requireOrders(req: CustomersRequest, mode: "view" | "edit"): string {
  const sellerId = req.seller_context?.seller_id;
  if (!sellerId || !req.auth_context?.actor_id)
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Selecciona una tienda para continuar.");
  const rights = mode === "view" ? ["view", "edit", "manage"] : ["edit", "manage"];
  if (req.permissions_enforced !== true || !rights.includes(req.permissions?.orders ?? ""))
    throw new MedusaError(
      MedusaError.Types.FORBIDDEN,
      mode === "view"
        ? "Tu rol no permite ver los clientes de esta tienda."
        : "Tu rol no permite cambiar los clientes de esta tienda.",
    );
  return sellerId;
}
