import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { registerHooks } from "node:module";
import "../../apps/commerce-api/test/fixtures/relative-ts.mjs";
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@agestyles/domain/product-list")
      return {
        url: new URL("../../packages/domain/src/product-list.ts", import.meta.url).href,
        shortCircuit: true,
      };
    return next(specifier, context);
  },
});
const {
  compactFixture,
  graphCompactReference,
  assembleCompactCommercial,
  projectionQueries,
  projectCompactDiagnostic,
  compactReadSource,
} = await import("../../apps/commerce-api/src/lib/seller-product-compact-probe.ts");
const { projectProductExport } =
  await import("../../apps/commerce-api/src/lib/seller-product-page.ts");
const { compactSessionScope } =
  await import("../../apps/commerce-api/src/lib/seller-product-read-session.ts");
const { selectProductCommercialCandidates } =
  await import("../../apps/commerce-api/src/lib/seller-product-commercial-candidates.ts");
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
const bytes = (x) => Buffer.byteLength(JSON.stringify(x));
const rights = { products: "manage", offers: "manage", inventory: "manage" };
const queries = [
  ...projectionQueries,
  { q: "PULLÓVER M", sort: "stock", stock: "out" },
  { q: "pantalones", kind: "pantalon", sort: "price" },
  { category: "cat0", option: "xl", status: "draft", stock: "unpriced", sort: "price" },
  { category: "cat1", q: "calzado", sort: "stock" },
  { q: "A-SKU-1-1", option: "xl", stock: "low", sort: "price" },
  { q: "B-SKU", sort: "price", status: "archived" },
  { q: "Camiséta", stock: "sale", sort: "stock", limit: "3", offset: "6" },
  { q: "Ázul Talla XXL", sort: "name", status: "published" },
  { category: "cat0", kind: "pantalon", option: "unknown", sort: "new" },
  { status: "all", sort: "name", limit: "40", offset: "40" },
];
const reports = [];
for (const n of [300, 1000, 10000])
  for (const seller of ["A", "B"]) {
    const fixture = compactFixture(n, seller);
    // Force numeric and accent ties in equal-date entries, with unknown stock and labels.
    for (let k = 0; k < Math.min(12, fixture.graph.length); k++) {
      const p = fixture.graph[k];
      p.title = ["Árbol 2", "Arbol 10", "Camiseta 1", "Camiseta 10", "Camiseta 2", "Pantalón 2"][
        k % 6
      ];
      p.created_at = "2026-12-01T00:00:00.000Z";
    }
    const data = graphCompactReference(fixture.graph, fixture.ownGraph, fixture.authors, seller);
    const originalInput = {
      ...fixture,
      currency: "usd",
      nativeDraftVariantIds: new Set(),
      complete: true,
    };
    const allFacts = assembleCompactCommercial(data, seller, originalInput);
    const allSource = compactReadSource(data, seller, allFacts.variants, allFacts.commercial);
    const identity = {
      ...rights,
      sellerId: seller,
      memberId: "lab",
      membershipId: "lab-membership",
      regionId: "region",
      currency: "usd",
      channelId: "sales-channel",
      permissionsEnforced: true,
    };
    const scope = compactSessionScope(data, identity);
    const out = [];
    for (const query of queries) {
      const t0 = performance.now();
      const a = await projectCompactDiagnostic(
        data,
        seller,
        query,
        allFacts.variants,
        allFacts.commercial,
        rights,
      );
      const fullMs = performance.now() - t0;
      const candidateStart = performance.now();
      const candidate = await selectProductCommercialCandidates(data, query);
      const candidateMs = performance.now() - candidateStart;
      const selected = new Set(candidate.ids);
      const dataSubset = candidate.data;
      const commercialInput = {
        publicRows: fixture.publicRows.filter((o) => selected.has(o.product_id)),
        privateRows: fixture.privateRows.filter((o) => selected.has(o.product_id)),
        ownGraph: fixture.ownGraph.filter((o) => selected.has(o.product_id)),
        sales: fixture.sales.filter((o) => selected.has(o.product_id)),
        currency: "usd",
        nativeDraftVariantIds: new Set(),
        complete: true,
      };
      const t1 = performance.now();
      const restricted = assembleCompactCommercial(dataSubset, seller, commercialInput);
      const b = await projectCompactDiagnostic(
        data,
        seller,
        query,
        restricted.variants,
        restricted.commercial,
        rights,
      );
      const restrictedMs = performance.now() - t1;
      assert.deepEqual(a, b, "candidate facts changed exact shared page");
      let exportCount = null;
      if (query.offset === undefined && query.limit === undefined) {
        const expected = await projectProductExport(scope, query, allSource);
        const subSource = compactReadSource(
          data,
          seller,
          restricted.variants,
          restricted.commercial,
        );
        const actual = await projectProductExport(scope, query, subSource);
        assert.deepEqual(actual, expected);
        exportCount = actual.count;
        if (actual.rows.length > 0) {
          const ids = actual.rows.slice(0, 3).map((r) => r.product.id);
          assert.deepEqual(
            await projectProductExport(scope, query, subSource, ids),
            await projectProductExport(scope, query, allSource, ids),
          );
        }
      }
      out.push({
        query,
        visible: data.length,
        candidateProducts: selected.size,
        productReduction: 1 - selected.size / data.length,
        allPublic: fixture.publicRows.length,
        candidatePublic: commercialInput.publicRows.length,
        allPrivate: fixture.privateRows.length,
        candidatePrivate: commercialInput.privateRows.length,
        fullCommercialBytes: bytes({
          publicRows: fixture.publicRows,
          privateRows: fixture.privateRows,
          ownGraph: fixture.ownGraph,
          sales: fixture.sales,
        }),
        candidateCommercialBytes: bytes({
          publicRows: commercialInput.publicRows,
          privateRows: commercialInput.privateRows,
          ownGraph: commercialInput.ownGraph,
          sales: commercialInput.sales,
        }),
        candidateMs,
        fullMs,
        restrictedMs,
        pageCount: a.count,
        exportCount,
        pageHash: hash(a),
      });
    }
    reports.push({ n, seller, visible: data.length, queries: out });
  }
console.log(
  JSON.stringify(
    {
      runtime: process.version,
      method:
        "exact shared JS product-list + AG357 projection; deterministic synthetic commercial fixtures, no actual DB or Medusa calls, no causal speed claim",
      reports,
    },
    null,
    2,
  ),
);
