# AgeStyles AG-309 — benchmark de catálogo (F0a)

Base exacta: ErnestoArtime/monorepo-agestyles @ ea77bef0e909fb402af0305181964de4e17e0468. Copiar `apps/commerce-api/benchmarks/catalog.mjs` al mismo path de un checkout. Node 24, sin dependencias nuevas, sin producción. El script usa el loader existente `apps/commerce-api/test/fixtures/relative-ts.mjs` y los dos imports domain desde sus fuentes en el workspace. En un checkout identifica HEAD por git rev-parse. BENCHMARK_SOURCE_SHA se utilizó exclusivamente para etiquetar la copia mínima exacta de las fuentes en el laboratorio sin .git.

## Ejecución manual (no gate CI)
```bash
node apps/commerce-api/benchmarks/catalog.mjs 1000 12 > resultado-1k.json
node apps/commerce-api/benchmarks/catalog.mjs 10000 12 > resultado-10k.json
```
Dos warmups descartados por escenario. Siempre mismo Node, hardware/profile, dataset y SHA. Medir sin otros trabajos concurrentes; 12 muestras p95 equivale al máximo, aumentarlas para resultados de integración. JSON de salida incluye muestras individuales, p50/p95, peticiones/bytes, RSS pico observado y hashes deterministas del resultado. La fixture usa 3 ofertas por producto, una región y 3 vendedores. Fixture, categorías, variantes, stock cero/positivo, precios y metadatos sintéticos. Las páginas mock JSON Response están preserializadas; el código de índice, filtrado, facetas y ranking ejecutado sí es fuente real. Cold limpia índice y hace fetch paginado de 100; 5 concurrentes deben compartir un build; hot prima cada escenario y verifica 0 fetch. Además se comprueban hash repetido, conteo y scope de vendedor.

## Límites/criterios
NO mide API HTTP, Medusa, Redis, PostgreSQL, AG-307 lectura de fechas de reingreso en BD ni latencias externas. RSS incluye fixture y procesos internos, no extrapolar a producción. Sin datos privados, sin API externa, sin VPS. Se ejecutó en VM compartida (ruido visible), no afirmar objetivos globales. Los JSON son medición real de código puro, no estimación. Fixture original sin data URI en benchmark repo-native, comparación con ejecución previa importada por data URI dio exactamente los mismos hashes de 7 escenarios para 1k y 10k. Los tiempos entre ejecuciones distintas no deben interpretarse como mejoras.

Referencia primera medición repo-native:
| productos | cold p50/p95 ms | 5 concurrentes total p50/p95 | hot p50/p95 ms | cold auto-fetch/bytes |
|---:|---:|---:|---:|---:|
| 1.000 | 141,49 / 218,63 | 125,45 / 238,23 | 10,10 / 32,69 | 42 / 1.680.169 |
| 10.000 | 742,00 / 949,79 | 1.042,99 / 1.327,43 | 104,85 / 237,74 | 402 / 16.894.649 |

No ejecutar stress en VPS. F0b debe repetir por HTTP en laboratorio disposable Postgres/Redis. Datos de referencia en `docs/performance-evidence/ag309/`. Se comprobó la identidad de los 10 archivos de fuente y pruebas con `main`; smoke de 100 productos × 10 muestras y 29 tests del catálogo/reingreso aprobados en copia aislada. No es un gate de tiempo en CI.

