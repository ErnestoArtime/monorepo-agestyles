import assert from "node:assert/strict";
import { test } from "node:test";

const { deliveryNoteProblem } = await import("../src/lib/delivery-note-rules.ts");

test("la nota de entrega es un texto de hasta 300 caracteres", () => {
  for (const body of [
    undefined,
    {},
    { metadata: null },
    { metadata: { agent_code: "ABC123" } },
    { metadata: { delivery_note: "" } },
    { metadata: { delivery_note: "a".repeat(300) } },
  ])
    assert.equal(deliveryNoteProblem(body), null);
  assert.match(deliveryNoteProblem({ metadata: { delivery_note: "a".repeat(301) } }), /300/);
  assert.match(deliveryNoteProblem({ metadata: { delivery_note: { x: 1 } } }), /texto/);
});
