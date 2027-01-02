# AG-338 · Inventario: comparación de carga y búsqueda a escala sintética

## Decisión

**No activar el lector Graph actual en la interfaz.** La proyección reduce los bytes de una hipotética página HTTP, pero aumenta el trabajo interno en los escenarios de propietario y repite todas las lecturas por cada filtro escrito. No es una mejora de latencia demostrada ni una arquitectura de búsqueda escalable. En 1.000 productos el lector sí corrige la incompletitud de la carga antigua; con 10.000 ambos caminos siguen siendo parciales (60.000 ítems reales del fixture).

## Reproducción

Fuentes exactas de `0eb5655037085f9fb1e541d977f611371266fc46` (lista y SHA blob en `summary.json`); Node 24.24.0, TypeScript 5.9.3, fflate 0.8.2, AMD EPYC 9V74. Script `apps/business-app/benchmarks/inventory-reader.mjs`. Cada uno de los 12 workers aislados ejecutó un calentamiento y 5 muestras medidas de carga + filtro SKU, más prueba de SKU al final fuera del cap e intersección de texto/talla/almacén/stock. Los fixtures contienen 6 variantes por producto, 10% borradores con enlace nativo y el resto ítems de oferta Mercur sin variante nativa; cantidades, almacenes, stock agotado, faltantes unknown y precios sintéticos. Sin datos privados ni red/DB/navegador.

Desde checkout con dependencias existentes:

```sh
pnpm --filter @agestyles/business-app exec node benchmarks/inventory-reader.mjs > raw.json
```

Se verifican los blobs antes del benchmark. Para reproducir sin checkout se admite sólo un fichero JSON de los 11 textos exactos en el orden de `versions` (`AG_INVENTORY_SOURCES_FILE`), verificando sus SHA blob. `AG_INVENTORY_TYPESCRIPT` y `AG_INVENTORY_FFLATE` permiten ruta al paquete existente; `AG_INVENTORY_SAMPLES` de 3 a 15 (defecto 5). Cada worker se ejecuta secuencialmente con GC expuesto. El script ejecutado fue el formateado final (SHA256 `218099c12f9e54b950654ade66056aae8b9c52ab559b42cb5cf90b9afbfec5e6`). Raw original SHA256 `0f40add8accafa47e6c7210a14e4ceccc92dad8a79b0ba4a1af0121602c8742c` (269455 bytes), corrida terminada 2027-01-02 08:24:30Z. Archivo descompuesto sin perder valores en `summary.json` y `worker-00.json` a `worker-11.json` por legibilidad. Reconstrucción desde directorio de evidencia:

```sh
node -e 'const fs=require("node:fs"); const s=require("./summary.json"); s.results=Array.from({length:12},(_,i)=>require("./worker-"+String(i).padStart(2,"0")+".json")); fs.writeFileSync("raw.json",JSON.stringify(s,null,2)+"\n")'
sha256sum raw.json
```

### Propietario (5 muestras; p50 wall JS)

| Productos (ítems) | Legado / Graph íntegro       | HTTP legado / Graph interno calls | Legado JSON / Graph lógico / pág. hipotética | Carga inicial ms legado → Graph | Filtro ya cargado ms legado → Graph | RSS high-water MiB legado → Graph |
| ----------------- | ---------------------------- | --------------------------------- | -------------------------------------------- | ------------------------------- | ----------------------------------- | --------------------------------- |
| 300 (1800)        | Sí / Sí                      | 23 / 43                           | 703.180 / 1.196.113 / 133.457 B              | 49,98 → 67,33                   | 4,92 → 54,57                        | 182,91 → 194,35                   |
| 1000 (6000)       | Parcial 2000 / Sí 6000       | 32 / 124                          | 1.637.893 / 3.985.511 / 133.481 B            | 126,03 → 237,31                 | 8,21 → 162,99                       | 180,93 → 298,26                   |
| 10000 (60000)     | Parcial 2000 / parcial 20000 | 42 / 416                          | 8.536.112 / 13.934.802 / 133.537 B           | 231,13 → 808,39                 | 4,45 → 602,12                       | 338,95 → 466,43                   |

P95 inicial empírico (máx de 5): 114,10→117,84; 172,56→409,08; 383,33→916,89 ms. CPU p50 inicial 94,22→98,20; 187,71→410,23; 368,95→1255,31 ms. Las lecturas internas incluyen la comprobación de membresía. **No confundir Graph lógico con tráfico de usuario**: son tamaños de objetos JSON del mock, no red interna real. El tamaño de página es la serialización de la proyección inerte, sin sobre de futura ruta HTTP. CPU/wall incluyen medición JSON y adaptación in-memory; RSS high-water incluye fixture, runtime, calentamiento y consultas previas del worker, no memoria del teléfono/servidor.

En 300 propietario coinciden totales exactos, grupos y página, facetas, desglose, intersección de filtros (24 registros) y tabla leída desde Excel real del **SKU seleccionado con precio**, usando el mismo helper existente. Es una prueba de selección completa de un SKU, **no** del futuro endpoint de exportación global. En 1000 el SKU final no se devuelve en legado (cap 2000) y sí en lector completo; la intersección devuelve 25 parcial vs 76 global. En 10000 el SKU final no se devuelve en ninguno; intersección 25/253 son ambos parciales. No comparar totales parciales con completos.

### Rol inventario sin producto ni ofertas

En 300 stock físico/reservado/disponible coincide, pero la identidad/facetas/Excel **no**: el código antiguo consulta fallback público y llega a usar nombres ligados que el lector enmascara deliberadamente; intersección 24→0. No asumir paridad ni reactivar visibilidad por SKU. Se requiere fuente pública verificable separada si la política autoriza esos nombres. En 1k/10k los caps tampoco coinciden. Los datos completos de este rol y raw de cada worker están en los artefactos.

## Siguiente corte recomendado

1. **Prueba real de PostgreSQL desechable:** confirmar nombres de tablas/columnas de enlaces seller-item y seller-warehouse, niveles, índices, soft deletes; `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` de SELECT parametrizado y limitado por tenant en fixture A2/B2. Comparar IDs/stock/totales exactos a las rutas previas/lector, sin migración ni escrituras en producción.
2. **Prefiltro seguro y agregación:** CTE de artículos propios y almacenes permitidos, niveles filtrados con left join para preserve missing/unknown; agregaciones de stocks por estado antes de límite. Filtro SKU ASCII explícito puede reducir candidatos sólo si se demuestra no falso negativo en codificación/alias; texto/atributos exactos mantienen reglas de dominio, sin segunda semántica duplicada. No usar primera página como fuente de totales globales. Obtener sólo metadatos requeridos, hidratar thumbnail exacto de grupos devueltos; no reconsultar todos los productos en cada tecla.
3. **Legado precio:** `/vendor/agestyles/discounts` trae 1.800/6.000/60.000 registros (210.539/701.759/7.017.735 B sintéticos) aunque inventario esté limitado a 2.000. Evaluar consulta de ofertas por item IDs propios sólo de los artículos cargados, con relación exacta y permisos; probar Graph/SQL scoped en DB real desechable primero. Mantener endpoint existente para otros usos, comprobar el coste de la petición secuencial añadida y no perder oferta/draft/Excel.
4. **Escala en runner:** 300+ filas sintéticas en DB desechable (en tablas temporales compatibles con schema o mediante fixture oficial, documentar alcance), comparar consulta vieja/optimizaciones y EXPLAIN. Evitar carga de VPS. No crear índices/migraciones productivos sin evidencia real y aprobación separada.
5. **Ruta/UI/Excel:** sólo después de alcance exacto y ganancia cuantificada, versión de respuesta/no-store, 403/red nunca se convierten en fallback, partial explícito, actividad 30 días con fuente comprobada, selección global exportada una vez sin concatenar páginas cambiantes; UI opt-in desactivada por defecto. Si se propone snapshot temporal por actor, requiere llave actor+membership+seller+permisos y revision/invalidation de stock/catalog/offer con TTL, límites y pruebas de mutación; sin caché compartida o stale-write. No está implementado ni medido este snapshot.
