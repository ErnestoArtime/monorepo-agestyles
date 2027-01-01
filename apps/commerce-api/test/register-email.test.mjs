import assert from "node:assert/strict";
import test from "node:test";
import { isEmail } from "../src/lib/register-email.ts";

test("only a complete address may register an access", () => {
  for (const email of ["ana@tienda.com", " ana@tienda.cu ", "a.b+c@sub.tienda.com"])
    assert.equal(isEmail(email), true, email);
  for (const email of ["sin-arroba", "a@", "@b.com", "a@b", "a b@c.com", "", null, 5])
    assert.equal(isEmail(email), false, String(email));
});
