# AG-347 — SQL stock scale experiment (not activated)

AG341 confirmed the real generated link tables and existing indexes on a tiny fixture (2 items per store); it did not demonstrate improvement. AG347 is an optional experiment, not an endpoint or runtime path. The measured statements use the same existing stock CTE in five separate read queries versus one JSON statement sharing a single CTE. Integrity checks still scan all owned links/levels, while exact SKU selection applies after scoped relations and before stock filters/facets/totals/page. No fuzzy product search, price, offer identity, Excel or HTTP; no claim of full feature parity.

- Guard `AGESTYLES_INVENTORY_SQL_SCALE_PROBE=true`, disposable CI flag, localhost port 15472 and exact lab DB name. Default false. One-shot coordinated experimental runner; normal AG325 unchanged.
- Clone the five allowlisted real tables with `CREATE TEMP TABLE ... LIKE public ... INCLUDING ALL ON COMMIT DROP`; verify schema and counts of valid indexes on each clone. Generate synthetic rows into pg_temp only; no actual rows copied and no public table writes. Rebuild clone transaction per scale. Statement timeout 15s. `ANALYZE` only temp tables; rollback/commit drops them. SELECT/EXPLAIN only during measurement.
- 300/1000/10000 products × 6 items per seller, two sellers (3,600/12,000/120,000 item rows total). Both warehouses, no level (unknown), zero/low/available, reservation, foreign-level and soft-deleted level. Independent JS expected stock excludes foreign/deleted. 6 scenarios (all, second page in other seller, empty warehouse, unknown, exact SKU, foreign SKU); order, total, states, facets, exact duplicate checks and page match across both alternatives.
- Three measured pairs per scenario after warm-up with alternating order. Logs raw sample durations (5 round trips vs 1), EXPLAIN plans old page and combined; plan node/row counts and root local/temp buffer blocks, no SKU/identifiers/conditions. Not API/HTTP latency. Do not extrapolate to VPS without actual data/distribution. Candidate is only preferred if results are equal and timings show a robust improvement, else keep as negative research.

## Local verification before CI

Node 24.24.0, PGlite 0.6.4 (PostgreSQL WASM) and Knex 3.2.10 in temporary local environment; synthetic minimized schema with observed columns/types/index semantics. No app dependency installed. **Only semantic/parser proof; no server performance timing claim.** Exact candidate after formatting: 300 products ×6×2, 6 scenarios ×3 repeated pairs, both query strategies equal independent JS expected. Results: 1980 all A, 1980 all B page2, 465 empty in warehouse 1, 180 unknown, 2 exact SKU, 0 foreign SKU. `public.inventory_item` remained 0 and `to_regclass('pg_temp.inventory_item')` null after commit. Native tests 3/3 (source scoping, semantic reference, synthetic scale caps), TypeScript virtual exact Node16/ES2021 strictNullChecks (dependency stubs) 0 diagnostics, Prettier. The actual PostgreSQL runner and 1k/10k measurements are pending.

Source hashes (SHA256):

- inventory-stock-scale.ts b587fa8e05eb058eeb9686fcb8a5d0f6e4ffae748c02454bc874d80f31aa4e19
- verify-inventory-stock-scale.ts 593e318927c4189ac8643efb0492d4cb794fa361c9331422587ac296f81e9d75
- inventory-stock-scale.test.mjs f55055ff5446f960d80416d2f096eb2618e3976ca744555ddc27ef05c7a96453

The isolated runner uses verified application schema, realistic indexes, synthetic insert only to pg_temp. A schema change, mismatch, timeout, unexpected SQL error or permission failure must fail the optional diagnostic; leave route inactive. No production migration/OTA.
