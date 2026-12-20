set -euo pipefail
cat > apps/commerce-api/scripts/prepare-cu-only.mjs <<'MJS'
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const sources = {
  seed: read("../src/scripts/seed.ts"),
  sellers: read("../../../tools/scripts/verify-multistore-memberships.mjs"),
  offers: read("../src/scripts/seed-lab-multistore-offers.ts"),
  checkout: read("./verify-mixed-checkout-buyer-ownership.mjs"),
  preflight: read("./verify-android-commerce-lab.mjs"),
};
const profile = {
  name: "cu-usd-ephemeral",
  origin: "http://127.0.0.1:19081",
  database: "agestyles_mercur_lab",
  isolated: true,
  initialRegions: 0,
  delivery: "manual_manual",
  payment: "pp_system_default",
  push: false,
  email: false,
  ota: false,
};
function replace(source, oldValue, newValue, count = 1) {
  assert.equal(source.split(oldValue).length - 1, count, "Seed drift: " + oldValue);
  return source.replaceAll(oldValue, () => newValue);
}
const eur = 'currency_code: "eur"';
const usd = 'currency_code: "usd"';

function plan(input, config) {
  assert.deepEqual(config, profile, "Fresh isolated fixture only");
  let seed = replace(
    input.seed,
    'const countries = ["gb", "de", "dk", "se", "fr", "es", "it"];',
    'const countries = ["cu"];',
  );
  seed = replace(
    seed,
    'name: "Europe",\n            ' + eur,
    'name: "Cuba LAB",\n            ' + usd,
    2,
  );
  seed = replace(
    seed,
    eur + ",\n          is_default: true,\n        },\n        {\n          " + usd,
    usd + ",\n          is_default: true,\n        },\n        {\n          " + eur,
  );
  seed = replace(seed, eur + ",\n          description:", usd + ",\n          description:");
  seed = replace(seed, "${sellerConfig.name} Europe", "${sellerConfig.name} Cuba LAB");
  const sellers = replace(input.sellers, eur, usd);
  let offers = replace(input.offers, eur, usd, 4);
  offers = replace(offers, 'country_code: "es"', 'country_code: "cu"', 2);
  offers = replace(offers, '"Madrid"', '"La Habana"');
  offers = replace(offers, "} Spain", "} Cuba LAB");
  offers = replace(offers, "The EUR region", "The USD region");
  let checkout = replace(input.checkout, 'currency_code === "eur"', 'currency_code === "usd"');
  checkout = replace(checkout, "seeded EUR", "seeded USD");
  checkout = replace(checkout, '"Madrid"', '"Playa"');
  checkout = replace(checkout, '"28001"', '"11300"');
  checkout = replace(checkout, 'country_code: "es"', 'country_code: "cu"');
  let preflight = replace(
    input.preflight,
    'region.currency_code === "eur"',
    'region.currency_code === "usd" && regions.length === 1 && region.countries?.some(c=>c.iso_2==="cu")',
  );
  preflight = replace(preflight, "EUR in Spain", "USD in Cuba");
  preflight = replace(
    preflight,
    "EUR/Spain shipping does not cover Cuba.",
    "CU shipping must be independently verified.",
  );
  return { seed, sellers, offers, checkout, preflight };
}


assert.equal(process.env.GITHUB_ACTIONS,"true");
assert.ok(["refs/heads/main","refs/heads/qa/ag-118-cu-http-20261213"].includes(process.env.GITHUB_REF));
assert.equal(process.env.GITHUB_REPOSITORY,"ErnestoArtime/monorepo-agestyles");
assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");
const mixed = plan(sources,profile);
mixed.preflight = replace(mixed.preflight,'get("/store/regions")','get("/store/regions", {fields:"id,currency_code,*countries"})');
mixed.preflight = replace(mixed.preflight,"Stop at unsent address: CU shipping must be independently verified.","CU catalog ready. Shipping verified separately.");
mixed.checkout = replace(mixed.checkout,'const ownedTracking =', "// The same checkout, both actual children; synthetic image, no other orders.\nconst adminEmail = \"qa-cu@agestyles.example\";\nconst { token: adminToken } = await expectStatus(\"/auth/user/emailpass\", {\n  method:\"POST\",body:{email:adminEmail,password:process.env.CU_ADMIN_PASSWORD}\n},200);\nassert(adminToken);\nconst setRate = (rate) => expectStatus(\"/admin/agestyles/exchange-rate\", {\n  method:\"POST\",token:adminToken, body:{rate,source:\"synthetic-cu-lab\"}\n},200);\nawait setRate(400);\nconst { default: sharp } = await import(\"sharp\");\nconst image = (await sharp({create:{width:200,height:100,channels:3,background:\"white\"}}).png().toBuffer()).toString(\"base64\");\nlet aggregate = 0;\nfor (const child of orders) {\n  const isA = child.seller_id === sellerA.id;\n  const currency = isA ? \"cup\" : \"usd\";\n  const expectedUsd = isA ? 154 : 58;\n  const orderPath = \"/store/orders/\" + child.id;\n  const { order } = await expectStatus(orderPath+\"?fields=id,total,currency_code\", {token:ownerToken},200);\n  assert.equal(order.id,child.id);\n  assert.equal(order.currency_code,\"usd\");\n  assert.equal(Number(order.total),expectedUsd,\"Expected quantity × offer price + local delivery\");\n  aggregate += Number(order.total);\n  const {settlement} = await expectStatus(orderPath+\"/settlement\", {\n    token:ownerToken,method:\"POST\",body:{currency}\n  },200);\n  if(isA){\n    assert.equal(Number(settlement.amount),expectedUsd*400);\n    await setRate(420);\n    const frozen = await expectStatus(orderPath+\"/settlement\",{token:ownerToken},200);\n    assert.deepEqual(frozen.settlement,settlement);\n  } else assert.equal(settlement,null);\n  const path = orderPath+\"/manual-payments\";\n  const body = {amount:isA?expectedUsd*400:expectedUsd,currency_code:currency,method:\"transfer\",seller_id:child.seller_id,reference:\"LAB-\"+randomUUID(),receipt_image_base64:image};\n  await expectStatus(path,{token:otherToken,method:\"POST\",body},404);\n  await expectStatus(path,{token:ownerToken,method:\"POST\",body:{...body,seller_id:isA?sellerB.id:sellerA.id}},400);\n  const {manual_payment:p} = await expectStatus(path,{token:ownerToken,method:\"POST\",body},201);\n  assert.equal(p.status,\"pending\");\n  assert.equal(p.order_id,child.id); assert.equal(p.seller_id,child.seller_id);\n  assert.equal(p.order_group_id,groupId); assert.equal(p.currency_code,currency);\n  assert.equal(Number(p.amount),body.amount);\n  const verify = () => expectStatus(\"/admin/manual-payments/\"+p.id+\"/verify\",{token:adminToken,method:\"POST\",body:{}},200);\n  const result = await verify();\n  assert.equal(result.manual_payment.status,\"verified\");\n  assert.equal(result.manual_payment.id,p.id);\n  assert.equal((await verify()).manual_payment.id,p.id);\n  const mine = await expectStatus(path,{token:ownerToken},200);\n  assert.equal(mine.count,1); assert.equal(mine.manual_payments[0].status,\"verified\");\n  console.log(\"PASS: verified the actual checkout child and isolated its receipt in\",currency);\n}\nassert.equal(aggregate,212);\nconsole.log(\"PASS: CU checkout 3×49 + 51 + 2×7 = 212 USD, one CUP proof frozen at 400 and one USD proof\");\n"+'\nconst ownedTracking =');
for(const [field, path] of Object.entries({
  seed:"../src/scripts/seed.ts", sellers:"../../../tools/scripts/verify-multistore-memberships.mjs",
  offers:"../src/scripts/seed-lab-multistore-offers.ts", checkout:"./verify-mixed-checkout-buyer-ownership.mjs",
  preflight:"./verify-android-commerce-lab.mjs"
})) writeFileSync(new URL(path,import.meta.url),mixed[field]);
MJS
node apps/commerce-api/scripts/prepare-cu-only.mjs
node --check apps/commerce-api/scripts/verify-mixed-checkout-buyer-ownership.mjs
