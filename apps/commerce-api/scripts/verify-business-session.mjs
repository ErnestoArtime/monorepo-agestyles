import assert from "node:assert/strict";
const base = process.env.EXPO_PUBLIC_MEDUSA_URL;
assert.equal(base, "http://127.0.0.1:19081");
assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true");
const password = process.env.AGESTYLES_LAB_SEEDED_PASSWORD;
assert(password);
async function call(path, body, token, status = 200) {
  const response = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, status, path);
  return response.json();
}
const { token } = await call("/auth/member/emailpass", { email: "seller@mercur.dev", password });
const path = "/business-session/member/";
await call(path + "start", {}, null, 401);
await call("/business-session/user/start", {}, token, 401);
const grant = await call(path + "start", {}, token);
assert(grant.proof && grant.device);
await call("/business-session/user/renew", grant, null, 401);
const renewed = await call(path + "renew", grant);
assert(renewed.token && renewed.proof !== grant.proof);
await call("/vendor/sellers?limit=1", undefined, renewed.token);
await call(path + "start", {}, renewed.token, 401);
await call(path + "renew", grant, null, 401);
const next = { ...grant, proof: renewed.proof };
await call(path + "end", next);
await call(path + "renew", next, null, 401);
console.log("PASS: seller device login, role separation, rotation and logout");
