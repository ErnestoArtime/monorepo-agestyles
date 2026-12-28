import assert from "node:assert/strict";
import { test } from "node:test";
import { sameContactAddress, deliveryErrors } from "../src/lib/delivery-validation.ts";

const address = {
  firstName: "Ana",
  lastName: "Prueba",
  address: "Calle 17 e/ 10 y 12",
  city: "Plaza de la Revolución",
  phone: "+53 5555 0100",
};
const municipality = (value: string) => value === "Plaza de la Revolución";

test("labels the invalid email and every incomplete delivery field", () => {
  const result = deliveryErrors(
    "correo-incompleto",
    { ...address, lastName: " ", city: "Otro", phone: "" },
    address,
    true,
    municipality,
  );
  assert.equal(result.first, "email");
  assert.match(result.emailError ?? "", /correo válido/);
  assert.deepEqual(Object.keys(result.shippingErrors), ["lastName", "city", "phone"]);
  assert.deepEqual(result.billingErrors, {});
});

test("focuses the first unresolved delivery field, then the separate billing field", () => {
  const billing = { ...address, address: "" };
  const initial = deliveryErrors(
    "ana@example.test",
    { ...address, city: "" },
    billing,
    false,
    municipality,
  );
  assert.equal(initial.first, "shipping-city");
  const corrected = deliveryErrors("ana@example.test", address, billing, false, municipality);
  assert.deepEqual(corrected.shippingErrors, {});
  assert.equal(corrected.first, "billing-address");
  assert.equal(
    deliveryErrors(" ana@example.test ", address, billing, true, municipality).first,
    undefined,
  );
});

test("same street can have distinct recipients, billing phones or postal codes", () => {
  const home = {
    first_name: "Ana",
    last_name: "Sol",
    address_1: "Calle 1",
    city: "Playa",
    phone: "123",
  };
  assert.ok(sameContactAddress(home, { ...home, first_name: " ana ", postal_code: null }));
  for (const changes of [{ last_name: "Vega" }, { phone: "456" }, { postal_code: "100" }]) {
    assert.equal(sameContactAddress(home, { ...home, ...changes }), false);
  }
});

test("picking the order up asks for a name and a phone, not for an address", () => {
  const nobody = { firstName: "", lastName: "", address: "", city: "", phone: "" };
  const missing = deliveryErrors("ana@example.test", nobody, nobody, false, municipality, true);
  assert.deepEqual(Object.keys(missing.shippingErrors), ["firstName", "lastName", "phone"]);
  assert.deepEqual(missing.billingErrors, {});
  const ana = { ...address, address: "", city: "" };
  assert.equal(
    deliveryErrors("ana@example.test", ana, ana, true, municipality, true).first,
    undefined,
  );
});
