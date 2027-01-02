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

## Resultado real de la sonda desechable, 2027-01-02 UTC

[CI53277810862](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53277810862), SHA `3bb0b3cff95587f224f3fba91e5e467c5fc4ed75`, job `164993324574`, intento1: step26 success, agregador AG347=success (AG342/348 también success, AG340 failure; por ello job general failure). Los cuatro blobs de AG347 coinciden exactamente con el candidato comprobado localmente. Todos los escenarios de las tres escalas pasaron: la sonda emite el marcador sólo al terminar todas las transacciones y aserciones de paridad con JS. Confirmó clonación mediante `LIKE INCLUDING ALL` y conteos de índices válidos equivalentes; no se registraron los conteos exactos de índices. Los writes son sólo a pg_temp; `ON COMMIT DROP` tras la transacción y rollback ante error. No se copiaron filas públicas. 

**Evidencia incompleta por truncamiento de línea en GitHub**: el marcador `AGESTYLES_STOCK_SCALE_EVIDENCE` es una única línea JSON y se cortó en 65505 caracteres. Guardamos exactamente el fragmento recibido en `raw-truncated.txt` (no es JSON válido). Se recuperan completos los 6 escenarios de 300 productos por vendedor y las 3 muestras de all-a para 1,000 productos por vendedor. Las duraciones de 10,000 no están visibles; sólo podemos afirmar paridad según éxito de la sonda, no el tiempo. No se vuelve a ejecutar por falta de logging; para futuras mediciones emitir un marcador por escenario o artifact JSON.

Medianas de 3 parejas observadas en PostgreSQL desechable (mismo entorno y cobertura, 5 SQL individuales vs 1 consulta JSON con CTE compartida):

| 300 prod/vendedor · escenario | Registros casados | 5 consultas ms | 1 consulta ms | Reducción |
| --- | ---: | ---: | ---: | ---: |
| all-a | 1980 | 27.96 | 10.15 | 63.7% |
| all-b-page2 | 1980 | 27.50 | 10.10 | 63.3% |
| stock-empty | 465 | 26.81 | 9.35 | 65.1% |
| unknown | 180 | 26.76 | 9.78 | 63.5% |
| exact-sku | 2 | 17.13 | 6.26 | 63.5% |
| foreign-sku | 0 | 15.96 | 6.07 | 62.0% |
| 1,000 prod/vendedor · all-a | 6600 | 70.34 | 26.87 | 61.8% |

Planes completos 300: ejecución EXPLAIN old **sólo página** 5.013/4.970/4.331/4.010/1.818/1.543ms y combinado **página + agregados** 10.766/10.714/9.828/9.733/6.333/5.891ms; no comparar esas dos duraciones como equivalentes. El combinado hitó 238 bloques locales en estos seis planes; sin local reads/writes ni temp read/write en ellos. El predicado SKU extranjero devuelve 0; unknown 180 no es stock cero. La comparación de tiempos anterior es la ejecución completa de 5 frente a 1, no plan individual.

Conclusión: la CTE compartida reduce significativamente viajes y cómputo de **la misma proyección de stock** para escenarios observables de 300 y 1k, pero falta evidencia de latencia completa del inventario HTTP antiguo y paridad de producto/offer/draft, precios, nombres, búsqueda/facetas y Excel. No activar ruta ni sustituir UI. Conservar lectura pública/privada y roles; pruebas reales dos tiendas antes de cualquier endpoint. Sin despliegue, OTA ni índices de producción.
