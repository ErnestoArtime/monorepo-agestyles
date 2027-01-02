# AG-351 · Diagnóstico emparejado de JIT en Productos

**Resultado real, no activación:** PostgreSQL 17.12 efímero, CI [53299721526](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53299721526), job 165062614057, commit `d33422fa68386ee4bd43420abd26aa5418735e23`. Todas las etapas, incluidas AG351 y AG352 y el agregador, concluyeron correctamente. Sin datos reales, endpoint nuevo, cambio global de la BD, publicación ni OTA.

## Método

Mismo SQL de AG342, mismas semillas sintéticas independientes y analizadas, 300 y 1.000 productos, seis variantes y vendedores A/B; 10 pares alternos AB/BA por escenario, un calentamiento por brazo, tiempo wall-clock de la consulta sin SET ni asserts. Ambos brazos dentro de la misma transacción: configuración original `jit=on` y `set_config('jit','off',true)`. Timeout SQL 10 s y presupuesto del experimento 120 s. No se altera configuración global. Cada brazo compara todos los IDs con el oráculo JS, página de 40, count y duplicados; prueba adicional vendedor B y doble oferta propia. Se conservan exactamente los cuatro hashes de AG342 y se verifica la limpieza del borrador temporal.

Los valores p50/p95 siguen la convención de AG342 (quinta y décima muestra ordenada para N10). No es una estimación estadística de latencia de producción; no representa HTTP, precios/stock completos o hidratación de UI.

## Resultado

| Productos | Consulta         | p50 original → off (ms) | p95 original → off (ms) | Reducción p50 |
| --------: | ---------------- | ----------------------: | ----------------------: | ------------: |
|       300 | amplia           |            61,71 → 6,28 |            63,32 → 6,36 |         89,8% |
|       300 | Talla M pullover |            65,17 → 9,06 |            76,13 → 9,94 |         86,1% |
|     1.000 | amplia           |        1.093,26 → 15,14 |        1.156,57 → 21,46 |         98,6% |
|     1.000 | Talla M pullover |        1.116,13 → 23,60 |        1.365,40 → 27,16 |         97,9% |

Configuración real: llvmjit disponible; umbrales 100.000 de coste para JIT, 500.000 para inlining/optimización. El coste estimado raíz cruza 171.808,25 → 1.874.246,80. 300 productos activa generación de expresiones/deformación sin inlining/optimización; 1.000 activa ambas.

| Productos | Consulta  | EXPLAIN exec original |    JIT total | EXPLAIN exec off |
| --------: | --------- | --------------------: | -----------: | ---------------: |
|       300 | amplia    |             60,176 ms |    54,909 ms |         5,119 ms |
|       300 | selectiva |             76,035 ms |    66,689 ms |         8,687 ms |
|     1.000 | amplia    |          1.050,679 ms | 1.035,283 ms |        15,600 ms |
|     1.000 | selectiva |          1.143,785 ms | 1.118,280 ms |        24,780 ms |

En 1.000 amplia, solo optimización LLVM emplea 612,379 ms y emisión 383,587 ms. La rama off mantiene coste estimado y 70 nodos (no inferir equivalencia temporal por sumar nodos inclusivos). La compilación JIT explica la discontinuidad observada de AG342 en este SQL. No significa que desactivar JIT globalmente beneficie otras consultas. La única decisión futura admisible es acotar por transacción y medir de nuevo.

## Evidencia reproducible

- [postgres.json](./postgres.json): líneas exactas saneadas de las cuatro observaciones y 8 planes (gzip+base64 lossless); SHA256 `f52433e8ac288f0f37311cc4315d223bde5611db4414e673b2287bd6de57e050`. Para cada registro PLANS, `gunzipSync(Buffer.from(record.data.encoded, "base64"))`. Los planes guardan nodos/coste/filas/loops/buffers/JIT/tiempos sin relación, filtro, expresión, parámetros ni secretos.
- Local 5/5 tests, TS5.9.3 flags de API Node16 y strict/noImplicitReturns, Prettier3.10.1; PGlite0.6.4 PostgreSQL19 WASM con Knex3.2.10: rama JIT no disponible y rama emparejada simulada ambas conservaron IDs/count, B y duplicado. WASM sin JIT no mide efecto JIT: solo valida semántica y arnés.
- Normal CI conserva las 54 etapas existentes; tres etapas adicionales solo con marcador exacto de push principal `[probe AG351/352]`, sin ejecutar otros marcadores. No ejecutar de nuevo sin coordinación.

## Siguiente gate

No activar endpoint todavía. Completar contrato de AG326: filtros de stock/precio/venta, facetas y recuentos con universos correctos, grupo de variantes, orden estable español/numérico, selección/exportación y permisos; exacta hidratación sólo de la página y semántica desconocido ≠ 0. Medir 10k y comparativas HTTP/Graph contra el oráculo legado, precios calculados/región y roles. Probar que el cambio de sesión permanece acotado y no afecta otras consultas ni caché, y que el plan mantiene beneficio con contrato completo. Las cifras de este análisis son solo SQL IDs+count en 300/1k, no una mejora de pantalla ni backend completo.
