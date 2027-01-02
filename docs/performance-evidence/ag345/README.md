# AG-345 — scoped offer summaries: research only

**Not activated.** This is a synthetic experiment, not a new endpoint, Graph capability proof, database benchmark or UI improvement. Source dependencies are pinned to `0eb5655037085f9fb1e541d977f611371266fc46` (AG-333). Candidate sources live under evidence only; no production imports.

## Why

Inventory currently calls `/vendor/agestyles/discounts` to fetch all store offer summaries (including unpriced draft stock), even when loaded inventory is capped at 2,000 and `sales` is unused. The independent candidate verifies actor/member/seller ownership, inventory + offers permissions, and up to 2,000 unique exact item IDs. It queries ownership, then offers bounded to 100 requested IDs + 1, using the exact nested item relation. Missing count, ignored nested filter, foreign rows and duplicates fail closed. It distinguishes confirmed no-offer from unknown, applies product identity mask, and returns the own USD base price (not a ladder price or foreign explicit rule). It does not request sales or stock levels.

**Unverified:** real Medusa Graph nested-filter semantics, relation metadata count, exact variant/product and unpriced draft relation, price scope under the pinned schema. If the offer nested filter is ignored, no activation. No arbitrary SKU matching. Actual graph role and HTTP tests must precede any route. Do not reuse the current result for production or export; the caller's already-loaded stock is distinct.

## Measurement

Node v24.24.0, Linux x86_64, synthetic indexed Graph, 5 independent measured iterations per process (3 separate sizes); generated rows for 300/1,000/10,000 products × 6 variants, 10% draft without offers, first 2,000 requested where applicable. Legacy values computed with actual `summarizeOffers` and `unpricedDraftStock` pure rules; sales intentionally empty. New timing includes mocked Graph calls and pure projection, old excludes real Graph and discounts I/O. **Not latency of HTTP, SQL, UI, or production.** Raw timings vary from prior unformatted experiment and cannot be used as a service comparison. RSS includes fixture and both implementations.

| Products | Legacy bytes | Naive response + request | Compact response + request | Graph mock calls | Graph mock rows | Missing draft identity |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 300 | 208283 | 281515 | 183114 | 36 | 3420 | 180 |
| 1,000 | 700943 | 312747 | 203418 | 40 | 3796 | 204 |
| 10,000 | 7189143 | 312747 | 203418 | 40 | 3796 | 204 |

Compact encoding is only a serialization experiment: keyed offers by requested item ID, currency once, disjoint arrays for confirmed no-offer and unknown. JSON request body `{inventoryItemIds:[...]}` is included (28,822/32,022 bytes); JSON response only for legacy GET. No headers/compression. Compared with legacy broad output, compact total is -12.1%/-71.0%/-97.2%. The naive candidate is worse on 300 products; the 1k/10k comparison is **not equal full coverage**, because the selection remains capped. Exact priced offer values matched 1,620/1,796/1,796; missing draft identities above mean it is **not feature equivalent**. Candidate lacks legacy stock fields already separately loaded by Inventory. Internal fake Graph bytes 733482/814150/814150; not database traffic. Median mock compute old→candidate 6.43→14.98 ms, 21.07→31.37 ms, 158.95→37.40 ms (different coverage; no speed claim). Real Graph calls may be slower than the broad path.

Six isolated native fixture tests passed: roles/member/exact bounded IDs; no-offer/owned price and mask; ignored filter/foreign/missing metadata; duplicate links/offers and wrong price rule; cap and caller order; base USD amount/tier ambiguity. This proves only candidate behavior against a controlled port, not HTTP security. The benchmark uses the exact formatted candidate below.

## Reproduce

From a checkout containing the pinned commit, run `bash docs/performance-evidence/ag345/run.sh`. It makes a temporary fixture, copies the research prototype, obtains the three actual dependency sources via `git show`, and supplies a local fake MedusaError. No install, network, database, repository edits or CI gate. Raw sample JSON is emitted to stdout. Use Node 24.

| Evidence | SHA256 |
| --- | --- |
| prototype/src/lib/inventory-offer-summary.ts | 53a93b2b5f809e8d1798e9fa9c3006428e037deb0622541016026464ea97b146 |
| prototype/src/lib/inventory-offer-price.ts | 34ec171236dc3bec6ebfc88d84159ad7288ecb661d7049c5344d47ca8c7369ba |
| prototype/test/inventory-offer-summary.test.mjs | 0235032c2c4452725dc07aecce553c17dbd76ca7c1ccd1a4af2ef72c0e03677e |
| prototype/benchmarks/inventory-offer-summary.mjs | a1c174096ef20f6d3fa8e9d21a504c18f54a1e8bbe09e416b386681b853bdd42 |
| raw-300.json | 457ea47b8847175839e8e6534933127b969c6d060dd6632c033bdb2b970d0d6e |
| raw-1000.json | f9a6fc45d0f52480ca3c3534e7995f86b0cefbb2f45bb1e03645dac7e24914fb |
| raw-10000.json | 85ab789cfa368e740864f1423b2a727622fe9e794ccb7316aba65d082944ffb2 |

## Next gate (not implemented)

In disposable Medusa, verify actual ownership and nested filter for the two independent seller fixtures, exact count/order, missing/duplicate/foreign rejection, no sales read, base price under existing AG-320 USD+ladder fixture (read only), then exact draft identity via native item↔variant↔product and seller link, verified no offer + location level. If relation unavailable, draft remains unknown, leave legacy only and do not activate. Compare exact legacy/compact consumer results including unpriced draft identity and product masks before selecting this design. Any HTTP route needs server-derived authorization, 2-store role/negative tests, no-store, bounded input/body and no fallback on 403/network. No deployment/OTA.
