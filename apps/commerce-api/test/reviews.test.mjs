import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@mercurjs/core/workflows")
      return {
        shortCircuit: true,
        url: `data:text/javascript,${["create", "update", "respond"]
          .map((name) => `export const ${name}ReviewWorkflow=(s)=>s.workflow("${name}")`)
          .join(";")}`,
      };
    if (specifier.endsWith("/review-details"))
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const AGESTYLES_REVIEW_DETAILS_MODULE='details'",
      };
    if (/^\.\.?\//.test(specifier) && context.parentURL?.includes("/commerce-api/src/"))
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const { moderateReview, orderReviews, replyToReview, reportReview, saveReview } =
  await import("../src/lib/reviews.ts");
hooks.deregister();

/** One delivered order of cus_1 in sel_1 with one product, and Mercur's module in memory. */
function world({ delivered = true, createdAt = new Date() } = {}) {
  const reviews = [];
  const notices = [];
  const runs = [];
  const queues = new Map();
  const order = {
    id: "order_1",
    customer_id: "cus_1",
    seller: { id: "sel_1", name: "Tienda Sol" },
    items: [{ id: "item_1", product_id: "prod_1", title: "Camisa", quantity: 2 }],
    fulfillments: [
      {
        id: "ful_1",
        packed_at: createdAt,
        shipped_at: createdAt,
        delivered_at: delivered ? createdAt : null,
        items: [{ line_item_id: "item_1", quantity: 2 }],
      },
    ],
  };
  const workflows = {
    create({ reference, reference_id, rating, customer_note, customer_id, order_id }) {
      assert.ok(!reviews.some((r) => r.reference === reference), "Mercur refuses a second one");
      const id = `rev_${reviews.length + 1}`;
      reviews.push({
        id,
        reference,
        rating,
        customer_note,
        seller_note: null,
        status: "pending",
        created_at: createdAt,
        customer_id,
        first_name: "Marta",
        last_name: "Pérez",
        order_id,
        seller_id: "sel_1",
        seller_name: "Tienda Sol",
        product_id: reference === "product" ? reference_id : null,
        total: 1,
      });
      return { id };
    },
    update: ({ id, ...data }) => Object.assign(find(id), data),
    respond: ({ id, seller_note }) => Object.assign(find(id), { seller_note }),
  };
  const find = (id) => reviews.find((review) => review.id === id);
  const services = {
    [Modules.LOCKING]: {
      execute(key, run) {
        const turn = (queues.get(key) ?? Promise.resolve()).then(run);
        queues.set(
          key,
          turn.catch(() => undefined),
        );
        return turn;
      },
    },
    [ContainerRegistrationKeys.QUERY]: {
      graph: async ({ entity, filters }) => ({
        data:
          entity === "customer"
            ? [{ first_name: "Marta", last_name: "Pérez" }]
            : order.id === filters.id && order.customer_id === filters.customer_id
              ? [order]
              : [],
      }),
    },
    [ContainerRegistrationKeys.PG_CONNECTION]: {
      raw: async (_sql, b) => ({
        rows: reviews
          .filter(
            (r) =>
              (!b.orderId || (r.order_id === b.orderId && r.customer_id === b.customerId)) &&
              (!(b.id ?? b.reviewId) || r.id === (b.id ?? b.reviewId)) &&
              (!b.sellerId || r.seller_id === b.sellerId),
          )
          .map((r) => ({ ...r })),
      }),
    },
    details: { save: async (id, data) => void Object.assign(find(id), data) },
    seller: {
      listSellerMembers: async () => [{ member_id: "mem_1", seller_id: "sel_1", is_owner: true }],
    },
    agestylesNotifications: { notify: async (notice) => void notices.push(notice) },
  };
  const scope = {
    resolve: (key) => services[key],
    workflow: (name) => ({
      run: async ({ input }) => {
        runs.push(name);
        return { result: workflows[name](input) };
      },
    }),
  };
  return { scope, reviews, notices, runs };
}
const product = { order_id: "order_1", reference: "product", reference_id: "prod_1", rating: 5 };

test("only the buyer of a delivered order writes, and only about what it had", async () => {
  const { scope, reviews } = world();
  await assert.rejects(saveReview(scope, "cus_2", product), /Pedido no encontrado/);
  await assert.rejects(orderReviews(scope, "cus_2", "order_1"), /Pedido no encontrado/);
  await assert.rejects(
    saveReview(scope, "cus_1", { ...product, reference_id: "prod_2" }),
    /no está en tu pedido/,
  );
  const waiting = world({ delivered: false });
  await assert.rejects(saveReview(waiting.scope, "cus_1", product), /esté entregado/);
  assert.equal(reviews.length + waiting.reviews.length, 0);
});

test("two taps leave one review and one notice; later it is edited", async () => {
  const { scope, reviews, notices, runs } = world();
  const saved = await Promise.all([1, 2].map(() => saveReview(scope, "cus_1", product)));
  assert.equal(reviews.length, 1);
  assert.equal(saved[0].id, saved[1].id);
  assert.equal(reviews[0].status, "published");
  assert.equal(reviews[0].edited_at, undefined, "the repeated tap is not an edit");
  assert.equal(notices.length, 1);
  assert.equal(notices[0].params.product, "Camisa");

  await saveReview(scope, "cus_1", { ...product, rating: 3, anonymous: true });
  assert.deepEqual([reviews[0].rating, reviews[0].anonymous], [3, true]);
  assert.ok(reviews[0].edited_at);
  assert.equal(notices.length, 1);
  assert.equal(runs.filter((name) => name === "create").length, 1);

  await saveReview(scope, "cus_1", { ...product, reference: "seller", reference_id: "sel_1" });
  const { targets, signature } = await orderReviews(scope, "cus_1", "order_1");
  assert.equal(signature, "Marta P.");
  assert.deepEqual(
    targets.map(({ id, review }) => [id, review.rating]),
    [
      ["prod_1", 3],
      ["sel_1", 5],
    ],
  );
});

test("a review interrupted before being published is finished by the next attempt", async () => {
  const { scope, reviews, notices } = world();
  const { workflow } = scope;
  scope.workflow = (name) => {
    if (name === "update") throw new Error("se cortó");
    return workflow(name);
  };
  await assert.rejects(saveReview(scope, "cus_1", product), /se cortó/);
  assert.equal(reviews[0].status, "pending");
  assert.equal((await orderReviews(scope, "cus_1", "order_1")).targets[0].review, null);
  scope.workflow = workflow;
  await saveReview(scope, "cus_1", product);
  assert.deepEqual([reviews.length, reviews[0].status, notices.length], [1, "published", 1]);
});

test("after 30 days it can no longer be changed", async () => {
  const { scope, reviews } = world({ createdAt: new Date(Date.now() - 31 * 86_400_000) });
  await saveReview(scope, "cus_1", product);
  await assert.rejects(saveReview(scope, "cus_1", { ...product, rating: 1 }), /30 días/);
  assert.equal(reviews[0].rating, 5);
});

test("the store answers and reports its own reviews; only the administration hides them", async () => {
  const { scope, reviews, notices } = world();
  const { id } = await saveReview(scope, "cus_1", product);
  await assert.rejects(replyToReview(scope, "sel_2", id, { reply: "Hola" }), /no encontrada/);
  await assert.rejects(reportReview(scope, "sel_2", id, { reason: "Spam" }), /no encontrada/);
  await assert.rejects(replyToReview(scope, "sel_1", id, { reply: " " }), /Escribe la respuesta/);

  await Promise.all([1, 2].map(() => replyToReview(scope, "sel_1", id, { reply: "Gracias" })));
  const answered = await replyToReview(scope, "sel_1", id, { reply: "Muchas gracias" });
  assert.equal(answered.reply, "Muchas gracias");
  assert.equal(notices.filter(({ event_code }) => event_code === "review_replied").length, 1);

  const reported = await reportReview(scope, "sel_1", id, { reason: "Insultos" });
  assert.equal(reported.reported, true);
  assert.equal(reviews[0].status, "published", "a report hides nothing by itself");
  assert.equal("order_id" in reported || "customer_id" in reported, false);

  await assert.rejects(moderateReview(scope, "user_1", id, { action: "hide" }), /motivo/);
  const hidden = await moderateReview(scope, "user_1", id, { action: "hide", reason: "Insultos" });
  assert.deepEqual([hidden.hidden, hidden.reported], [true, false]);
  await assert.rejects(replyToReview(scope, "sel_1", id, { reply: "Otra" }), /ocultado/);
  const own = (await orderReviews(scope, "cus_1", "order_1")).targets[0].review;
  assert.equal(own.hidden_reason, "Insultos");
  // Writing again does not bring it back.
  await saveReview(scope, "cus_1", { ...product, rating: 1 });
  assert.equal(reviews[0].status, "rejected");
  await moderateReview(scope, "user_1", id, { action: "show", reason: "Ya no insulta" });
  assert.equal(reviews[0].status, "published");
});
