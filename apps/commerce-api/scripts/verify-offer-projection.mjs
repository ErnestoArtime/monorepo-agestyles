import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";

// AG-317: read-only projection comparison on the existing disposable CI API.
// The candidate must preserve both pricing context and inventory computed by Mercur.
const base = process.env.EXPO_PUBLIC_MEDUSA_URL;
const key = process.env.EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY;
assert.equal(process.env.AGESTYLES_CI_DISPOSABLE, "true", "Only disposable CI data");
assert.equal(base, "http://127.0.0.1:19081", "Only the disposable loopback API");
assert(key?.startsWith("pk_"), "Disposable publishable key required");

const wideFields = "+in_stock,+calculated_price,*seller";
const narrowFields =
  "id,seller_id,product_id,variant_id,seller.id,seller.name,product_variant.price_set.id,prices.amount,prices.currency_code,prices.min_quantity,calculated_price,in_stock";

const normalized = (value) =>
  Array.isArray(value)
    ? value.map(normalized)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((field) => [field, normalized(value[field])]),
        )
      : value;
const hash = (value) =>
  createHash("sha256")
    .update(JSON.stringify(normalized(value)))
    .digest("hex");

// Exactly the data consumed by the AgeStyles catalog, plus the dependency of calculated_price.
function publicContract(offer) {
  return {
    id: offer.id,
    seller_id: offer.seller_id,
    variant_id: offer.variant_id,
    product_id: offer.product_id,
    seller: offer.seller == null ? offer.seller : { id: offer.seller.id, name: offer.seller.name },
    price_set_id: offer.product_variant?.price_set?.id,
    in_stock: offer.in_stock,
    inventory_quantity: offer.inventory_quantity,
    calculated_price: offer.calculated_price,
    prices: offer.prices?.map(({ amount, currency_code, min_quantity }) => ({
      amount,
      currency_code,
      min_quantity,
    })),
  };
}

async function read(path) {
  const start = performance.now();
  const response = await fetch(base + path, {
    headers: { "x-publishable-api-key": key, accept: "application/json" },
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  assert(response.ok, "Disposable GET failed: HTTP " + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  return {
    data: JSON.parse(bytes.toString("utf8")),
    bytes: bytes.length,
    ms: performance.now() - start,
  };
}

const { data: regionData } = await read("/store/regions?limit=20");
const eur = regionData.regions?.find((region) => region.currency_code === "eur");
assert(eur?.id, "Seeded EUR region required");
const regions = [eur, ...regionData.regions.filter((region) => region.id !== eur.id).slice(0, 2)];
const { data: sellerData } = await read("/store/sellers?fields=id,handle,name&limit=100");
const a2 = sellerData.sellers?.find((seller) => seller.handle === "agestyles-lab-a2");
const b2 = sellerData.sellers?.find((seller) => seller.handle === "agestyles-lab-b2");
assert(a2?.id && b2?.id, "Both approved multi-store lab fixtures required");

const comparisons = [];
async function compare(region, label, filters = {}, offset = 0, limit = 100) {
  const q = {
    region_id: region.id,
    offset: String(offset),
    limit: String(limit),
    order: "id",
    ...filters,
  };
  const request = (fields) => read("/store/offers?" + new URLSearchParams({ ...q, fields }));
  // Reverse the ordering for every other scope, reducing warm-cache bias without a load test.
  const reverse = comparisons.length % 2 !== 0;
  const first = await request(reverse ? narrowFields : wideFields);
  const second = await request(reverse ? wideFields : narrowFields);
  const [wide, narrow] = reverse ? [second, first] : [first, second];
  assert(
    Array.isArray(wide.data.offers) && Array.isArray(narrow.data.offers),
    "Offer arrays required",
  );
  const before = wide.data.offers.map(publicContract);
  const after = narrow.data.offers.map(publicContract);
  assert.equal(hash(before), hash(after), "Projection lost public fields in " + label);
  assert.equal(wide.data.offset, narrow.data.offset, "Offset changed in " + label);
  assert.equal(wide.data.limit, narrow.data.limit, "Limit changed in " + label);
  if (filters.seller_id) {
    assert(
      before.every((offer) => offer.seller_id === filters.seller_id),
      "Seller filter leaked",
    );
  }
  const observed = {
    rows: before.length,
    computed: before.filter((offer) => offer.calculated_price != null).length,
    priced: before.filter((offer) => offer.price_set_id).length,
    available: before.filter((offer) => offer.in_stock === true).length,
    soldOut: before.filter((offer) => offer.in_stock === false).length,
    unknownStock: before.filter((offer) => typeof offer.in_stock !== "boolean").length,
    quantityLadders: before.filter((offer) =>
      offer.prices?.some((price) => Number(price.min_quantity) > 1),
    ).length,
  };
  comparisons.push({
    regionCurrency: region.currency_code,
    scope: label,
    offset,
    observed,
    publicHash: hash(before),
    wide: { bytes: wide.bytes, ms: Math.round(wide.ms), count: wide.data.count },
    narrow: { bytes: narrow.bytes, ms: Math.round(narrow.ms), count: narrow.data.count },
  });
  return wide.data.offers;
}

const common = await compare(eur, "global");
assert(common.length, "Global lab catalog is empty");
await compare(eur, "global page two", {}, 100);
const offersA2 = await compare(eur, "A2", { seller_id: a2.id });
const offersB2 = await compare(eur, "B2", { seller_id: b2.id });
const expected = [
  {
    row: offersA2.find((offer) => offer.sku === "AGESTYLES-LAB-A2-COMMON-01"),
    seller: a2,
    expectedPrice: 49,
    stock: true,
  },
  {
    row: offersA2.find((offer) => offer.sku === "AGESTYLES-LAB-A2-RESTOCK-01"),
    seller: a2,
    expectedPrice: 51,
    stock: false,
  },
  {
    row: offersB2.find((offer) => offer.sku === "AGESTYLES-LAB-B2-COMMON-02"),
    seller: b2,
    expectedPrice: 51,
    stock: true,
  },
];
for (const { row, seller, expectedPrice, stock } of expected) {
  assert(row?.id && row.product_variant?.price_set?.id, "A seeded offer or price set is missing");
  assert.equal(row.seller_id, seller.id);
  assert.equal(row.seller?.name, seller.name);
  assert.equal(row.in_stock, stock);
  assert.equal(row.calculated_price?.currency_code, "eur");
  assert.equal(Number(row.calculated_price?.calculated_amount), expectedPrice);
}
// Exact shared product scope verifies two distinct sellers/variant prices for one product.
const productId = expected[0].row.product_id;
const sameProduct = await compare(eur, "common product", { product_id: productId });
assert(sameProduct.some((offer) => offer.seller_id === a2.id));
assert(sameProduct.some((offer) => offer.seller_id === b2.id));
for (const region of regions.slice(1)) {
  await compare(region, "A2 other region", { seller_id: a2.id });
  await compare(region, "B2 other region", { seller_id: b2.id });
}

const bytes = (side) => comparisons.reduce((sum, row) => sum + row[side].bytes, 0);
assert(
  bytes("narrow") < bytes("wide"),
  "Narrow projection did not reduce observed uncompressed bytes",
);
console.log(
  JSON.stringify(
    {
      comparisons,
      wideBytes: bytes("wide"),
      narrowBytes: bytes("narrow"),
      testedRegionCurrencies: regions.map((region) => region.currency_code),
      limitation:
        "Observed disposable seed only; no production, no mutation, no global runtime benchmark. Unknown stock, quantity ladders and additional currencies are only covered if observed above.",
    },
    null,
    2,
  ),
);
console.log("PASS: exact wide/narrow public offer projection on the existing disposable lab");
