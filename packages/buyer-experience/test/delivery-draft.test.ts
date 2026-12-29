import assert from "node:assert/strict";
import { test } from "node:test";
import { createDeliveryDrafts } from "../src/lib/delivery-draft.ts";

const memory = () => {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => void data.set(key, value),
    removeItem: async (key: string) => void data.delete(key),
  };
};
const draft = {
  cartId: "cart_1",
  email: "ana@example.test",
  address: {
    firstName: "Ana",
    lastName: "",
    address: "",
    city: "",
    postalCode: "",
    countryCode: "",
    phone: "",
  },
  wanted: { all: "delivery" as const, byStore: {} },
  note: "",
};

test("the draft is only for its cart and disappears when it is forgotten", async () => {
  const drafts = createDeliveryDrafts(memory());
  await drafts.save(draft);
  assert.deepEqual(await drafts.read("cart_1"), draft);
  assert.equal(await drafts.read("cart_2"), null);
  await drafts.forget();
  assert.equal(await drafts.read("cart_1"), null);
});

test("damaged or blocked storage never stops the purchase", async () => {
  const storage = memory();
  storage.data.set("agestyles:delivery-draft", "{");
  assert.equal(await createDeliveryDrafts(storage).read("cart_1"), null);
  const blocked = createDeliveryDrafts({
    ...storage,
    setItem: () => Promise.reject(new Error("full")),
  });
  await blocked.save(draft);
});
