import assert from "node:assert/strict";
import sharp from "sharp";
import type { ExecArgs } from "@medusajs/framework/types";
import type { AuthenticatedMedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import { writeExchangeRate } from "../lib/exchange-rate";
import {
  listOfferCupPrices,
  publicCurrencyRates,
  setOfferCupPrices,
  writeStoreCurrency,
} from "../lib/store-currency";
import {
  GET as getSettlement,
  POST as postSettlement,
} from "../api/store/orders/[id]/settlement/route";
import { POST as submitProof } from "../api/store/orders/[id]/manual-payments/route";
import { POST as adminVerify } from "../api/admin/manual-payments/[id]/verify/route";

/**
 * AG-78 against the disposable lab database (real services and route handlers, no HTTP):
 * two stores with different rates, a fixed CUP price, the frozen amount surviving a rate change,
 * the proof tolerance, and store isolation.
 *
 *   pnpm exec medusa exec ./src/scripts/verify-ag78-currency.ts
 */
type State = { statusCode: number; body: unknown };
function response(): { res: MedusaResponse; state: State } {
  const state: State = { statusCode: 200, body: undefined };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    setHeader() {},
    json(body: unknown) {
      state.body = body;
      return res;
    },
  };
  return { res: res as unknown as MedusaResponse, state };
}
const req = (
  container: ExecArgs["container"],
  body: unknown,
  params: Record<string, string>,
  actorId: string,
) =>
  ({
    scope: container,
    body,
    params,
    query: {},
    auth_context: {
      actor_id: actorId,
      actor_type: "customer",
      auth_identity_id: actorId,
      app_metadata: {},
      user_metadata: {},
    },
  }) as unknown as AuthenticatedMedusaRequest;
const fails = async (run: () => Promise<unknown>, pattern: RegExp, what: string) => {
  try {
    await run();
  } catch (error) {
    assert.match(String((error as Error).message), pattern, what);
    return;
  }
  assert.fail(`${what}: should have failed`);
};

export default async function verifyAg78({ container }: ExecArgs) {
  const url = process.env.DATABASE_URL ?? "";
  if (
    !/^postgres:\/\/agestyles_lab:[a-f0-9]+@127\.0\.0\.1:15472\/agestyles_mercur_lab$/.test(url)
  ) {
    throw new Error("Restricted to the loopback AgeStyles lab database.");
  }
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const link = container.resolve(ContainerRegistrationKeys.LINK);
  const orders = container.resolve(Modules.ORDER) as unknown as {
    updateOrders(id: string, changes: { status: "canceled" }): Promise<unknown>;
    createOrders(data: unknown): Promise<{ id: string }>;
    retrieveOrder(id: string, config: unknown): Promise<{ total: number }>;
  };
  const customers = container.resolve(Modules.CUSTOMER) as unknown as {
    createCustomers(data: unknown): Promise<{ id: string }>;
  };
  const payments = container.resolve("agestylesManualPayments") as unknown as {
    retrievePayment(id: string): Promise<{ status: string }>;
    listForOrder(id: string): Promise<unknown[]>;
    submitPayment(input: unknown): Promise<{ id: string }>;
  };

  const { data: sellers } = await query.graph({ entity: "seller", fields: ["id", "name"] });
  const a = (sellers as { id: string; name: string }[]).find((s) => s.name === "Sole Society");
  const b = (sellers as { id: string; name: string }[]).find((s) => s.name === "Kickz Corner");
  assert(a && b, "seeded sellers are missing");
  const offerOf = async (sellerId: string) =>
    (
      (await query.graph({ entity: "offer", fields: ["id"], filters: { seller_id: sellerId } }))
        .data as { id: string }[]
    )[0]?.id;
  const offerA = await offerOf(a.id);
  const offerB = await offerOf(b.id);
  assert(offerA && offerB, "seeded offers are missing");

  // --- rates: platform 400; store A follows it; store B fixes 440 and rounds to 10 -------------
  await writeExchangeRate(container as never, 400, "ag78-test");
  await writeStoreCurrency(container, a.id, { follow_platform: true, adjust_pct: 0, rounding: 5 });
  await writeStoreCurrency(container, b.id, {
    follow_platform: false,
    cup_per_usd: 440,
    rounding: 10,
  });
  await fails(
    () => writeStoreCurrency(container, b.id, { follow_platform: false, cup_per_usd: 600 }),
    /entre/,
    "a rate out of the ±25 % band",
  );

  // --- isolation and fixed prices ------------------------------------------------------------
  await fails(
    () => setOfferCupPrices(container, a.id, [{ offer_id: offerB, cup_price: 3500 }]),
    /no es de tu tienda/,
    "store A fixing the price of store B's offer",
  );
  await setOfferCupPrices(container, b.id, [{ offer_id: offerB, cup_price: 3500 }]);
  const rowsB = await listOfferCupPrices(container, b.id);
  assert.equal(rowsB.find((r) => r.offer_id === offerB)?.cup_price, 3500);
  assert.equal(
    (await listOfferCupPrices(container, a.id)).some((r) => r.cup_price !== null),
    false,
    "store A must not see B's fixed prices",
  );
  const rates = await publicCurrencyRates(container);
  assert.equal(rates.platform?.rate, 400);
  assert.equal(rates.stores[b.id]?.rate, 440);
  assert.equal(rates.stores[a.id], undefined, "A follows the platform: nothing special to publish");
  assert.equal(rates.offer_prices[offerB], 3500);

  // --- two orders (USD, two stores) ---------------------------------------------------------
  const customer = await customers.createCustomers({ email: "ag78-buyer@example.test" });
  const other = await customers.createCustomers({ email: "ag78-other@example.test" });
  const make = async (sellerId: string, items: unknown[]) => {
    const order = await orders.createOrders({
      currency_code: "usd",
      email: "ag78-buyer@example.test",
      customer_id: customer.id,
      items,
    });
    await link.create({ [Modules.ORDER]: { order_id: order.id }, seller: { seller_id: sellerId } });
    return order.id;
  };
  const orderA = await make(a.id, [{ title: "A item", quantity: 1, unit_price: 10 }]);
  const orderB = await make(b.id, [
    { title: "B fixed", quantity: 1, unit_price: 8, metadata: { offer_id: offerB } },
    { title: "B follows rate", quantity: 1, unit_price: 2 },
  ]);
  assert.equal(Number((await orders.retrieveOrder(orderA, { select: ["total"] })).total), 10);
  assert.equal(Number((await orders.retrieveOrder(orderB, { select: ["total"] })).total), 10);

  const choose = async (orderId: string, currency: string, actor = customer.id) => {
    const { res, state } = response();
    await postSettlement(req(container, { currency }, { id: orderId }, actor), res);
    return (
      state.body as { settlement: { amount: number; rate: number; fixed_cup?: number } | null }
    ).settlement;
  };
  const sa = await choose(orderA, "cup");
  const sb = await choose(orderB, "cup");
  assert.equal(sa?.amount, 4000, "A: 10 USD × 400");
  assert.equal(sa?.rate, 400);
  assert.equal(sb?.amount, 3500 + 880, "B: fixed 3500 + 2 USD × 440");
  assert.equal(sb?.fixed_cup, 3500);

  // Not someone else's order.
  await fails(
    () => choose(orderA, "cup", other.id),
    /was not found/,
    "another buyer choosing the currency of this order",
  );

  // --- the frozen amount does not move with the rate -----------------------------------------
  await writeExchangeRate(container as never, 500, "ag78-test");
  const after = await choose(orderA, "cup");
  assert.equal(after?.amount, 4000, "frozen amount survives a platform rate change");
  const { res: getRes, state: getState } = response();
  await getSettlement(req(container, {}, { id: orderA }, customer.id), getRes);
  assert.equal((getState.body as { settlement: { amount: number } }).settlement.amount, 4000);
  await writeExchangeRate(container as never, 400, "ag78-test");

  // --- proofs: tolerance 1 % ----------------------------------------------------------------
  const image = (
    await sharp({ create: { width: 200, height: 100, channels: 3, background: "white" } })
      .png()
      .toBuffer()
  ).toString("base64");
  const proof = async (orderId: string, amount: number, currency = "cup") => {
    const { res, state } = response();
    await submitProof(
      req(
        container,
        {
          amount,
          currency_code: currency,
          method: "transfer",
          reference: `TRF-${amount}`,
          receipt_image_base64: image,
        },
        { id: orderId },
        customer.id,
      ),
      res,
    );
    return (state.body as { manual_payment: { id: string } }).manual_payment;
  };
  await fails(() => proof(orderA, 4100), /no coincide/, "a proof 2.5 % above the frozen amount");
  await fails(() => proof(orderA, 3900), /no coincide/, "a proof 2.5 % below the frozen amount");
  const okProof = await proof(orderA, 4030); // +0.75 %
  assert(okProof.id);

  // Currency cannot change with a proof pending.
  await fails(() => choose(orderA, "usd"), /comprobante/, "changing currency with a proof pending");

  // Admin verification reconciles with the frozen amount too.
  const { res: vRes, state: vState } = response();
  await adminVerify(
    {
      ...req(container, {}, { id: okProof.id }, "user_admin"),
      auth_context: {
        actor_id: "user_admin",
        actor_type: "user",
        auth_identity_id: "x",
        app_metadata: {},
        user_metadata: {},
      },
    } as never,
    vRes,
  );
  assert.equal(
    (vState.body as { manual_payment: { status: string } }).manual_payment.status,
    "verified",
  );

  // A proof that slipped in outside the tolerance cannot be verified.
  const badProof = await payments.submitPayment({
    order_id: orderB,
    order_group_id: null,
    customer_id: customer.id,
    seller_id: b.id,
    amount: 3000,
    currency_code: "cup",
    method: "transfer",
    reference: "TRF-BAD",
    receipt_url: null,
    notes: null,
  });
  const { res: bRes } = response();
  await fails(
    () =>
      adminVerify(
        {
          ...req(container, {}, { id: badProof.id }, "user_admin"),
          auth_context: {
            actor_id: "user_admin",
            actor_type: "user",
            auth_identity_id: "x",
            app_metadata: {},
            user_metadata: {},
          },
        } as never,
        bRes,
      ),
    /no coincide/,
    "verifying an out-of-tolerance proof",
  );

  // AG-118: synthetic USD receipts and canceled order states. No payment provider or refund.
  const verify = async (id: string) => {
    const { res, state } = response();
    const admin = req(container, {}, { id }, "user_admin");
    admin.auth_context.actor_type = "user";
    await adminVerify(admin, res);
    return (state.body as { manual_payment: { status: string } }).manual_payment.status;
  };
  const makeUsd = () => make(b.id, [{ title: "USD test", quantity: 1, unit_price: 12 }]);
  const usd = await makeUsd();
  await choose(usd, "usd");
  const attempts = await Promise.allSettled([proof(usd, 12, "usd"), proof(usd, 12, "usd")]);
  const accepted = attempts.filter((attempt) => attempt.status === "fulfilled");
  const duplicate = attempts.find((attempt) => attempt.status === "rejected");
  assert.equal(accepted.length, 1, "only one concurrent submission succeeds");
  assert.equal(duplicate?.reason?.type, MedusaError.Types.DUPLICATE_ERROR);
  assert.equal((await payments.listForOrder(usd)).length, 1);
  const valid = accepted[0].value;
  assert.equal(await verify(valid.id), "verified");

  await orders.updateOrders(usd, { status: "canceled" });
  assert.equal(await verify(valid.id), "verified", "a completed review remains readable");

  const before = await makeUsd();
  await orders.updateOrders(before, { status: "canceled" });
  await fails(
    () =>
      submitProof(
        req(
          container,
          { amount: 12, currency_code: "usd", method: "transfer", reference: "CANCELED-USD" },
          { id: before },
          customer.id,
        ),
        response().res,
      ),
    /cancelado/,
    "a canceled order cannot accept even a text-only proof",
  );
  assert.equal((await payments.listForOrder(before)).length, 0);

  const during = await makeUsd();
  const pending = await proof(during, 12, "usd");
  await orders.updateOrders(during, { status: "canceled" });
  await fails(() => verify(pending.id), /cancelado/, "cancel between submission and review");
  assert.equal((await payments.retrievePayment(pending.id)).status, "pending");
  assert.equal((await payments.retrievePayment(valid.id)).status, "verified");

  console.log(
    "AG-78 verified: rates, band, isolation, fixed price, frozen amount, tolerance, verify.",
  );
}
