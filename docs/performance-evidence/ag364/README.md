# AG-364 · Reducir hechos comerciales por consulta, sin perder facetas ni totales

## Resultado local reproducible

`node tools/performance/seller-product-commercial-candidates-bench.mjs` con Node24, fuentes compartidas product-list/AG357 exactas, fixtures sintéticas 300/1.000/10.000 y sellers A/B, 28 consultas por escenario:

- 168/168 páginas exactas, 150/150 exportaciones filtradas y 126/126 selecciones no vacías. Incluye orden nombre/fecha con acentos/números/empates, precios y stock, estado, archivo, facets, unknown stock, opción/talla, SKU propio y SKU ajeno. Los dos sellers pueden legítimamente usar la misma cadena SKU en su propia oferta; no confundirse con una coincidencia cruzada.
- Con 10k productos fuente, A tiene 5.774 visibles. Consulta `Talla M pullover`: 1.446 candidatos, 21.254→5.330 filas públicas, 34.347→8.602 privadas, proxy serializado comercial 11.686.696→2.928.214 bytes (−74,94%). Categoría/kind/option 1.439 candidatos/2.911.519B. SKU exacto un producto/2.368B. SKU B ausente en A cero/59B. B comparable. Sin filtro de categoría/kind/texto, 90/168 consultas mantienen todos los hechos, broad 11.686.696B sin reducción; seis consultas candidatas vacías.
- Tiempos locales de CPU son heterogéneos; la selección de candidatos añade trabajo y la fuente estructural aún es global. **No son latencias reales HTTP/Medusa ni mejora garantizada de CPU, memoria o arranque.** Raw exacto `candidate-subset.json` SHA256 `429d0d821e429216fa6eacd40bad66c712f40549fde1a574992647dc67f670af`.

## Estrategia y seguridad

El predicado estructural compartido se ejecuta con categoría/kind/texto y sin opción/stock/status: preserva el conjunto de todas las filas/facetas/conteos que pueden depender de información comercial. No se traslada a SQL la semántica Unicode/Intl.Collator de español. La optimización es llevar únicamente los IDs candidatos a las consultas comerciales (Graph). El origen estructural completo conserva los grupos; la fuente omitida no es cero, sirve sólo para una consulta exacta. No exponer una sesión `complete:true` con hechos parciales a otras consultas, ni reutilizar su versión para exportar todo el catálogo. Búsqueda/orden/filtros normalizados y scope se vinculan en un futuro token de consulta; catálogo completo necesita lectura explícita completa.

El lector privado diagnóstico separa campos:

- seller exacto + candidatos product/variant/offer IDs, páginas completas y sin duplicados. Price-only selecciona base USD y reglas del offer; no consulta inventario. Stock-only no lee precios privados. Propiedad de item se comprueba antes de niveles; sólo ubicación e item propios. Native draft requiere autoría, asignación, relación exacta, owner y ubicación; ausencia es null, nunca cero ni precio inventado. No usar el lector sin scope verificado.
- Base price usa `basePrice` y `summarizeOffers`; stock `summarizeOffers`/`unpricedDraftStock`; conflicto de precios base falla cerrado. Las listas de venta futuras de otro seller no deben leerse por compartir price set: consulta read-only SQL de identidad offer_id rule + oferta propia + price_set exacto + list_id; luego Graph sólo IDs autorizados. Se conserva `saleIsLive` y orden de prioridad. Si múltiples listas/precios/ventanas hacen ambiguo el tie implícito legado, fallo explícito; no imponer orden nuevo. Medusa sigue calculando el precio público con su helper autorizado AG357. Medusa 2.22.3/Mercur 2.4.1, esquema verificado AG352, sin tocar core.
- Local 6 tests privados +3 venta, TypeScript Node16/strict con declaraciones externas, PGlite0.6.4+Knex3.2.10 parse SQL con tablas temporales sintéticas: exactamente un list propio, otros seller, borrados, price set antiguo, sin list y atributo ajeno excluidos. PGlite es sólo prueba sintáctica/semántica, no rendimiento servidor.
- Gate real `verify-product-candidate-scope.ts` requiere flags exactos CI, DB loopback, key/region y los dos propietarios fixture A2/B2. Paridad con vendor discounts y store/offers HTTP y fuente completa; comparar candidato broad/exacto/ausente/texto/categoría, bytes/calls/coste absoluto. Máscaras campo más estrechas en un owner autorizado no equivalen a sesión real de rol mixto. Hook opt-in dentro de las fixtures existentes USD40/ladder36/sale35 y native draft qty3 antes de restauración: lectura solamente, sin nuevos movimientos. AG359 coordina rol real y AG363 integridad inicial de seed; no producción.

## Límite y próxima decisión

No hay endpoint/cliente nuevo. Broad sigue O(N) por las facetas comerciales y no se afirma solución a escala. Si gate real exacto, integrar selectivas bajo flag con contrato query-bound y path broad explícito (sin fallback de red/403). Necesita validar roles reales y ties, y decidir export completo. Para primera página broad una proyección materializada/invalidation exacta necesita enumerar modificaciones de producto/offer/SKU/stock-reserva/precio/promos/roles/canal/ubicación y cambios temporales; TTL/max(updated_at) no garantizan ausencia de cambios o hard deletes. No añadir caché persistente ni migraciones ahora. Si el Graph/SQL real no prueba todo, detener diagnóstico y documentar el límite, no habilitar piloto.

## Primera ejecución real (CI53319389822)

Commit `8346da1640267be7e135a12d389420c70705b71a`, [run53319389822](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53319389822), job165124385024. Mandatory lint/format/unit/typecheck/image/migration/seed y pruebas normales verdes. Agregado **failure**: AG363 seed=success, AG355 role=success, AG359 inventory=success, AG364 candidate=success, AG364 USD=failure, AG364 native=failure. Sin equiparar success aparente de continue-on-error.

**Candidato EUR real**: A2/B2 ambos 12 visibles, 12/12 consultas exactas contra fuente completa, incluyendo HTTP discounts y public offers autentificado/clave/región. Cero coincidencias de SKU ajeno y texto ausente, ninguna llamada comercial Graph/link en esos casos. Fuente estructural 7.349/7.348B, 19,66/12,42ms.

| Consulta   | A2 candidatos/Graph+link comercial B | A2 scoped ms | B2 candidatos/Graph+link comercial B | B2 scoped ms |
| ---------- | -----------------------------------: | -----------: | -----------------------------------: | -----------: |
| Amplia     |                             12/3.688 |        38,35 |                             12/3.688 |        27,27 |
| SKU propio |                              1/1.897 |        43,62 |                              1/3.688 |        30,63 |
| SKU ajeno  |                                  0/0 |         3,13 |                                  0/0 |         2,61 |
| Categoría  |                              3/1.897 |        26,89 |                                3/106 |         9,10 |

B2 tiene dos ofertas del mismo producto y el SKU selecciona ambos hechos correctamente. A2 SKU reduce bytes Graph+link 48,6%, no mejora el tiempo en esta fixture pequeña; no atribuir causalidad a una medición aislada completa. El tiempo scoped incluye lector directo público, privado y venta; la estructura se lee aparte por consulta en un futuro endpoint. No latencia de usuario/10k actual. Los tiempos legacy HTTP privado/público A54,57/70,41ms, B41,04/46,23ms corresponden a requests individuales; no usarlos como A/B causal.

Máscaras en owner autorizado: price-only 1 Graph/0 links (A546B B1.091B) y stock-only 2 Graph+2 links, paridad valores, sin lectura privada de campo ajeno. AG359 verifica además los roles reales Inventory/Accounting rechazados antes de lector Products AG358, no equivale a todos los posibles roles mixtos.

**USD parcial**: base40/quantity36 ignorado, public40, private1 exacta; venta pública35 con tier confirmada por helper directo. scoped badge y legacy badge iguales (ninguno), no se llega a prueba positiva porque la fixture AG320 de precio público no añade `metadata.normal_price` que requiere `currentSales`. El fallo es la comprobación final false!==true, no una discrepancia observada de precio/stock. `createSellerPriceListsWorkflow` usado en AgeStyles changeDiscounts añade `metadata:{normal_price:normal}`; corrección estrecha propuesta sólo para fixture opt-in, con existing finally verificando restauración.

**Native draft**: falla el assert compuesto "Foreign native draft variant", sin prueba de fuga. Se verifica restauración a stock0, item y borrador eliminados. Diagnóstico exacto local: compact opt ausente produce undefined, nuevo lector opt Graph ausente null; comparar ambos sin normalizar rechaza SKU ausente. Reproducción de ambas rutas antigua con draft null/undefined y offer null/undefined produce mismo fallo, ambos normalizados pasan; SKU real diferente sigue rechazado antes de leer niveles. 12/12 local después de fix+prueba de metadata, strict TS, Prettier. Pendiente resultado de única corrección dirigida aprobada, no se afirma native/venta green aún.

Raw `actual.json` guarda evidencia sanitizada; ningún endpoint/cliente activado. La siguiente decisión práctica es sólo un flag piloto de consultas selectivas con contrato completo y permisos verificados, broad y export completo explícitamente sin cambiar; no una caché nueva ni sustitución global. No fallback en 403/409/fallo de red. No producción/OTA.
