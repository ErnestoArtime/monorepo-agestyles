# Propuesta separada — cache temporal de fecha efectiva de novedad

AG-311 separado de AG-309. Base exacta ea77bef0. El patch únicamente introduce `catalogNoveltyComparator()`, una WeakMap local a cada ordenación de queryCatalog. Mantiene validación estricta de fecha, max de fecha de reingreso y primera publicación (fallback created_at), tie-break ID. No cambia cache de catálogo/seguridad, modelo, datos, SQL, recepción ni reglas AG306/307. No persiste fechas entre consultas.

29/29 pruebas originales de `storefront-catalog.test.mjs` y `catalog-restock.test.mjs` aprobadas en copia mínima exacta del candidato. 7 hashes de salida iguales en A/B, 20 muestras por implementación después de 3 warmups; orden alternado dentro de un mismo proceso Node24, fixture de 10k/30k ofertas/3 tiendas. A/B solo camino puro queryCatalog con arrays calentados, no route real ni DB ni cold build. `ab10k.json` registra muestras.

- Featured p50 78.46→51.86 ms (-33.9%), p95 86.94→56.70 (-34.8%).
- Newest p50 75.92→48.42 ms (-36.2%), p95 89.07→70.01 (-21.4%).
- El resto igual o mejor aproximadamente salvo no-match p50 +1.2%, errata p95 +4.9%; ruido/margen de ±5%, no proclamamos que mejore toda la API.
- WeakMap tiene memoria transitoria adicional por comparación; medir heap/RSS y tráfico HTTP en laboratorio real, sin extrapolar esta medida.

## Reproducción

En un clon local del repositorio (sin instalar dependencias nuevas), desde main que contiene el reproductor:

```bash
git worktree add --detach /tmp/agestyles-ab-base ea77bef0e909fb402af0305181964de4e17e0468
node apps/commerce-api/benchmarks/catalog-ab.mjs /tmp/agestyles-ab-base 10000 20 > ab10k.json
```

El candidato original fue `2595954ba86c5a8f25c478a129ca7ce52fbbcf68`. Para repetirlo exactamente, usar un worktree de ese commit y copiar únicamente el reproductor desde main a su misma ruta. El script informa ambas revisiones; carga los dos módulos reales con Node 24 y usa la misma fixture sintética. Los imports de dominio se resuelven a la copia candidata: las dos fuentes de dominio son idénticas en ambas revisiones originales. No comparar revisiones con cambios en esos imports sin revisar el resolver. Smoke ejecutado con las dos copias exactas, 100 productos, 10 muestras, 7 hashes iguales. No usar el VPS para estrés ni extrapolar a HTTP/BD. En el candidato final se añadió regresión de vigencia por consulta, fecha inválida y desempate; 30/30 pruebas locales. Sin despliegue ni cambios de producción.
