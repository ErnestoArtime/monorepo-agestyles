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
