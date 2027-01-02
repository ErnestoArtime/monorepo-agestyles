# AG-357 · Lectura directa Mercur y sesión versionada Productos

Diagnóstico aislado. Sin ruta en producción, caché persistente, migración ni OTA. Continuación de AG353, sincronizada con AG355 (roles Android sin APK) y AG356 (Inventario).

## Fuente pública exacta

Paquetes fijados `@mercurjs/core@2.4.1`, `@medusajs/medusa@2.22.3`, `@medusajs/framework@2.22.3` (fuente oficial consultada en sus paquetes npm). Mercur exporta `api/utils/list-offers.isOfferVisibleInStore`, `api/store/offers/helpers.wrapOffersWithCalculatedPrices` y `wrapOffersWithInventoryQuantityForSalesChannel` por subruta wildcard. No se reimplementa el cálculo de Medusa: agrupa sets y utiliza offer_id exactos; ofertas hermanas se aíslan. Contexto anónimo público: región/currency explícitos y canal único asociado a clave publicable verificada (incluida revocación), sin actor miembro/categoría de cliente ni token en logs. Graph por vendedor y productos visibles exactos, metadatos count/offset, lotes acotados, identidad/duplicados estrictos, visibilidad fijada de vendedor/producto. Se compara al HTTP real la identidad oferta/variante/SKU/price-set, IDs de precio, importes/moneda y qty/in_stock. La prueba USD/ladder/sale reutiliza la vida temporal oficial AG320, no introduce precios reales ni simula pedido de cantidad 3; se verifica el precio público de cantidad normal con escalera presente.

## Sesión y exportación

- Versión SHA256 sobre identidad de vendedor, miembro y vínculo, derechos, región/moneda/canal y fuente comercial/estructural visible canonizada; rol enmascarado no revela cambios de precio/stock ocultos vía versión. observedAt independiente. No mantener caché compartida ni entre usuarios. La sesión es un objeto efímero del diagnóstico: prepara el contrato AG326 una vez, reutiliza mapas autorizados para consultas y copia resultados. Otra petición con versión distinta debe refrescar, nunca mezclar offsets. No se pretende que este objeto resuelva por sí solo lecturas HTTP repetidas por pulsación.
- Filtros/facetas/orden/recuentos/unknown≠0 siguen la proyección AG326/353. La página conserva máximo40. Exportación explícita requiere derechos de ofertas e inventario y fuente privada completa; selección filtrada o catálogo entero (incluye archivados, como `loadStoreCatalog`). No se utiliza precio de oferta público/rebajado para la columna CSV de precio base. Hidratación sólo IDs exactos y variantes autorizadas; página sólo thumbnail, export descripción y opciones reales. Si identidad/título/variante cambió durante hidratación, no afirmar export exacto. Formato CSV probado contra el formateador real existente de Negocio, sin alterar ese cliente.
- Sin invalidación fiable no se reutiliza un snapshot persistente. La lectura en una petición nueva debería generar versión nueva a partir de fuente actual y rechazar páginas obsoletas. Antes de plantear una ruta a usuarios aún se debe demostrar coste frío real y concurrencia, coherencia de fuentes ante mutaciones, autorización completa y política de actualización; ninguna acción de escritura se autoriza por una versión de lista.

## Evidencia local previa a CI real

24/24 tests de AG326/342/351/353/357, incluyendo clave/moneda/canal, Graph incompleto y duplicados, IDs de precio aunque importe igual, 85 filas en tres páginas sin duplicados, versión estable ante reorder, rechazo stale/permisos, exportación privada exacta y archivados, hidratación y comparación del CSV real. TypeScript5.9.3 Node16 exacto y strict/noImplicitReturns; script con firmas fijadas y stubs. Prettier3.10.1.

Knex3.2.10/PGlite0.6.4 PostgreSQL19 WASM, semilla temporal AG342 ampliada hasta 10k: **108 hashes** de consulta coinciden con proyección AG326 y con el prototipo anterior sin preparación. Hechos comerciales de escala son sintéticos, no se ejecutó Medusa para miles de ofertas. No inferir p95 de las 18 consultas heterogéneas.

| Fixture | Visibles | SQL ms | Ensamblaje ms | Versión/build ms | Preparación ms | Fuente sesión JSON B | Máx consulta ms | Catálogo exportable |
| ------- | -------: | -----: | ------------: | ---------------: | -------------: | -------------------: | --------------: | ------------------: |
| 300 A   |      173 |   30,2 |           3,9 |             10,1 |            2,5 |              339.775 |            13,0 |                 173 |
| 300 B   |      174 |   18,3 |           2,3 |              4,1 |            0,9 |              341.202 |             6,0 |                 174 |
| 1k A    |      577 |   45,8 |          10,2 |             13,3 |            2,6 |            1.138.932 |            13,4 |                 577 |
| 1k B    |      577 |   55,1 |          10,8 |             13,4 |            3,0 |            1.136.991 |            15,1 |                 577 |
| 10k A   |    5.774 |  420,2 |         189,3 |            179,6 |           49,5 |           11.661.145 |           103,8 |               5.774 |
| 10k B   |    5.775 |  389,0 |         124,6 |            127,2 |           23,3 |           11.652.929 |           109,7 |               5.775 |

No medir porcentaje de reducción de memoria de una aplicación: JSON source bytes no equivale a heap. Raw `postgres-wasm.json` conserva bytes SQL/HTTP sintéticos, muestras query y memoria del proceso acumulada sin GC controlado. En 10k heap después de consultas 165,9/439,1 MiB, mezcla fixtures/wasm/GC, no coste incremental de una sesión. Confirma que no procede una caché ilimitada por usuario. Aislar y limitar lectura, medir cold/real y revisar representación antes de activar.

## Gate real compartido pendiente

Mismo laboratorio CI: AG355 role, AG356 compacto, AG320 USD temporal y AG331 sesión/directo incluida prueba nativa de borrador, 300/1k/10k SQL temporal. La comparación actual HTTP y helper cubre pocos productos de los vendedores sintéticos, no 10k reales. Cada etapa opt-in y agregador estricto; las etapas previas obligatorias permanecen intactas. No publicar nada.

## Resultado real · CI compartido 2 ene 2027 UTC

Commit `b0ad434cbc902e1f3c5fc28c05641ce260329ec5`, [CI53309839686](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53309839686), job165094275638. **Todos los controles obligatorios pasaron**; el resultado global es failure **únicamente por AG355 role**. El agregador estricto informó `AG-355 role=failure; AG-356 inventory=success; AG-356/357 USD=success; AG-356/357 product=success`. No confundir la conclusión aparente de los pasos continue-on-error con su outcome. AG357 USD y Productos pasaron realmente.

### Helper Commerce directo real

A2/B2 EUR: 4/2 ofertas exactas en identidad, SKU, price-set, IDs calculado/original, importe/currency, qty/in_stock contra HTTP; una Graph lectura cada una, 3.343/1.659 B de Graph, un enriquecimiento 11,40/7,36 ms. Directo completo48,46/31,21 ms (contexto12,86/6,21 ms). Son fixtures diminutos; no comparar como A/B global de velocidad ni atribuir reducción de backend sin costo completo.

Nueve escenarios adicionales AG320: EUR49 estable, USD40 escalera presente, EUR0 stock, otro vendedor EUR independiente y USD sin precio, USD35 rebaja/tier, EUR sin cambios durante rebaja, otro vendedor sin cambios y EUR restaurado. Los nueve hashes del contrato directo coinciden exactamente con HTTP; restauración EUR coincide con el inicial. Directo18,89–58,91 ms por observación; la escalera está presente y se respeta el cálculo de cantidad normal, no es una prueba de checkout a cantidad3. El borrador nativo autorizado oficialmente con stock3 y sin oferta/precio público se comprobó unpriced y share nulo en Productos; su ciclo de limpieza pertenece a AG356/354.

### Sesión real de catálogo pequeño

| Vendedor | Productos | SQL compacto ms / B | Sesión fuente JSON B | Build / prepare ms | Export Graph / HTTP ms | Productos/variantes export |
| -------- | --------: | ------------------: | -------------------: | -----------------: | ---------------------: | -------------------------: |
| A2       |        15 |       11,24 / 8.284 |               25.523 |        0,59 / 0,19 |          38,24 / 50,88 |                    15 / 75 |
| B2       |        12 |        6,59 / 7.348 |               23.248 |        0,21 / 0,09 |          25,53 / 50,73 |                    12 / 72 |

36 consultas de sesión exactas (18 por vendedor), versión Graph/HTTP igual, 27 precios de presentación exactos frente a legado, stock completo2/0 y desconocido vs parcial2/1. Hidratación thumbnail sólo página15/12 y payload catálogo privado Graph/HTTP exacto (descripción, variantes/opciones, SKU enmascarado y base USD privada). JIT local restaurado on misma conexión. Comercio privado/HTTP reutilizado del oráculo del mismo diagnóstico; 2 HTTP adicionales por vendedor de contexto miembro y export, 21.494/20.580 B. No es un endpoint ni un coste completo de tráfico real.

### Escala PostgreSQL real, hechos comerciales sintéticos

| Fixture | Visibles |         SQL ms / B | Ensamblaje ms | Build / prepare ms | Máx consulta ms | Export catálogo |
| ------- | -------: | -----------------: | ------------: | -----------------: | --------------: | --------------: |
| 300 A   |      173 |     11,77 / 80.198 |          2,28 |        3,55 / 0,97 |            4,31 |             173 |
| 300 B   |      174 |     10,75 / 80.585 |          1,98 |        2,96 / 0,69 |            3,30 |             174 |
| 1k A    |      577 |    25,52 / 269.759 |          6,89 |        9,56 / 1,51 |            9,25 |             577 |
| 1k B    |      577 |    26,47 / 269.654 |          3,91 |        8,65 / 1,64 |            7,62 |             577 |
| 10k A   |    5.774 | 236,51 / 2.795.277 |         91,73 |     110,18 / 25,85 |           67,11 |           5.774 |
| 10k B   |    5.775 | 237,21 / 2.796.078 |         96,04 |     106,23 / 28,95 |           67,61 |           5.775 |

108/108 hashes exactos frente a PGlite, versión obsoleta rechazada en los seis conjuntos, export todo catálogo incluye archivados. 10k A/B fuente sesión JSON11,66/11,65 MB; sólo insumos comerciales sintéticos8,27 MB por vendedor. Medición de preparación distinta de consulta reutilizada (18 consultas heterogéneas, no p95). Antes de incluir el costo real Medusa, la preparación 10k SQL+ensamblaje+versión+prepare suma464,27/468,43 ms. RSS acumulada después de consultas 767,8/947,0 MB y heap367,3/655,2 MB (incluye proceso/fixtures previos/GC; **no** memoria incremental de una sesión ni del servidor DB). No se permite caché por usuario ilimitada. La escala no probó 10k cálculos reales de ofertas.

[postgres.json](./postgres.json) conserva registros JSON saneados de los logs exactos, SHA256 `160b494696a0d590468093ff260c5740cfe557f19899f9d874c655ea7c368b00`. Sólo AG355 falló en agregado; no afirmar CI global verde. Siguiente: prueba real de ruta versionada bajo guardia efímera con membresía/roles exactos, versión/actualizaciones entre páginas, filtro/export, costes e invalidación. No activar frontend, producción ni OTA.
