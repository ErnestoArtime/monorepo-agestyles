import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canReport,
  editableUntil,
  openReport,
  parsePage,
  parseReview,
  parseText,
  publicName,
} from "../src/lib/review-rules.ts";

test("a review is signed with the first name and one initial, and nothing else", () => {
  assert.equal(publicName("Marta", "Pérez López"), "Marta P.");
  assert.equal(publicName("  marta  Pérez ", "álvarez"), "Marta Á.");
  assert.equal(publicName("Marta", null), "Marta");
  assert.equal(publicName("Marta", "Pérez", true), "Comprador");
  // A deleted account has no name left; emails and phones are not names.
  for (const first of [null, "", "marta@example.com", "51234567", "a".repeat(40)])
    assert.equal(publicName(first, "Pérez"), "Comprador", String(first));
});

test("only a whole rating from 1 to 5 of something in an order is accepted", () => {
  const body = { order_id: "order_1A", reference: "product", reference_id: "prod_1A", rating: 4 };
  assert.deepEqual(parseReview(body), { ...body, comment: null, anonymous: false });
  assert.equal(parseReview({ ...body, comment: "  Bien\n\n\n\nhecho " }).comment, "Bien\n\nhecho");
  assert.equal(parseReview({ ...body, comment: "a".repeat(1000) }).comment.length, 1000);
  for (const rating of [0, 6, 4.5, "4", null, undefined])
    assert.throws(() => parseReview({ ...body, rating }), /nota de 1 a 5/, String(rating));
  assert.throws(() => parseReview({ ...body, comment: "a".repeat(1001) }), /máximo 1000/);
  assert.throws(() => parseReview({ ...body, comment: 3 }), /Comentario/);
  assert.throws(() => parseReview({ ...body, reference: "order" }), /sobre qué/);
  assert.throws(() => parseReview({ ...body, order_id: "1 or 1=1" }), /Pedido/);
  assert.throws(() => parseReview({ ...body, anonymous: "si" }), /nombre/);
  assert.throws(() => parseReview(null), /Pedido/);
});

test("it can be changed for 30 days", () => {
  assert.equal(
    editableUntil("2026-12-01T10:00:00Z").toISOString(),
    new Date("2026-12-31T10:00:00Z").toISOString(),
  );
});

test("a report stays open until the administration decides, and is made once", () => {
  const reported = { reported_at: "2026-12-02T00:00:00Z" };
  const decided = { ...reported, moderated_at: "2026-12-03T00:00:00Z" };
  assert.equal(openReport({}), false);
  assert.equal(canReport({}), true);
  assert.equal(openReport(reported), true);
  assert.equal(canReport(reported), false);
  assert.equal(openReport(decided), false);
  assert.equal(canReport(decided), false);
  // The buyer rewrote it after the decision: it is another text.
  assert.equal(canReport({ ...decided, edited_at: "2026-12-04T00:00:00Z" }), true);
});

test("reasons need some text and pages stay within bounds", () => {
  const reason = { min: 3, max: 500, missing: "Escribe el motivo." };
  assert.equal(parseText(" Insultos ", reason), "Insultos");
  assert.throws(() => parseText("  a ", reason), /motivo/);
  assert.throws(() => parseText(undefined, reason), /motivo/);
  assert.deepEqual(parsePage({}), { limit: 10, offset: 0 });
  assert.deepEqual(parsePage({ limit: "900", offset: "-5" }), { limit: 50, offset: 0 });
  assert.deepEqual(parsePage({ limit: "0", offset: "20" }), { limit: 1, offset: 20 });
});
