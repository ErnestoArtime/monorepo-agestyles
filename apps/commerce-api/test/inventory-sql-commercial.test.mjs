import assert from "node:assert/strict";
import test from "node:test";
import "./fixtures/relative-ts.mjs";
const { sqlOwnedBasePrice, commercialSql } = await import("../src/lib/inventory-sql-commercial.ts");
const base = {
  id: "p",
  offer_id: "o",
  amount: "40.00",
  currency_code: "usd",
  min_quantity: null,
  max_quantity: null,
  price_rules: [{ attribute: "offer_id", value: "o" }],
};
test("USD base excludes ladder and EUR; foreign rule and duplicates fail partial", () => {
  assert.deepEqual(
    sqlOwnedBasePrice([
      base,
      { ...base, id: "tier", amount: 36, min_quantity: 3 },
      { ...base, id: "eur", amount: 49, currency_code: "eur" },
    ]),
    { price: 40, complete: true },
  );
  assert.deepEqual(
    sqlOwnedBasePrice([
      {
        ...base,
        id: "wrong",
        amount: 999,
        price_rules: [{ attribute: "offer_id", value: "other" }],
      },
      base,
    ]),
    { price: 40, complete: false },
  );
  assert.deepEqual(sqlOwnedBasePrice([base, { ...base, id: "other" }]), {
    price: null,
    complete: false,
  });
  assert.equal(sqlOwnedBasePrice([base, base]).complete, false);
  assert.equal(sqlOwnedBasePrice([{ ...base, amount: "" }]).complete, false);
  assert.deepEqual(sqlOwnedBasePrice([]), { price: null, complete: true });
});
test("price and activity exact seller/item scoped; no actor/private movement field", () => {
  assert.match(commercialSql.prices, /o.seller_id=:seller/);
  assert.match(commercialSql.prices, /l.inventory_item_id=:item/);
  assert.match(commercialSql.prices, /offer_offer_pricing_price/);
  assert.match(commercialSql.movement, /m.seller_id=:seller/);
  assert.match(commercialSql.movement, /m.inventory_item_id=:item/);
  assert.match(commercialSql.movement, /created_at>=:from/);
  assert.match(commercialSql.movement, /created_at<=:to/);
  assert.doesNotMatch(commercialSql.movement, /actor_email|actor_id|reason/);
});
