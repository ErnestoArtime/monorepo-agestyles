import assert from "node:assert/strict";
import { test } from "node:test";
import { quoteFromLocation } from "../src/lib/delivery-quote.ts";

test("an absent fixed tariff never becomes free delivery", async () => {
  const quote = (fixed_amount) =>
    quoteFromLocation({
      delivery: { by_location: { loc: { mode: "fixed", tariff: {}, origin: null } } },
      locationId: "loc",
      optionData: { fixed_amount },
      address: null,
    });
  for (const invalid of [null, undefined, "", "   ", false, -1, [], Infinity]) {
    assert.deepEqual(await quote(invalid), { ok: false, reason: "no_price" });
  }
  for (const valid of [0, "0", "2.5"]) {
    assert.deepEqual(await quote(valid), { ok: true, amount: Number(valid), detail: null });
  }
});
