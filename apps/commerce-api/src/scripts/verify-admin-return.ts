import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import {
  ADMIN_RETURN_ATTEMPTS,
  type AdminReturnAttemptsService,
} from "../modules/admin-return-attempts";
import type { ExecArgs } from "@medusajs/framework/types";
import { Modules } from "@medusajs/framework/utils";

const api = "http://127.0.0.1:19188/admin-app";
const guard =
  /^postgres(?:ql)?:\/\/agestyles_lab:[a-f0-9]+@127\.0\.0\.1:15472\/agestyles_mercur_lab$/;

export default async function ({ container }: ExecArgs) {
  assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
  assert(guard.test(process.env.DATABASE_URL ?? ""));
  assert.equal(process.env.REDIS_URL, "redis://127.0.0.1:16392");
  assert.equal(process.env.AGESTYLES_COMMERCE_ENV, "lab");
  const email = process.env.AGESTYLES_LAB_ADMIN_EMAIL;
  const password = process.env.AGESTYLES_LAB_ADMIN_PASSWORD;
  assert(email?.endsWith("@agestyles.example") && password);

  const loggedIn = await fetch(api + "/auth/user/emailpass", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(loggedIn.status, 200, "Synthetic admin authentication");
  const { token } = await loggedIn.json();
  assert.equal(typeof token, "string");
  const headers = { authorization: "Bearer " + token, "content-type": "application/json" };

  const graph = container.resolve("query").graph.bind(container.resolve("query"));
  const { data: orders } = await graph({
    entity: "order",
    fields: ["id", "items.id", "items.offer.id", "items.detail.delivered_quantity"],
  });
  const order = orders.find((o) =>
    o.items?.some((i) => Number(i?.detail?.delivered_quantity) === 3),
  );
  assert(order, "Run the mixed-checkout fixture that delivers 1+2 units first.");
  const item = order.items.find((i) => Number(i?.detail?.delivered_quantity) === 3);
  assert(item);
  const path = "/admin/agestyles/orders/" + order.id + "/returns";
  const unauth = await fetch(api + path, { redirect: "manual" });
  assert.equal(unauth.status, 401, "Anonymous caller must be denied.");
  const read = async () => {
    const res = await fetch(api + path, { headers, redirect: "manual" });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    return res.json();
  };
  const baseline = await read();
  const eligible = baseline.lines.find((l) => l.id === item.id);
  assert.equal(eligible?.remaining, 3);
  const offer_id = item.offer?.id;
  assert(offer_id, "Fixture needs its sold Mercur offer.");
  const { data: inventoryLinks } = await graph({
    entity: "offer_inventory_item",
    fields: ["inventory_item_id", "required_quantity"],
    filters: { offer_id },
  });
  assert.equal(inventoryLinks.length, 1, "Fixture needs one stock item per sold offer.");
  const inventoryId = inventoryLinks[0].inventory_item_id;
  assert.equal(Number(inventoryLinks[0].required_quantity), 1);
  const inventory = container.resolve(Modules.INVENTORY);
  const stock = async () =>
    Object.fromEntries(
      (
        await inventory.listInventoryLevels({
          inventory_item_id: inventoryId,
        })
      ).map((s) => [s.location_id, [Number(s.stocked_quantity), Number(s.reserved_quantity)]]),
    );
  const payment = async () => {
    const { data } = await graph({
      entity: "payment",
      fields: ["id", "amount", "captured_at", "canceled_at", "refunds.id", "refunds.amount"],
    });
    assert(data.length > 0, "Snapshot needs at least one synthetic payment.");
    return data.sort((a, b) => a.id.localeCompare(b.id));
  };
  const actualLevels = await stock();
  const { data: allLocations } = await graph({ entity: "stock_location", fields: ["id"] });
  const another = allLocations.find((l) => l.id !== eligible.location_id && !actualLevels[l.id]);
  assert(another, "Expected a second stock location for negative-delta assertion.");
  const extraLevel = await inventory.createInventoryLevels({
    inventory_item_id: inventoryId,
    location_id: another.id,
    stocked_quantity: 7,
  });
  const initialStock = await stock();
  assert(initialStock[eligible.location_id]);
  const initialPayment = await payment();
  const expectedStock = (delta: number) => ({
    ...initialStock,
    [eligible.location_id]: [
      initialStock[eligible.location_id][0] + delta,
      initialStock[eligible.location_id][1],
    ],
  });
  assert.equal(typeof baseline.attempt_ref, "string");
  const input = {
    attempt_id: baseline.attempt_ref,
    item_id: item.id,
    quantity: 1,
    remaining: 3,
    reason: "Fixture acuse perdido",
  };
  const { attempt_id: _attempt, ...olderClient } = input;
  void _attempt;
  const unkeyed = await fetch(api + path, {
    method: "POST",
    headers,
    body: JSON.stringify(olderClient),
  });
  assert.equal(unkeyed.status, 400);
  assert.equal((await unkeyed.json()).code, "return_attempt_required");
  assert.deepEqual(await stock(), initialStock);
  assert.deepEqual(await payment(), initialPayment);

  let ackStatus: number | undefined;
  const proxy = createServer(async (request, response) => {
    if (request.method !== "POST" || request.url !== "/drop-ack") {
      response.statusCode = 404;
      response.end();
      return;
    }
    try {
      const upstream = await fetch(api + path, {
        method: "POST",
        headers,
        body: JSON.stringify(input),
        redirect: "manual",
      });
      await upstream.arrayBuffer();
      ackStatus = upstream.status;
    } finally {
      response.destroy();
    }
  });
  await new Promise<void>((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(0, "127.0.0.1", resolve);
  });
  const proxyAddress = proxy.address();
  assert(proxyAddress && typeof proxyAddress !== "string");
  try {
    await assert.rejects(
      fetch("http://127.0.0.1:" + proxyAddress.port + "/drop-ack", { method: "POST" }),
      TypeError,
    );
  } finally {
    proxy.close();
  }
  assert.equal(ackStatus, 200, "Upstream committed before the client lost the response.");
  const stale = await fetch(api + path, { method: "POST", headers, body: JSON.stringify(input) });
  assert.equal(stale.status, 200, "Identical payload must not create another receipt.");
  const recovered = await read();
  assert.equal(recovered.history.length, baseline.history.length + 1);
  assert.equal(recovered.lines.find((l) => l.id === item.id)?.remaining, 2);
  assert.deepEqual(await stock(), expectedStock(1));
  assert.deepEqual(await payment(), initialPayment);
  console.log(
    "PASS: authenticated checkout return, dropped HTTP acknowledgement; one received row, origin +1, other locations/reservations and payments unchanged.",
  );

  const original = await stale.json();
  const recoveredResponse = await fetch(api + path + "?attempt_id=" + input.attempt_id, {
    headers,
  });
  assert.equal(recoveredResponse.status, 200);
  assert.deepEqual((await recoveredResponse.json()).attempt, {
    state: "received",
    id: original.id,
  });
  const changed = await fetch(api + path, {
    method: "POST",
    headers,
    body: JSON.stringify({ ...input, remaining: 2 }),
  });
  assert.equal(changed.status, 409, "A known reference cannot take a different payload.");
  const again = await read();
  assert.equal(again.history.length, baseline.history.length + 1);
  assert.deepEqual(await stock(), expectedStock(1));
  assert.deepEqual(await payment(), initialPayment);
  console.log(
    "PASS: same reference is recovered without another receipt, even after refresh; changed payload returns 409.",
  );

  // In this disposable database only, simulate failure of the final ledger
  // update after the real workflow wrote stock. A received core row alone
  // must not lead to blind retries or accept a new key for the same line.
  const service = container.resolve<AdminReturnAttemptsService>(ADMIN_RETURN_ATTEMPTS);
  const [attempt] = await service.listAdminReturnAttempts({
    order_id: order.id,
    attempt_id: input.attempt_id,
  });
  assert.equal(attempt.receipt_id, original.id);
  await service.updateAdminReturnAttempts({ id: attempt.id, receipt_id: null });
  const uncertain = await fetch(api + path + "?attempt_id=" + input.attempt_id, { headers });
  assert.equal(uncertain.status, 200);
  const pending = await uncertain.json();
  assert.deepEqual(pending.attempt, { state: "pending" });
  assert(pending.pending_line_ids.includes(item.id));
  for (const body of [input, { ...input, attempt_id: randomUUID(), remaining: 2 }]) {
    const blocked = await fetch(api + path, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    assert.equal(blocked.status, 409);
  }
  assert.deepEqual(await stock(), expectedStock(1));
  assert.deepEqual(await payment(), initialPayment);
  await service.updateAdminReturnAttempts({ id: attempt.id, receipt_id: original.id });
  console.log(
    "PASS: an ambiguous final ledger write blocks both old and new attempts without touching stock or payments.",
  );

  const separate = await fetch(api + path, {
    method: "POST",
    headers,
    body: JSON.stringify({ ...input, attempt_id: randomUUID(), remaining: 2 }),
  });
  assert.equal(separate.status, 200);
  assert.notEqual((await separate.json()).id, original.id);
  assert.deepEqual(await stock(), expectedStock(2));
  assert.deepEqual(await payment(), initialPayment);
  console.log("PASS: a deliberate new receipt with a different reference remains possible.");

  // This extra location is just a control for this check. Other seller fixtures
  // later in the suite must not see a stock level belonging to another warehouse.
  await inventory.deleteInventoryLevels([extraLevel.id]);
  assert.equal((await stock())[another.id], undefined);
}
