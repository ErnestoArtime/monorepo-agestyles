# Propuesta separada — cache temporal de fecha efectiva de novedad

AG-311 separado de AG-309. Base exacta ea77bef0. El patch únicamente introduce `catalogNoveltyComparator()`, una WeakMap local a cada ordenación de queryCatalog. Mantiene validación estricta de fecha, max de fecha de reingreso y primera publicación (fallback created_at), tie-break ID. No cambia cache de catálogo/seguridad, modelo, datos, SQL, recepción ni reglas AG306/307. No persiste fechas entre consultas.

29/29 pruebas originales de `storefront-catalog.test.mjs` y `catalog-restock.test.mjs` aprobadas en copia mínima exacta del candidato. 7 hashes de salida iguales en A/B, 20 muestras por implementación después de 3 warmups; orden alternado dentro de un mismo proceso Node24, fixture de 10k/30k ofertas/3 tiendas. A/B solo camino puro queryCatalog con arrays calentados, no route real ni DB ni cold build. `ab10k.json` registra muestras.

- Featured p50 78.46→51.86 ms (-33.9%), p95 86.94→56.70 (-34.8%).
- Newest p50 75.92→48.42 ms (-36.2%), p95 89.07→70.01 (-21.4%).
- El resto igual o mejor aproximadamente salvo no-match p50 +1.2%, errata p95 +4.9%; ruido/margen de ±5%, no proclamamos que mejore toda la API.
- WeakMap tiene memoria transitoria adicional por comparación; medir heap/RSS y tráfico HTTP en laboratorio real, sin extrapolar esta medida.

## Reproducción
Usar dos checkouts o copias exactas lado a lado `native-exact` y `native-candidate`. Copiar `novelty-comparator.patch` fuera y aplicar solo al candidato. Copiar `ab.mjs` a `native-exact/apps/commerce-api/benchmarks/ab.mjs`. Con Node24 ejecutar desde cualquier cwd:

```bash
node native-exact/apps/commerce-api/benchmarks/ab.mjs 10000 20 > ab10k.json
```

La prueba de laboratorio se ejecutó con `BENCHMARK_SOURCE_SHA=ea77bef0e909fb402af0305181964de4e17e0468` en copias mínimas, sin .git. Si entorno compartido no permite mismo perfil/rendimiento repetir 2–3 rondas. No publicar sin revisión, test completo, control de regresiones en AG306/307 e integración/disposable HTTP. En el candidato final se añadió una regresión de vigencia por consulta, fecha inválida y desempate; 30/30 pruebas locales. Sin despliegue ni cambios de producción.

