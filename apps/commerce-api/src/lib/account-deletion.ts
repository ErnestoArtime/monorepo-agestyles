import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { BUYER_KEY } from "./store-customers";

/**
 * Deleting a buyer's account (AG-215). Everything happens in one SQL transaction, so it is never
 * half done, and because Medusa has no service to rewrite the address copied to a shipment.
 *
 * The customer's row stays without any personal data: orders keep pointing to it and stores need
 * them. An order still on its way keeps the delivery data until it is delivered or cancelled;
 * `anonymize-deleted-accounts` finishes it later, at the latest after `MAX_OPEN_DAYS`.
 */
type Scope = Pick<MedusaContainer, "resolve">;
export type Sql = {
  raw(sql: string, bindings?: Record<string, unknown>): Promise<{ rows: Record<string, any>[] }>;
};
type Database = Sql & { transaction<T>(run: (trx: Sql) => Promise<T>): Promise<T> };

export const DELETED_AT = "agestyles_account_deleted_at";
export const MAX_OPEN_DAYS = 60;
const database = (scope: Scope) =>
  scope.resolve(ContainerRegistrationKeys.PG_CONNECTION) as unknown as Database;

const BLANK_ADDRESS = `first_name = null, last_name = null, company = null, address_1 = null,
  address_2 = null, postal_code = null, phone = null, metadata = null, updated_at = now()`;

/** Orders of deleted accounts that no longer need the buyer's data. */
const FINISHED = `
  select o.id, o.shipping_address_id, o.billing_address_id
  from "order" o join customer c on c.id = o.customer_id
  where o.customer_id = any(:ids) and o.email is not null and (
    o.status in ('canceled', 'completed', 'archived')
    or (c.metadata->>'${DELETED_AT}')::timestamptz < now() - interval '${MAX_OPEN_DAYS} days'
    or (
      exists (select 1 from order_item i
        where i.order_id = o.id and i.version = o.version and i.deleted_at is null)
      and not exists (select 1 from order_item i
        where i.order_id = o.id and i.version = o.version and i.deleted_at is null
          and i.delivered_quantity < i.quantity)
    )
  )`;

/** Removes the personal data of accounts already marked as deleted. Safe to repeat. */
export async function eraseDeletedAccounts(trx: Sql, ids: string[]) {
  if (!ids.length) return 0;
  const run = (sql: string, more: Record<string, unknown> = {}) => trx.raw(sql, { ids, ...more });

  await run(`delete from customer_address where customer_id = any(:ids)`);
  await run(`delete from agestyles_device_token
    where actor_type = 'customer' and actor_id = any(:ids)`);
  await run(`delete from agestyles_notification_delivery where notification_id in (
    select id from agestyles_notification
    where recipient_type = 'customer' and recipient_id = any(:ids))`);
  await run(`delete from agestyles_notification
    where recipient_type = 'customer' and recipient_id = any(:ids)`);
  await run(`delete from agestyles_notification_preference
    where actor_type = 'customer' and actor_id = any(:ids)`);
  await run(`delete from agestyles_order_quote where customer_id = any(:ids)`);
  await run(`delete from agestyles_store_follow where customer_id = any(:ids)`);
  // Reviews stay, signed «Comprador»: with the name gone nothing else says whose they are (AG-224).
  await run(`update agestyles_review_detail set anonymous = true, updated_at = now()
    where not anonymous and review_id in (select review_id from customer_customer_review_review
      where customer_id = any(:ids))`);
  await run(`delete from agestyles_store_application where customer_id = any(:ids)`);
  // Kept without a person: they measure how much a sold-out product is wanted.
  await run(`update agestyles_restock_request set canceled_at = now(), updated_at = now()
    where customer_id = any(:ids) and notified_at is null and canceled_at is null`);
  await run(`update account_holder set email = null, updated_at = now() where email is not null
    and id in (select account_holder_id from customer_account_holder
      where customer_id = any(:ids))`);

  // Medusa copies the whole customer, addresses included, to each payment session.
  await run(`update payment_session
    set context = jsonb_build_object('customer',
      jsonb_build_object('id', context->'customer'->>'id')), updated_at = now()
    where context->'customer'->>'id' = any(:ids)`);

  const { rows: carts } = await run(
    `select shipping_address_id, billing_address_id from cart where customer_id = any(:ids)`,
  );
  await run(`update cart set email = null, shipping_address_id = null, billing_address_id = null,
    metadata = metadata - 'delivery_note', updated_at = now() where customer_id = any(:ids)`);
  // The note is also copied to the purchase, which nobody reads it from (AG-255).
  await run(`update order_group set metadata = metadata - 'delivery_note'
    where customer_id = any(:ids) and metadata is not null`);
  await run(`delete from cart_address where id = any(:addresses)`, {
    addresses: addressIds(carts),
  });
  await run(`delete from cart where customer_id = any(:ids) and completed_at is null`);
  // Changing a cart's address leaves the previous one behind, with its phone and nobody's name on
  // the row to find it by. Nothing uses them, whoever they were from.
  await trx.raw(`delete from cart_address a where a.updated_at < now() - interval '1 hour'
    and not exists (select 1 from cart c
      where a.id in (c.shipping_address_id, c.billing_address_id))`);

  const { rows: orders } = await run(FINISHED);
  if (orders.length) {
    const finished = orders.map((order) => order.id as string);
    // What those stores wrote about this buyer (AG-227), found by the phone about to be erased. It
    // stays while the same buyer has another order on its way there.
    const buyers = `select link.seller_id, ${BUYER_KEY} as buyer_key
      from order_order_seller_seller link join "order" o on o.id = link.order_id
      left join order_address a on a.id = o.shipping_address_id
      where o.customer_id = any(:ids) and o.email is not null`;
    const forgotten = `exists (select 1 from (${buyers} and o.id = any(:finished)) gone
          where gone.seller_id = c.seller_id and gone.buyer_key = c.buyer_key)
        and not exists (select 1 from (${buyers} and not (o.id = any(:finished))) open
          where open.seller_id = c.seller_id and open.buyer_key = c.buyer_key)`;
    await run(`delete from agestyles_store_customer c where ${forgotten}`, { finished });
    // The manual sales of the store keep their figures without the phone (AG-252).
    await run(
      `update agestyles_agent_sale c set buyer_key = null, updated_at = now() where ${forgotten}`,
      { finished },
    );
    await run(
      `update order_address set ${BLANK_ADDRESS} where id = any(:addresses) and not exists (
        select 1 from "order" o where o.email is not null and not (o.id = any(:finished))
          and order_address.id in (o.shipping_address_id, o.billing_address_id))`,
      { finished, addresses: addressIds(orders) },
    );
    await run(
      `update fulfillment_address set ${BLANK_ADDRESS} where id in (
        select f.delivery_address_id from fulfillment f
        join order_fulfillment link on link.fulfillment_id = f.id
        where link.order_id = any(:finished))`,
      { finished },
    );
    // A corrected address keeps the previous one, with its phone, in the history of the order; and
    // the store may have written about the buyer in its own note (AG-251).
    await run(
      `update order_address set ${BLANK_ADDRESS} where id in (
        select a.details->'old'->>'id' from order_change_action a
        where a.order_id = any(:finished)
          and a.details->>'type' in ('shipping_address', 'billing_address'))`,
      { finished },
    );
    await run(
      `update order_change_action set details = details - 'old' - 'new', updated_at = now()
        where order_id = any(:finished)
          and details->>'type' in ('shipping_address', 'billing_address', 'email', 'metadata')`,
      { finished },
    );
    await run(`delete from agestyles_order_note where order_id = any(:finished)`, { finished });
    await run(
      `update "order" set metadata = metadata - 'delivery_note' - 'agestyles_cancellation'
        where id = any(:finished) and metadata is not null`,
      { finished },
    );
    await run(`update "order" set email = null, updated_at = now() where id = any(:finished)`, {
      finished,
    });
  }
  // One proof may cover several orders: its photo goes when the last of them is finished. The
  // amount and the bank reference stay, they are the store's accounts.
  await run(`update agestyles_manual_payment p set receipt_image = null, receipt_url = null,
      has_receipt_image = false, notes = null, updated_at = now()
    where p.customer_id = any(:ids)
      and (p.receipt_image is not null or p.receipt_url is not null or p.notes is not null)
      and not exists (select 1 from "order" o where o.email is not null and (o.id = p.order_id
        or o.id in (select link.order_id from order_group_order link
          where link.order_group_id = p.order_group_id)))`);
  return orders.length;
}

const addressIds = (rows: Record<string, any>[]) =>
  rows
    .flatMap((row) => [row.shipping_address_id, row.billing_address_id])
    .filter((id): id is string => typeof id === "string");

/** The whole deletion, once the person has been checked. */
export async function deleteAccount(
  trx: Sql,
  input: { customerId: string; authIdentityId: string; email: string },
) {
  await trx.raw(
    `update customer set email = null, first_name = null, last_name = null, company_name = null,
      phone = null, has_account = false, updated_at = now(),
      metadata = jsonb_build_object('${DELETED_AT}', now()) where id = :id`,
    { id: input.customerId },
  );
  // Emails sent to that address, such as the links to change the password.
  await trx.raw(`delete from notification where lower("to") = :email`, {
    email: input.email.toLowerCase(),
  });
  await eraseDeletedAccounts(trx, [input.customerId]);
  // Its password and its links go with it; the email can register again.
  await trx.raw(`delete from auth_identity where id = :id`, { id: input.authIdentityId });
}

type Identity = {
  id: string;
  app_metadata?: Record<string, unknown> | null;
  provider_identities?: { provider: string; entity_id: string }[];
};
type AuthModule = {
  retrieveAuthIdentity(id: string, config: { relations: string[] }): Promise<Identity>;
  authenticate(
    provider: string,
    data: { body: Record<string, unknown> },
  ): Promise<{ success: boolean; authIdentity?: { id: string } }>;
};

/** Checks the password and that the login is not also a store's or the administration's. */
export async function deleteOwnAccount(
  scope: Scope,
  { customerId, authIdentityId, password }: Record<string, unknown>,
) {
  if (typeof customerId !== "string" || typeof authIdentityId !== "string")
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Vuelve a entrar en tu cuenta.");
  if (typeof password !== "string" || !password || password.length > 200)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "Escribe tu contraseña.");
  const auth = scope.resolve(Modules.AUTH) as unknown as AuthModule;
  const identity = await auth.retrieveAuthIdentity(authIdentityId, {
    relations: ["provider_identities"],
  });
  const roles = identity.app_metadata ?? {};
  const email = identity.provider_identities?.find(
    ({ provider }) => provider === "emailpass",
  )?.entity_id;
  if (roles.customer_id !== customerId || !email)
    throw new MedusaError(MedusaError.Types.UNAUTHORIZED, "Vuelve a entrar en tu cuenta.");
  const checked = await auth.authenticate("emailpass", { body: { email, password } });
  // Not a 401: the app would take it for an expired session and close it.
  if (!checked.success || checked.authIdentity?.id !== identity.id)
    throw new MedusaError(MedusaError.Types.INVALID_DATA, "La contraseña no es correcta.");
  if (roles.member_id || roles.user_id)
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Con esta cuenta también se gestiona una tienda. Escríbenos a hola@agestyles.com para borrarla.",
    );
  await database(scope).transaction((trx) =>
    deleteAccount(trx, { customerId, authIdentityId: identity.id, email }),
  );
}

/** Orders that have finished since their buyer deleted the account. */
export async function finishDeletedAccounts(scope: Scope) {
  return database(scope).transaction(async (trx) => {
    const { rows } = await trx.raw(
      `select c.id from customer c where jsonb_exists(c.metadata, '${DELETED_AT}')`,
    );
    return eraseDeletedAccounts(
      trx,
      rows.map((row) => row.id as string),
    );
  });
}

/** A session lasts a day: the ones open on other phones end with the account. */
export async function accountDeleted(scope: Scope, customerId: string) {
  const { rows } = await database(scope).raw(
    `select 1 from customer where id = :customerId and jsonb_exists(metadata, '${DELETED_AT}')`,
    { customerId },
  );
  return rows.length > 0;
}
