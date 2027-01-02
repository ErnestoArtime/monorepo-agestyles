/** Manual AG326 synthetic projection, no server/network. Does not measure DB/HTTP or UI. */
import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { projectProductPage } from "../src/lib/seller-product-page.ts";
const samples = 10;
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const stats = (xs) => {
  const sorted = [...xs].sort((a, b) => a - b);
  return {
    p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
  };
};
const cases = [];
for (const size of [300, 1000, 10000]) {
  const products = [],
    variants = [],
    commercial = [];
  for (let n = 0; n < size; n++) {
    const id = "p" + String(n).padStart(5, "0");
    const p = {
      id,
      title: `${["Pantalón", "Camiseta", "Calzado"][n % 3]} Modelo ${n}`,
      status: "published",
      created_at: new Date(Date.UTC(2026, 0, 1) + n * 1e4).toISOString(),
      thumbnail: "https://example.invalid/" + id + ".webp",
      categories: [{ id: "c" + (n % 3), name: ["Ropa", "Camisetas", "Zapatos"][n % 3] }],
      variants: [],
    };
    for (let j = 0; j < 6; j++) {
      const variantId = id + "v" + j;
      const sku = id + "-sku-" + j;
      p.variants.push({ id: variantId, title: ["S", "M", "L", "XL", "XXL", "XXXL"][j], sku: null });
      variants.push({
        sellerId: "sA",
        productId: id,
        variantId,
        sku,
        available: (n + j) % 9,
        publicPrice: { amount: 10 + (n % 100), currency_code: "usd", from: false },
      });
    }
    commercial.push({
      sellerId: "sA",
      productId: id,
      price: { amount: 10 + (n % 100), currency_code: "usd", from: false },
    });
    products.push(p);
  }
  const source = { products, variants, commercial, complete: true };
  const scope = {
    sellerId: "sA",
    memberId: "mA",
    permissionsEnforced: true,
    products: "view",
    offers: "view",
    inventory: "view",
    visibleProductIds: new Set(products.map((p) => p.id)),
    masterSkuVerifiedIds: new Set(),
  };
  const query = { sort: "name", limit: "40", q: "" };
  const baseline = await projectProductPage(scope, query, source);
  const h = hash(baseline),
    times = [];
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    const result = await projectProductPage(scope, query, source);
    times.push(performance.now() - start);
    if (hash(result) !== h) throw Error("Non-deterministic result");
  }
  cases.push({
    size,
    variants: variants.length,
    samples,
    sourceProductsBytes: Buffer.byteLength(JSON.stringify(products)),
    projectedPageBytes: Buffer.byteLength(JSON.stringify(baseline)),
    count: baseline.count,
    returned: baseline.rows.length,
    hash: h,
    ms: stats(times),
    rawMs: times,
  });
}
console.log(
  JSON.stringify(
    {
      node: process.version,
      scope:
        "synthetic JS source only; no DB, HTTP, rendering or production; sourceProductsBytes is product-only reference not prior wire payload",
      cases,
    },
    null,
    2,
  ),
);
