# AG-316 · Paginación de Inventario y Productos de Negocio

**Estado: propuesta implementable, sin endpoint ni cambio de interfaz.** Depende de las validaciones visuales AG-310/315 y coordinación con AG-303 (tarjetas de Productos), AG-258 (existencias de borradores), AG-312 (helper de filtros) y AG-314 (búsqueda de Inventario). El complemento de facetas AG-314 que no está integrado queda fuera de esta tarea. Ningún despliegue, migración, OTA, ni uso de datos de producción.

## 1. Problema confirmado en código

| Entrada                                                         | Comportamiento actual                                                                                                                                                                                      | Impacto                                                                                                                 |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `apps/business-app/app/(tabs)/products.tsx`                     | Carga secuencial todas las páginas de 100 en `/vendor/products`; después combina el índice de ofertas y descuentos                                                                                         | Bloquea primera lista hasta leer todas las páginas y repite al recuperar foco                                           |
| `apps/business-app/lib/offer-skus.ts`                           | Lee `/store/regions`, primera página de `/store/offers` y páginas restantes en Promise.all, máximo 5.000                                                                                                   | Ráfaga de hasta 49 peticiones programadas y resultados públicos incompletos en tiendas grandes                          |
| `apps/business-app/app/(tabs)/inventory.tsx` y `lib/pages.ts`   | Lee inventario, productos, descuentos y almacenes; `fetchAll` tiene máximo 2.000 filas por colección                                                                                                       | Informe parcial, según proveedor y rol; no se recupera el resto con «Ver más» porque solo amplía las tarjetas dibujadas |
| `apps/commerce-api/src/api/vendor/agestyles/discounts/route.ts` | Verifica identidad/permiso de ofertas y llama a descuentos + `storeOffers` en `src/lib/product-sale.ts`; cuatro consultas graph de ofertas, almacenes, productos e ítems y otra de variantes de borradores | No es un endpoint paginado de catálogo, contiene información necesaria para AG-258                                      |
| `apps/business-app/components/operation-list.tsx`               | FlatList cuando recibe rows: initialNumToRender=6, maxToRenderPerBatch=5, windowSize=5; si no, ScrollView                                                                                                  | Ya virtualiza la lista de Productos en móvil; no se justifica reemplazar todo                                           |
| `apps/business-app/components/card-grid.tsx`                    | 1–3 columnas, ancho medido, min=330 en Productos, gap=12, monta todos los children                                                                                                                         | Escritorio de Productos (>=704 px) pinta `visibleItems.map(renderProduct)` completo                                     |
| `apps/business-app/components/management-list.tsx`              | Tabla adaptativa y componente `ManagementPager`                                                                                                                                                            | Aprovechar patrón de paginación sin introducir biblioteca                                                               |

Las rutas `/vendor/products` y `/vendor/inventory-items` provienen de la versión fijada de Mercur, según `apps/commerce-api/.mercur/routes.d.ts`. No se propone parchear Medusa/Mercur. Hay precedente propio para el diseño: `apps/commerce-api/src/api/vendor/agestyles/orders/{route.ts,summary/route.ts,export/route.ts}`, `src/lib/order-list.ts`, con filtros globales antes de paginar, agregados y exportación; su autorización y gateway son específicos.

### Línea base de peticiones, no de tiempo ni CPU

El script manual ejecuta código real de `fetchAll`, `loadOfferIndex` y bucle extraído literalmente de Productos en Node 24 y TypeScript 5.9.3, con respuestas sintéticas deterministas y sin llamadas externas. Se simularon seis ofertas y seis artículos de inventario por producto, permisos completos y sin fallback; descuentos es una respuesta simulada vacía. No hay medición de latencia, memoria, red, base de datos, render o concurrencia HTTP: se cuentan llamadas y promesas programadas.

| Productos | Artículos/ofertas sintéticos | Peticiones Productos | Ofertas recuperadas | Peticiones Inventario | Artículos Inventario | Completo |
| --------: | ---------------------------: | -------------------: | ------------------: | --------------------: | -------------------: | -------- |
|       300 |                        1.800 |                   23 |         1.800/1.800 |                    23 |          1.800/1.800 | Sí       |
|     1.000 |                        6.000 |                   62 |         5.000/6.000 |                    32 |          2.000/6.000 | No       |
|    10.000 |                       60.000 |                  152 |        5.000/60.000 |                    42 |         2.000/60.000 | No       |

No se ha observado un fallo en tiendas concretas ni se afirma que esos volúmenes representen producción. El tope existe en el código. Una ampliación del tope por sí sola empeora tráfico/latencia y no resuelve el problema. La propuesta busca evitar ambos.

## 2. P1 — primer corte: API de lectura paginada de Inventario

Implementar una API **aditiva** nueva en `apps/commerce-api/src/api/vendor/agestyles/inventory-list/route.ts`, parser y servicio de lectura propios en `src/lib/`, sin modificar los endpoints de escritura. Confirmar el mecanismo de extensión y middlewares de las versiones fijadas antes de introducirla. Registrar exclusivamente los GET nuevos en `tools/scripts/seller-lab-gateway.mjs` (no una regla genérica ni acceso directo a la API interna) y ampliar sus pruebas de rutas.

### Contrato propuesto

`GET /vendor/agestyles/inventory-list?limit=40&cursor=...&q=...&stock=...&dimension=kind&...`

- `limit`: entero 1–40 **grupos**, default 40; el número debe revisarse tras medir fichas muy grandes.
- `q`: texto normalizado, limitado a 120 caracteres; SKU actual/antiguo disponible, título, alias, talla explícita, atributos y almacén. Reutilizar `inventorySearch` de AG-314, con sus pruebas, en módulo propio compartido cuando sea necesario (no importar UI desde API).
- `stock`: all/empty/low/available/unknown. Conservar estado fixed low=1–2, separado del umbral de alerta configurado.
- Filtros de `inventory-analysis.ts`: categoría, talla, tipo, marca, color, almacén, publicación, actividad, calidad, precio min/max USD. Los nombres de parámetros deben ser únicos y versionados; usar arrays u objetos serializados solo con parseo/validación estrictos. No aceptar campo SQL ni seller_id arbitrarios.
- `dimension`: dimensión del desglose de Análisis. Facetas de filtro permiten excluir la dimensión propia y conservar selección explícita con 0 coincidencias.
- `cursor`: validado y ligado a consulta normalizada, tienda y orden determinista; no usarlo para autorización. Cursor de grupo con desempate por ID. Si el orden original no está definido por upstream, documentar la elección estable (no cambiar a criterio diferente sin validar UX). Al cambiar filtros o tienda, resetear cursor.
- `limit`, cursor, texto, dimensiones y rangos se validan antes de consultar. Respuesta de error en el vocabulario de API existente; no exponer SQL, credenciales, ni datos de otra tienda.

Esquema ilustrativo (no datos reales):

```ts
type InventoryList = {
  groups: Array<{
    key: string;
    productId?: string;
    rows: InventoryListRow[]; // Los niveles/variantes completos del grupo.
  }>;
  matchedGroups: number;
  matchedRecords: number;
  loadedGroups: number;
  totals: InventoryTotals; // Totales de toda la selección, no solo esta página.
  stockCounts: Record<"all" | "empty" | "low" | "available" | "unknown", number>;
  facets: Partial<Record<Dimension, Array<{ value: string; count: number }>>>;
  breakdown: Array<InventoryBreakdown>;
  nextCursor: string | null;
  complete: boolean;
  partialReason?: string;
  asOf: string;
};
```

El registro conserva referencia exacta `inventory_item_id` + `location_id` (o identidad explícita sin almacén), SKU visible, título, datos autorizados de nivel, Fact normalizado y permisos de presentación. Mantener grupo por producto o fila sin identidad conforme a `InventoryScreen`; jamás descartar variantes al cortar una página. Si un solo grupo es excepcionalmente grande, marcar limitación explícita y paginar su detalle de forma separada; los totales seguirán contando todas sus filas. No confundir `matchedRecords` (niveles o filas desconocidas) y `matchedGroups` (tarjetas).

### Semántica de filtros, totales y exportación

1. El conjunto base se resuelve para la tienda y rol, con los enlaces de inventario y almacenes válidos **antes** de enriquecer. No acceder a una tabla global y filtrar después de traer datos de todas las tiendas.
2. Construir la identidad con paridad de `catalogIndex`, `levelFact`, `inventorySearch`, `admits` (AG-314). Un SKU ambiguo no se adjudica a un producto por coincidencia de texto. Preferir SKU de ficha/variante/offer actual y siguiente alias según fuente; no ocultar el SKU de inventario previo. Conservar items sin vínculo y fallback autorizado a oferta pública cuando falta nombre, sin precios privados.
3. Aplicar filtros completos al conjunto; recién después agrupar/ordenar/limitar. Los `stockCounts` se computan tras aplicar todo menos stock (como OperationSummary actual); cada faceta, tras todos los demás filtros incluida selección stock. Los totales y desglose se calculan tras **todos** los filtros. Las facetas que no se soliciten pueden cargarse bajo demanda, con misma semántica, para no devolver miles de opciones.
4. Físicas/reservadas/disponibles, desconocidas, sin almacén, sin cantidad, sin precio y valor USD solo según `totals`; desconocido no equivale a cero. Reservadas se descuentan de disponibles, no de físicas. El rol sin precio no recibe cifras privadas ni agregados inferibles de precio. Precio min/max requiere permiso de ofertas. No modificar stock.
5. Actividad actual: consultar movimientos de 30 días, con `Sin consultar` hasta obtener datos completos; no inventar «Sin movimientos» si falla o es parcial. Debe definirse el corte temporal de manera única en el servidor para el listado, el desglose y exportación.
6. Si no puede verificarse que el conjunto está completo, la respuesta marca `complete:false`, causa y alcance del conteo; no presentar un total de 2.000 como global. La versión piloto debe declarar límites y rechazar exportación incompleta. El usuario conserva sus filtros y puede acotarlos. El objetivo futuro es eliminar el límite silencioso mediante un plan de consulta escalable, no simplemente elevarlo.

**Exportación**: el botón Excel de `InventoryInsights` usa hoy `shareInventory(rows, prices)` con todas las filas visibles por filtros y se desactiva si parcial. La versión paginada deberá mantener exactamente esa semántica, nunca exportar solo la página actual. Propuesto `GET /vendor/agestyles/inventory-list/export` (o equivalente versionado) con el mismo parser/proyección/permisos y evaluación coherente. Alternativas: XLSX en servidor reutilizando formato `inventory-workbook.ts`, o filas de exportación acotadas con snapshot/revisión real para generar XLSX en cliente; mismo orden, campos, SKU literal y fórmula como texto. Si excede un límite seguro (medido, explícito) indicar acotar filtros; no truncar ni cambiar a CSV sin autorización. Un rol sin precios no ve las columnas de precio. `Cache-Control: no-store`.

### Aislamiento y autorización

- Reusar patrón `requireInventoryAccess(req, "view")` de `src/lib/vendor-inventory-movements.ts`, reforzado con el actor autenticado y los controles efectivos de Mercur. Derivar seller del seller_context verificado, no del query. `permissions_enforced === true` requerido. Comprobar derechos de inventory_items, products y offers de forma independiente. El rol de solo lectura no recibe derechos de modificación.
- Enlaces `inventory_item_seller` y `stock_location_seller` aparecen ya en `manual-catalog.ts` y `product-sale.ts`; filtrar por seller antes de leer niveles. Para borradores, usar propiedad comprobada, incluyendo variantes de productos sin oferta AG-258. Evitar confundir una oferta compartida con control del producto maestro: `product-ownership.ts` distingue exclusividad, oferta y administración.
- Preparar pruebas con dos tiendas, producto compartido, SKU igual, nivel de otra tienda, borrador propio sin precio, rol inventario sin productos/ofertas, rol con ambas, propietario/administrador y token revocado. Petición con seller_id incorrecto, otro cursor/actor, rango de precio sin autorización, filtros inválidos, gateway GET permitido y cualquier POST nuevo denegado; comprobar que no aparecen IDs, cantidades ni precios ajenos.
- Los controladores de movimientos existentes siguen siendo los únicos escritores; cualquier acción de alta, baja, ajuste y deshacer envía el ID y almacén exactos y el mismo attempt de idempotencia; revalidan en servidor. Si se pierde la respuesta no se repite automáticamente ni se infiere stock nuevo.

### Consistencia y rendimiento incremental

P1-a (primer cambio de código tras aprobación): endpoint de **solo lectura** y pruebas aisladas sin cliente. Usar enlaces seller-scoped y query graph soportado, agrupar/proyectar datos autorizados una vez por petición; compartir reglas puras y comparar conjuntos con el camino existente en fixtures. Devolver metadata/facetas/totales del conjunto completo, hidratar solamente grupos de página. No usar un repositorio entero en memoria global ni declarar ganancia de SQL aún. Un gráfico completo temporal por tienda puede seguir costando O(n), por lo que se deben medir consultas, bytes y RSS con 300/1k/10k y límites de seguridad. Si la CPU o memoria empeoran, no activar. P1-b: endpoint export con pruebas de paridad XLSX y coherencia. P1-c: integrar cliente tras la bandera y solo en staging.

La respuesta `asOf` es instante de lectura, no una garantía de snapshot. Para página, agregados y exportación coherentes, resolver en transacción read-only/snapshot **real** cuando el mecanismo soportado lo permita; si no, usar la misma proyección inmutable de una operación para los resultados de esa petición y avisar/invalidar ante revisión nueva. No inventar un token de revisión ni declarar consistencia de páginas sucesivas si concurren cambios. Un cursor estable reduce desplazamientos, no garantiza un snapshot entre llamadas. Las operaciones sensibles consultan estado fresco.

P1-d (otra tarea): según perfiles, optimizar el plan SQL con CTE y filtros antes de LIMIT, inspirado en `order-list.ts` (PG_CONNECTION, SQL parametrizado). Confirmar nombres/índices/joins y propiedad con el esquema real aislado; probar EXPLAIN (ANALYZE, BUFFERS) y cardinalidad, límites, ICU y paridad con reglas TS. Índices solo si el plan demuestra beneficio; migración aditiva revisada, sin bloqueo prolongado. No introducir tabla de proyección persistente hasta que las métricas justifiquen la complejidad de invalidación. El dato vivo de disponibilidad no se cachea globalmente.

### Cliente y rollback

Reutilizar `ManagementPager` y patrón de `OrdersScreen` (offset/count + carga identificada por vendedor). Al introducir cursor, mantener control anterior/siguiente, mapa de cursores de la sesión, navegación accesible, selector de página y texto exacto de registros; reiniciar al cambiar tienda/filtro y recuperar ancla si un elemento desaparece tras guardar. En teléfono preservar tarjetas, gestión de detalle, movimientos y tema; escritorio preservar tabla. El panel de AG-314 sigue siendo única entrada de búsqueda y filtros.

Bandera por configuración/API de capacidades, **apagada por defecto**, habilitada solo en laboratorio/entorno piloto. La API antigua se conserva. Si una versión anterior carece del nuevo endpoint (404 verificado/version incompatible), volver al camino antiguo conservando el aviso de parcial; no hacer fallback silencioso ante 401/403, fallo de red o error de consulta. Respuestas antiguas ignoradas mediante generación/AbortController donde soporte; cachés temporales por actor+seller+permisos+región+filtros, borradas al cambiar cuenta/tienda, revalidación tras stock confirmado. No persistir contenido privado en caché pública.

Rollback: apagar bandera y continuar API vieja; nueva ruta es aditiva sin datos migrados ni writes. Si una futura optimización SQL exige migración, copia restaurable y prueba en PostgreSQL aislado, índice aditivo/reversible, plan de locks, compatibilidad con API anterior. Autorizaciones de despliegue y OTA independientes. No hacer estrés en VPS compartido.

## 3. P2 — Productos paginados (después de P1 y AG-303)

Ruta propia de lectura propuesta `/vendor/agestyles/products/list`, summary/selection/export según contratos. Conservar status/archivo, texto normalizado y opciones de `lib/product-list.ts` AG-312; ordenación Negocio "Más nuevos" actual por created_at no debe modificarse por la novedad Tienda AG-306/307. Collator español numérico, títulos vacíos, tamaños, alias, categoría y tipo con plurales, filtros de stock/price/rebajas donde desconocido no es agotado; facetas y counts idénticos al conjunto completo. Hidratar datos de ficha para los IDs de página; `storeOffers` actual usa datos de borradores y precios privados con permisos, y oferta regional pública con precio/stock para compartir. La proyección inicial conserva las dos fuentes con significado separado; no mezclar precio privado de borrador con precio público compartible. Validar región y seller en servidor.

- **Selección masiva**: hoy `visibleItems` contiene todos los resultados y `markable` todos sus IDs para cambiar. No convertir «Marcar todos» en «Marcar esta página». Resolver IDs ordenados del filtro completo, mediante endpoint de selección scoped y bounded, o snapshot de IDs frozen real, mostrar número y confirmación. El usuario puede desmarcar sin alterar los resultados ni incorporar nuevos IDs silenciosamente. Antes de editar, revalidar permisos, propiedad y estado actual en los workflows existentes; preservar seguridad/idempotencia. Una selección excesiva requiere filtro más estrecho, no truncación implícita.
- **Compartir**: `MAX_SELECTION=30` en `packages/domain/src/product-selection.ts`; «Marcar los 30 primeros» sobre resultados globales **compartibles**, no solo página; usar variantes y precio público según región/seller y disponibilidad. No incluir borradores, archivados, promociones expiradas ni precios privados. Revalidar antes de generar enlace/fotos.
- **Ficha y swipe**: `ProductSheet` conserva secuencia congelada de IDs de todo el filtro y va de una a otra, incluso si editar elimina el producto del filtro. Obtener vecinos/detalle por ID bajo la misma autorización, o resolver secuencia bajo demanda. Preservar posición/ancla y selección al volver; nunca abrir una ficha de otra tienda. `onApplied` refresca las filas/contadores, no reinicia indiscriminadamente selección/desplazamiento.
- **Exportar catálogo**: `loadStoreCatalog` + `exportCsv` hoy exportan tienda completa, no el filtro de la pantalla. Conservar esa semántica y rotular claramente el alcance. Si en el futuro se añade exportación de selección, será otra acción explícita. Mantener CSV literal, variantes/SKU y permiso de ofertas.
- Migrar a paginación server después de lograr paridad de estas funciones con fixtures de doble tienda, 300/1k/10k y variantes sin oferta. No cargar todos los IDs/DTO de producto al inicio como sustituto de la paginación; el conjunto entero solo se obtiene explícitamente para selección/export cuando sea necesario.

## 4. Virtualización de escritorio sin cambios de contrato

Cuando AG-303 libere Productos y AG-315 permita medir una sesión real, primer cambio reversible de UI:

- Mantener las fuentes de datos de la versión vigente. Adaptar `OperationList.rows` para recibir grupos de fila del grid, 1–3 columnas calculadas a partir del ancho de contenido medido y min=330/gap=12. Fila variable según variantes expandidas; no usar altura fija ni un FlatList numColumns que cambie sin reconstrucción controlada.
- Virtualizar filas con claves estables de producto, estado de selección/expandido fuera de la tarjeta, mantener filas no visibles sin elementos montados; a 360 px preservar FlatList actual. No cambiar hojas, variantes, foto 400 px, presión larga, navegación de producto ni exportación. Si se cambia de columnas, restaurar ancla/foco por producto; no alterar filtros ni selección.
- Medir mismo export/bundle, dataset y viewport (360/768/1280/1920, ambas apariencias, fuente ampliada, reducción de movimiento). Registrar número de tarjetas simultáneamente montadas, p50/p95 acción→contenido, FPS/jank, memoria JS/RSS, scroll largo, abrir/cerrar ficha, ampliar variantes y marcar/desmarcar. Usar AG-308/310/315 cuando el login sintético sea confirmado. Probar teclado Tab, lector de pantalla, layout RTL si aplica, scroll con teclado móvil, botón acciones y cambio de tamaño. No afirmar mejora si no se mide en navegador real; después Android físico.
- Rollback en cliente por flag al CardGrid previo. No requiere API ni migración, pero no se integra hasta tener el archivo libre y evidencia real de la interacción.

## 5. Pruebas y criterios de aceptación antes de cualquier publicación

| Gate                         | Casos                                                                                                                                                                                                                                                 | Evidencia                                                                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paridad pura                 | Conjuntos completos, selección por stock/desconocido, variantes/SKU duplicado, sin almacén, filtros exactos y alias, categoría compuesta, 30 días actividad, faceta 0 seleccionada, totales físicos/reservados/disponibles, archivo/borrador, precios | Comparación ID+facetas+totales contra versión anterior en fixtures                                                                                      |
| Paginación                   | `limit=1`/tie, primera/última, grupo muchas variantes, cursor inválido, cambio de filtro, cursor de otra tienda y revisión/stock concurrente                                                                                                          | Sin duplicados ni omisiones en dataset fijo, no dividir grupo, conteos completos, estado explícito si incompleto                                        |
| Autorización                 | Dos tiendas y roles, SKU igual, item y almacén ajenos, precios sin permiso, token revocado, endpoint/gateway                                                                                                                                          | 401/403 correcto sin campos/IDs ajenos, no writes nuevos                                                                                                |
| Exportaciones/selección      | Inventario Excel global filtrado, CSV catálogo entero, share máx. 30 elegibles, selección masiva global y confirmación                                                                                                                                | Mismos registros/cifras/SKU, ninguna exportación parcial presentada como completa, no nuevas acciones reales                                            |
| Rendimiento                  | Fixture 300/1k/10k, red lenta reproducible, p50/p95, bytes, queries, heap/RSS; EXPLAIN si SQL                                                                                                                                                         | Misma semántica; medir 1 petición inicial + agregados/facetas según contrato (objetivo, no resultado aún). No desplegar si aumenta CPU/latencia crítica |
| Flujos reales en laboratorio | Login, cargar/detalle, cambiar tienda/filtros, movimiento falso aislado, perder ACK/reintentar, navegación back, exportar, reducir movimiento                                                                                                         | Navegador Expo real; Android físico separado cuando disponible, no confundir mocks con producción                                                       |
| Publicación                  | Flag off, staging canary, rollback probado, copia restaurada si migración, CI exacta aprobada                                                                                                                                                         | Aprobación explícita para despliegue/OTA, monitorización sin datos privados                                                                             |

## 6. Repetir el conteo sintético

Desde la raíz Git, con ambos objetos accesibles y las dependencias de desarrollo fijadas (TypeScript 5.9.3):

```sh
node apps/business-app/benchmarks/paging-requests.mjs > paging-requests.json
```

Se verifican los blobs con SHA Git. Modo de nube solo lectura sin checkout: `AG_PAGING_SOURCES` contiene tres textos exactos UTF-8 suministrados por el conector; hash obligatorio. `AG_PAGING_TYPESCRIPT` puede indicar una instalación temporal de la misma versión. No ejecutar código de otra fuente. El script no escribe archivos ni llama API; la redirección es decisión del operador. No hay gate temporal en CI.

Commit de fuentes: `deb523f9d61074952bba634e4731439559cb380a`. Verificadas fuentes y resultado con Node v24.24.0, TypeScript 5.9.3, ejecución 2027-01-02T06:20:08.079Z. [Muestras crudas del conteo](performance-evidence/ag316/paging-requests.json).

- SHA-256 del script: `be4f63754cec726048cdb714426f4d0b618f4a42fe3b10f16c16f59b222503f2`
- SHA-256 del JSON: `6ecd3a002f11ed6d12878e20c3ca1961599a3a32bdbb35900e43ea7299099ca6`

**Siguiente tarea recomendada:** P1-a endpoint lectura Inventario y paridad desglosada en PostgreSQL/lab, sin integrar cliente ni mutaciones. Si la sesión web AG-315 sigue bloqueada, el HTTP/autoridad y costo del backend se pueden verificar aisladamente sin interfaz; cualquier resultado de render queda pendiente.

## 7. Corte de implementación AG-318: reglas puras, aún sin ruta

El primer módulo `apps/commerce-api/src/lib/inventory-page-rules.ts` es deliberadamente inerte. No consulta la base, no importa código de aplicación, no modifica inventario y no se registra en el gateway. Define el contrato previo a P1-a y el punto de adaptación `InventoryRules`. Las pruebas alimentan ese adaptador con las funciones reales de Negocio AG-314 (`inventorySearch`, `admits`, `totals`, `inventoryFacetChoices` y `breakdown`) mediante importación **solo en tests**. Antes del endpoint habrá que extraerlas a un módulo propio compartido con paridad comprobada y coordinar AG-314; no se duplica el parser ni la aritmética en este corte.

- Entrada de confianza pendiente del adaptador HTTP: actor y seller verificados, permisos efectivos, conjuntos de IDs de artículos, almacenes, productos autorizados y productos públicos comprobados, etiquetas de origen de fila y precio. No vienen de body/query. El módulo puro elimina filas de vendedor/ítem/almacén fuera del ámbito, rechaza duplicados de artículo+almacén, exige permiso inventario y máscara de productos/ofertas por separado **antes** de búsquedas/filtros/facetas. Solo acepta identidad pública verificada del futuro adaptador; los IDs públicos no comprobados se omiten. No afirmar seguridad HTTP todavía.
- La identidad privada, sus atributos y códigos de catálogo se conservan solo con derecho a productos y producto autorizado. El SKU antiguo del artículo propio sigue encontrable; se elimina de la respuesta la estructura de búsqueda interna. Roles sin ofertas no reciben `price`, `value`, `unpriced` ni filtro por rango de precio; no se usa precio de otra tienda. Niveles sin almacén son desconocidos; cantidades incoherentes o duplicadas rechazan la proyección, no se normalizan silenciosamente a cero.
- Filtros antes de agrupación/paginación. Se preserva el orden de origen (el futuro lector aportará un orden estable); una página cuenta grupos completos por producto/ítem y no corta las variantes. Prototipo de offset interno, límite 40 grupos, **no cursor HTTP ni snapshot**; antes de la ruta definir orden/cursor y coherencia de lecturas. Se conservan conteos por estado sin el filtro stock, rango de facetas sin dimensión propia y totales/desglose de todas las coincidencias. Una fuente incompleta exige un motivo enumerado, no se convierte en completa por una página corta.
- Siete pruebas sintéticas, dos tiendas, almacén/ítem ajenos, precio de otra tienda, roles independientes, tokens/contexto ausentes, alias SKU, búsqueda posterior a primera página, faceta propia, agotado vs desconocido, coherencia de totales y páginas (grupo de 84 registros entero), inválidos/duplicados y fuente parcial. Node 24.24.0 y TypeScript 5.9.3: 7/7 pruebas mediante fuentes reales transpiladas en memoria; strict typecheck del módulo y comprobación de asignabilidad del adaptador con helper AG-314 real. Prettier aplicado. CI normal debe ejecutar el test existente por glob, sin cambios en CI.yml.

**Próximo gate:** lector de Graph/SQL seller-scoped + guard de actor, fuente pública separada de privada, control de partial, paridad compartida y prueba HTTP aislada de dos tiendas/roles al mismo tiempo que se crea la ruta, gateway y feature flag (apagada); no exponer un endpoint basado únicamente en estos tests puros. No se implementó exportación, mutación, integración UI, migración ni despliegue.

## AG-323: lector inerte, reglas compartidas y prueba del límite de confianza

La implementación de `inventory-analysis` se mueve sin cambiar la semántica a `@agestyles/domain/inventory-analysis`. El archivo de Negocio conserva su exportación. El único cambio en los tipos es sustituir el import de `StoreOffer` por un contrato estructural idéntico. No cambia la pantalla, su buscador AG314, su exportación ni el API actual.

El lector `inventory-page-reader.ts` recibe contexto y puertos Graph/membresía, aún sin ruta ni adaptador HTTP. Requiere actor member, seller y membership específicos, permisos efectivos e inventario de lectura. Relee la membresía exacta (patrón `seller-permissions`/`resolveCommissionActor`); consulta primero relaciones `inventory_item_seller` y `stock_location_seller` con seller explícito, luego los IDs en lotes de 200. No usa resultados de otro seller, otro almacén o una oferta basada solo en SKU. Precios solo con permiso offers, enlace exacto de inventario y base USD de `basePrice`, no ladder; identidad privada solo con products y producto unido por relación de propiedad/creación o por variante+oferta+ítem exactos; no se deduce identidad pública del estado published. El fallback hasta disponer de fuente pública verificada es neutro, con SKU autorizado del inventario. No consulta actividad histórica todavía (queda Sin consultar).

Cada lectura Graph solicita página de hasta 200 con orden y metadata.count. Sin metadata, devuelve solo primera página bounded con partial; si los conteos cambian, sobran/ faltan filas, o hay ambigüedad de identidad/nivel, indica partial. Cap de 20.000 registros por colección y proyección. No confundir partial con un total exacto, offset con snapshot ni unknown con cero. Los valores no numéricos o reservas ausentes no se convierten en cantidades disponibles. Estos puertos no prueban la semántica Graph real: hay que verificar fields, count, orden y acceso con Medusa real en entorno efímero antes de conectar; los conjuntos fuente aún son O(n), no se afirma mejora de latencia ni SQL. La consulta inválida debe rechazarse en la capa HTTP antes de hidratar el lector.

**Verificación local:** 6 pruebas de lector con puertos falsos, 7 de AG318 y 7 de AG314 (incluye workbook Excel real y decodificación); 20/20 con Node24.24, TS5.9.3, transpile de fuentes exactas y dependencia framework simulada solo para basePrice (función real). TS strict módulo + reglas compartidas y adaptadores en compilador virtual, Prettier. No cuenta como prueba HTTP/DB, de rendimiento de app ni de permisos Mercur en ejecución. La siguiente fase no procede hasta CI exacta y un gate desechable con dos cuentas/tiendas, roles inventario/soporte/contabilidad, identidad/links cruzados, parcial y paginado real, mismo filtro/exportación y no mutación (rollback: feature flag UI apagada, sin migración, retirar ruta/gateway nueva). Sin producción ni OTA.

## AG-325: primera barrera Graph real con dos tiendas (CI desechable)

El script `apps/commerce-api/src/scripts/verify-inventory-reader.ts` solo admite el indicador CI desechable y los hosts/puertos/nombre de base del laboratorio. Se ejecuta después de `seed-lab-multistore-offers.ts`, sobre los dos sellers marcados A2/B2. Autentica propietarios reales de la semilla a través de HTTP loopback, resuelve la membresía exacta y los derechos que devuelve el API, contrasta totales físicos/reservados y pertenencia de artículos/almacenes con los endpoints anteriores. Llama al lector inerte directamente por Medusa ExecArgs / Graph, sin ruta HTTP nueva. Exige metadata/count/orden suficientes para una fuente completa, paginación agrupada, búsqueda SKU después de paginación lógica y denegación de pertenencia ajena antes de Graph. Crea membresías temporales mediante flujo oficial únicamente en fixture CI (inventario, soporte, contabilidad): recupera su identidad y permisos del API real, prueba la máscara y denegación y elimina en finally por correo exacto y vínculo comprobado, incluso si /me falla. Los auth/invites de prueba restantes desaparecen con DB desechable. No modifica inventario, productos u ofertas. No usa datos privados/producción ni imprime IDs, credenciales o cuerpos HTTP.

La evidencia `AGESTYLES_INVENTORY_READER_EVIDENCE` contiene cantidades/elapsedMs/requests/bytes de endpoints antiguos y de la proyección de lector, además count/skip/filas por Graph. Son mediciones diagnósticas no comparables como latencia HTTP end-to-end: el lector aún corre en exec y no en la API. Si la fuente es parcial, el gate no la acepta como paridad ni abre una ruta; se revisa el contrato observado y corrige el lector separadamente. No declarar mejora de pantalla, exportación ni rendimiento real hasta las pruebas restantes.

Local: 2/2 tests nativos en fixture temporal con API/Graph/Mercur simulados y código de lector exacto; positivo, caída de /me con cleanup, guard no desechable. TypeScript5.9.3 con tsconfig Node16 y declaración estructural de dependencias externas, Prettier, YAML parse y único paso insertado. CI completa es necesaria para comprobar Medusa real; resultado se documenta después.
