# AG-326 · Productos de Negocio: contrato de lista paginada

Estado: reglas compartidas y proyección de solo lectura inerte. **No ruta, Graph, gateway ni integración de interfaz todavía**. AG316 contiene diseño de selección, detalle, navegación y exportación. AG325 corresponde a Inventario y no se toca aquí.

## Visibilidad real fijada, no asumir "tiene oferta"

Mercur v2.4.1 [vendor/products/route.ts](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/api/vendor/products/route.ts), [helpers.ts](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/api/vendor/products/helpers.ts), [offers.ts](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/api/utils/offers.ts), [middlewares](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/api/vendor/products/middlewares.ts) demuestran:

- La lista UPSTREAM no se limita a ofertas propias salvo `has_offer=true`. Incluye borradores/propuestos creados por la tienda, todos los publicados sin restricción y publicados asignados a esta tienda. Productos restringidos solo a otro seller no se muestran. El detalle tiene su propia regla upstream, no usarlo como lista idéntica. Scope legítimo no se infiere del status, SKU ni título.
- Cuando Graph está excluido del índice, `list-products.ts` usa `visibility.graph()` y filtros con cláusula de IDs no permitidos. Su metadata.count puede faltar (devuelve 0 upstream); el lector nuevo debe verificar count y páginas, nunca considerar ese cero prueba de catálogo vacío sin contrastar.
- Restricciones de campo: [restrict-vendor-fields.ts](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/api/utils/restrict-vendor-fields.ts) impide recorrer precios/price_set de variantes compartidas. Consultar ofertas propias con seller_id, producto y variante exactos, nunca usar el conjunto de precios del price set sin regla de oferta.
- El camino actual de Negocio combina estado del catálogo con `loadOfferIndex` público por primera región + `discounts/storeOffers` privado, que además cubre borradores sin oferta y existencias antes de precio (AG258). El camino futuro debe validar región y seller, preservar esa distinción: precio público para compartir solo si oferta pública regional disponible y USD; precio privado permitido para tarjeta, nunca para compartir. La semántica pública actual usa computed price e in_stock de Mercur, no disponible inventado por stock global. No copiar la ausencia de datos por el límite de 5.000 ofertas ni por catch silencioso.

## Contrato

`seller-product-page.ts` no lee base de datos ni acepta seller de query, actor o IDs arbitrarios. Parser acotado: q≤120, category/kind/option≤160, stock out/low/unpriced/sale, status all/published/proposed/draft/rejected/archived, sort new/name/price/stock, limit 1..40 grupos y offset 0..20.000. Rechaza claves desconocidas, arrays, escalares inválidos y campos de tenant. El adaptador futuro debe verificar pertenencia efectiva de actor y permisos products/offers/inventory con independencia; comprobar visibility IDs de la lista upstream en todas sus ramas, no solo propiedad de ofertas. Si no puede probar conjunto completo, marcar partial y razón.

`ProductPageScope` contiene únicamente conjuntos verificados y permisos de confianza. El adaptador Graph debe leer enlaces seller/product/variant/inventory/location exactos antes de construir hechos. Un SKU de oferta ajena no se usa para búsqueda ni salida. Incluso el SKU maestro se admite solo si el futuro adaptador ha verificado que puede leerse (no presupone que un SKU global sea propio); el SKU de la propia oferta puede completar el vacío. No devuelve metadata arbitraria, solo marca de archivado, categorías, datos básicos y variantes de la ficha. Campo cost o precio ajeno no atraviesa proyección. Un lector completo que omite un producto verificado, duplicados ambiguos y cantidades incoherentes fallan explícito.

Los filtros/búsquedas/facetas usan el mismo helper `@agestyles/domain/product-list` que antes estaba en `apps/business-app/lib/product-list.ts`, cuyo export permanece compatible; no se duplica regla plurales/talla/acentos, ni ordenación. Orden por creación de Negocio (no novedad de Tienda), con ID como desempate estable de empates; no promete snapshot entre peticiones. Se calculan conteos por status, facetas categoría/tipo y opciones/stock mediante reglas actuales antes de cortar la página; una ficha de 84 variantes se entrega completa. Si no se puede leer stock de toda la ficha, las variantes conocidas siguen visibles pero total desconocido (no cero ni suma presentada como exacta). Unpriced requiere fuente completa (un precio ausente por error no equivale a sin precio). Sin permiso ofertas no ofrece filtro/orden precio/rebaja; sin inventario no ofrece filtro/orden stock; ambos se enmascaran antes de conteos, búsqueda y salida. La proyección todavía requiere ambas autorizaciones para mostrar `sharePrice` y disponibilidad pública verificada; confirmar UX y branch de permisos con producto público compartible antes de cambiar cliente. Si partial: count/facets/statusCounts/shareableCount/nextOffset nulos, observedCount separado; acotar/reintentar, no fingir completitud.

## Evidencia aislada

Node24.24.0, 11 tests existentes de helper AG312 + 8 tests del contrato = 19/19; exacto TypeScript5.9.3 strict en API Node16 (import dinámico del módulo ESM, type import resolution-mode) y Expo bundler; Prettier3.10.1. Fixtures: dos sellers/IDs cruzados, roles independientes, 84 variantes completas, búsqueda SKU más allá de primera página, empate estable, stock0 vs desconocido, precio/público privado separado, opción con cero coincidencias, parcial/duplicados/falta de producto verificado. No es prueba de autorización HTTP.

`node apps/commerce-api/benchmarks/seller-product-page.mjs`, 10 muestras por tamaño, fuente JS sintética, sin DB/HTTP/render: 

| Productos/variantes | Bytes JSON de productos completos (referencia) | Bytes primera página 40 + agregados | p50/p95 proyección JS (ms) |
|---|---:|---:|---:|
| 300/1800 | 139591 | 37995 | 7,9/13,5 |
| 1000/6000 | 465556 | 38006 | 20,4/42,8 |
| 10000/60000 | 4665556 | 38020 | 346,1/461,0 |

Todos los hashes iguales entre las diez repeticiones por tamaño. Raw `docs/performance-evidence/ag326/projection.json`. La referencia de bytes NO es tráfico antiguo medido; excluye ofertas e HTTP. No afirmar ahorro total de backend ni latencia real. El costo sigue creciendo O(n); limitar páginas no elimina la carga DB. Próximo lector debe medir queries/bytes/RSS con fixtures reales; no activar si empeora coste crítico. Para 10k el costo observado JS justifica plan SQL/proyección incremental futuro, no introducir caché privada global.

## Sigue, antes de ruta y UI

1. Graph paginado con filtros seller/ownership/allowlist precisos, IDs de productos públicos sin restricción contrastados contra Mercur upstream, campos estrechos y autorización de membership/roles. Medición con fixtures reales; incorporar fuente pública de forma seller-scoped y regional calculada exacta (no duplicar reglas mediante aproximación). Consultar offers/stock únicamente si autorizado, verificar count/cap/ambigüedad; si falta fuente, partial.
2. Gate HTTP disposable: dos tiendas, publicados compartidos y exclusivos, propios draft/proposed, variantes 84, SKU igual/enlace ajeno, oferta USD/otra moneda, promo y stock desconocido/cero/reservado, cuenta revocada, roles sin offers o inventory; comparar contra vendor/products y descuentos públicos/privados reales y filtros AG312. Probar query seller_id/cursor arbitrario, 401/403, gateway GET exclusivo; ninguna escritura. Verificar 404 de capacidad por versión explicitado antes de fallback, nunca 403, red o fallo arbitrario.
3. Rutas de lectura de detalle/vecinos por identidad validada + selección explícita global bounded de IDs (máx 30 elegibles para compartir) y exportación completa, no truncar silenciosamente. UI no se conecta mientras no funcione selección masiva, swipe entre páginas, campo de descripción/detalle, restauración del ancla y reload tras guardado. Flag off por defecto, abort/generación y scope seller+actor+permisos+región; no datos personales en caché pública.

Sin despliegue, OTA, migración, CI.yml, producción o nuevas dependencias.
