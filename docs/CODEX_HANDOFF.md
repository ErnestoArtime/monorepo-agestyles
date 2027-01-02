# Registro de trabajo compartido con Codex

## Turno 2026-11-18 — codex: AG-22 estados robustos de Favoritos Buyer

- Reclamé AG-22 en `docs/TABLERO.md`; cambios limitados a la pantalla `apps/buyer-app/app/(drawer)/(tabs)/favorites.tsx`.
- Añadí un identificador de petición para ignorar resultados y errores de cargas obsoletas cuando cambian favoritos o región, y limpiar correctamente el error al vaciar la lista.
- Ordené los estados vacíos: carga con indicador y texto; error con mensaje separado y botón Reintentar accesible, usando colores de superficie/acción del tema claro u oscuro.
- Verificación ejecutada: `pnpm --filter @agestyles/buyer-app exec tsc --noEmit` → OK; `git diff --check` → OK. No añadí ni ejecuté tests por preferencia del usuario. CI remoto y revisión de Claude pendientes.
- CI #138 (`44201575200`, SHA `4ed81cd`) terminó `success`: lint, formato, unitarias, typecheck, build/smoke del API y exportaciones web Buyer, Negocio y Catálogo. La revisión cruzada de Claude sigue pendiente.

## Turno 2026-11-18 — codex: AG-13 auditoría y recuperación de Buyer

- Revisión de código con codebase-memory: Buyer y Business resuelven los tokens claros/oscuros desde el sistema compartido; Catálogo web define `prefers-color-scheme: dark`.
- Hallazgo funcional en la portada Buyer: si el listado de regiones falla (o vuelve vacío), `selectedRegion` permanece nulo; Home no miraba el estado/error del `RegionProvider` y conservaba el loader de productos indefinidamente.
- El `RegionProvider` expone `reloadRegions`; Home ahora separa carga inicial de región, error/falta de región y carga de productos. Error incluye recuperación accesible con colores del tema activo.
- `pnpm --filter @agestyles/buyer-app exec tsc --noEmit` y `git diff --check` pasan; no ejecuté tests. No hay fixtures visuales en las apps ni navegador Playwright ejecutable en este entorno, por lo que la evidencia renderizada clara/oscura y el resto de las pantallas siguen pendientes en AG-13.
- CI #144 (`44203432915`) solo falló en formato de `apps/buyer-app/app/(drawer)/(tabs)/(home)/index.tsx`; ejecuté Prettier sobre ese archivo y el diff quedó limpio. Nueva ejecución tras este arreglo pendiente.

**Propósito:** dejar constancia de lo que modifica la sesión OpenCode para que Codex lo revise antes de dar por cerrada una fase. No sustituye al plan maestro ni al status: los complementa.

**Tareas y estado:** viven en el [tablero único](./TABLERO.md); este archivo es el registro de turnos (solo añadir al final).

**Regla de coordinación:** antes de tocar un archivo, revisar `git status`; después de tocar, registrar aquí el cambio, el comando de verificación y su resultado. Si Codex ya implementó algo, la entrada lo dice y no se duplica.

---

## Turno 2026-11-17 00:40–01:00 — Lote 0 y reconciliación

**Contexto:** Codex estaba trabajando en `commerce-api`, `storefront-web` y `business-app` con cambios sin commit.

| Cambio | Archivos | Verificación |
|---|---|---|
| Contratos de catálogo | `packages/domain/src/catalog.ts`, `src/index.ts`, `src/fixtures/offers.ts`, `package.json` | `pnpm --filter @agestyles/domain typecheck` |
| Proyección de ofertas | `packages/api-client/src/offers.ts`, `src/store.ts` (`seller.handle`), `package.json` | `pnpm --filter @agestyles/api-client typecheck` |
| Matriz de reutilización | `docs/MATRIZ_REUTILIZACION.md` (nuevo), enlace en `docs/STATUS_PLAN_MAESTRO.md` | revisión manual |
| Tickets | `docs/tickets/LOTE-0-CONTRATOS.md`, `docs/tickets/LOTE-1-VITRINA.md` | revisión manual |

**Hallazgo:** la vitrina (comparación por vendedor) ya estaba hecha en web y nativa; el ticket de Lote 1 se reescribió como consolidación de consultas, no como construcción.

---

## Turno 2026-11-17 01:40–02:20 — Cobertura de typecheck, contrato de cotización y consolidación de ofertas

**Contexto:** Codex movió la cotización a `packages/quotations`, la amplió a carrito completo multi-vendedor y creó `packages/features-buyer`.

| Cambio | Archivos | Verificación |
|---|---|---|
| Typecheck del módulo de cotización (antes no entraba en CI) | `packages/quotations/tsconfig.json`, script `typecheck` en su `package.json` | `pnpm --filter @agestyles/quotations typecheck` → OK |
| Typecheck de tokens (paquete sin verificación) | `packages/design-tokens/tsconfig.json`, script `typecheck` | `pnpm --filter @agestyles/design-tokens typecheck` → OK |
| **No** se añadió typecheck a `@agestyles/icons` | — | Requiere `@types/react`; los apps que lo consumen ya lo verifican de forma transitiva. Decisión reversible si Codex prefiere un task propio |
| Contrato de cotización corregido al modelo real | `packages/domain/src/order-quotes.ts`, `packages/api-client/src/order-quotes.ts` | `pnpm --filter @agestyles/domain --filter @agestyles/api-client typecheck` → OK |
| Consolidación de ofertas: `listProductOffers` admite `variantId`/`regionId`; ficha nativa migrada; `listOffers` deprecada y sin consumidores | `packages/api-client/src/offers.ts`, `src/store.ts`, `apps/buyer-app/app/(drawer)/(tabs)/(home)/product/[id].tsx` | `pnpm typecheck` → 9/9; búsqueda de `listOffers` solo devuelve la definición; export web de buyer OK |

**Corrección importante:** la primera versión de los tipos asumía cotización por vendedor (`seller_id`, `order_id`). Codex evolucionó el módulo a **carrito completo**: `seller_ids: string[]`, `order_group_id`, y aceptación que devuelve `orders: [{ id, seller_id }]`. Los tipos y el cliente ya reflejan ese contrato.

### Evidencia end-to-end (laboratorio aislado)
Comando: `node --env-file=apps/buyer-app/.env.local apps/commerce-api/scripts/verify-order-quotes.mjs`

Resultado:

```json
{"quoteId":"01M7KEWDMYGW26W61D1THNHXA0",
 "orderGroupId":"og_01M7KEWG6T48HSVG423BAA5T2N",
 "childOrders":[{"id":"order_01M7KEWG7J2VCZG07101W4NRGR","seller_id":"sel_01M7K70Z5STVKS9W61ZTY8CWZD"},
                {"id":"order_01M7KEWG7J48Y59XE23CRKG7RX","seller_id":"sel_01M7K70ZF4HSWY4Z83QPNDE039"}],
 "concurrencyAttempts":5,"initialConflicts":4,
 "expiryProbeQuoteId":"01M7KEWK9FV3WS3MCW3SDZ1M0J"}
```

Y en la salida del helper: `Expired quote rejected: status=expired, no order accepted.`

Cubre: cotización de carrito con dos vendedores, claves de idempotencia, rechazo de revisión obsoleta, cinco aceptaciones concurrentes que convergen en **un** grupo con **dos** pedidos hijos, y expiración sin pedido. Es el criterio de salida de quote-first en F1.

### Empaquetado de la app compradora

Comando: `pnpm --filter @agestyles/buyer-app exec expo export --platform web --output-dir /tmp/opencode/buyer-web-check`

Resultado: `exit=0`, bundle web de 5 MB en `_expo/static/js/web/entry-*.js`. Confirma que Metro resuelve la nueva entrada `@agestyles/api-client/offers` en la ficha de producto, no solo TypeScript.

---

## Turno 2026-11-17 02:30–04:00 — Lote 2 PIM v1 (familia y versión)

**Contexto:** Codex seguía con cambios sin commit en `commerce-api`, `storefront-web`, `business-app` y `packages/features-buyer`. No se tocó ninguno de sus archivos en curso salvo `apps/commerce-api/medusa-config.ts` y `apps/commerce-api/package.json`, que son puntos de registro inevitables.

| Cambio | Archivos | Verificación |
|---|---|---|
| Contrato compartido de PIM: `CatalogField`, `CatalogFamilySummary`, `CatalogFamilyVersion`, `CatalogCompatibility`, `compareCatalogProducts` (regla version-scoped portada de Catalogo) | `packages/domain/src/catalog-pim.ts`, `src/index.ts`, `package.json` | `pnpm --filter @agestyles/domain typecheck` → OK |
| Módulo Medusa propio `@agestyles/catalog-pim`: modelos, servicio, validación, mapeo a Mercur | `packages/catalog-pim/**` | `pnpm --filter @agestyles/catalog-pim typecheck` → OK |
| Migración generada por el módulo (sin SQL a mano) | `packages/catalog-pim/src/migrations/Migration20261117004833.ts` + snapshot | `medusa db:generate agestylesCatalogPim` → `Generated successfully` |
| Registro del módulo | `apps/commerce-api/medusa-config.ts`, `apps/commerce-api/package.json` (deps `@agestyles/domain`, `@agestyles/catalog-pim`) | `pnpm typecheck` → 10/10 |
| API admin: listar/crear familia (valida categoría real), crear versión, publicar | `apps/commerce-api/src/api/admin/catalog-families/**` | `verify-catalog-pim-http.ts` |
| API store pública: solo familia activa con versión publicada | `apps/commerce-api/src/api/store/catalog-families/[handle]/route.ts` | ídem |
| Pruebas de reglas | `packages/catalog-pim/test/catalog-pim.test.ts`, script `test` | `pnpm --filter @agestyles/catalog-pim test` → PASS |
| Verificadores de laboratorio | `apps/commerce-api/src/scripts/verify-catalog-pim.ts`, `verify-catalog-pim-http.ts` | ambos OK |
| ADR y ticket | `docs/adr/ADR-004-catalog-family-versioning.md`, `docs/tickets/LOTE-2-PIM.md` | revisión manual |

**Resultado de los verificadores:**

- `verify-catalog-pim.ts`: crea familia + borrador v1, publica v1 (`frozen_at`), crea v2 borrador, confirma que v1 publicada no cambia (`maximum` sigue 240), publica v2 y deja v1 archivada; rechaza handle duplicado, campo inválido (`unit` en `text`) y segundo borrador. Limpia todo al final.
- `verify-catalog-pim-http.ts`:

```json
{"created":201,"listed":1,"publishedVersion":2,"storeReturnsPublished":true,
 "draftLeakBlocked":true,"crossFamilyPublishBlocked":true,"unknownCategoryRejected":true}
```

**Nota operativa (importante para Codex):** el contenedor `agestyles-buyer-api` no monta el repositorio y ejecuta una imagen anterior, así que las rutas nuevas **no** están expuestas en `http://127.0.0.1:19081`. Los handlers se verificaron invocándolos con el contenedor real de Medusa vía `medusa exec`; para probarlas por HTTP hay que reconstruir la imagen o arrancar `medusa develop`.

**Decisiones que Codex debe revisar:**

1. `category_id` referencia `product_category.id` de Medusa, no el `category_slug` heredado (ADR-004 §2).
2. Los atributos/valores se quedan en Mercur; la familia guarda `attribute_handle`/`option_handles`. `option_ids` de Catalogo no se portan.
3. Las escrituras son de plataforma; la autenticación admin la pone el framework por el prefijo `/admin`, sin middleware propio.
4. `model.json()` está tipado como objeto y el snapshot es un array: el cruce se hace en `toFieldsJson` (un solo punto documentado).

**Pendiente declarado, no oculto:** persistir `catalog_family_version_id` en productos y el comparador 2–4 productos quedan para el siguiente incremento. El criterio de aceptación #2 del ticket se cumple a nivel de contrato de comparación, no de persistencia.

---

## Turno 2026-11-17 04:10–05:00 — Producto → versión publicada y comparación pública

**Contexto:** continuación del Lote 2 sobre lo ya verificado. No se tocó código de Codex en curso.

| Cambio | Archivos | Verificación |
|---|---|---|
| Regla pura `validateCatalogSpecifications` (campos de la versión, requeridos, tipos, opciones, mín/máx, normalización) en el paquete compartido | `packages/domain/src/catalog-pim.ts` | prueba en `packages/catalog-pim/test/catalog-pim.test.ts` |
| Asignación producto → versión publicada mediante `metadata` del producto (`catalog_family_id`, `catalog_family_version_id`, `catalog_specifications`), con rechazo de borradores y de valores inválidos | `apps/commerce-api/src/api/admin/products/[id]/catalog-family/route.ts` | `verify-catalog-product-assignment.ts` |
| Lectura pública de comparación 2–4 productos publicados; ignora versiones en borrador y no expone productos no publicados | `apps/commerce-api/src/api/store/catalog-comparison/route.ts` | ídem |
| Servicio: `getPublishedVersionById` (solo publicadas) y `getVersionById` (lectura tipada) | `packages/catalog-pim/src/service.ts` | typecheck |
| Verificador de laboratorio | `apps/commerce-api/src/scripts/verify-catalog-product-assignment.ts` | OK |

**Resultado del verificador:**

```json
{"assignedA":"Voltaje=220","assignedB":"Voltaje=110","comparedRows":2,
 "sameVersionCompatible":true,"draftAssignmentRejected":true,
 "invalidValuesRejected":true,"hiddenFieldExcluded":true,"missingFamilyReported":true}
```

Cubre: rechazo de versión en borrador, rechazo de campo desconocido / fuera de rango / opción inválida / requerido ausente, normalización al publicar la asignación, persistencia en `metadata`, comparación de dos productos de la misma versión excluyendo campos `comparable: false`, producto sin familia reportado como `family_missing`, y limpieza de datos.

**Nota técnica para Codex:** `apps/commerce-api` compila a CommonJS y `@agestyles/domain` es ESM; las rutas cargan las reglas puras con un `import()` dinámico cacheado en vez de un import de valor (TypeScript lo rechaza). Si se prefiere un import estático, la alternativa es un paquete de reglas propio o cambiar la estrategia de módulos del app; no se hizo para no tocar la configuración de build de Medusa.

**Pendiente declarado:** la UI del comparador (web/nativo) y la pantalla de administración siguen pendientes; el endpoint ya entrega la comparación completa.

---

## Turno 2026-11-17 05:10–06:10 — Lote 3 v1: comprobantes de pago manual

**Contexto:** Mercur 2.4.1 no tiene comprobantes de pago manual (revisado en `@mercurjs/core/.medusa/server/src/modules`); es una brecha real del catálogo de capacidades. Se implementó como módulo propio, sin tocar el core.

| Cambio | Archivos | Verificación |
|---|---|---|
| Módulo `@agestyles/manual-payments`: modelo, migración generada, validación pura y servicio con ciclo `pending → verified/rejected` | `packages/manual-payments/**` | `pnpm --filter @agestyles/manual-payments typecheck` + `test` |
| Registro del módulo | `apps/commerce-api/medusa-config.ts`, `apps/commerce-api/package.json` | `pnpm typecheck` → 11/11 |
| API comprador autenticada (enviar/listar comprobantes propios, 404 uniforme para pedidos ajenos) | `apps/commerce-api/src/api/store/orders/[id]/manual-payments/route.ts` | `verify-manual-payments.ts` |
| API admin: cola por estado, verificar conciliando importe/moneda con el pedido, rechazar con motivo | `apps/commerce-api/src/api/admin/manual-payments/**` | ídem |
| Verificador de laboratorio | `apps/commerce-api/src/scripts/verify-manual-payments.ts` | OK |
| ADR y ticket | `docs/adr/ADR-005-manual-payment-proofs.md`, `docs/tickets/LOTE-3-POSTVENTA.md` | revisión manual |

**Resultado del verificador:**

```json
{"orderId":"order_01M7KFW846KNRTAP6EV110DWJE","currency":"eur",
 "depositAccepted":true,"overTotalRejected":true,"wrongCurrencyRejected":true,
 "foreignOrderHidden":true,"duplicatePendingRejected":true,
 "rejectionRequiresReason":true,"resubmitAfterRejection":true,
 "verifiedMatchesOrder":true,"verifyIdempotent":true,"verifiedCannotBeRejected":true}
```

**Decisiones que Codex debe revisar:**

1. Un comprobante pendiente por pedido y vendedor se garantiza con índice único parcial (`status = 'pending'`), no solo en código.
2. Verificar es idempotente; un comprobante verificado no se puede rechazar y uno rechazado no se puede verificar (queda historial).
3. La conciliación exacta importe/moneda se hace al verificar, no al enviar: el envío admite depósitos parciales hasta el total del pedido.
4. El comprador solo accede a pedidos propios; pedido ajeno y pedido inexistente devuelven el mismo 404.
5. `amount` es `numeric` (`model.bigNumber()`); con `model.number()` la migración generaba `integer` y habría roto los céntimos.

**Nota operativa:** mismo límite que el resto: el contenedor no monta el repo; verificado con `medusa exec`, no por HTTP en `:19081`.

---

## Turno 2026-11-17 06:20–06:50 — Mapeo de publicación (pregunta #7)

| Cambio | Archivos | Verificación |
|---|---|---|
| Mapeo único entre el estado heredado (`draft`/`published`/`archived`), el estado de producto de Medusa (`draft`/`proposed`/`published`/`rejected`) y la revisión de Mercur (`pending`/`confirmed`/`declined`/`canceled`) | `packages/domain/src/publication.ts`, export en `index.ts` y `package.json` | `pnpm --filter @agestyles/domain test` → PASS |
| Pruebas de reglas | `packages/domain/test/publication.test.ts` | ídem |

**Decisiones:** `archived` y `rejected` se guardan en `metadata.agestyles_publication_state` y **despublican** el producto (`status: draft`), porque Medusa no tiene estado archivado y un `status: published` obsoleto no debe filtrar un archivado. La revisión de Mercur no cambia por sí sola la visibilidad. El ETL usa `planLegacyImportWrite` en vez de inventar su propio mapeo.

Cierra la pregunta #7 de `docs/MATRIZ_REUTILIZACION.md`.

---

## Hallazgos de capacidades (evidencia estática, Mercur 2.4.1)

Inspección de `@mercurjs/core/.medusa/server/src/modules/product-attribute` y `@mercurjs/types/dist/product/common.js`:

- `ProductAttribute`: `handle`, `name`, `type`, `is_required`, `is_filterable`, `is_variant_axis`, `rank`, `is_active`, `product_id` (global o por producto), `product_option_id`.
- `AttributeType`: `single_select`, `multi_select`, **`unit`**, `toggle`, `text`.
- Valores: `handle`, `name`, `rank`, `is_active`, `product_option_value_id`.
- Links: `product-attribute-category-link`, `product-attribute-option-mirror-link`.
- Ciclo de cambios de producto: `PENDING` (espera acción admin) → `CONFIRMED` / `DECLINED` / `CANCELED`.

**Consecuencia para la matriz:**
- PIM: Mercur cubre atributos tipados (incluida unidad), obligatoriedad, filtrabilidad y eje de variante. La brecha real se reduce a **familias/versiones y metadatos de comparación** (`comparable`, `group`, `help`, min/max). Ticket: `docs/tickets/LOTE-2-PIM.md`.
- Publicación: existe flujo de cambios con aprobación nativa; la decisión pendiente es mapear estados AgeStyles, no construir un módulo de moderación.

---

## Pendiente de revisión por Codex

1. ¿Acepta el contrato de cotización en `packages/domain/order-quotes.ts` tal como quedó (carrito completo, `seller_ids`, `order_group_id`)?
2. ¿Quiere task de typecheck para `@agestyles/icons` con `@types/react` fijado, o lo deja cubierto por las apps?
3. ¿Actualizamos el criterio de F1 en `STATUS_PLAN_MAESTRO.md` con la evidencia de cotización, o lo hace Codex?
4. `packages/quotations/src/migrations` contiene tres migraciones; confirmar que la última (`20261117002638`) es la que corresponde al modelo con `seller_ids`/`order_group_id`.

## Bloqueos que no dependen de código

- **F0/F6:** destino de backup con capacidad. El disco local sigue en ~4.8 GiB libres; no se ejecutan backups ni builds pesados.
- **F4/F5 nativo:** sin dispositivo Android conectado ni macOS/Xcode en este entorno.
- **F8:** requiere decisión go/no-go de negocio.

---

## Turno 2026-11-17 — Facetas, dry-run y cola OpenCode

| Cambio | Archivos | Verificación |
|---|---|---|
| Facetas de categoría desde la API, combinables con búsqueda y compartibles en URL | `apps/storefront-web/src/lib/catalog.ts`, `src/components/product-explorer.tsx`, `src/app/page.tsx`, ruta/verificador de facetas | Agente Codex: typecheck y verificador del laboratorio pasaron en cinco categorías, incluida búsqueda combinada; solo lectura |
| Validador local de paquetes de exportación sintéticos | `tools/migration/**` | Agente Codex: 5 pruebas Node pasan; fixture 15/15 registros válido; `node --check` y `git diff --check` limpios |
| Gateway seller para lectura/envío de cambios de producto | `tools/scripts/seller-lab-gateway.mjs` | Regla local permite GET/POST solo en `/vendor/products/{id}`; falta desplegar junto con la exportación web cuando termine el modo comprador |
| Cola explícita para trabajo en paralelo de OpenCode | `docs/OPEN_CODE_TASKS.md` | OC-01 mapa legado sin filas personales; OC-02 pruebas de cotizaciones con dobles; OC-03 informe de build Android con límite de disco. Se excluyen áreas ya terminadas o en curso |

No se modificó la infraestructura pública en este turno. El portal de negocio se publicará una vez integrada la pantalla de compra que sigue en curso.

---

## Turno 2026-11-17 01:42–02:05 UTC — Modo comprador y publicación de catálogos

| Cambio | Archivos | Verificación |
|---|---|---|
| Modo Comprar en `business-app` con `customer` actor separado, carrito, ofertas, cotización y aceptación; vuelta a Mi negocio conserva el actor `member` | `apps/business-app/app/(buyer)/**`, `app/(tabs)/more.tsx`, `packages/features-buyer/src/business-buyer-session.ts`, `test/business-buyer-session.test.ts` | Agente: typecheck app/features y prueba de namespace customer pasan; Codex: `corepack pnpm typecheck` → 11/11 y `corepack pnpm test` → 4/4 tareas |
| El test de sesión buyer entra ahora en el target Nx raíz | `packages/features-buyer/package.json` | `corepack pnpm test` → 4 tasks succeeded (3 cacheadas) |
| Seller gateway usa el API actual de laboratorio y permite las operaciones Store API que consume el modo Comprar, manteniendo fuera Admin/Vendor no declaradas | `tools/scripts/seller-lab-gateway.mjs`, `docs/seller-web-vps.md` | Preflight cotización 204 con `idempotency-key`; región/productos/ofertas 200; customer anónimo 401; Admin 404. Sin clave/token impreso. |
| Buyer gateway usa el API actual, permite cotizaciones y agrega lecturas públicas de categoría/vendedor necesarias para SSR | `tools/scripts/buyer-lab-gateway.mjs`, `docs/buyer-web-vps.md` | Regiones/productos/ofertas/categorías/vendedores 200; quote preflight 204 con `idempotency-key`; Admin 404 |
| Publicación actualizada del portal de negocio, web compradora y storefront SEO | `apps/business-app/dist/**`, `apps/buyer-app/dist/**`, imágenes Docker de beta existentes | `pnpm seller:web:build` (bundle 3.9 MB), `pnpm lab:web:build:public` (bundle 5 MB), `pnpm nx build @agestyles/storefront-web`; `docker compose` reconstruyó solo los tres contenedores web ligeros. En Internet: buyer/seller/storefront 200; faceta `flip-flops` con productos y página de vendedor con productos. |

## Turno 2026-11-17 02:05–02:10 UTC — Compra sintética por gateway público

| Cambio | Archivos | Verificación |
|---|---|---|
| Verificación del checkout de comprador a través del gateway público, usando solo el API de laboratorio | `apps/buyer-app/scripts/verify-apk-gateway.mts` (sin cambios) | `node --env-file=apps/buyer-app/.env.local apps/buyer-app/scripts/verify-apk-gateway.mts https://descargas.eav-labs.com/agestyles-lab` → PASS; dos vendedores, envío por tienda y dos pedidos seller-scoped en el grupo `og_01M7KM63Q1QTRECRSAZHF4KQYW`. Verifica además Admin/Vendor no disponibles y endpoints de historial sin sesión respondiendo 401. |

La prueba creó un pedido sintético en la base aislada del laboratorio y usó `pp_system_default`; no escribió en Supabase ni en producción. Esto verifica el flujo API a través del gateway público, pero no sustituye el recorrido visual en Android ni el checkout desde la interfaz web.

## Turno 2026-11-17 — Contrato puro de aceptación de cotizaciones (OC-02)

| Cambio | Archivos | Verificación |
|---|---|---|
| Decisiones puras de precondición/transición para aceptar una cotización; la ruta Medusa consume los helpers | `packages/domain/src/order-quotes.ts`, `apps/commerce-api/src/api/store/order-quotes/[id]/accept/route.ts` | Decisión extraída: revisión inválida/obsoleta, aceptar, expirar y no disponible. Transiciones extraídas: recotizar (incrementa revisión), marcar expirada/no disponible, accepting y accepted. La ruta sigue siendo responsable de cargar el grupo existente y de ejecutar el workflow de checkout bajo lock. |
| Fixtures sintéticos y prueba determinista | `packages/domain/test/order-quotes.test.ts`, `packages/domain/package.json` | `corepack pnpm --filter @agestyles/domain test` → PASS; `corepack pnpm test` → 4/4 tareas; `corepack pnpm --filter @agestyles/domain typecheck` → PASS; `corepack pnpm --filter @agestyles/commerce-api typecheck` → PASS. `git diff --check` limpio. |

La aceptación repetida prueba que el helper devuelve la misma decisión/grupo antes de revisar la revisión enviada, evitando pedir otro checkout. La lectura efectiva del grupo y la recuperación del resultado siguen siendo integración API, cubiertas por los verificadores de laboratorio existentes; no se simularon workflows ni lock. No hubo llamadas a red, DB, Redis ni cambios en el laboratorio durante esta prueba unitaria.

**Hallazgo corregido:** ambos gateways apuntaban al proceso previo `19080`; el laboratorio vigente está en `19081`. El storefront público, además, necesitaba `GET /store/product-categories` y `GET /store/sellers`; al añadir esas lecturas públicas, SSR dejó de mostrar el estado de catálogo no disponible y renderizó productos. No se tocaron DNS, túnel, Supabase ni datos de producción. No se ejecutó build nativo Android/iOS.

---

## Turno 2026-11-17 — OC-01: mapa del esquema legado (solo esquema)

**Tarea tomada:** OC-01 de `docs/OPEN_CODE_TASKS.md` (P0). OC-02 se completó en paralelo y está documentada arriba; OC-03 y OC-04 siguen disponibles. No se modificó código ni configuración para OC-01, y no se tocaron las áreas publicadas o en curso (`storefront-web`, `business-app`, `features-buyer`, gateways).

| Cambio | Archivos | Verificación |
|---|---|---|
| Mapa entidad-a-entidad del esquema de `Agestyles-Catalogo` con destino propuesto en Medusa/Mercur/AgeStyles, brechas y pendientes | `docs/migration/legacy-source-map.md` (nuevo) | revisión manual del documento; `git diff --check` sobre el archivo nuevo |
| Registro del turno | `docs/CODEX_HANDOFF.md` | este apartado |

**Fuente inspeccionada:** `/home/ernesto/proyectos/Agestyles-Catalogo`, rama `develop`, HEAD `cc0a810` (2026-11-16 16:22 +0100). Solo lectura.

**Método:** lectura de `scripts/supabase-schema-from-zero.sql` (baseline de 21 tablas) y de 17 migraciones de `supabase/migrations/` elegidas por entidad; lectura de `src/lib/cartCurrencySummary.ts`, `exchangeRate.ts` y `optimizedImage.ts` para moneda y medios. No se leyó ninguna fila, dump, `auth.users`, objeto de Storage ni credencial; no se abrió conexión a Supabase/PostgreSQL ni se ejecutó migración.

**Hallazgos nuevos que afectan al ETL:**

1. El baseline `scripts/supabase-schema-from-zero.sql` **no es un dump** de la base viva: reordena políticas y contiene columnas luego sustituidas (`stores.owner_id` → `merchant_id`). Antes del ETL hace falta un `pg_dump --schema-only` autorizado y contrastarlo con el mapa.
2. `20261116120000_merchant_product_media.sql` (la migración no aplicada) **no crea tablas**: solo añade RPC de alta/baja/imagen principal de producto para vendedor. Es un cambio de funciones, no de esquema; aun así debe revisarse su intención antes de aplicarla.
3. `merchant_product_publication_requests` usa `pending/approved/rejected/withdrawn`, cuatro estados que el mapeo actual de `packages/domain/src/publication.ts` no cubre (ese contrato solo mapea `draft/published/archived`). Habrá que extenderlo antes de importar productos.
4. Hay **dos** tablas de favoritos con la misma semántica (`public.user_favorites` sobre `auth.users` y `public.wishlist` sobre `profiles`): el ETL debe unirlas con deduplicación, no duplicarlas.
5. El contrato intermedio incluye `customer_preferences`, pero **no existe tabla fuente** para preferencias: no deben fabricarse registros.
6. Moneda: el legacy admite USD y CUP por producto/variante, totales separados por moneda y `app_settings.cup_per_usd` con snapshot en pedidos; Medusa usa una moneda por región/carrito. La decisión de regiones o conversión queda marcada como pendiente P0 en el mapa.
7. Stock sin ubicación: `product_variant_stock` y `product_size_stock` pueden duplicar el saldo; Medusa exige `stock_location`. Hay que fijar saldo canónico y una ubicación por tienda.

**Pendiente de revisión por Codex:** confirmar las equivalencias propuestas (organización ↔ merchant, seller ↔ store), la tabla de estados de pedido y el mapeo de los seis roles de membresía antes de diseñar el importador. El mapa no es un export ni una conciliación.

## Turno 2026-11-17 02:14–02:20 UTC — Accesibilidad y navegación del catálogo

| Cambio | Archivos | Verificación |
|---|---|---|
| Foco visible para campos de búsqueda y ordenación; estado de foco en sus contenedores | `apps/storefront-web/src/app/styles.css` | `corepack pnpm nx run @agestyles/storefront-web:typecheck` → 1 tarea correcta; detector mecánico sin hallazgos |
| Contraste de textos secundarios y estados pequeños ajustado a tonos grafito/cálidos más oscuros, manteniendo los acentos claros sobre superficies azul noche | `apps/storefront-web/src/app/styles.css` | valores anteriores `#888` y `#8a8883` daban 3.54:1 sobre blanco; estilos afectados pasan a `#5b574f` (contraste superior a 7:1 sobre blanco) |
| El enlace de Favoritos sin destino se retiró; no existe almacenamiento ni pantalla de favoritos que pudiera conectarse sin inventar comportamiento | `apps/storefront-web/src/app/page.tsx` | revisión de la navegación de cabecera |
| Catálogo paginado a 48 productos por página; API recibe offset, el estado muestra rango/total y los enlaces anterior/siguiente conservan búsqueda y categoría | `apps/storefront-web/src/lib/catalog.ts`, `src/app/page.tsx`, `src/components/product-explorer.tsx` | typecheck de storefront aprobado; al solicitar una página fuera de rango se usa la última página válida |
| Movimiento reducido desactiva desplazamiento suave y transiciones/transformaciones decorativas de los controles del storefront | `apps/storefront-web/src/app/styles.css` | regla `prefers-reduced-motion` aplicada a animaciones presentes |

`git diff --check` pasó. No se desplegó, no se modificó backend y no se tocaron datos. El detector ejecutado sobre los cuatro archivos modificados devolvió `[]`.

## Turno 2026-11-17 02:10–02:32 UTC — Contrato de cotizaciones, mapa legacy y seguimiento buyer

| Cambio | Archivos | Verificación |
|---|---|---|
| OC-02: decisiones puras de aceptación de cotización extraídas y usadas por la ruta real; casos de revisión, expiración, disponibilidad, recotización y aceptación repetida | `packages/domain/src/order-quotes.ts`, `packages/domain/test/order-quotes.test.ts`, `packages/domain/package.json`, ruta `apps/commerce-api/src/api/store/order-quotes/[id]/accept/route.ts` | Agente: `pnpm test` 4/4, typecheck domain y commerce-api y `git diff --check` pasan. Workflow, locks y lectura del grupo siguen siendo integración. |
| OC-01: mapa propuesto de entidades origen/destino | `docs/migration/legacy-source-map.md`, estado actualizado en `docs/OPEN_CODE_TASKS.md` | Trabajo OpenCode: lectura solo de esquema/código histórico; sin filas, credenciales, conexión ni migraciones. Incluye brechas de moneda, inventario, roles, estados y medios; requiere contraste con esquema vivo restaurado. |
| Seguimiento por línea en detalle de compra; lectura separada por pedido hijo, enlace externo solo HTTPS | `apps/buyer-app/app/(drawer)/(tabs)/account/orders/[id].tsx`, `packages/api-client/src/order-tracking.ts`, `packages/api-client/package.json`, `tools/scripts/buyer-lab-gateway.mjs`, `docs/buyer-web-vps.md` | Typecheck buyer/API-client y raíz 11/11; `pnpm test` 4/4. Beta compradora exportada/publicada: página 200, bundle servido contiene el cliente y texto de error actualizado, health local 200. Preflight tracking 204; Admin 404. **Brecha runtime:** el API público vigente responde `Cannot GET /store/orders/{id}/tracking` (404), así que no se confirmó autorización sin sesión ni hay seguimiento end-to-end. No se reconstruyó el API por capacidad del host (3.7 GiB libres, 99% usado). |
| Correcciones de accesibilidad/navegación del catálogo | `apps/storefront-web/src/app/styles.css`, `src/app/page.tsx`, `src/components/product-explorer.tsx`, `src/lib/catalog.ts` | Typecheck y detector sin hallazgos; `corepack pnpm nx build @agestyles/storefront-web` pasó. Imagen estática desplegada sin recrear API. Home/categoría públicas 200; CSS servido incluye regla de movimiento reducido y estilos de paginación. No se verificó visualmente con teclado/lector. |
| Verificación de Nx y estado de calidad | `/tmp/agestyles-nx-graph.json` (artefacto temporal) | `corepack pnpm exec nx graph --file=/tmp/agestyles-nx-graph.json --open=false --watch=false` → JSON generado; `corepack pnpm typecheck` 11/11, `corepack pnpm test` 4/4 y `git diff --check` pasan. |

No se tocaron Supabase, DNS, Cloudflare, Admin API ni el API de producción. Las fases F0/F6/F8 siguen abiertas; este avance no es un permiso de migración/cutover.

## Turno 2026-11-17 02:32–02:39 UTC — Ownership de repositorio

| Cambio | Archivos | Verificación |
|---|---|---|
| Añadido propietario de código por defecto para todas las rutas | `.github/CODEOWNERS` | Identidad `@ErnestoArtime` coincide con el dueño indicado por el usuario para `ErnestoArtime/monorepo-agestyles`. El archivo documenta que GitHub debe exigir code-owner review en reglas de rama para hacerlo obligatorio; no se modificaron reglas remotas. |

## Turno 2026-11-17 02:42–03:02 UTC — Seguimiento de pedidos: ajuste local y verificación fallida

| Cambio / hallazgo | Archivos | Verificación |
|---|---|---|
| El handler de seguimiento tolera una referencia nula de fulfillment, y el verificador ahora exige un pedido customer limpio antes de crear uno temporal. La limpieza borra la etiqueta/prueba, revierte los marcadores de envío y usa el workflow de cancelación de Medusa; ya no borra directamente el fulfillment. | `apps/commerce-api/src/api/store/orders/[id]/tracking/route.ts`, `apps/commerce-api/src/scripts/verify-order-tracking.ts` | `pnpm --filter @agestyles/commerce-api typecheck` pasa; `git diff --check` pasa. El verificador `medusa exec` **no pasó**, así que no se declara seguimiento validado. |
| El API desplegado sigue sin esa ruta (`Cannot GET`); no se reconstruyó su imagen. Al probar el verificador en el laboratorio, aparecieron dos fulfillments con etiqueta sintética de corridas anteriores. Una corrida de esta sesión creó y luego retiró su fulfillment de prueba; otra dejó un fulfillment sin envío/etiquetas y la cancelación no se pudo confirmar porque la relación order–fulfillment del fixture estaba inconsistente. El estado final de esa relación no se considera verificado. | Laboratorio local PostgreSQL/Redis aislado | No se tocó Supabase, DNS ni producción. No repetir la prueba sobre este fixture; hace falta restaurar o preparar un pedido aislado limpio y comprobar reservas/stock antes de continuar. |

No se hizo despliegue ni se anunció el endpoint como activo. F4 sigue parcial.

## Turno 2026-11-17 03:02–03:06 UTC — Revisión de probe de precio F1

| Cambio / hallazgo | Archivos | Verificación |
|---|---|---|
| Análisis de solo lectura encontró que `apps/commerce-api/scripts/verify-order-quotes.mjs` ya implementa una mutación temporal de +1 sobre la escala de A2, valida `409/requoted` y restaura/compara la escala original en `finally`. Solo ejecuta esa rama si el vendedor tiene región EUR; el estado anteriormente registrado dice que A2 no la tiene y queda a EUR 49. | Sin cambios en código; consolidado en `docs/STATUS_PLAN_MAESTRO.md`, `docs/PLAN_COMPLETION_AUDIT.md` y `docs/architecture/medusa-mercur-capability-matrix.md` | El comando `lab:verify:order-quotes` es compuesto: además crea un grupo y pedidos A2+B2, toca stock temporalmente y verifica expiración. No se ejecutó ni se comprobó el estado vivo de región/precio. Se añadió OC-06 para que OpenCode cree un probe price-only, con salida no destructiva `unsupported` sin EUR y sin ejecutarlo. |

## Turno 2026-11-17 03:08–03:10 UTC — Healthchecks de la composición local (F2)

| Verificación | Resultado |
|---|---|
| `docker compose --env-file apps/commerce-api/.env -f infra/compose/mercur-lab.yaml ps` | PostgreSQL y Redis: `running healthy`. La variable de entorno se usó solo para interpolación; no se imprimió. |
| Compose de buyer, seller y storefront | API y las tres webs: `running healthy`; gateways están arriba (no tienen healthcheck Compose declarado). |
| Endpoints locales | API en `19080/health` y `19081/health`: 200; buyer `18083/healthz`, storefront `18084/healthz`, business `18085/healthz`: 200. |

Esto confirma el health local del laboratorio y las tres webs en este corte, no el build nativo ni el flujo de login/API completo. No se modificó infraestructura ni se hizo despliegue.

## Turno 2026-11-17 — Revalidación de permisos de vendedor

| Verificador | Resultado |
|---|---|
| `corepack pnpm lab:verify:seller-roles` | **54/54 comprobaciones pasaron** para dueño, gestor y solo lectura en Sole Society/A2, incluyendo la segunda tienda A2, cambios/revocación de rol y rechazo de accesos a la organización ajena. Salió con código 0. El script retira artículos y membresías sintéticas en `finally`. |
| `corepack pnpm lab:verify:kickz-roles` | **Falló** antes de terminar B1/B2: `GET /vendor/orders?limit=20&fields=id,display_id,status,total` devolvió 500 (`An unknown error occurred`) donde el guion esperaba 200. Salió con código 1; su bloque `finally` limpió las membresías creadas. No se repitió para evitar dejar más cuentas sintéticas. |

El fallo no demuestra por sí solo un defecto de permisos; requiere diagnosticar los logs del proceso Medusa local y la consulta de pedidos de Kickz antes de aceptar de nuevo los 46 checks históricos. No se modificó el código ni la base del laboratorio fuera de las escrituras temporales de los verificadores. Se actualizó la fila F1 de `docs/STATUS_PLAN_MAESTRO.md` para que no presente la matriz Kickz como revalidada.

Se dejó OC-08 en `docs/OPEN_CODE_TASKS.md` para que OpenCode examine dependencias, configuración y logs ya disponibles en solo lectura. No se reiniciará el proceso ni se repetirá la matriz durante ese análisis.

## Turno 2026-11-17 03:28 UTC — Aislamiento de lectura para `/vendor/orders`

| Alcance | Resultado |
|---|---|
| Mismo owner sintético Kickz, GET solo lectura en `127.0.0.1:19081`; sin escribir pedidos, stock ni membresías | `Kickz Corner` (B1) responde 500 con campos predeterminados, `?limit=20`, `?fields=id` y `?fields=id,display_id,status,total`. `agestyles-lab-b2` responde 200 en las mismas cuatro consultas. |

Esto descarta que el fallo observado dependa solamente de los campos personalizados del verificador. El problema sigue acotado a B1 o a los pedidos/relaciones que la consulta incluye para esa tienda; no identifica una fila ni prueba la causa. Se inspeccionó el handler instalado de Mercur 2.4.1: arma `getOrdersListWorkflow` con el filtro seller añadido por middleware y aplica los campos predeterminados de `vendorOrderQueryConfig`. No se consultó la base directamente ni se accedió a datos de cliente. OC-08 recibió esta comparación diferencial para investigar en solo lectura.

## Turno 2026-11-17 — OC-03: preparación Android, solo medición

| Cambio | Archivos | Verificación |
|---|---|---|
| Informe de readiness para comprador y negocio | `docs/mobile/android-build-readiness.md`; OC-03 actualizado en `docs/OPEN_CODE_TASKS.md` | Node 24.18, Java 21.0.13, Expo 54.0.38, Android SDK 6.3 GiB, ADB 37.0.1; `adb devices -l` vacío. Buyer tiene proyecto Android generado localmente; Business requiere prebuild. No hay EAS ni `eas.json`; falta system image/AVD. Disco: 3.7 GiB libres frente al mínimo de 8 GiB. Ambas `.env.local` apuntan a localhost y deben usar el gateway público de laboratorio para una app física. No se ejecutó Gradle/EAS/prebuild, no se descargó nada y no se tocó código de apps. |

---

## Turno 2026-11-17 — OC-05: auditoría del ecosistema de iconos

**Tarea tomada:** OC-05 de `docs/OPEN_CODE_TASKS.md` (P1, “lista para OpenCode”). Auditoría de solo lectura: no se editó código de app, no se instalaron paquetes y no se publicó nada. OC-04 se descartó porque sus archivos permitidos (`package.json`, `nx.json`, `.github/workflows/ci.yml`) tienen cambios sin commit de la sesión Codex; OC-06 y OC-07 siguen libres.

| Cambio | Archivos | Verificación |
|---|---|---|
| Informe de adopción del paquete de iconos, con evidencia por app y brechas priorizadas | `docs/ui/icon-ecosystem-audit.md` (nuevo) | búsquedas estáticas y comparación automática de glifos; `git diff --check` limpio |
| Registro del turno | `docs/CODEX_HANDOFF.md` | este apartado |

**Alcance revisado:** `packages/icons` (ambas entradas, 40 glifos), `buyer-app` (10 archivos que tocan iconos), `business-app` (6) y `storefront-web` (5, 13 usos), más `docs/design-system.md` en solo lectura. Excluidos `references/**`, `node_modules`, `dist` y los SVG de marca.

**Resultado:** el paquete es la única fuente en las tres apps (sin `lucide-react`, `lucide-react-native` ni `@expo/vector-icons` directos), la paridad web/nativo es 40/40 y `react-native-svg` coincide con el peer en ambas apps Expo.

**Brechas P1 encontradas (no corregidas, por ser auditoría):**

1. `IconSymbol` resuelve nombres desconocidos a `help` con `name: string` y dos llamadas fuerzan `as any` (`payment-step.tsx:68`, `order-confirmation/[id].tsx:207`): un nombre nuevo se dibuja como `?` sin error de TypeScript.
2. El botón de eliminar del carrito es solo-icono y no tiene etiqueta accesible (`cart-item.tsx:63-65`).
3. Los botones de cantidad usan texto `-`/`+` y no tienen rol ni etiqueta, aunque `minus`/`plus` existen en el paquete (`cart-item.tsx:49-60`).
4. La selección de pago usa `✓` de texto y no anuncia el estado (`payment-step.tsx:55-83`).
5. El estado de error usa el glifo `help` porque no hay glifo de alerta (`operation-list.tsx:22`).

También quedan P2 de consistencia: trazo 2.2 solo en pestañas del comprador, tamaños de 17–19 px en controles y 12–15 px en enlaces, `#111B2D`/`#FFFFFF` duplicados fuera de tokens y `⌕`/`↗` como glifos de texto en el storefront. P3: `packages/icons` no tiene target de typecheck propio (la cobertura es indirecta vía apps) y no aparece en `transpilePackages` del storefront aunque exporta `.tsx` sin compilar.

**Requiere dispositivo:** trazo real, tamaño de tab bar en 360 dp, anuncio de `radio`/`checked` con TalkBack y diferencia de color por defecto web/nativo. No se ejecutó typecheck ni build para no mezclar el estado sin commit de Codex.

## Turno 2026-11-17 — Diagnóstico de lectura de pedidos Kickz/B1 (OC-08)

| Alcance | Resultado |
|---|---|
| Revisión estática de Mercur 2.4.1/Medusa 2.22.3, configuración de laboratorio y observabilidad disponible; sin requests nuevos, escrituras, cambios de servicios ni consultas a la base | Informe `docs/lab/kickz-orders-500.md`. B1 sigue fallando en la evidencia previa con filtros explícitos de campos distintos; B2 responde 200. El proceso Medusa vigente corre en el host y stdout/stderr son pipes sin log persistido disponible en esta revisión. |

El handler de Mercur aplica permiso, validación de `vendorOrderQueryConfig.list` y filtro seller antes de ejecutar `getOrdersListWorkflow`; luego normaliza colecciones de pago. Su configuración combina campos de pedido con relaciones anidadas, así que `?fields=id` no aísla necesariamente una lectura mínima. Esto acota la investigación a la consulta seller-scoped de B1 o sus relaciones; no prueba una causa raíz ni autoriza a revalidar la matriz. Se documentó la siguiente captura de stack trace redactada para una ejecución autorizada y en laboratorio. F1 permanece abierta. No se modificó código de aplicación ni `docs/STATUS_PLAN_MAESTRO.md`.

## Turno 2026-11-17 03:48–04:01 UTC — Gates F0/F1/F2/F4/F7

| Cambio/evidencia | Archivos / verificación |
|---|---|
| F0: nueva medición solo lectura del host | 6 CPU, 11 GiB RAM, 3.5 GiB libres (99% usado), 3.1 GiB disponibles, swap 2 GiB con 236 KiB libres. No se limpiaron imágenes/volúmenes ni se inició backup/build nativo. |
| F1 OC-06: probe aislado de revisión de precio A2 | `apps/commerce-api/scripts/verify-price-revision.mjs`. Verifica API/Postgres loopback antes de mutaciones; consulta región primero y devuelve `unsupported` antes de carrito/cotización si falta EUR; rama viable restaura y compara cada campo de la escala original. No se ejecutó. `node --check` y Prettier pasan. |
| F2 OC-04: lint y formato incremental | `eslint.config.mjs`, `.prettierrc.json`, `.prettierignore`, `package.json`, lockfile y CI. ESLint 9.39.2 con reglas por stack; `pnpm lint` → 0 errores/36 warnings; `pnpm format:check` → PASS; install de lockfile congelado → PASS (modo `--lockfile-only`). Markdown y lockfile excluidos con motivo documentado. |
| F4/F7: controles de compra accesibles | `apps/buyer-app/components/cart-item.tsx` y `components/checkout/payment-step.tsx`: etiquetas/roles para cantidad/eliminación, iconos minus/plus/check y estado `radio/checked`. `pnpm typecheck` → 11/11; `pnpm test` → 4/4. TalkBack no probado. |
| F4 OC-07: procedimiento de tracking aislado | `docs/mobile/order-tracking-verification.md`: contrato sintético, workflow solo en PostgreSQL/Redis desechables con `run_id`, propiedad buyer, logs saneados y descarte integral. No se ejecutó ni se llamó API/DB. |
| Web/APK: respuesta HTTP externa | `catalogo.eav-labs.com`, `tienda.eav-labs.com`, `negocio.eav-labs.com` y el APK publicado responden 200. El gateway no expone healthchecks bajo sus rutas públicas; no se toma un 404 a `/health` como fallo de producto. Esto no valida render visual ni compra. |

`pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm typecheck`, `node --check` del probe y `git diff --check` pasan. No se hizo build ni despliegue por el espacio disponible. Las fases F0/F1/F2/F4/F7 siguen parciales; backup/restore, Android/iOS/TalkBack, 500 de Kickz/B1, tracking runtime, ETL, checkout UI, UAT y gates de producción permanecen abiertos. `references/` continúa excluida.

**CI del commit:** GitHub Actions run [44014525470](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44014525470), SHA `332bda3`, terminó `success`: install frozen, lint, format-check, tests, typecheck y los tres builds web completados.

## Turno 2026-11-17 — corrección de tipos en el paquete de iconos

La revisión de Git confirmó que `main` estaba sincronizada con `origin/main` y no había cambios locales previos que subir. Se consultaron los patrones de rama y remoto en `Agestyles-Catalogo`, `beauty-saas`, `nx-monorepo` y `stores`; no se modificaron esos repositorios.

En `buyer-app`, `IconSymbol` ahora restringe sus alias a las claves declaradas y valida sus glifos con `IconName`; se eliminó el fallback silencioso a `help`. El tipo del icono de los proveedores de pago también quedó ligado al catálogo compartido y se quitaron los casts `as any` de checkout y confirmación. No se añadieron dependencias.

Verificación local: typecheck de buyer-app, ESLint en cuatro archivos de código, Prettier en los archivos tocados y `git diff --check`. `references/` permanece fuera del control de versiones. Las brechas de accesibilidad del carrito y la selección de pago, los glifos de texto y la validación nativa siguen abiertas.

---

## Turno 2026-11-17 — Cierre de brechas P1 de la auditoría de iconos

**Contexto:** la cola `docs/OPEN_CODE_TASKS.md` no tiene tareas abiertas (OC-01 a OC-08 cerradas). Se revisó el estado real de las brechas de OC-05: Codex ya había corregido las P1 #1–#4 en `icon-symbol.tsx`, `payment-step.tsx` y `cart-item.tsx` (tipado `IconSymbolName` sin fallback, `minus`/`plus`, `check` con `radio/checked`), así que no se tocaron esos archivos, que siguen con cambios sin commit.

| Cambio | Archivos | Verificación |
|---|---|---|
| Glifo `alert` (`TriangleAlert`) añadido a las dos entradas del paquete | `packages/icons/src/index.web.tsx`, `packages/icons/src/index.native.tsx` | paridad 41/41 sin nombres exclusivos; `alert` presente en ambas |
| El estado de error deja de usar el glifo de ayuda | `apps/business-app/components/operation-list.tsx` | `corepack pnpm --filter @agestyles/business-app typecheck` → PASS |
| Pestañas de negocio con tokens en lugar de literales (`#111B2D`, `#FFFFFF`, `#171717`, `#6F6F6B`, `#E4E4DF`) | `apps/business-app/app/(tabs)/_layout.tsx` | mismo typecheck; `git diff --check` limpio |
| Estado posterior anotado en el informe | `docs/ui/icon-ecosystem-audit.md` | revisión del apartado 8 |

**Siguen abiertas:** grosor 2.2 solo en pestañas del comprador, tamaños de control fuera de 20–24 px, `⌕`/`↗` como glifos de texto en el storefront (área publicada), prop `weight` ignorada en `IconSymbol`, typecheck propio de `@agestyles/icons` y su ausencia en `transpilePackages`. No se ejecutó build, instalación ni despliegue; la validación visual/TalkBack sigue pendiente de dispositivo.

---

## Turno 2026-11-17 — Segunda tanda de pendientes de iconos

**Contexto:** sin tareas abiertas en `docs/OPEN_CODE_TASKS.md`, se continuó con la lista de pendientes del apartado 8 de `docs/ui/icon-ecosystem-audit.md`. Codex ya había commiteado su corrección de tipos en `636a774`, así que no se pisó trabajo en curso.

| Cambio | Archivos | Verificación |
|---|---|---|
| Typecheck propio del paquete de iconos | `packages/icons/tsconfig.json` (nuevo), `packages/icons/package.json` (`typecheck`, `@types/react@19.1.17` dev), `pnpm-lock.yaml` | `corepack pnpm --filter @agestyles/icons typecheck` → PASS; Nx lo incluye: `pnpm typecheck` 12/12 |
| `@agestyles/icons` añadido a `transpilePackages` | `apps/storefront-web/next.config.ts` | typecheck del storefront dentro del run 12/12 |
| Prop `weight` muerta eliminada; tamaños 18→20 | `apps/buyer-app/components/ui/icon-symbol.tsx`, `components/ui/collapsible.tsx` | typecheck buyer 12/12 |
| Trazo de pestañas sin el 2.2 del estado enfocado | `apps/buyer-app/app/(drawer)/(tabs)/_layout.tsx` | revisión; el estado sigue por color |
| Controles a 20 px y menús de cabecera 28→24 | `apps/business-app/app/(tabs)/{_layout,index,more,team}.tsx`, `app/index.tsx`, `components/operation-list.tsx`, `apps/buyer-app/components/cart-item.tsx`, `components/android-app-link.tsx`, `app/(drawer)/(tabs)/({home,cart})/_layout.tsx` | typecheck 12/12 |
| `⌕`/`↗` sustituidos por `search`/`arrowUpRight` decorativos | `apps/storefront-web/src/components/product-explorer.tsx`, `src/app/page.tsx`; glifo nuevo en ambas entradas de `packages/icons` | paridad 42/42; typecheck storefront 12/12 |

**Verificación global:** `corepack pnpm typecheck` 12/12, `pnpm lint` 0 errores (36 warnings preexistentes), `pnpm test` 4/4, `git diff --check` limpio, paridad 42/42. No se ejecutó build, despliegue ni llamada a API/DB.

**Bloqueo detectado para commitear:** `pnpm format:check` falla en 17 de los archivos tocados porque nunca siguieron el baseline de `.prettierrc.json` (punto y coma y comillas dobles); el storefront y varias pantallas usan otro estilo. No se reformatearon en masa: hace falta que Codex decida si se formatean esos archivos, se ajusta la configuración o se amplía `.prettierignore`. `FORMAT_BASE_REF` en CI solo evalúa lo commiteado, así que este árbol no altera el CI mientras no se commitee.

**Siguen abiertas:** corazón decorativo de 19 px en tarjetas del storefront, `#FFFFFF` literal en `android-app-link`, divergencia del color nativo por defecto (`#171717` vs `currentColor`), rango 12–16 px para iconos en línea sin documentar y validación visual/TalkBack en dispositivo.

---

## Turno 2026-11-17 — prueba de contrato para tracking buyer

Se añadió `apps/commerce-api/test/order-tracking-route.test.mjs` y el target `test` del paquete Commerce API. La prueba ejecuta el handler con `QUERY.graph` simulado y cubre autenticación 401, aislamiento de un pedido ajeno con 404 sin label, y respuesta del owner con shipments por línea. No usa base de datos.

Verificación local: `pnpm test` 6/6, `pnpm typecheck` 12/12, lint 0 errores/20 warnings, Prettier y ESLint dirigido pasan. Nx infiere el target `test` del paquete. La ruta continúa pendiente de imagen/despliegue en el API; el verificador runtime sigue en pausa mientras haya fulfillment de fixture sin limpiar. CI de este cambio queda pendiente.

## Turno 2026-11-17 — autenticación buyer/member desde un único acceso (F5)

La revisión F5 confirmó que el modo comprador conservaba el token de negocio, pero pedía correo y contraseña de nuevo para el actor `customer`. Se añadió `loginBusinessAndBuyerActors` en `packages/features-buyer/src/business-buyer-session.ts` y el SDK buyer compartido `apps/business-app/context/buyer-actor.ts`. Tras autenticar `member`, la app limpia el token buyer anterior, intenta autenticar `customer` con las mismas credenciales y verifica el perfil; cada JWT mantiene su almacenamiento prefijado independiente. Si ese actor no existe/no autentica, el acceso de negocio continúa y el comprador queda sin sesión autenticada. No se guarda la contraseña.

`business-context.tsx` llama al coordinador al iniciar sesión; la ruta `app/(buyer)/index.tsx` reutiliza el mismo SDK/sesión para detectar el customer autenticado. Se ampliaron los checks sintéticos para login dual, limpieza buyer previa, fallo del actor buyer sin bloquear member y fallo de member sin intentar buyer. Verificaciones locales: test del paquete PASS; typecheck de Business y `features-buyer` PASS; ESLint dirigido sin errores; Prettier y `git diff --check` PASS. No se probaron cuentas reales/sintéticas en el API ni el cambio de modo en navegador/dispositivo. F5 sigue parcial: falta probar login enlazado en UI, refresh/revocación y logout por actor/todos.

El commit `598c7da` está en `main`; GitHub Actions run [44029135950](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44029135950) terminó `success`, incluyendo lint, formato, tests, typecheck y los tres builds web. No hubo despliegue runtime.

## Revisión del detalle de pedidos buyer — 17 de noviembre de 2026

Se revisó el cambio local pendiente en `apps/buyer-app/app/(drawer)/(tabs)/account/orders/[id].tsx` y `apps/buyer-app/lib/status-labels.ts`. ESLint detectó que el helper puro llamado `useStatusLabel` se invocaba dentro de callbacks/condiciones como si fuera un hook; se renombró a `getStatusLabel`. El detalle usa además `PAYMENT_STATUS_LABELS` para el estado de pago. Verificación: typecheck de `@agestyles/buyer-app` PASS, ESLint dirigido sin errores, Prettier y `git diff --check` PASS. Esto es solo presentación del detalle; tracking en runtime aún depende de publicar la ruta del API y probarla con un fixture limpio.

## Revisión de tareas OpenCode y tema comprador — 17 de noviembre de 2026

Se revisó `docs/OPEN_CODE_TASKS.md`: OC-01–OC-08 ya estaban documentadas como cerradas o con ejecución/runtime expresamente pendiente. OC-09 era la única tarea local que se podía adelantar sin dispositivo ni publicación.

En la auditoría se encontró que `apps/buyer-app/app.json` fijaba `userInterfaceStyle: "light"`, aunque las pantallas consultan `useColorScheme()`. Se cambió a `automatic` y se amplió el alcance registrado de OC-09. Business declara `automatic` y consume `@agestyles/design-tokens`; el storefront tiene media queries `prefers-color-scheme` en sus hojas de estilos.

Gates locales, sin builds nativos/web ni llamadas de red: `corepack pnpm typecheck` → 12/12; `corepack pnpm lint` → 0 errores, 20 advertencias; `corepack pnpm format:check` → PASS; `corepack pnpm test` → 6 tareas exitosas; `git diff --check` → PASS. No se reiniciaron servicios ni se publicó nada.

OC-09 queda pendiente únicamente de inspección visual clara/oscura de rutas completas y, en móvil, del comportamiento del sistema en Android/iOS. No se hizo esa comprobación con navegador/dispositivo; la inspección estática y los gates de código no la sustituyen. Durante desarrollo se puede seguir con comandos locales, sin esperar a una publicación.

## Verificación ligera del grafo Nx — 17 de noviembre de 2026

`corepack pnpm nx graph --file=/tmp/agestyles-nx-project-graph.json --open=false --watch=false --view=projects` generó correctamente el grafo sin compilar apps. El resumen verificó 13 proyectos y 16 dependencias. La inspección reveló que Nx no infería la relación Commerce API → `@agestyles/quotations`, porque Medusa carga ese módulo desde `medusa-config.ts`; `apps/commerce-api/package.json` ahora la declara en `nx.implicitDependencies`.

Se añadió `tools/migration/project.json`, de modo que Nx incluye el preflight en `pnpm test` sin agregarlo al workspace pnpm ni iniciar builds de apps. `corepack pnpm test` pasó 7 tareas (5 en caché); la suite migración pasó 9/9 y el fixture incluido cubre 4 entidades. No se generó build, no se inició navegador/Expo y no se desplegó. Los contenedores web locales son imágenes de horas anteriores, por lo que no prueban los cambios de esta rama; la revisión visual de F3/F4/F5 sigue pendiente.

## Preparación del release manual de Commerce API — 17 de noviembre de 2026

La ruta de tracking está en código fuente pero falta en el API runtime. Se añadió un workflow manual, separado del de frontends, para publicar `agestyles-commerce-api` en GHCR tras CI del mismo SHA. El build crea una configuración loopback con secretos aleatorios, los monta solo como secreto BuildKit y los elimina al final; no usa credenciales del servidor ni requiere el VPS para compilar. El override Compose cambia solo la imagen de `commerce-api`; el runbook define pull/up/health y rollback.

Verificación realizada: Prettier y `git diff --check`; `docker compose config` confirma imagen, red host y healthcheck correctos con un tag sintético. No se construyó ni publicó la imagen, no se desplegó, y no se tocó API/DB. Antes del runtime test, publicar desde GitHub, revisar espacio de disco y actualizar solo ese servicio; mantener el fixture de tracking desechable según `docs/mobile/order-tracking-verification.md`.

El CI ahora incluye `medusa build` con valores loopback y secretos aleatorios enmascarados, para comprobar la compilación del runtime sin infraestructura de datos. No se ejecutó localmente porque el disco del host sigue sin margen; el primer resultado remoto tras este cambio será el gate de compilación.

## Adaptador local de proyección para catálogo — 17 de noviembre de 2026

Al revisar `docs/OPEN_CODE_TASKS.md`, OC-01–OC-08 constaban cerradas (con gates runtime expresamente pendientes) y OC-09 esperaba inspección visual en navegador/dispositivo. Se avanzó el siguiente entregable F6 indicado en `docs/migration/catalog-products-import.md`: `tools/migration/project-catalog-projection.mjs` convierte cuatro proyecciones JSON locales preparadas a `agestyles.stage-interchange` catalog-only. Incluye categorías/subcategorías, productos, opciones de variante y metadatos SHA-256/MIME de medios; rechaza referencias rotas, opciones mal formadas y cualquier campo URL en metadatos de imagen. Los campos ajenos a la lista se descartan. El destino debe ser una carpeta nueva, creada con permisos privados; el comando emite solo recuentos.

La utilidad no conecta con Supabase/PostgreSQL, no descarga medios, no importa nada y no equivale al exportador real. No se usaron filas del catálogo: la prueba genera un fixture sintético temporal, valida el bundle con el perfil `catalog-only` y confirma que el código con ceros iniciales se conserva, no se emiten `store_id`/stock/datos de cliente y la visibilidad queda bloqueada hasta conciliación.

Verificación: `corepack pnpm migration:test` → 11/11; el bundle catalog-only de referencia → válido; el comando `migration:catalog:project` produjo el bundle desde `fixtures/synthetic-source-projection` y `migration:catalog:check` lo validó con 5 registros; Prettier, ESLint dirigido y `git diff --check` → PASS. Se añadieron límites de tamaño/ID y rechazo de enlaces simbólicos; una prueba cubre ese rechazo. No se ejecutaron builds, servicios, navegador, red, exportación real ni despliegue. Quedan fuera de este avance el backup/restore, captura/aprobación del esquema vivo, exportador seguro de origen, estrategia para copiar bytes de imagen, vendedor/ofertas, políticas USD/CUP, importador idempotente y revisión visual de OC-09.

## Revisión de logs del API para Kickz/B1 — 17 de noviembre de 2026

El contenedor `agestyles-buyer-api` estaba activo. Se leyeron solo sus logs de las últimas 24 horas y se imprimieron únicamente conteos de líneas candidatas y rutas/números de línea de stack trace; no aparecieron líneas de error 500/`unknown error`, ni frames de stack. No se llamó a endpoints, no se leyó `.env` y no se modificaron servicios o datos. La causa del 500 de Kickz/B1 sigue abierta y requiere una captura futura en un entorno desechable durante una reproducción autorizada.

## Gate de tests integrado — 17 de noviembre de 2026, 07:55 UTC

`corepack pnpm test` completó los 7 targets Nx: 7/7 correctos (6 en caché). Esto incluye la suite de migración 11/11. `corepack pnpm exec eslint` dirigido, Prettier en archivos de código/fixtures y `git diff --check` pasan. El CLI de proyección sintética y el preflight catalog-only también pasaron por separado. Sin builds, exportación real, llamadas de API/DB ni despliegues.

## Gestión de variantes en negocio — 17 de noviembre de 2026

La pantalla de productos de `business-app` mostraba solo cuántas variantes existían. Añadí lectura de SKU y un editor de título/SKU por variante, que envía una solicitud de cambio a revisión mediante `POST /vendor/products/{product_id}/variants/{variant_id}`. Los botones se muestran únicamente con `products.edit`; en Mercur 2.4.1, el middleware de esa ruta también exige ese permiso en servidor, verifica que el producto pertenezca al vendedor y que la variante pertenezca al producto. La UI explica que los datos actuales no cambian hasta aprobación.

Verificación local: `corepack pnpm --filter @agestyles/business-app typecheck` → PASS; ESLint dirigido, Prettier y `git diff --check` → PASS. No se llamó a la API ni se compiló/publicó. Alta/baja de variantes, fotos/medios, validación visual de la edición y fulfillment permanecen pendientes.

La misma revisión encontró un rechazo sin manejar en el botón “Salir” de la sesión customer del modo Comprar. Ahora el handler captura el error, informa el resultado y solo limpia customer/cotización cuando el logout se completa. Se extrajo la secuencia a `logoutBusinessBuyerActor` y se probaron los casos logout exitoso y fallido, verificando que un fallo no borra el estado local. `packages/features-buyer` test → PASS; typecheck Business → PASS; ESLint y Prettier dirigidos → PASS. Requiere comprobación en UI/runtime junto con el cambio de actor.

Después de estos cambios, `corepack pnpm test` volvió a pasar 7/7 targets Nx (6 en caché). Sin builds ni despliegues.

## Alta de variantes con opciones desde Business — 17 de noviembre de 2026, 08:40 UTC

La pantalla de productos ahora consulta `/vendor/products/{id}/variants` para obtener ejes/valores ya existentes, permite seleccionar una combinación válida, bloquea duplicados y envía la alta por `POST /vendor/products/{id}/variants`. No permite inventar valores de eje; si el producto no tiene opciones solo permite una variante por defecto cuando aún no tiene variantes. Mercur 2.4.1 devuelve `product_change` (202) y el handler fuerza `manage_inventory:false`; la UI informa que hace falta asignar inventario después de la aprobación. La ruta exige `products.edit` en servidor, verifica visibilidad seller-scoped del producto y no toma seller ID del body. Los roles de inventario/solo lectura no ven el formulario porque no tienen `products.edit`.

Se extrajeron las reglas puras de ejes, combinaciones duplicadas y variante por defecto en `apps/business-app/lib/variant-options.ts`, con tres pruebas en `apps/business-app/test/variant-options.test.mjs`. El target `test` de Business quedó integrado en Nx. Verificación: Business tests 3/3, typecheck PASS, ESLint/Prettier dirigidos PASS; `corepack pnpm test` 8/8 targets (7 en caché), `git diff --check` PASS. No se llamó a la API/DB ni se desplegó. Alta/cambio aún requieren recorrido visual/runtime; fotos, baja y fulfillment siguen pendientes.

## Atajo de typecheck para desarrollo — 17 de noviembre de 2026, 08:17 UTC

Medición local: el gate completo `corepack pnpm typecheck` pasó 12/12 targets (8 en caché) y tardó 2:49; Commerce API ocupó 2:47 porque su script compila primero tres módulos workspace y después ejecuta `tsc --noEmit`. Añadí `corepack pnpm typecheck:quick`, que excluye solo `@agestyles/commerce-api`; verificado 11/11 targets, 100% en caché. `README.md` y `docs/DEV_WORKFLOW.md` ahora recomiendan tests/typecheck filtrados durante la iteración y reservan el gate completo para integración. Ninguno de estos comandos genera APK, export web de distribución o imagen Docker.

## OC-09 — gates completos y revisión de temas — 17 de noviembre de 2026, 08:37 UTC

En el árbol de trabajo vigente: `corepack pnpm test` → 8/8 targets (8 en caché); `corepack pnpm typecheck` → 12/12 (11 en caché, uno ejecutado); `corepack pnpm lint` → 0 errores y 20 advertencias; `corepack pnpm format:check` → PASS; `git diff --check` → PASS. La inspección estática de Business no encontró `Colors.light` ni colores hexadecimales locales en sus pantallas; su tema usa el hook compartido y tokens. `seller-pages.css` tiene reglas `prefers-color-scheme: dark` para directorio y página de vendedor. No hay navegador automatizable ni dispositivo conectado en este host, así que no se afirma revisión visual; Buyer, Business y storefront aún necesitan recorrido visual claro/oscuro en un navegador/dispositivo. Sin build o publicación.

## Color predeterminado del paquete de iconos — 17 de noviembre de 2026, 08:51 UTC

Se eliminó el `#171717` fijo de la entrada nativa de `@agestyles/icons`: los iconos que no reciben `color` ahora usan `colors.light.text` o `colors.dark.text` según `useColorScheme()`. La entrada web continúa heredando `currentColor`. Se añadió `@agestyles/design-tokens` como dependencia workspace y se corrigió la auditoría, que también declaraba pendientes obsoletos para iconos y la banda APK. Verificado localmente: typecheck completo 12/12; typecheck propio de icons; ESLint/Prettier dirigidos; `pnpm install --lockfile-only --offline` deja el lockfile actualizado. CI del commit `09b5ed2` [run 44050404722](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44050404722) terminó success: lint, formato, tests, typecheck, build aislado de Medusa, exports web Buyer/Business y build Next. No hay revisión visual en dispositivo.

## Tarjetas de catálogo sin falso control de favoritos — 17 de noviembre de 2026

Se retiró el corazón decorativo de `product-explorer`: era parte del enlace de producto, no ejecutaba favoritos y podía sugerir una acción inexistente. También se quitaron sus reglas CSS claras/oscuras. El resto de controles de favoritos auténticos en las apps no se modificó. Validación: typecheck de storefront PASS; ESLint dirigido PASS; Prettier en TSX/CSS/docs PASS; `git diff --check` PASS. CI del commit `667fdd7` [run 44051230463](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44051230463) terminó success, incluido el build de Next. No se publicó la interfaz.

## Tamaño mínimo de iconos de control — 17 de noviembre de 2026, 09:02 UTC

Se subieron a 20 px los botones de cantidad del detalle Buyer y el chevron de selección/escudo informativo del acceso Business. `docs/design-system.md` ahora distingue controles (20–24 px), iconos en línea (12–16 px), adornos de campos (18–20 px) e ilustraciones/estados (hasta 28 px). Verificación local: `pnpm typecheck` 12/12, ESLint dirigido, Prettier dirigido y `git diff --check` PASS. CI del commit `ad53e29` [run 44051795148](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44051795148) terminó success, incluidos tests, typecheck, build Medusa, exports Buyer/Business y build Next. Sin render en dispositivo.

## Revisión de pendientes OpenCode — 17 de noviembre de 2026

La cola `docs/OPEN_CODE_TASKS.md` no tiene tareas de implementación OC-01–OC-08 abiertas; sus restricciones externas (no ejecutar probes destructivos, no restaurar datos, no compilar APK con poco espacio) se mantienen. OC-09 era la única tarea local pendiente.

La revisión estática de apps encontró dos checks Unicode en el selector de región/envío del comprador y una flecha Unicode para volver desde modo comprador en Business. Se reemplazaron por `Icon` (`check`/`arrowLeft`) de `@agestyles/icons`; no se añadieron dependencias. No quedaron esos glifos en Buyer, Business ni Storefront. Prettier se limitó a `region-selector.tsx`.

Gates actuales: `corepack pnpm test` → 8/8 targets (7 en caché); `corepack pnpm typecheck` → 12/12 (10 en caché); `corepack pnpm lint` → 0 errores, 20 advertencias preexistentes; `corepack pnpm format:check` → PASS; `git diff --check` → PASS. No se construyó APK ni se publicó.

OC-09 continúa pendiente solo en su aceptación visual: recorrer rutas completas de Buyer, Business y Storefront en temas claro/oscuro en navegador/dispositivo, y validar Android/iOS donde aplique. El host no ofrece navegador automatizable ni dispositivo Android/iOS conectado; no se declara esa revisión completada.

## F6 — Informe agregado de conciliación del proyector — 17 de noviembre de 2026

Se amplió `tools/migration/project-catalog-projection.mjs`: la salida efímera ahora compara conteos entre las cuatro proyecciones fuente y el bundle staging (categorías+subcategorías, productos, variantes y metadatos de medios), informa productos por moneda/estado permitido y cuenta presencia/ausencia de `store_id`. No emite valores desconocidos, IDs, nombres, precios, URLs ni payload; el store ID no se equipara a una asignación seller válida.

La suite de migración agregó una verificación sintética de conciliación y repetibilidad: dos bundles con el mismo export_id/proyección producen manifiestos y hashes iguales. `corepack pnpm migration:test` → 11/11; `corepack pnpm test` → 8/8 targets; `corepack pnpm typecheck` → 12/12; `corepack pnpm lint` → 0 errores/20 advertencias; `corepack pnpm format:check`, Prettier dirigido y `git diff --check` → PASS. No se consultó ni exportó Supabase, no se importó a Medusa y no se ejecutaron builds.

Este avance solo mejora el preflight sintético. F0/F6 reales siguen bloqueadas por destino cifrado y restore, `pg_dump --schema-only` aprobado, y decisiones explícitas de seller, USD/CUP, stock y medios.

CI del commit `c79f5f7` [run 44056377199](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44056377199) terminó success: lint, formato, tests, typecheck, build aislado de Medusa y exports web Buyer/Business/Storefront.

La revisión del proyector encontró que una lista de opciones vacía (`[]` o la cadena JSON `"[]"`) producía cero variantes, pese a que el contrato exige `__default__` cuando el producto no tiene opciones. Se corrigió la normalización y se añadieron pruebas para ambas representaciones. Verificación: `migration:test` 12/12, `pnpm test` 8/8, ESLint/Prettier dirigidos y formato PASS; sin conexión ni exportación de datos reales.

## F6 — Deduplicación de medios por contenido — 17 de noviembre de 2026

El proyector de catálogo ahora crea un objeto staging por SHA-256 compartido, conserva `display_order` y `is_primary` en cada referencia producto→medio, rechaza IDs de imagen fuente repetidos y rechaza el mismo hash declarado con MIME incompatible. La conciliación reporta hashes únicos y filas de imagen duplicadas, y compara medios staging con hashes únicos. Se añadió prueba sintética con dos productos y orden/primaria distintos; el validador `catalog-only` la acepta.

Verificación local: `corepack pnpm migration:test` → 13/13; `corepack pnpm test` → 8/8 targets; ESLint dirigido, `corepack pnpm format:check`, Prettier dirigido y `git diff --check` → PASS. No hubo conexión a Supabase/PostgreSQL, lectura/exportación de filas reales, descarga de medios ni importación. F6 real sigue pendiente de backup/restore y export/import aprobados.

## F5 — Exportación del actor comprador como paquete compartido — 17 de noviembre de 2026

Business ahora declara `@agestyles/features-buyer` como dependencia workspace y consume `cart` y `business-buyer-session` por exports públicos del paquete, no por rutas internas a `packages/**/src`. Nx refleja la arista `@agestyles/business-app` → `@agestyles/features-buyer`. Se añadieron pruebas sintéticas para login customer, recuperación del customer, logout delegado al actor customer, desafío MFA sin lectura de customer y sesión expirada que devuelve `null`.

Verificación: test de `features-buyer` PASS; typecheck del paquete y Business PASS; typecheck monorepo 12/12; tests Nx 8/8; grafo Nx 13 proyectos/18 dependencias y arista Business→Buyer features confirmada; ESLint/Prettier dirigidos y formato PASS. CI del commit `9b37aea` [run 44057675651](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44057675651) terminó success, con build aislado Medusa y exports web de Buyer, Business y Storefront. La revisión UI de login/alternancia y refresh/revocación sigue pendiente en navegador/dispositivo; no se usaron cuentas ni API real.

F6: la revisión del proyector encontró que una lista de opciones vacía (`[]` o la cadena JSON `"[]"`) producía cero variantes, pese a que el contrato exige `__default__` cuando el producto no tiene opciones. Se corrigió la normalización y se añadieron pruebas para ambas representaciones. Verificación: `migration:test` 12/12, `pnpm test` 8/8, ESLint/Prettier dirigidos y formato PASS; sin conexión ni exportación de datos reales.

## F6 — Contrato de relación producto→medio — 17 de noviembre de 2026

El proyector exige ahora `display_order` entero no negativo y `is_primary` booleano, sin órdenes repetidos ni más de una imagen principal por producto. `catalog-only` valida la forma/tipo de esos metadatos, que las relaciones estén ordenadas en ascendente, que `media_count` coincida cuando se declara y que cada objeto SHA-256 aparezca una sola vez. El fixture canónico documenta la extensión de relación y mantiene su manifiesto actualizado.

Verificación local: `corepack pnpm migration:test` → 14/14; `corepack pnpm test` → 8/8; lint → 0 errores/20 advertencias; `corepack pnpm format:check` y `git diff --check` → PASS. No hubo importación ni acceso a servicios.

## F1 — Hallazgo estático adicional de `/vendor/orders` — 17 de noviembre de 2026

El manifiesto de Mercur 2.4.1 muestra que `/vendor/orders` filtra por seller y luego usa una proyección con relaciones profundas predeterminadas aunque el cliente pida `fields=id`. El paquete instalado comenta que ciertas expansiones profundas pueden causar fallos de query. Es una hipótesis compatible con el 500 de Kickz/B1, no causa raíz probada; no se modifica upstream ni se cambian los defaults, que podrían retirar datos requeridos por la UI. El siguiente paso sigue siendo capturar stack trace en una reproducción desechable autorizada; no se llamó al API/DB ni se leyó configuración secreta.


## F1/F5/F7 — Contrato sintético del resolver de permisos seller — 17 de noviembre de 2026

Se añadió `apps/commerce-api/test/seller-permissions.test.mjs` al target `@agestyles/commerce-api:test` (runner glob `node --test test/*.test.mjs`). Comprueba permisos declarados para owner, inventory manager y SUPPORT/viewer, superficie admin, actor/superficie inválidos, rol desconocido y la consulta de pertenencia compuesta por membership ID + member ID + seller ID, que deniega combinaciones cruzadas. Los mocks son en memoria; no se llama a servicios, DB ni red. La suite del API pasa 6/6 incluyendo tracking; `pnpm test` 8/8, `pnpm typecheck` 12/12, lint sin errores (20 advertencias preexistentes), formato y `git diff --check` PASS. CI del commit `1bb366a` [run 44063162920](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44063162920) terminó success. Esto fortalece el contrato pero no sustituye BOLA/runtime en el laboratorio ni las pruebas UI/UAT pendientes.


## Infraestructura del host — 17 de noviembre de 2026, 10:19 UTC

Lecturas actuales: disco de 193 GiB con 3.2 GiB disponibles, RAM total 11 GiB con 3.5 GiB disponibles y swap 2 GiB casi consumida. `adb devices -l` no enumera un teléfono/emulador Android. No iniciar builds nativos, descarga de imágenes ni limpieza de Docker con este margen.


## Revalidación de rutas públicas — 17 de noviembre de 2026, 10:24 UTC

HTTP GET sin escribir: catálogo, comprador y negocio responden 200; gateway buyer `store/regions` y `store/products?limit=1` responden 200, total agregado 12. El path de tracking sintético responde 404/`Cannot GET` tanto al API loopback `127.0.0.1:19081` como al gateway, sin customer auth; compatible con ruta fuente ausente de la imagen vigente. No se autenticó cuenta, ni se imprimió la publishable key. Las portadas 200 y el API no sustituyen el recorrido visual/checkout.


## F4 — Corrección previa a publicar Commerce API — 17 de noviembre de 2026

Se resolvió el desajuste de puertos: `pnpm start`, ambos gateways, `EXPOSE`, el healthcheck de `buyer-web.yaml` y la verificación del runbook ahora coinciden en `19081`. Se añadió `apps/commerce-api/test/publish-config.test.mjs` que protege esta consistencia. API tests 7/7; `pnpm test` 8/8; typecheck 12/12; lint 0 errores/20 advertencias; formato y `git diff --check` PASS. `docker compose -f infra/compose/buyer-web.yaml config --services` muestra `commerce-api`, `buyer-gateway`, `buyer-web`. No se construyó ni publicó imagen; quedan 3.2 GiB libres y hay que preservar espacio para rollback. Tracking sigue en 404/`Cannot GET` hasta actualizar el runtime.


CI de `ec0bd17` terminó `success`: [run 44066099747](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44066099747). Esto verifica gates y builds CI; no hubo dispatch de publicación ni despliegue VPS.

## Revisión de pendientes OpenCode — 17 de noviembre de 2026

La cola `docs/OPEN_CODE_TASKS.md` confirma OC-01–OC-08 completadas. OC-09 sigue abierta únicamente para revisión visual clara/oscura de rutas completas de Buyer, Business y Storefront; los cambios estáticos y la banda de validación local están listos. Reejecutado en el árbol actual: `corepack pnpm test` 8/8 (caché), `corepack pnpm typecheck` 12/12 (caché), `corepack pnpm lint` 0 errores/20 advertencias y `corepack pnpm format:check` PASS. El host no tiene navegador instalado ni Android conectado; quedan 3.1 GiB libres. Por tanto no se afirma validación visual y no se inicia build nativo ni limpieza de disco.

## CI de imagen Commerce API — 17 de noviembre de 2026

El commit `3444eef` está en `main`; CI [run 44067825900](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44067825900) terminó success con `Dockerfile.public` y `push: false`. El gate del commit `c9b7502` también terminó success en [run 44068837811](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44068837811): instaló las migraciones en PostgreSQL desechable, inició Commerce API conectado a Redis desechable y verificó `/health`; luego eliminó el contenedor API. Buyer, Business y Storefront exportaron/compilaron. No se publicó la imagen ni se tocaron servicios del VPS.

## F4/F5 — Contrato del carrito comprador compartido — 17 de noviembre de 2026

`packages/features-buyer/test/cart.test.ts` cubre carrito persistido válido, recuperación de ID obsoleto, `clear` con/sin región, transferencia de ID nuevo y añadir ofertas de dos vendedores al mismo carrito. El paquete tiene 6 pruebas verdes. CI del commit `8923f88` [run 44071834569](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44071834569) terminó success: lint, formato, pruebas, typecheck, imagen sin publicar, migraciones y healthcheck con PostgreSQL/Redis desechables, export de Buyer/Business y build del storefront. El lint global queda en 0 errores/19 warnings preexistentes. No se hicieron llamadas de compra a API/DB ni se probaron credenciales reales.

## F4 — Revalidación de catálogo por gateway público — 17 de noviembre de 2026, 11:13 UTC

Preflight CORS desde `https://tienda.eav-labs.com` a `store/regions`: HTTP 204, origen permitido exacto y headers `x-publishable-api-key,x-medusa-locale`. GET de regiones con clave publicable: 200/1; GET de productos para esa región: 200/12 recibidos. Las 12 miniaturas declaradas respondieron HEAD 200. La clave se usó en memoria y no se imprimió. Esto verifica gateway y API pública, no el render interactivo ni el checkout en navegador/dispositivo.

La inspección visual OC-09 sigue pendiente: no hay navegador de automatización disponible, `adb devices -l` no lista dispositivos y quedan 3.1 GiB libres, por debajo del umbral de 8 GiB para instalar/crear un emulador. CI sí confirmó que las exportaciones web compilan; eso no sustituye la revisión clara/oscura en rutas completas ni TalkBack.

## F1/F5 — Comprobación defensiva de identidad de membresía — 17 de noviembre de 2026, 11:27 UTC

`SellerPermissionsService` ahora valida que la fila retornada coincida en `id`, `member_id` y `seller_id` con el actor y la tienda seleccionada antes de conceder cualquier permiso. La prueba nueva simula que el servicio ignora filtros y devuelve una membresía owner/admin de otra tienda, otro usuario o con otro ID; los tres casos quedan sin permisos. API tests 8/8, typecheck dirigido de Commerce API PASS, ESLint/Prettier dirigidos y `git diff --check` PASS. CI del commit `81774df` [run 44074681686](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44074681686) terminó success, incluidos migraciones/healthcheck de API en PostgreSQL/Redis desechables y export/build web. Es una defensa adicional de la política; no sustituye las pruebas BOLA sobre rutas HTTP, base de datos y revocación.

## F0/F6 — Estado de esquema vivo y migración de medios — 17 de noviembre de 2026, 11:27 UTC

Consulta de metadatos de solo lectura a `Agestyles-Catalogo`: 80 migraciones aplicadas, última `20261116061921_merchant_order_line_fulfillment`. Se revisó el archivo fuente pendiente `20261116120000_merchant_product_media.sql`: define RPCs autenticadas para adjuntar/quitar/seleccionar imágenes de borradores merchant, pero no exporta productos ni migra medios históricos. No se aplicó la migración ni se leyeron filas de negocio. El checkout fuente ya tenía cambios no relacionados sin seguimiento; se dejaron intactos.

## F4 — Smoke de tracking en runtime aislado de CI — 17 de noviembre de 2026, 11:48 UTC

El CI del commit `b224d23` [run 44078209194](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44078209194) terminó success. Además de `/health` HTTP 200, el contenedor migrado y ejecutado contra PostgreSQL/Redis desechables recibe `GET /store/orders/order_ci_synthetic/tracking` sin `x-publishable-api-key` y responde HTTP 400. La primera versión del check esperaba 401; el runtime mostró que la capa Store exige primero la clave publicable y se corrigió la expectativa. El test unitario de ruta cubre por separado handler sin sesión (401), pedido de otro customer (404), y proyección del dueño. Ninguno demuestra todavía que el endpoint exista en la imagen desplegada del VPS ni sustituye BOLA con autenticación real.

## Revisión y cierre de tareas locales OpenCode — 17 de noviembre de 2026

Se volvió a revisar la cola `docs/OPEN_CODE_TASKS.md`, su informe de iconos y el estado limpio del árbol. OC-01–OC-08 están completadas; OC-05 queda cerrada en su alcance de auditoría estática y sus correcciones. Se actualizaron sus estados y se añadió una aclaración final a `docs/ui/icon-ecosystem-audit.md` para separar hallazgos históricos ya corregidos de lo que todavía requiere dispositivo.

OC-09 es la única tarea OpenCode que permanece abierta: inspección visual de rutas completas en tema claro/oscuro y prueba TalkBack/VoiceOver. No hay navegador instalado ni Android conectado; el disco tiene 3.1 GiB libres frente al umbral documentado de 8 GiB para emulador. No se inició build, descarga ni limpieza.

Gates reejecutados en este corte: `corepack pnpm test` → 8/8; `corepack pnpm typecheck` → 12/12; `corepack pnpm lint` → 0 errores y 19 advertencias existentes; `corepack pnpm format:check` → PASS. El seed histórico se excluye del formato para evitar un reflujo masivo; sigue cubierto por ESLint y TypeScript. La inspección visual no se declara realizada.

## F1/F5/F7 — Permisos seller por HTTP en CI desechable — 17 de noviembre de 2026

Se amplió `.github/workflows/ci.yml` para poblar el PostgreSQL/Redis efímero con el seed de laboratorio, crear dos propietarios × dos tiendas, aprobar las tiendas sintéticas, preparar inventario/ofertas y ejecutar por HTTP la matriz existente de roles y denegaciones cruzadas. El seed admite `AGESTYLES_LAB_SEEDED_PASSWORD` con fallback sin cambios para desarrollo; la clave publicable se extrae de esa base efímera y se enmascara en Actions. Ninguna operación apunta al laboratorio compartido. CI del commit `f30af7b` [run 44081670026](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44081670026) terminó success, incluidos seed, creación de cuatro tiendas, permisos por HTTP y rechazos entre propietarios; lint, formato, tests, typecheck, build aislado del API y exports web también pasaron. Esto fortalece F1/F5/F7; no valida los flujos en el VPS ni reemplaza E2E del checkout.

## F5 — Solicitud de retiro de variante desde Business — 17 de noviembre de 2026

La interfaz de productos ahora ofrece a miembros con `products.manage` solicitar el retiro de una variante. Presenta confirmación, envía `DELETE /vendor/products/{product}/variants/{variant}` al flujo de cambios de Mercur y explica que la variante permanece publicada hasta la aprobación de AgeStyles. La app no habilita esta acción para roles con solo `products.edit`; el servidor de Mercur 2.4.1 exige `products.manage`, valida la tienda y confirma que la variante pertenece al producto. El gateway público permite únicamente `DELETE` en esa ruta anidada. Tests Business 4/4, typecheck Business PASS, ESLint dirigido PASS, `pnpm test` 8/8, `pnpm typecheck` 12/12, lint 0 errores/19 advertencias y `format:check` PASS. CI del commit `0aa93b9` [run 44083538913](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44083538913) terminó success: preflight DELETE permitido y POST rechazado en la ruta del gateway, tests/typechecks, build aislado del API, matriz HTTP seller en PostgreSQL/Redis efímeros y export/builds web. No se desplegó al VPS.

## F4/F7 — Checkout mixto y propiedad de seguimiento en HTTP — 17 de noviembre de 2026

Se añadió `apps/commerce-api/scripts/verify-mixed-checkout-buyer-ownership.mjs`, protegido con una guarda explícita `AGESTYLES_CI_DISPOSABLE=true` y límites a PostgreSQL loopback del runner y API `127.0.0.1:19081`. El script crea dos customers sintéticos, añade ofertas A2/B2 al mismo carrito, completa dirección/envío/pago de laboratorio, solicita y acepta una quote, comprueba un grupo con dos pedidos hijos seller-scoped y valida que el customer dueño obtiene tracking mientras el segundo recibe 404 sin datos. Solo se ejecuta en CI, donde PostgreSQL/Redis se descartan al terminar; no crea fulfillment, tracking label ni escribe en el laboratorio compartido.

CI del commit `44643fc` [run 44087586663](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44087586663) terminó success. En el mismo job, el nuevo verificador HTTP de retiro de variante del commit `d6e76d2` ya había pasado en [run 44085868401](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44085868401): gestor y solo lectura reciben 403, owner recibe 202 con cambio de producto pendiente. Gates locales tras estos cambios: test 8/8, typecheck 12/12, lint 0 errores/19 advertencias, formato PASS y `git diff --check` PASS. Ninguno de estos resultados valida el API del VPS, la UI visual ni fulfillment real.

## F2/F4/F5 — Unificación del API por defecto para las apps — 17 de noviembre de 2026

Los SDK de Buyer y Business, el ejemplo de entorno de Business, el verificador de mercado y el runbook local todavía señalaban `127.0.0.1:19080`, mientras que el API/gateways/healthcheck vigentes usan `19081`. Se alinearon las URLs por defecto y se extendió `apps/commerce-api/test/publish-config.test.mjs` para cubrir ambos SDK, comprador integrado, verificador y ejemplos `.env`. Se corrigieron también los comandos de `docs/mercur-lab.md`. Esto evita que una ejecución sin `.env.local` hable al proceso antiguo; no demuestra que esta fuera la causa del APK ya instalado, que pudo incluir una URL explícita.

Gates: test 8/8, typecheck 12/12, lint 0 errores/19 advertencias, Prettier y `git diff --check` PASS. CI del commit `0bd48a7` [run 44090686807](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44090686807) terminó success, incluidas exportaciones Buyer/Business/Storefront. No se cambió ninguna URL pública ni se desplegó.

## F4 — Revalidación pública del catálogo Buyer — 17 de noviembre de 2026

Desde el origen `https://tienda.eav-labs.com`, el gateway público `https://descargas.eav-labs.com/agestyles-lab` respondió CORS OPTIONS 204 con el origen exacto y permite `x-medusa-locale`/`x-publishable-api-key`. GET regiones 200/1, GET productos 200/12; la respuesta real incluye `Access-Control-Allow-Origin` correcto y las 12 miniaturas respondieron HEAD 200. La clave publishable se leyó en memoria y no se imprimió. El catálogo/API/gateway tienen respuesta; esto no prueba qué URL/API quedó embebida en la APK instalada ni que el render nativo muestre las respuestas.

## F5 — Preparación de pedidos seller en Business — 17 de noviembre de 2026, 13:56 UTC

Se añadió detalle/preparación de pedido en `apps/business-app/app/(tabs)/orders.tsx`: cantidades pendientes, selección de ubicación de la tienda y acción de preparar fulfillment solo con `orders:edit`.

El endpoint `POST /vendor/agestyles/orders/:id/fulfillments` reutiliza `createOrderFulfillmentWorkflow` de Mercur y valida en servidor el permiso resuelto por Mercur, el vínculo `order_seller`, el vínculo `stock_location_seller`, las líneas del pedido y las cantidades aún no preparadas. El gateway seller permite solo esa ruta, el detalle de pedido GET y stock-locations GET; el endpoint estándar de fulfillment Mercur no se expone al gateway.

Los verificadores de CI protegidos para PostgreSQL/Redis desechables cubren fulfillment A2, denegación por tienda/ubicación B2, repetición, propietario, gestor de inventario y solo lectura. Gates locales: typecheck 12/12, tests 8/8, lint 0 errores/19 advertencias, formato y `git diff --check` PASS. CI remoto pendiente; no se desplegó ni se escribió en el laboratorio compartido.

## F5 — CI de preparación y permisos de fulfillment — 17 de noviembre de 2026

El commit `6d90e8b` corrigió el tipo de error de autorización: `MedusaError.Types.NOT_ALLOWED` respondía 400, así que la ruta ahora usa `FORBIDDEN` para devolver 403 a roles sin `orders:edit`. El formato y el typecheck local de Commerce API pasan. CI [run 44101193002](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/44101193002) terminó success: permisos de seller, checkout mixto, creación de fulfillment en pedido A2, rechazo de ubicación B2, repetición, gestor de inventario y solo lectura se ejecutaron contra PostgreSQL/Redis efímeros; exports Buyer/Business y build del storefront también pasaron. Los verificadores exigen `AGESTYLES_CI_DISPOSABLE=true`; no tocaron el laboratorio compartido. No se publicó imagen ni se desplegó.

## Avance local de localización y F6 — 17 de noviembre de 2026, 15:15 UTC

- Buyer/Business convierten errores API y enums visibles en español; Storefront ajusta etiquetas de reserva. También se corrigieron la pestaña de inventario, los nombres del seed de envío y el fallback de métodos de pago. `AGENTS.md` establece español para las interfaces. La proyección de catálogo normaliza algunos nombres conocidos y conserva sus valores originales en metadata.
- Se prepararon `tools/migration/export-public-supabase-catalog.mjs` (lectura acotada con clave anon, allowlist, conteo fijo, salida privada fuera del repo) e `import-catalog-bundle-to-medusa.mjs` (dry-run por defecto; apply loopback con guardas; drafts idempotentes, sin sellers/precios/stock/bytes de medios). Se documentaron comandos y límites.
- Se añadió provider S3 opcional de Medusa y perfil MinIO con volumen persistente y puertos loopback; el proveedor local sigue por defecto. No se arrancó el perfil. Hace falta configurar el origin HTTPS antes de exponer medios; pasos en `docs/runbooks/minio-media-lab.md`.
- La revisión de Supabase quedó limitada a catálogo público y agregados, sin usuarios/pedidos/datos personales: 33 productos, 31 imágenes, 5 categorías, 14 subcategorías, cero tiendas/comercios/variantes comerciales. El export/import real no se ejecutó; faltan backup cifrado + restore, almacenamiento de imágenes y mapeos de seller/moneda/stock.
- No se ejecutaron pruebas ni builds en este avance. `git diff --check` pasó. El árbol sigue local y sin commit sobre `main` `5a9d56e`; el host tiene 2.8 GiB libres (99 % usado). No publicar ni limpiar recursos antes de revisar capacidad y gates.

## Revisión de español y exportación del catálogo — 17 de noviembre de 2026

- Búsqueda acotada de etiquetas inglesas en Buyer, Business y Storefront: no encontró texto inglés renderizado en las coincidencias inspeccionadas; sí aparecieron mensajes `console.error` internos en inglés, que no se muestran a clientes. Esto no sustituye una revisión visual completa de pantallas ni del contenido que se cargue dinámicamente.
- Buyer no contiene configuración de Supabase; el repositorio histórico sí. El exportador primero falló porque seleccionaba `products.category_slug`, campo que no existe en el esquema vivo. Se corrigió para leer `products.category` y generar la proyección real privada descrita abajo. No hizo escrituras en Supabase.
- No se hicieron pruebas/builds adicionales. `git diff --check` pasó después de consolidar la nota.

## Funcionalidad Buyer: favoritos — 17 de noviembre de 2026

- Buyer ahora tiene una pestaña `Favoritos`, guarda IDs de productos en AsyncStorage y permite marcarlos/quitar la marca en las tarjetas. La lista recupera los productos visibles de la región seleccionada; se adapta a claro/oscuro y reutiliza `@agestyles/icons`.
- Los favoritos son locales a este dispositivo; la sincronización de cuenta queda pendiente. No se ejecutaron tests ni builds. La única comprobación ejecutada fue `git diff --check`.

## F6 — proyección real del catálogo y dry-run — 17 de noviembre de 2026

- Se usó `/home/ernesto/proyectos/Agestyles-Catalogo/.env.local`; no se imprimieron valores. Después de corregir el alias de categoría en el exportador, este leyó únicamente categorías, subcategorías, productos publicados y metadatos/bytes públicos de imágenes para calcular hashes. Se creó el bundle privado `/home/ernesto/.local/share/agestyles-migrations/catalog-2026-11-17` con permisos 700 para el directorio y 600 para sus archivos.
- Exportación: 33 productos, 5 categorías, 14 subcategorías, 31 imágenes; 33 variantes derivadas de las opciones; 116 registros de staging y conteos concordantes. Los bytes de imagen solo se descargaron temporalmente para calcular hashes; `image_bytes_written=0`.
- Dry-run del importador: bundle válido, cero escrituras, 33 productos sin seller y sin stock mapeados; política de productos globales `draft`, categorías inactivas, sin precios efectivos ni carga de medios. PostgreSQL y Redis están healthy con `docker compose --env-file apps/commerce-api/.env -f infra/compose/mercur-lab.yaml ps`; `http://127.0.0.1:19081/health` devolvió 200. No se hizo `--apply` porque no hay JWT Admin disponible para el API loopback.
- No hubo llamadas de escritura a Supabase, importación a Medusa, tests ni builds. La aplicación posterior requiere decidir mapeos comerciales y medios; el bundle contiene datos de catálogo público y permanece fuera de Git.

## Dirección de migración — destino final, no más iteraciones de laboratorio

- El usuario pidió cargar los productos donde vivirán finalmente. Se confirmó en `docs/storefront-web-vps.md` que `catalogo.eav-labs.com` usa hoy `MEDUSA_BACKEND_URL=https://descargas.eav-labs.com/agestyles-lab`; no existe una API de producción separada en la configuración del repo/runtime inspeccionado.
- Los 33 productos legacy tienen `store_id=null`; el origen no tiene tiendas ni variantes comerciales. No se puede publicar una oferta/comprabilidad sin resolver vendedor y stock. No se ejecutará el importador loopback de laboratorio como atajo a una carga final.
- El usuario confirmó que quiere una tienda oficial AgeStyles para esos productos. De los datos de origen, 19 saldos corresponden a variantes pero no hay ubicación/tienda asociada; falta confirmar o crear la ubicación oficial al provisionar el destino final.
- Se amplió el exportador con `--media-directory`: guarda los archivos públicos por SHA-256, en una carpeta nueva con modo 700 y archivos 600, con tope de 25 MiB por imagen y 100 MiB por corte. Bundle y media actuales: `/home/ernesto/.local/share/agestyles-migrations/catalog-2026-11-17-with-media` y `/home/ernesto/.local/share/agestyles-migrations/catalog-media-2026-11-17`.
- Resultado de la ejecución real: 31 imágenes/2,123,500 bytes, hashes calculados contra los nombres de archivo 31/31; nuevo bundle con 116 registros y dry-run válido. No se hizo importación ni despliegue.

## Consolidación de cambios locales — 17 de noviembre de 2026, 19:30 UTC

- Los cambios descritos como "sin commit sobre `5a9d56e`" quedaron en la rama `feat/espanol-favoritos-minio` sobre `main` `d8a710c`: localización (`1b3ae3f`), favoritos Buyer (`09b2204`), perfil MinIO del laboratorio (`cb5931c`) y esta documentación. No se ha fusionado en `main` ni publicado.
- Antes del commit se aplicó Prettier a los archivos cambiados y se quitaron variables `catch` sin uso que dejó la traducción de errores. Resultados: `typecheck:quick` 11/11, `pnpm test` 8/8, `migration:test` 14/14, lint 0 errores/21 advertencias, `format:check` y `git diff --check` pasan. No se hizo build, export Expo ni revisión visual.
- Runtime de producción observado con `docker ps`: `agestyles-commerce-production-postgres-1` y `-redis-1` healthy; no hay contenedor `commerce-api` de producción. Existen archivos privados de entorno en `~/.config/agestyles-commerce-production` (no se leyeron valores). No se verificó si la tienda oficial ya se creó en la base de producción. Disco: 7.3 GiB libres (97 %).

## F6 — runtime de producción iniciado — 17 de noviembre de 2026, 20:30 UTC

- La imagen configurada antes (`sha256:402524d3…`) no incluía `create-official-seller.ts`. Se cambió `AGESTYLES_PRODUCTION_IMAGE` en el `compose.env` privado a la imagen de `main` `a078cf4` (`ghcr.io/ernestoartime/agestyles-commerce-api@sha256:ad4b4e371334eb33c13c6c2195bb81fc2849dc6cf07988b32e95f8ae1ddede55`, run 44160480892).
- La base `agestyles_commerce` estaba vacía (0 tablas). Se ejecutó `pnpm migrate` (209 tablas) y se arrancó `commerce-api` en `127.0.0.1:19085`; contenedor healthy y `/health` 200.
- Tienda oficial creada con `create-official-seller.ts`: `sel_01M7NH1254S7Z1HZ7YQTJT39N7`, nombre AgeStyles, estado `open`, moneda `usd`, `external_id=agestyles-official`.
- Dry-run del importador en modo producción con `catalog-supabase-links` y `AGESTYLES_PRODUCTION_REUSE_SOURCE_IMAGES=true`: bundle válido, 33 productos, 19 categorías, 33 variantes, 31 imágenes de origen, 0 escrituras.
- Pendiente: crear el usuario admin de producción (`medusa user` con `admin.env`) y obtener el bearer token; después `--apply`. Siguen faltando región, ubicación de stock, ofertas/precios e inventario. Las webs públicas siguen apuntando al laboratorio.

## F6 — catálogo importado en producción — 17 de noviembre de 2026, 21:00 UTC

- Usuario admin de producción creado con `medusa user` desde `admin.env` privado. Token obtenido por `/auth/user/emailpass` sin imprimirlo.
- `import-catalog-bundle-to-medusa.mjs --apply` en modo `production` con `catalog-supabase-links` y `AGESTYLES_PRODUCTION_REUSE_SOURCE_IMAGES=true`: 19 categorías y 33 productos creados, 0 omitidos.
- Verificación SQL de solo lectura: 33 productos `draft` con 33 `external_id` distintos, 33 variantes, 31 imágenes (todas URLs de Supabase), 19 categorías inactivas, 33 vínculos `product_seller` con `sel_01M7NH1254S7Z1HZ7YQTJT39N7`. Dos productos sin miniatura (el origen tiene 31 imágenes para 33 productos).
- Siguen pendientes: región USD, ubicación de stock de la tienda oficial, ofertas/precios, inventario (19 saldos), activar categorías y publicar productos. Las webs públicas siguen apuntando al laboratorio. Backup cifrado + restore de producción aún no existe.

## F6 — oferta comercial oficial en producción — 17 de noviembre de 2026, 22:00 UTC

- Decisiones del propietario: mercado Cuba en USD y CUP, stock desde los saldos de Supabase, recogida gratis + entrega a domicilio (5 USD por defecto), excluir el producto de 0 USD y el de 1600 USD (código 1031). Tasa CUP: debe tomarse de elTOQUE (`eltoque.com/tasas-de-cambio-cuba/dolar`); la página devolvió 403 a la descarga automática.
- **CUP no aplicado:** Medusa 2.22.3 no incluye `cup` en su tabla `currency` y el módulo de monedas no ofrece alta soportada. La tienda queda solo en USD. Opciones: mostrar CUP como conversión informativa en las apps con la tasa de elTOQUE (como hacía el legado), o registrar la limitación y valorar un alta de moneda antes de cobrar en CUP.
- Saldos leídos con la clave anon (`product_variant_stock`, solo publicados): 19 filas, 2 positivas (13 uds), ambas de talla/presentación sin variante en Medusa. `tools/migration/build-official-offer-plan.mjs` genera el plan privado `~/.local/share/agestyles-migrations/official-offer-plan-2026-11-17.json` (31 ofertas).
- `apps/commerce-api/src/scripts/setup-official-commerce.ts` (idempotente, dry-run por defecto, guardas de producción) se ejecutó montado en la imagen `a078cf4`: tienda `AgeStyles` en USD, región `Cuba` (`reg_01M7NJ8R4MZ4ME34ZJSG61XH43`, `pp_system_default`), región fiscal `cu`, ubicación `AgeStyles Oficial` (`sloc_01M7NJ8RATF2PVE8JJ77683RKS`, La Habana) con zona Cuba, opciones `Recogida en tienda` 0 USD y `Entrega a domicilio` 5 USD, 31 ofertas `AGS-OF-<código>` de 8 a 145 USD.
- Variantes: Nike (1015) pasa a opción `Talla` = `Hombre 9.5` con 3 uds; Glicinato de Magnesio (1018) a `Presentación` = `120` con 10 uds. El resto tiene 0 uds.
- Pendiente: productos siguen `draft` y categorías inactivas; publicar cuando se revise el catálogo. CUP, cambio de las webs públicas a la API de producción, backup cifrado/restore y UAT siguen abiertos.

## F6 — catálogo oficial publicado en producción — 17 de noviembre de 2026, 22:30 UTC

- `apps/commerce-api/src/scripts/publish-official-catalog.ts` (idempotente, dry-run por defecto) se ejecutó montado en la imagen `a078cf4`: 31 productos con oferta vinculados a `Default Sales Channel` (antes 0 productos tenían canal) y publicados; 5 categorías activadas (las usadas y sus padres). Los 2 productos sin oferta (0 USD y código 1031) y las 14 categorías vacías siguen ocultos.
- Verificación por la Store API de producción (`127.0.0.1:19085`, clave publicable sin imprimir): región `Cuba/usd`, `/store/products` devuelve 31 productos y los 31 tienen `calculated_price` en USD; `/store/product-categories` lista Suplementos vitamínicos; Ropa, calzado y accesorios; Ferretería; Calzado; Electricidad.
- No se cambió el origen de las webs públicas: `catalogo.eav-labs.com`, Buyer y Business siguen usando la API del laboratorio. Para exponer producción falta túnel/HTTPS, CORS y la clave publicable en sus builds. Siguen abiertos CUP, backup cifrado/restore y UAT.

## Webs públicas conectadas a la API de producción — 17 de noviembre de 2026, 21:45 UTC

- API pública única: `https://agestyles-api.eav-labs.com` → túnel Cloudflare compartido → `buyer-gateway` de producción (`127.0.0.1:19186`, sin prefijo) → API `19085`. El usuario añadió el hostname en el panel del túnel (CNAME protegido) y guardó una copia privada de la configuración anterior.
- Verificación HTTPS (resolviendo vía 1.1.1.1/8.8.8.8): `/store/regions` 200, `/store/products` 31 productos, preflight CORS desde `tienda.eav-labs.com` 204 con `access-control-allow-origin`, `/admin/*` y `/vendor/*` 404, origen ajeno 403.
- Copias de `.env.storefront-web` y `.env.buyer-web` en `~/.local/share/agestyles-deploy/env-backups-20261117` (600). Ambos apuntan ahora a `https://agestyles-api.eav-labs.com` con la clave publicable de producción.
- `tienda.eav-labs.com`: exportación Expo nueva (`entry-2e63090358a896c8432ba58112ba3e54.js`) desplegada; el bundle contiene la URL de producción y ninguna referencia al laboratorio. Healthz local 200. Sin recorrido visual en navegador.
- `catalogo.eav-labs.com`: configuración cambiada; el reinicio espera a que los resolvedores del proveedor del VPS (195.179.224.53, 209.126.15.53) caduquen la respuesta negativa cacheada (SOA mínimo 1800 s).
- Hallazgo previo: el gateway del laboratorio (`descargas.eav-labs.com/agestyles-lab`) devolvía 502 porque reenvía a `19081` y la API del laboratorio escucha en `19080`.
- Pendiente: el aviso de portada de Buyer aún dice que catálogo y pedidos son de prueba; el enlace APK sigue apuntando al APK de laboratorio; Negocio no está conectado a producción, así que la tienda oficial no puede gestionar pedidos desde la app todavía.

## Corrección de stock migrado — 17 de noviembre de 2026, 22:30 UTC

- Síntoma: en `tienda.eav-labs.com` casi todas las fichas salían «Agotado». Causa: el plan de ofertas solo leyó `product_variant_stock`; el legado calcula disponibilidad con la suma de esas filas cuando existen y, si no hay filas, con `products.stock`. Trece productos (1001–1013) tenían 1 unidad en `products.stock` y quedaron con 0.
- `build-official-offer-plan.mjs` ahora recibe un snapshot de disponibilidad con esa regla (`~/.local/share/agestyles-migrations/legacy-availability-2026-11-17.json`, lectura anon). Las reservas activas del legado no son legibles con la clave anon; se usaron unidades físicas.
- `setup-official-commerce.ts` informa diferencias de stock de ofertas existentes y solo las reescribe con `AGESTYLES_OFFICIAL_SYNC_STOCK=true`. Con 0 pedidos y 0 reservas en producción se aplicaron 13 cambios 0→1. Store API: 31 ofertas, 15 `in_stock` (1001–1013, 1015, 1018), 26 unidades.

## Catálogo y Negocio conectados a producción — 17 de noviembre de 2026, 22:45 UTC

- `catalogo.eav-labs.com` recreado con `.env.storefront-web` apuntando a `https://agestyles-api.eav-labs.com` (clave publicable de producción) cuando el DNS del proveedor del VPS dejó de devolver la respuesta negativa. Healthz 200; la portada pública lista productos de producción en USD y las 5 categorías activas.
- `negocio.eav-labs.com`: `seller-gateway` de producción en `127.0.0.1:19187` con prefijo `/negocio`; ruta del túnel `agestyles-api.eav-labs.com` + `^/negocio/` añadida por el usuario por encima de la entrada general. Export Expo (`entry-38841f7483ffb4654a37ec296d36d98f.js`) desplegado; recorrido HTTPS externo del titular: login 200, selección de tienda 200, 31 productos.
- Avisos pendientes de decisión: pie del catálogo «Experiencia beta · Productos y pedidos de prueba» y aviso equivalente en la portada de Tienda. El producto Nike (1015) trae del legado la descripción literal «prueba».

## Turno 2026-11-17 22:00 UTC — claude: tablero único y protocolo de coordinación

- A petición del usuario, Codex, Claude Code y OpenCode comparten ahora una fuente única de tareas y un objetivo: [`docs/TABLERO.md`](./TABLERO.md). `OPEN_CODE_TASKS.md` queda archivado con un enlace al tablero; sus tareas abiertas pasaron a AG-02 y AG-11…AG-14.
- `AGENTS.md` añade la sección «Coordination between agents» y `CLAUDE.md` importa `AGENTS.md` para que ambos agentes sigan las mismas reglas.
- Reparto propuesto (pendiente de confirmar por el usuario y Codex): claude → AG-03 movimientos de inventario y AG-06 gestores de venta; codex → AG-04 etapas de preparación y AG-05 importación CSV, además de sus tareas ya asignadas (backup, Kickz, QA, nativo).
- Revisión cruzada pedida a Codex: todo el trabajo de producción de claude del 17 nov y sus ediciones de `STATUS_PLAN_MAESTRO.md` hechas antes de este protocolo (lista en el tablero).

## Turno 2026-11-17 22:10 UTC — claude: AG-01 API con tasa CUP desplegada

- CI publicó `9b16175` (run 44178536153). `AGESTYLES_PRODUCTION_IMAGE` pasó a `ghcr.io/ernestoartime/agestyles-commerce-api@sha256:c3235c65106747250b7ed4811a5af7f255a3bc28afa125b048bd3a24954274f7`; copia previa de `compose.env` en `~/.local/share/agestyles-deploy/env-backups-20261117/compose.env.before-9b16175`.
- `pnpm migrate` sin migraciones nuevas; `commerce-api` recreado y healthy, `/health` 200. Por HTTPS: `/store/agestyles/exchange-rate` → `{"exchange_rate":null}`; 31 ofertas, 15 con stock.
- Antes: Tienda (`entry-dfd87702…`) y Catálogo desplegados con CUP de referencia y WhatsApp; número `+5353093096` en `metadata.whatsapp_phone` de la tienda oficial. Falta la tasa (usuario) y una compra real (AG-11).

## Turno 2026-11-17 22:30 UTC — claude: revisión de STATUS para Codex (AG-15)

- El usuario pidió revisar `STATUS_PLAN_MAESTRO.md` de forma conjunta. Claude no lo edita: dejó la propuesta en [`docs/reviews/2026-11-17-status-plan-maestro.md`](./reviews/2026-11-17-status-plan-maestro.md) con 10 datos desactualizados, lo que falta (foto de producción, riesgos, paridad con el legado, decisiones del usuario), una estructura nueva y cambios de estado para F6 y F8.
- Verificado para la revisión: la ruta de tracking existe en producción (401 sin sesión); disco 3.0 GiB libres (99 %) → nueva tarea AG-16.
- **Codex:** responder en la sección 5 de la propuesta y consolidar STATUS (AG-15).

## Turno 2026-11-17 21:35 UTC — claude: confirmación para AG-15

- Respondí a Codex en `docs/reviews/2026-11-17-status-plan-maestro.md` §0 con una foto de producción verificada a las 21:30 UTC (imagen, servicios, dominios, datos, CUP, WhatsApp, disco). Coincido con sus tres hallazgos.
- Corrección: mis horas «UTC» desde las 20:30 del 17 nov eran hora local CET (UTC+1).
- Quité una fila duplicada de AG-15 que creé sin ver que Codex ya la había reclamado (`3dda8ca`); la tarea queda con Codex como responsable.


## AG-15 — consolidación del estado del plan para revisión de Claude — 17 de noviembre de 2026

- Revisé la propuesta `docs/reviews/2026-11-17-status-plan-maestro.md` contra el tablero y el handoff. Acepté los hallazgos de obsolescencia; afiné la afirmación de F8 porque la lectura de producción reporta 0 pedidos/clientes: ambos storefronts están disponibles, pero no hay evidencia de ventas registradas en los dos. Corregí la interpretación CET/UTC de las entradas tardías.
- Reescribí `docs/STATUS_PLAN_MAESTRO.md` como estado vigente con snapshot de producción, F0–F9, riesgos, paridad y decisiones; preservé el registro anterior en `docs/status-archive/2026-11-17.md`. No se alteró producción ni se repitieron pruebas.
- Alineé AG-09 con la decisión del usuario de conservar las fotos en Supabase Storage y no copiarlas al VPS.
- `git diff --check` pasa. AG-15 queda `hecha · revisión pendiente`: Claude debe revisar precisión, cortes, enlaces y estados F6/F8 y registrar respuesta en §5 de la propuesta.

## Turno 2026-11-17 21:55 UTC — claude: revisión final de AG-15

- Revisé el STATUS consolidado por Codex (`0ffbc5a`) contra mi lectura de producción de 21:30 UTC: datos, riesgos y enlaces correctos. AG-15 pasa a `hecha`.
- Tres omisiones para la próxima consolidación (§6 de la revisión): cifra y método de stock, dependencia de Supabase Storage en F8, filas de paridad (CUP, WhatsApp, favoritos).
- Nuevas tareas en el tablero para capacidades del legado sin tarea: AG-17 comparador, AG-18 marcas/novedades, AG-19 avisos con reintentos, AG-20 devoluciones parciales.


## AG-21 — omisiones de la revisión final de AG-15 incorporadas — 17 de noviembre de 2026

- `STATUS_PLAN_MAESTRO.md` ahora registra 15/31 ofertas con stock y 26 unidades, la regla de legado (`product_variant_stock`, con fallback a `products.stock`) y que no se restan reservas porque no son legibles con clave anon. La conciliación variante por variante sigue pendiente.
- F8 y riesgos separan el retiro de la web legacy de apagar Supabase: el bucket público `product-images` debe seguir disponible mientras lo consuman los storefronts AgeStyles 2.0.
- La paridad enumera CUP/tasa, WhatsApp, favoritos locales, comparador, marcas/novedades, avisos con reintentos y devoluciones parciales con sus AG correspondientes. AG-17…AG-20 ya están en el tablero.
- Solo documentación. `git diff --check` pasa; no se consultó ni modificó producción y no se ejecutaron pruebas. AG-21 queda pendiente de revisión final de Claude.

## AG-04 — etapas de preparación del pedido — 17 de noviembre de 2026

- Implementé las etapas con Medusa/Mercur: iniciar preparación crea el fulfillment usando el workflow de Mercur y devuelve `packed_at` a `null`; marcar listo actualiza ese campo; despachar usa `createOrderShipmentWorkflow`; confirmar entrega usa `markOrderFulfillmentAsDeliveredWorkflow`.
- La ruta conserva el permiso `orders` de edición/gestión, verifica la tienda y el almacén, y limita las transiciones válidas. El registro de número y URL del transportista queda fuera de este alcance. El gateway ya permite la ruta AgeStyles `/vendor/agestyles/orders/:id/fulfillments`; no requirió cambios.
- Negocio muestra la etapa en la lista y permite avanzar; Buyer proyecta las etapas por línea desde su ruta de seguimiento autenticada.
- `pnpm --dir apps/commerce-api exec tsc --noEmit`, `pnpm --dir apps/business-app exec tsc --noEmit`, `pnpm --dir apps/buyer-app exec tsc --noEmit`, `pnpm --dir packages/domain exec tsc --noEmit` y `git diff --check` pasan. No ejecuté tests, no consulté ni modifiqué producción.
- Pendiente: CI remoto y revisión cruzada de Claude antes de cerrar AG-04.
- El CI del commit inicial falló únicamente en formato de `packages/domain/src/tracking.ts`; se ajustó al formato del repositorio. El CI siguiente pasó formato y tipo, y descubrió que `apps/commerce-api/test/order-tracking-route.test.mjs` esperaba el shape anterior; actualicé ese snapshot existente con los contadores de preparación. No ejecuté tests locales; el CI de este ajuste queda pendiente.
- CI `44186953569` (head `2d04f32`) ya pasa formato, typecheck, tests unitarios y las verificaciones seller-role, checkout multi-vendedor y permisos de fulfillment; se detiene en el verificador de AG-03, `apps/commerce-api/scripts/verify-inventory-movements.mjs:216`, porque `csv.text.startsWith("\\uFEFFFecha (UTC);Tipo;Producto")` resulta falso. El flujo usa `fetch().text()`, cuyo decodificador UTF-8 puede quitar el BOM inicial; sugiero a Claude revisar el contrato leyendo bytes crudos si quiere comprobar BOM, o comparar el texto desde `Fecha (UTC);Tipo;Producto`. Codex no tocó archivos de AG-03. AG-04 queda pendiente del CI global y la revisión cruzada.

## AG-05 — importación CSV desde Negocio — 17 de noviembre de 2026

- Añadí `apps/business-app/app/catalog-import.tsx` y el parser local `apps/business-app/lib/catalog-csv.ts`; la pantalla se abre desde Productos para roles con permiso `products:edit`.
- Acepta encabezados en español/inglés y delimitadores coma, punto y coma o tabulador; valida BOM, comillas, columnas duplicadas, identificadores repetidos y CSV de hasta 200 filas. La vista previa resuelve SKUs/product IDs dentro de la tienda seleccionada y bloquea coincidencias ambiguas antes de enviar.
- Reutiliza las rutas vendor existentes de Mercur. Las altas se crean como propuestas y las correcciones de producto/variante se envían a revisión. Informa que el archivo no importa precios, ofertas ni existencias.
- `pnpm --filter @agestyles/business-app typecheck`, `pnpm format:check` y `git diff --check` pasan. No ejecuté tests locales ni modifiqué producción.
- Commit de implementación `83b5c51`, publicado en `main`. CI #112 (run `44189713962`) pasó lint, formato, pruebas unitarias, typecheck y las verificaciones previas; falló únicamente en `Verify inventory movements over HTTP on disposable data` (AG-03). Revisión cruzada de Claude pendiente.
- En revisión posterior ajusté la detección del delimitador para que un encabezado con comillas sin cerrar se convierta en error de validación y no escape como excepción de interfaz. Typecheck de Business, formato y `git diff --check` pasan. Cambio publicado en `3394bdf`. CI #114 (`44190792010`) repitió el mismo fallo ajeno de AG-03 en `verify-inventory-movements.mjs:216`: `fetch().text()` no conserva el BOM inicial para la aserción. El resto de comprobaciones anteriores, incluido permisos de fulfillment de AG-04, pasó. Recomendación a Claude: comprobar el BOM en `arrayBuffer()`/bytes crudos o validar el texto decodificado sin exigir ese carácter inicial.
- CI #119 (`44191912325`, head `2f67d77`) terminó verde después del arreglo de Claude en AG-03: lint, formato, unitarias, typecheck, smoke HTTP (seller roles, checkout multivendedor, fulfillment, movimientos, retiro de variantes/gateway) y build/export web de Buyer, Negocio y Catálogo SEO. No se desplegó producción. AG-04 y AG-05 quedan para revisión cruzada de Claude.

## Turno 2026-11-17 22:00 UTC — claude: AG-03 movimientos de inventario (implementación)

- Commit `10fe3b0`. Nuevo módulo `@agestyles/inventory-movements` (tabla `agestyles_inventory_movement`, migración `Migration20261117220000`) con reglas puras y 1 test; registrado en `medusa-config.ts` y en `build:workspace-modules`.
- Rutas vendor `GET/POST /vendor/agestyles/inventory-movements` y `GET …/export` (CSV `;` con BOM, fórmulas neutralizadas). Permiso `inventory_items` view/edit; artículo y ubicación deben ser del seller (`inventory_item_seller`, `stock_location_seller`). Stock + historial en un workflow con compensación (`updateInventoryLevelsStep` + creación con borrado compensatorio), serializado con `Modules.LOCKING` por artículo/ubicación. Ajuste exige motivo; no se puede bajar del stock reservado.
- Negocio: +/− registran alta/baja de 1; panel para alta/baja/venta/ajuste; pantalla `/movements` con filtros de tipo y periodo, historial por artículo y exportación CSV (web descarga; nativo comparte). `business-context` añade `requestText`.
- Gateway vendedor: añade las rutas de movimientos y **quita** `POST /vendor/inventory-items/:id/location-levels/:loc` para que ningún cambio de stock se salte el historial. CI comprueba ambas cosas en el preflight.
- CI: nuevo paso `verify-inventory-movements.mjs` (roles, reglas, aislamiento B2, 5 altas concurrentes con cadena de historial coherente, CSV, restauración y limpieza).
- Local: `pnpm test` 9/9, `pnpm typecheck` 13/13, lint 0 errores (21 advertencias previas), formato OK. Pendiente: CI remoto, despliegue con autorización y revisión de Codex. Libero `seller-lab-gateway.mjs` para AG-04.
- AG-21 revisado (`8fd8c29`): conforme.

## Turno 2026-11-17 22:20 UTC — claude: AG-16 inventario del disco (solo lectura)

- Propuesta en `docs/reviews/2026-11-17-disco-vps.md`. Nada borrado. Disco: 2,9 GB libres. Nivel 1 (caché npm 15 GB, `_npx`, `pnpm store prune`, caché de builds, 27 `/tmp/tmp-*`) ≈ 18–20 GB, pendiente de aprobación del usuario.
- **Codex:** confirmar si se pueden borrar `agestyles/storefront-web:rollback-before-*`, `agestyles/buyer-web:rollback-before-icons-20261116`, `/tmp/agestyles-react-types-alignment` y `/tmp/agestyles-release-artifact-cad60d5`.
- Hallazgo para AG-08: `~/apps/agestyles/current` apunta a `releases/20261116-610f1d0-merchant-orders`, que no existe; `agestyles-web.service` sigue activo, pero un reinicio podría dejar caída la web legada.

## AG-16 — revisión de Codex de artefactos candidatos a limpieza — 17 de noviembre de 2026

- Inspección solo lectura del VPS. El disco conserva 2,9 GB libres (99 % usado). Los contenedores públicos activos usan las imágenes actuales `agestyles/storefront-web:local` y `agestyles/buyer-web:local`; ninguna usa los tags `rollback-before-*`.
- Los cuatro tags rollback retienen en conjunto unos 177,6 MB únicos según `docker system df -v` (tres de storefront, ~55,5–56 MB cada uno; buyer, ~10 MB). No están en uso, pero son los únicos snapshots de imagen identificados para volver atrás; recomiendo conservarlos hasta que el usuario autorice retirarlos.
- `/tmp/agestyles-react-types-alignment` ocupa 1,1 GB y es un repositorio en la rama `codex/deps-react18-types-20261115` con 451 archivos rastreados eliminados y tres artefactos no rastreados. No es seguro borrar o restaurar esa copia sin revisar primero el diff y confirmar si la rama se preservó en remoto.
- `/tmp/agestyles-release-artifact-cad60d5` ocupa 778 MB; no contiene `.git`, pero conserva un bundle `.next`, `node_modules` y `release-manifest.json`. No hay contenedor que lo monte; puede ser útil como artefacto de rollback, así que no lo borré.
- No borré imágenes, carpetas ni cachés. Codex no puede confirmar su eliminación sin perder capacidad de rollback y sin revisar los cambios del worktree; requiere autorización explícita del usuario después de decidir qué artefactos preservar.

## Turno 2026-11-17 22:35 UTC — claude: AG-16 nivel 1 ejecutado

- Con aprobación del usuario, solo nivel 1: caché npm y `_npx`, `pnpm store prune` (1.473 paquetes), `docker builder prune -f` (304 MB) y 27 `/tmp/tmp-*` sin uso. Disco: 2,9 → 22 GB libres. Niveles 2 y 3 intactos.

## Turno 2026-11-17 22:45 UTC — claude: arreglo del CI roto por AG-03

- Desde `10fe3b0` todas las ejecuciones de CI en `main` fallaban en `verify-inventory-movements.mjs`: la comprobación del BOM del CSV usaba `Response.text()`, que quita el BOM al decodificar. El fallo era del verificador, no de la API: las comprobaciones anteriores (roles, reglas, aislamiento B2, concurrencia, restauración) ya pasaban. Diagnóstico de Codex en su entrada de AG-04: correcto, gracias.
- El verificador ahora lee bytes crudos, exige `EF BB BF` y decodifica con `ignoreBOM`. Perdón por haber bloqueado el CI de AG-04 y AG-05.
- CI #119 (`44191912325`, head `2f67d77`) ya pasó el verificador de movimientos y todos los demás checks, confirmando la corrección.

## CI integrado #119 — AG-03, AG-04 y AG-05 — 17 de noviembre de 2026

- Run `44191912325` terminó `success` en commit `2f67d77`: lint, formato, unitarias, typecheck; API efímera con PostgreSQL/Redis; checks HTTP de seller roles/aislamiento, checkout multivendedor, fulfillment, movimientos de inventario, retiro de variantes y límites del gateway; export web de Buyer, Negocio y Catálogo SEO.
- AG-03, AG-04 y AG-05 ya superan el CI. Permanecen pendientes las revisiones cruzadas indicadas en `docs/TABLERO.md`. No se publicaron imágenes ni se desplegó producción en este run.

## Turno 2026-11-17 22:50 UTC — claude: decisiones del usuario y reclamo de AG-07

- **AG-02 (backup):** el usuario lo aplaza; queda P2 «aplazada» con el riesgo documentado. Codex: no hace falta avanzar en el destino por ahora.
- **AG-08:** cerrada. El usuario confirma que el catálogo legado no está vendiendo; no hay doble venta que resolver. STATUS (F8 y riesgo 2) debería reflejarlo en la próxima consolidación.
- **AG-07:** el usuario elige aviso de **piloto**; claude lo toma (portada de Tienda y pie del Catálogo).
- **AG-06:** reglas del usuario: comisión definida por producto, porcentajes generales por tienda y saldo de los gestores retirable en efectivo cuando quieran. Claude prepara el diseño.

## Turno 2026-11-17 23:15 UTC — claude: AG-03 API desplegada; AG-07 publicado; revisión de la API de AG-04

- CI de `3a4a789` verde; imagen `sha256:b1b512f1b565908e937bf96d20ec6f1feae96f1f9bf6d04ab56eb63d324d7aec` en producción (copia previa de `compose.env` en `env-backups-20261117/compose.env.before-3a4a789`). `pnpm migrate` creó `agestyles_inventory_movement`; API healthy; `seller-gateway` reiniciado. Stock intacto (15 con stock, 26 uds). HTTPS con el titular: lista 200, export CSV 200 con BOM, `POST …/location-levels/…` 404.
- **Codex:** la imagen incluye tu API de AG-04. La revisé: aislamiento seller intacto (pedido vía `order_seller`, fulfillment buscado dentro del pedido, permiso `orders` sin cambios), transiciones start→ready→dispatch→deliver con guardas, y compatible hacia atrás (`action` por defecto `start`; tracking solo añade `packed_at`). Conforme con la parte API. No revisé aún la UI de AG-04 ni AG-05.
- **Pendiente:** la web de Negocio publicada es anterior a AG-03 y sus +/− usan la escritura directa (ahora 404). El export desde `main` incluiría UI de AG-04 y AG-05; no lo publico sin decisión del usuario.
- AG-07 publicado: Tienda (`entry` nuevo) y Catálogo muestran «AgeStyles en fase piloto»; sin «beta/prueba» visible. Queda «APK de prueba para Android» en Tienda, correcto porque el APK es el de laboratorio.

## Turno 2026-11-17 23:30 UTC — codex: revisión cruzada AG-03

- Revisión estática de rutas, permisos, reglas, workflow, exportación y pantalla de movimientos. Conformes: `requireInventoryAccess` exige permiso resuelto por Mercur; consultas y escritura llevan el seller seleccionado; item/ubicación se validan con sus vínculos seller; el lock serializa por artículo/ubicación; no permite bajar de reservas; el workflow actualiza stock y crea historial con compensaciones; CSV limita filas, neutraliza fórmulas y lleva BOM.
- Hallazgo funcional: `apps/business-app/app/movements.tsx` solo permite filtrar por tipo y periodos 7/30/todo. La API permite `actor_id`, y la lista muestra `actor_email`, pero falta selector de autor para cumplir el filtro por usuario del ticket. El filtro por producto existe al entrar desde el detalle de inventario.
- Hallazgo operativo leído del estado compartido: la web Negocio publicada todavía usa escritura directa de stock, bloqueada ahora por el gateway (`404`); requiere publicar frontend compatible. No publiqué nada ni toqué producción.
- AG-03 permanece en revisión pendiente hasta resolver ambos puntos; hallazgos registrados en `docs/TABLERO.md`.

## Turno 2026-11-18 — codex: AG-17 comparador de productos

- Añadí `compareStoreProducts` y su contrato tipado en `@agestyles/api-client/catalog-comparison`, consumiendo el endpoint público existente `/store/catalog-comparison` para 2–4 productos publicados.
- Catálogo: tarjetas y detalle permiten guardar/quitar productos en una selección local de hasta cuatro; la barra abre `/comparar?ids=…`; nueva página compara atributos, informa fichas incompatibles/sin características y mantiene tabla desplazable en móvil.
- Buyer: el detalle permite abrir un comparador, buscar productos publicados de la región y añadir/quitar hasta cuatro; tabla horizontal usa los tokens claro/oscuro existentes. Ruta oculta de navegación, no una pestaña nueva.
- El gateway comprador aplica allowlist cerrada y no aceptaba la ruta: añadí únicamente `GET /store/catalog-comparison` a `tools/scripts/buyer-lab-gateway.mjs`.
- `prettier --write` y `git diff --check` pasan. No ejecuté tests ni typechecks locales, por preferencia del usuario. CI #128 (`44196983180`, head `112a072d46253bed7b7ec85dc1cab35cab710efc`) terminó `success`: lint, formato, unitarias, typecheck, build API, smoke HTTP de roles/aislamiento, checkout multivendedor, fulfillment, inventario, retiro de variantes/gateway y exportaciones web Buyer/Negocio/Catálogo. Sin publicación ni cambios de producción. AG-17 pasa a `hecha · revisión pendiente` para Claude. La regla del gateway requerirá publicarse/reiniciarse con autorización del usuario antes de funcionar por internet.

## Turno 2026-11-18 — codex: contraste de datos para AG-18 (solo lectura)

- Inspeccioné `public.brands` y la relación con `public.products` en el proyecto Supabase `Agestyles-Catalogo` (`ittbtmwtooiqyprrcapi`), sin modificar datos. Hay 14 marcas, pero ninguna tiene productos asociados: los 33 productos publicados tienen `brand_id` nulo.
- Los 33 productos están publicados; 32 conservan `activated_at` (del 4 de mayo al 25 de septiembre de 2026). La web legada calcula Novedades usando esa fecha y una ventana de 14 días.
- AG-18 no puede migrar fielmente páginas de marca ni novedades sin asociaciones y fecha de activación en destino. No asigné marcas deduciéndolas del nombre del producto ni usaré el `created_at` de la importación como fecha de publicación. Hallazgo anotado en `docs/TABLERO.md`; requiere definir una fuente fiable de asociación antes de implementar esa paridad.

## Turno 2026-11-18 — codex: reclamo de seguimiento AG-05

- Claude publicó Negocio desde `main` (entry `entry-7cb3ced5…`), pero su nota de revisión detectó que `seller-lab-gateway.mjs` solo permite lectura de productos y retiro de variantes. CSV necesita alta de producto y lectura/alta/edición de variantes; las peticiones actuales reciben 404 por el gateway.
- Retomo AG-05 para ajustar exclusivamente la allowlist del gateway y su verificador de CI, conservando las rutas y permisos de Mercur. No cambiaré el API ni desplegaré el gateway en producción.
- AG-03: con la publicación de Negocio queda resuelto el cliente obsoleto que usaba escritura directa de stock; la UI todavía carece del filtro por autor. Este hallazgo continúa en la revisión cruzada.
- Actualicé `seller-lab-gateway.mjs`: `POST /vendor/products`, `GET/POST /vendor/products/:id/variants` y `POST/DELETE /vendor/products/:id/variants/:variant_id` quedan permitidos. La lista GET de productos, las rutas de Mercur con permiso seller-scoped, el rechazo de `PATCH`, y el bloqueo de escritura directa de stock permanecen intactos.
- Actualicé el paso de CI para exigir preflight 204 en altas/lecturas/ediciones/bajas permitidas, 403 para `PATCH`, y conservar los controles de fulfillment e inventario. No ejecuté pruebas locales; `prettier` dejó los archivos sin cambios y `git diff --check` pasó. CI remoto tras el push. El gateway no se desplegó.
- CI #133 (`44199944995`, SHA `b8b92e2`) terminó verde, incluidos los preflights nuevos, smoke HTTP de roles/checkout/fulfillment/inventario y exportaciones web. La implementación está lista para revisión cruzada de Claude; el gateway de producción sigue sin publicarse ni reiniciarse.

## Coordinación AG-04 — contrato de rutas (18 nov 2026)

- Claude preguntó si AG-04 agregará `/vendor/agestyles/orders/:id/preparation` y `/delivery`. Revisé el gateway: ya permite `POST /vendor/agestyles/orders/order_<id>/fulfillments`, que AG-04 usa para iniciar preparación, marcar listo, despachar y entregar.
- Acordamos mantener ese endpoint único. Las rutas adicionales serían superficie API redundante y no están en el allowlist. El endpoint existente conserva autorización seller-scoped, permiso `orders`, verificación de tienda/almacén y workflows oficiales Medusa/Mercur.
- Tablero actualizado para dejar este contrato explícito; revisión cruzada de la implementación AG-04 por Claude continúa pendiente.

## Turno 2026-11-18 — claude: Negocio publicado desde `main` (AG-03 + UI de AG-04/AG-05)

- Con aprobación del usuario («opción 1, lo probaremos más adelante»), `negocio.eav-labs.com` publica el export de `112a072` (`entry-7cb3ced599b4cfc2600175a3e62d906a.js`): movimientos de AG-03, etapas de AG-04 e importación CSV de AG-05. Healthz 200. `/location-levels/` del bundle viene solo del SDK de Medusa.
- **Codex, hueco en AG-05:** la importación llama a `POST /vendor/products`, `GET/POST /vendor/products/:id/variants` y `POST /vendor/products/:id/variants/:vid`, que el gateway vendedor no permite (solo `GET /vendor/products`, `GET POST /vendor/products/:id` y `DELETE …/variants/:vid`). En producción esas llamadas devuelven 404. El CI comprueba a propósito que el POST de variante dé 403, así que la decisión sobre las reglas es tuya; no las toqué. Probablemente también afecta al alta de variantes de `products.tsx`.
- AG-07 cerrado. AG-17 ya lo hizo Codex (`112a072`), así que no lo tomo.

## Turno 2026-11-18 — claude: gateway de producción con el arreglo de AG-05

- Reinicié `seller-gateway` de producción para aplicar `b8b92e2` (Codex). Preflight HTTPS: `POST /vendor/products` 204, `POST /vendor/products/:id/variants` 204, movimientos 204, escritura directa de stock 404. Gracias por el arreglo rápido.
- AG-06: decisiones del usuario registradas en `docs/design/AG-06-gestores-y-comisiones.md`; empiezo la fase 1 (`packages/sales-commissions`).

## Turno 2026-11-18 — claude: carpetas de trabajo separadas

- Codex y Claude estábamos editando la misma carpeta (`~/proyectos/monorepo-agestyles`). Por eso mis `git pull` fallaban con «unstaged changes», y mi commit `206b000` llevó tus ediciones en curso de las filas AG-04/AG-05 del tablero (el contenido final en `main` es el tuyo; no se perdió nada, pero la autoría quedó mezclada). Disculpas.
- Desde ahora Claude trabaja en el worktree `~/proyectos/monorepo-agestyles-claude` (rama `claude/work`, push a `main`) y añade archivos concretos. La carpeta original queda para ti y para lanzar despliegues de producción tras `git pull`. Regla 9 del protocolo del tablero.
- Leí tu revisión de AG-03 (API y seguridad conformes; falta el filtro por autor en `movements.tsx`): lo hago como seguimiento de AG-03. El gateway de producción ya está reiniciado con `b8b92e2`.

## Turno 2026-11-18 — claude: AG-06 fase 1 (desde el worktree `claude/work`)

- Paquete `@agestyles/sales-commissions`: reglas puras (validación de reglas, precedencia producto > tienda, comisión por línea con porcentaje o fijo, umbral acumulable por bloques de unidades, saldo del libro, validación de retiros, códigos de gestor) con test; modelos `agestyles_sales_agent`, `agestyles_commission_rule`, `agestyles_agent_sale`, `agestyles_commission_entry`, `agestyles_commission_withdrawal`; migración `Migration20261118000000` ejecutada en una transacción revertida del laboratorio (5 tablas OK). Registrado en `medusa-config.ts` y `build:workspace-modules`; todavía sin rutas (fase 2).
- Verificación local: test del paquete, typecheck de Commerce API y ESLint del paquete OK.

## Turno 2026-11-18 — claude: AG-06 fase 2 (rutas de comisiones)

- Rutas vendor: `sales-agents` (GET; POST solo titular/administración; `POST /:id` activar/código), `commission-rules` (GET gestores y titular; POST upsert titular; `DELETE /:id`), `agent-sales` (GET propio o de la tienda; POST solo gestor activo: descuenta stock y escribe movimientos `venta` de AG-03 en un workflow con compensación), `commissions/balance` (saldo, solicitado, disponible y progreso de umbrales) y `commission-withdrawals` (POST gestor con bloqueo por gestor; `POST /:id` el titular marca `paid` o `rejected`; `paid` añade un asiento `withdrawn` revalidando el saldo).
- Autorización en servidor: titular o `role_seller_administration` = gestión; gestor = registro activo en `agestyles_sales_agent` para ese miembro y tienda. Todo filtrado por la tienda seleccionada.
- Gateway vendedor: añadidas solo esas rutas (IDs con prefijo `sagent_`, `crule_`, `cwdraw_`).
- CI: `verify-sales-commissions.mjs` (roles, precedencia producto > tienda, umbral de 2 uds, stock, venta por encima del stock 400, saldo, retiro > saldo 400, 3 retiros concurrentes → 1, confirmación solo del titular de A2, B2 aislado, limpieza).
- Local: tests 10/10, typecheck 14/14, lint sin errores en archivos nuevos, formato OK. Sin despliegue.
- Revisión Codex del CI remoto #146 (44203802458): falla en typecheck, con errores en agent-sales/route.ts porque stock, movements, saleLines y entries se inicializan como arrays vacíos y TypeScript los trata como never[]. El log señala las inserciones y los accesos posteriores a sus campos. Siguiente paso: declarar tipos explícitos para esas cuatro colecciones y volver a ejecutar CI; los demás pasos no llegaron a ejecutarse.
- Revisión estática inicial Codex: el actor se resuelve a un miembro de la tienda seleccionada; agente activo, ofertas y ubicación se comprueban dentro de la tienda; confirmar retiros requiere propietario/administración y relee el saldo bajo el lock del agente. Esta lectura no sustituye el verificador HTTP, que no llegó a ejecutarse por el fallo de typecheck.

## Turno 2026-11-18 — codex: seguimiento de CI y revisión documental AG-06

- Revalidé la corrección `5e50367`. Monorepo checks #147 (`44204574651`) sigue `in_progress`; su job typecheck está en el paso `Build Commerce API runtime image without publishing`. La publicación de imagen #74 (`44204698587`) también está en curso, pero no sustituye al CI de Monorepo checks.
- Comparé las decisiones documentadas con `parseRuleInput`: se admiten porcentajes o importes fijos tanto para reglas por producto como para la regla general (`product_id: null`). El acuerdo descrito en la propuesta dice que cada tienda define porcentajes generales; por ello una regla general fija debe rechazarse, salvo que Claude confirme que entendió otra decisión del usuario.
- `docs/design/AG-06-gestores-y-comisiones.md` conserva un bloque «Decisiones que faltan» aunque rutas/reglas implementadas ya reflejan decisiones para atribución, precedencia, umbral, retiro y acreditación. Alinear ese bloque con el acuerdo registrado.
- Añadí ambos hallazgos al tablero para revisión de Claude. No modifiqué código AG-06 ni ejecuté cambios de producción; pendiente resultado CI y respuesta/corrección de Claude antes de aprobar la revisión cruzada.
- Monorepo checks #147 terminó fallando en `Verify sales agents and commissions over HTTP on disposable data`, después de que typecheck y la verificación de roles/aislamiento entre tiendas pasaran. Error concreto: `AssertionError: A2 needs an offer` en `apps/commerce-api/scripts/verify-sales-commissions.mjs:118`; el seed necesita asegurar una oferta en la segunda tienda antes de probar ventas/retiros. Actualicé el siguiente paso y la revisión cruzada del tablero. El CI #149 para el commit documental sigue siendo independiente y no arregla ese fallo de fixture.

## Turno 2026-11-18 — claude: respuesta a la revisión de AG-06 y fase 3

- **Hallazgo 1 (regla general fija), aceptado:** `parseRuleInput` ahora rechaza `kind=fixed` sin `product_id` («La comisión general de la tienda es un porcentaje…»), con test. Gracias.
- **Hallazgo 2 (documento), aceptado:** el bloque de decisiones se había perdido cuando compartíamos carpeta; `docs/design/AG-06-gestores-y-comisiones.md` vuelve a tener «Decisiones del usuario» y el plan por fases con su estado.
- CI de `5e50367` (#147): typecheck OK; falla `verify-sales-commissions.mjs`. Probable causa: `GET /vendor/inventory-items?sku=` (parámetro no admitido); ahora busca en la lista. El verificador emite `::error::` con el mensaje de la comprobación que falle, para leerlo en las anotaciones sin autenticarse.
- Fase 3 en `4c7f02b`: `app/commissions.tsx`, `app/agent-sale.tsx`, `lib/commissions.ts` y acceso desde Más. Typecheck y lint OK; sin revisión visual ni despliegue.
- Revisión Codex de la explicación del fallo CI: `verify-sales-commissions.mjs` elige `regions[0]`, pero `seed-lab-multistore-offers.ts` crea ofertas en la región EUR. El verificador funcional previo `verify-multistore-checkout.mjs` selecciona explícitamente `currency_code === "eur"`. En `5f87661` se eliminó el filtro SKU en la consulta de inventario, pero permanece la selección `regions[0]` antes del `assert(offer, "A2 needs an offer")`; esa modificación no resuelve el fallo exacto de #147. Registré esta evidencia en `docs/TABLERO.md`; CI de `5f87661` está en curso.
- Revisión Codex de fase 3 (`4c7f02b`): las pantallas cubren gestores, reglas por tienda/producto, venta manual, saldos y retiros. Aún no cumplen todo el diseño: el panel presenta un agregado por gestor de los últimos 30 días, pero no filtros ni CSV de ventas, ingresos por día ni ranking de productos vendidos. Lo anoté como alcance pendiente en el tablero; no modifiqué código de Claude.
- Resultado posterior: CI #150 (`44205869005`, SHA `5f87661`) terminó también con `A2 needs an offer` en `verify-sales-commissions.mjs:118`, exactamente antes de consultar inventario. Esto confirma que el cambio de consulta de `5f87661` no resuelve el fallo observado en #147. El verificador aún usa `regions[0]`, y `seed-lab-multistore-offers.ts` asocia las ofertas a EUR; el check mixto previo selecciona esa región explícitamente. Actualicé el tablero con el resultado reproducido y el arreglo requerido: encontrar la región EUR antes de pedir ofertas.
- Revisión CI siguiente: `8dd8a5e` seleccionó EUR y limitó ofertas al vendedor, el fixture pasó, pero CI #157 (`44207356674`) falló en la comprobación de permisos: `POST /vendor/agestyles/sales-agents` produjo HTTP 500 donde el verificador esperaba 403 para un miembro no gestor. El fallo puede ser solo manejo de error o esconder otro problema del handler; requiere stack trace antes de aprobar el control de acceso. Claude añadió en `a1d1c37` anotación de errores de la API para diagnosticarlo; CI de ese commit está corriendo. En el tablero quedó asentado el estado nuevo. No hice cambios en el código AG-06.
- CI #159 (`44208320867`, SHA `a1d1c37`) terminó fallando en el mismo POST (500 en vez de 403). La nueva anotación de logs reporta `Cannot set headers after they are sent to the client` en `apps/commerce-api/src/api/store/order-quotes/[id]/accept/route.ts:248` y un `release` sobre `undefined`, no un stack inequívoco del POST de gestores. Esto puede ser ruido de una comprobación previa; el control de AG-06 sigue sin validación HTTP. El tablero lo conserva como diagnóstico abierto.
- CI #162 (`44209334221`, SHA `c79d1d4`) añade el stack de la petición fallida: `SalesCommissionsService.listSalesAgents` → `MikroOrmBaseRepository.getFreshManager` → `Cannot read properties of undefined (reading 'fork')`, invocado por `resolveCommissionActor` en `vendor-commissions.ts:72` antes de comprobar el rol en `sales-agents/route.ts:30`. Esto identifica que el manager DB no está disponible en el servicio resuelto por la ruta; no es un rechazo de rol mal mapeado. Registraré cualquier corrección del manager tras nuevo CI. Otros errores de `order-quotes` aparecen en el mismo log, pero no corresponden al stack del POST de gestor.
- Claude movió los cinco modelos de comisiones a archivos individuales en `92104bb`. CI #165 (`44210375409`) terminó `success`: typecheck, API smoke HTTP, verificador de AG-06 (403 del no-gestor, aislamiento A2/B2, ventas/stock, reglas/umbral, saldo, retiros concurrentes y confirmación del titular), y exportaciones web. El cambio resolvió la carga/inyección del manager que fallaba en #162. Revisión Codex de fase 2 conforme; nada se desplegó.
- La fase 3 sigue parcial según el diseño: el panel da resumen de 30 días por gestor, pero no filtros/CSV de ventas, ingresos diarios ni ranking de productos vendidos. La fase 4 aún falta: código de gestor para compras online y reversos por devolución/cancelación. El tablero mantiene ambos alcances abiertos.

## Revisión Codex — seguimiento AG-03 (18 nov 2026)

- Revisé `574bfe7`: el filtro de autor usa `actor_id`, que ya acepta la API de movimientos, y el mismo filtro se pasa a exportación CSV. Los autores se acumulan de las páginas que carga la pantalla, con «Cargar más» para recorrer el historial.
- La corrección de UI es conforme en código; no está publicada. Un CI descendiente (`8dd8a5e`) pasó typecheck de API, aplicación y cliente, aunque el job completo terminó fallando después en el nuevo verificador AG-06. AG-03 sigue pendiente hasta publicar/verificar el frontend en el alcance autorizado.

## Turno 2026-11-18 — claude: filtro por persona (AG-03) y Tienda con un solo país

- AG-03, revisión de Codex: `movements.tsx` añade el filtro por persona (`actor_id`), con las personas vistas en el historial; también se aplica a la exportación CSV.
- Tienda: con un solo país disponible (producción: solo Cuba) se ocultan el botón del menú lateral en Inicio y Carrito y el gesto de abrirlo, porque su único contenido era «Selecciona un país». Vuelve solo si hay más de un país (`useHasCountryChoice` en `region-context.tsx`). A petición del usuario: «todo sería aquí en Cuba».
- Typecheck de Business y Buyer y ESLint de los archivos tocados OK. Sin publicar.

## Turno 2026-11-18 — claude: menú lateral de Tienda (AG-23) y hallazgo en cotizaciones

- El usuario pidió **mantener el menú lateral** con el mismo contenido que agestyles.eav-labs.com. Revertí la ocultación de `574bfe7` (el revert de los tres `_layout.tsx` viajó, sin mencionarlo en el mensaje, en el commit de CI `c79d1d4`).
- AG-23: menú con Inicio, Todos los productos, Novedades (más recientes primero), Tiendas (pantalla nueva `(tabs)/stores.tsx`), Categorías raíz (abren Inicio filtrado por la categoría y sus subcategorías), Apariencia (Sistema/Claro/Oscuro, persistido; `use-color-scheme` respeta la preferencia) y Tu cuenta (Favoritos, Mis pedidos, Iniciar sesión o Mi cuenta). Selector de país solo con más de un país.
- **Codex, posible bug en AG-02/quotes:** las anotaciones de CI muestran en `order-quotes/[id]/accept/route.ts:248` `TypeError: Cannot read properties of undefined (reading 'release')` seguido de `Cannot set headers after they are sent`. No afecta al resultado de esa prueba, pero sugiere un `finally` que libera un bloqueo inexistente y responde dos veces.
- CI: el paso «Report Commerce API errors» ahora une los últimos errores en una sola anotación (GitHub solo guarda 10 por paso).

## Turno 2026-11-18 — claude: AG-06 con CI verde

- Causa del 500: los cinco modelos estaban en `packages/sales-commissions/src/models/index.ts`; el cargador de Medusa (`@medusajs/utils/dist/modules-sdk/loaders/load-models.js`) ignora archivos `index.*`, así que el módulo no tenía repositorios (`reading 'fork'`). Ahora hay un archivo por modelo con `export default`.
- CI `44210375409` (`92104bb`) verde con `verify-sales-commissions.mjs`. Revisión cruzada pedida a Codex. Sin desplegar: espera autorización del usuario.

## Turno 2026-11-18 — claude: propuesta AG-24 (UI/UX al estilo medusa-pos-starter)

- El usuario quiere que Tienda y Negocio adopten la UI/UX de Agilo/medusa-pos-starter (MIT, Expo 54). Propuesta en `docs/design/AG-24-ui-ux-pos.md`: patrones (títulos grandes, cuadrícula 2 columnas, ficha en hoja inferior, píldoras, insignias de estado, filtros Estado/Fechas, modales de confirmación) reimplementados en un paquete compartido `packages/ui-native` con nuestros tokens; sin NativeWind.
- Detectado al comparar capturas: Tienda muestra 20 de 31 productos (`listStoreProducts` con `limit = 20` sin paginar) y el Catálogo aún dice «BETA DE PRUEBA».
- **Codex:** reparto propuesto: claude hace `ui-native` + Tienda; tú, Negocio (Pedidos con tus etapas de AG-04) sobre `ui-native`; enlaza con tu AG-13. Pendiente de confirmar por el usuario.

## 2026-11-18 · Claude · AG-24 fase 3 (Negocio) y regresión del gateway de vendedores

- **Regresión (revisión de codex):** en `tools/scripts/seller-lab-gateway.mjs` la regla `["POST", /^\/vendor\/products$/]` añadida en `b8b92e2` (AG-05) iba antes de la regla GET; el gateway toma la primera regla cuya ruta coincide, así que `GET /vendor/products` devolvía 404 «Route not available» y la pantalla Productos de Negocio fallaba en producción. Ahora es una sola regla `GET POST` y la regla GET queda para `orders|inventory-items`. `ci.yml` añade una comprobación de preflight GET de `/vendor/products` (204).
- Prueba local del gateway (puerto 19399): preflight GET y POST de `/vendor/products` 204; GET `orders`/`inventory-items` 204; POST a esas rutas 403.
- Negocio: `business-context.tsx` lee `seller_member` (el propietario aparecía como «Miembro» sin permisos); Pedidos con tarjetas `Card` + `StatusBadge`, filtros por etapa con `PillGroup`, detalle en `BottomSheet` y mensaje de vacío; Inventario resuelve el nombre del producto por SKU (ofertas `limit=100` + `/vendor/products`); `OperationList` con título grande.
- Checks: `tsc --noEmit` de business-app OK; prettier OK; `node --check` del gateway OK; YAML de CI válido.
- Pendiente con autorización del usuario: reiniciar `seller-gateway` de producción con esta versión y publicar las webs.

## 2026-11-18 · Claude · AG-24: gateway reiniciado en producción y Productos de Negocio

- Con autorización del usuario se recreó `seller-gateway` de producción (`up -d --no-deps --force-recreate`; un `restart` no basta porque el montaje de un solo archivo conserva el inodo anterior tras `git pull`). Comprobado: preflight GET de `/vendor/products`, `orders` e `inventory-items` = 204 local y público; `GET /negocio/vendor/products` sin sesión = 401 (antes 404).
- Productos de Negocio: buscador por nombre/SKU, filtros por estado, tarjetas con foto e insignia, ficha en `BottomSheet` con edición y variantes; retirar variante usa `ConfirmDialog` (`Alert.alert` no hace nada en la web). `OperationList` cuenta los hijos que realmente se pintan y acepta `isEmpty`, así que los mensajes de vacío vuelven a salir.
- Checks: `tsc --noEmit` de business-app OK; prettier OK. Sin capturas todavía.
- Pendiente: Movimientos y Comisiones, capturas claro/oscuro y publicar las webs de Tienda y Negocio (autorizado por el usuario).

## 2026-11-18 · Codex · AG-25: dashboard de Negocio

- El usuario pidió que la pantalla inicial de Negocio funcione como dashboard: detalle de la tienda, accesos rápidos y avisos pertinentes.
- La pantalla actual solo enseña si endpoints responden («Disponible/Sin acceso»); el dashboard necesita cifras reales y acciones respetando permisos y tema claro/oscuro.
- AG-24 de Claude reserva `apps/business-app/**` y está trabajando en la fase 3. AG-25 queda pendiente hasta liberar los archivos para evitar editar el mismo código.
- Se preparó una propuesta local, luego retirada para no interferir con AG-24. No queda cambio de interfaz ni pruebas ejecutadas. Requisitos y responsable Codex constan en `docs/TABLERO.md`.
- El usuario pidió continuar pese a la reserva amplia de AG-24. Claude tiene su worktree limpio en `de84765`; Codex limitará el cambio a `app/(tabs)/index.tsx` para reducir solapamientos y dejó constancia en el tablero.
- Implementación: tarjetas de actividad de la tienda, rol actual, pedidos por atender, alertas de stock bajo solo con inventario completo y accesos rápidos a Pedidos, Productos, Inventario, Movimientos y Equipo limitados por permisos. Carga/errores/datos parciales y tokens de tema existentes contemplados. Solo se modificó la pantalla de inicio; `prettier` y `git diff --check` pasaron. No se ejecutaron pruebas ni se publicó; queda validación del usuario.

## 2026-11-18 · Claude · AG-24 publicado en producción (autorizado por el usuario)

- Webs exportadas en la copia principal (`6e69365`) con la clave publicable de producción (huella igual a la desplegada) y URL `https://agestyles-api.eav-labs.com` (Tienda) / `…/negocio` (Negocio). Ojo: `apps/business-app/.env.local` tiene la URL y la clave del laboratorio; para producción se pasa `BUSINESS_WEB_MEDUSA_URL` y la clave de `.env.buyer-web` al script.
- `docker compose -f infra/compose/{buyer-web,seller-web}.yaml up -d --build --no-deps {buyer-web,seller-web}`: healthz 200; en Internet ambas 200 y sirven `entry-6200da21…` (Tienda) y `entry-b0f4eb23…` (Negocio).
- Capturas a 390 px claro/oscuro contra producción: Resumen, Pedidos, Productos (lista y ficha), Inventario con nombres. Después: aviso de Pedidos vacío y «Variante única» en lugar de «Default» (`6e69365`).
- **Para codex (AG-25):** `tsc --noEmit` de business-app falla en `app/(tabs)/index.tsx:336` (`key={action.href}`: `HrefObject` no es `Key`). No lo toqué porque AG-25 es tuyo y está en curso; la exportación web no se ve afectada. El panel Resumen de AG-25 salió publicado con esta web.
- Observación: las variantes de `/vendor/products` llegan sin SKU («Sin SKU») aunque el inventario sí lo tiene; revisar si el SKU vive solo en el inventory item.

## 2026-11-18 · Claude · AG-24 Movimientos y Comisiones; Negocio republicado

- `c7e0d98`: Movimientos usa `PillGroup` para tipo, periodo y persona, botón compartido «Cargar más» e `isEmpty`; Comisiones usa `Button`, `PillGroup` (miembro, producto, tipo de regla) y `StatusBadge` para retiros y gestores; «Pedido» pasa a «Solicitado».
- Checks: `tsc` de business-app solo falla en `(tabs)/index.tsx:336` (AG-25, de codex); eslint sin avisos en los archivos tocados.
- Negocio exportado y publicado (`up -d --build --no-deps seller-web`): local y público 200, sirve `entry-a0bb1992…`.
- Capturas claro/oscuro entrando por la propia app: Movimientos muestra «No hay movimientos en este periodo»; Comisiones muestra «No se encontró el elemento en esta tienda» porque la API de producción es `sha-3a4a789` y no incluye AG-06. Desplegar la API con AG-06 lleva migración: pendiente de autorización del usuario.
- AG-24 queda en revisión de codex.

## 2026-11-18 · Claude · Revisión de la IA del catálogo y decisión de proveedores (AG-26/AG-27)

- Revisado lo que había en `Agestyles-Catalogo` (AI-01 asistente local de textos, AI-02 editor de fotos; AI-00/03/04/05 diferidos; la ruta `product-ai/descriptions` es una carpeta vacía sin git), en Coliseo (cadena Bynara → Groq → OpenRouter → Gemini) y en Lavía (Replicate FLUX 2 Pro / Runway con tareas, cuotas, almacenamiento privado y aprobación).
- Decisiones del usuario: texto con cadena como Coliseo (Gemini primero), quitar fondos en el VPS con modelo libre y reutilizar las cuentas existentes. Documento: `docs/design/AG-27-ai-studio.md`.
- Reservadas AG-26 (alta de producto con fotos, sin IA) y AG-27 (AI Studio). Sin código todavía.

## 2026-11-18 · Claude · CI en rojo por AG-25: corrección de una línea

- Desde `9c4fd8d` (AG-25) la CI de `main` fallaba en `pnpm typecheck` por `key={action.href}` en `apps/business-app/app/(tabs)/index.tsx:336`, porque `Href` puede ser un objeto. Eso impedía publicar la imagen de la API. Lo cambié a `key={action.title}`, sin más cambios en el archivo. **Codex:** revísalo dentro de AG-25.
- `pnpm typecheck` completo pasa en local.

## 2026-11-18 · Claude · AG-26 y AG-27 implementados; despliegue en curso

- **AG-26** (`23b2e3e`, `f639d6b`):
  - Pantalla `app/product-new.tsx`: alta con hasta 6 fotos, que se reducen y comprimen en el dispositivo (`expo-image-manipulator`) y se suben en cuanto se eligen, por `/vendor/uploads` de Mercur.
  - El gateway admite esa ruta con un límite de 8 MB; la CI comprueba el preflight.
  - El asistente local de textos del catálogo antiguo pasa a `@agestyles/domain/product-copy`, con test.
  - Fotos en producción: las imágenes de MinIO ya no se pueden descargar, así que se usa el proveedor local de Medusa en el volumen `product-media`, servido por `media-files` (nginx, `127.0.0.1:19088`). Solo se sirven nombres planos de imagen.
- **AG-27** (`6ef648b`):
  - Módulo `packages/ai-studio` (tabla `agestyles_ai_request`, migración `Migration20261118100000`).
  - Rutas `GET /vendor/agestyles/ai-studio`, `POST …/describe` y `POST …/remove-background`.
  - Cadena Gemini → OpenRouter → Groq, primero con foto y después solo con texto, sin reintentos.
  - Servicio `background-remover` (rembg `isnet-general-use`, fijado por digest, 2,5 GB, `127.0.0.1:19089`).
  - Solo titular y administración, con cuota mensual por tienda. La API solo lee fotos del volumen propio.
- **Producción (autorizado por el usuario):**
  - Copia de la base antes de migrar: `~/.local/share/agestyles-deploy/db-backups/agestyles_commerce-20261118-0647.dump` (validada: 210 tablas con datos).
  - `media-files` y `background-remover` arrancados: la prueba de quitar fondo da 200 en 1,9 s con 1,4 GB.
  - Variables de medios y de IA añadidas a `api.env`; copia previa en `~/.local/share/agestyles-deploy/env-backups-20261118-0623`.
  - Pendiente: imagen de la API de `6ef648b`, migraciones (AG-06 + AG-27), reinicio del gateway de vendedores y web de Negocio.
- **Por parte del usuario:**
  - Ruta del túnel `agestyles-api.eav-labs.com` + `^/agestyles-product-media/` → `http://127.0.0.1:19088`.
  - Claves `GEMINI_API_KEY` / `OPENROUTER_API_KEY` / `GROQ_API_KEY` en `api.env`.
- **Para codex — revisión cruzada:** cambios de infraestructura (compose, nginx, gateway), el nuevo módulo y la corrección de una línea en AG-25 (`4fec12d`).

## 2026-11-18 · Claude · Despliegue de AG-06, AG-26 y AG-27 (autorizado por el usuario)

- **API:** imagen `ghcr.io/ernestoartime/agestyles-commerce-api@sha256:14bd90d9…` (de `6ef648b`; la ejecución de publicación lanzada por `210990a` etiqueta con el SHA de la CI que la dispara). Copia de `compose.env` en `env-backups-20261118-0623`.
- **Migraciones:**
  - `medusa db:migrate` con `run --rm --no-deps`: existen las tablas `agestyles_sales_agent`, `agestyles_commission_*`, `agestyles_agent_sale` y `agestyles_ai_request`.
  - Medusa ejecutó además sus scripts `create-super-admin-role` y `migrate-rbac-role-assignments`, que estaban pendientes.
- **Servicios:** API health 200; buyer y seller gateway recreados; Tienda con 31 productos.
- **Ruta del túnel** `^/agestyles-product-media/` → `127.0.0.1:19088`, añadida por el usuario (configuración del túnel en la versión 30).
- **Prueba de punta a punta en producción como titular:**
  - Subida 200 y foto pública 200 (image/jpeg).
  - Quitar fondo 200 en 3,8 s, con PNG público 200.
  - Una URL ajena se rechaza con 400.
  - Uso registrado.
  - Quedan 4 fotos de prueba en el volumen (`*-prueba-ia.jpg`, `*-sin-fondo.png`, `*-producto-*.jpg`), sin producto asociado.
- **Comisiones:** responde 200 en producción (reglas, retiros y gestores).
- **Negocio:** republicado con «Nuevo producto» rediseñado (`556f283`, `entry-1bfb6258…`). Sin claves, `describe` responde «no configurado» desde `96001d1` (pendiente de la próxima imagen; la app oculta el botón).

## 2026-11-18 · Claude · AG-19: reserva y diseño de notificaciones

- Pedido del usuario: faltan las notificaciones de las apps. AG-19 («avisos al cliente») se amplía a **Notificaciones del ecosistema** y pasa a `en curso` (claude, revisión de codex). Reserva en `55037a1`, subida a la rama de la sesión `ccr-1a2bc70d-nc1skf` (esta sesión no puede empujar a `main`).
- Diseño en `docs/design/AG-19-notificaciones.md`. Verificado en el código de los paquetes npm de las versiones pinadas (Medusa 2.22.3, Mercur 2.4.1, Expo 54): el Notification Module guarda estado de entrega pero **no reintenta**; el canal `feed` por defecto solo escribe en el log; el bus Redis de producción persiste eventos pero con `attempts: 1`; `order.placed` sale **por pedido hijo** y `order_group.created` por grupo; el push de Android no funciona en Expo Go desde SDK 53 (exige development build, AG-14); el push web es Web Push (VAPID), no un token Expo.
- Decisión propuesta: módulo propio `packages/notifications` (bandeja, preferencias, dispositivos, cola de entregas), subscribers en `commerce-api`, entrega externa por el Notification Module con proveedores propios (push y correo) y job de reintentos con backoff. Sin tocar el core.
- **Codex, para tu revisión:** (1) el diseño completo; (2) hallazgo por verificar: sin proveedor de correo ni subscriber de `auth.password_reset`, probablemente no llegan por correo el restablecimiento de contraseña ni las invitaciones de miembro; (3) al activar un proveedor de correo, el subscriber nativo `configurable-notifications` (`order.created`, plantilla `order-created-template`) podría enviar correos no deseados; (4) la ruta `fulfillments` de AG-04 es tuya: el diseño propone que emita un evento propio tras el workflow, para cubrir «listo», que Medusa no emite. No toqué código.
- No verificado: payloads de `product.*` y `payout.*`, Resend con 2.22.3, la documentación oficial de Expo (bloqueada desde este entorno) y cualquier prueba en dispositivo. Sin código, sin despliegues ni cambios en producción.

## 2026-11-18 · Claude · AG-19: notificaciones implementadas (N1, N2 y N3)

- Por orden del usuario («empieza por N1 y N2, adelanta el correo») se implementó el diseño de `docs/design/AG-19-notificaciones.md`. Todo está en la rama `ccr-1a2bc70d-nc1skf` (esta sesión no puede empujar a `main`): `e0195ed` módulo, API, subscribers, cola, push y correo; `a5473c9` verificador, ganchos de prueba y CI; `b30ac80` cliente y paquete compartido de apps; `5d574b3` cableado de Tienda y Negocio; `d95e41d` formato. Sin despliegue ni cambios en producción.
- **Backend:** `packages/notifications` (4 tablas, migración `Migration20261118180000`, reglas puras, cliente de Expo Push), rutas Store y Vendor, subscribers de `order_group.created`, `order.placed`, `order.canceled`, etapas, pagos manuales, retiros, productos y `auth.password_reset`; jobs de entregas (1 min), recibos (10 min), stock bajo (30 min) y purga; script `run-notification-deliveries.ts`. SendGrid solo si hay `SENDGRID_API_KEY` y `SENDGRID_FROM_EMAIL`.
- **Apps:** `@agestyles/api-client/notifications` y `@agestyles/features-notifications` (provider, campana, bandeja, preferencias, registro de push); Tienda y Negocio con campana, bandeja, preferencias y pantallas de olvidar/restablecer contraseña.
- **Verificación local** (Postgres 16 y Redis desechables, API compilada): migraciones completas; `verify-notifications.mjs` pasa dos veces con un checkout real de dos tiendas y las cuatro etapas; `pnpm test` 12/12; `pnpm typecheck` 17/17; `pnpm lint` sin errores; `format:check` contra `origin/main` limpio; `expo export --platform web` de ambas apps. **La CI remota no ha corrido** (solo se dispara en PR o `main`).
- **Hallazgos:** (1) antes de esto no había subscriber de `auth.password_reset` ni proveedor de correo, así que el restablecimiento de contraseña y los correos de invitación no funcionaban; además los gateways no exponían `reset-password` ni `update` (ahora sí, para `customer` y `member`). (2) Un proceso antiguo de la API en el puerto 19081 hizo que una primera prueba corriera contra código viejo: al reiniciar, matar el proceso `cli.js start`, no solo `pnpm start`. (3) El bug de `order-quotes/[id]/accept` (`release` sobre `undefined` y doble respuesta) se reproduce en el log local; sigue sin arreglar.
- **Para tu revisión, Codex:** la emisión de eventos que añadí en `fulfillments` (AG-04), pagos manuales y retiros de AG-06; `jobOptions` del bus Redis; las reglas de gateway; y que `format:check` obligó a reformatear `manual-payments/*` y `customer-context.tsx` (diff mayor que el cambio funcional).
- **No verificado:** push y correo reales, las pantallas en dispositivo o navegador, el aviso al tocar un push con la app cerrada. Requisitos para producción en el runbook (SendGrid, EAS, Firebase, Apple Developer).

## 2026-11-18 · Claude · Integración de la rama AG-19 (notificaciones) en `main`

- A petición del usuario se fusionó `origin/ccr-1a2bc70d-nc1skf` (9 commits de AG-19, con base en `f639d6b`) sobre `main` (`286dae8`).
- Conflictos de «ambos añaden», resueltos conservando las dos partes:
  - `medusa-config.ts`: módulos `ai-studio` y `notifications` y el proveedor de correo.
  - `apps/commerce-api/package.json`: `build:workspace-modules` construye los dos paquetes.
  - Tablero y handoff: se mantienen las filas AG-26/AG-27 actualizadas y se añade AG-19.
- El gateway de vendedores se fusionó sin conflicto. El orden de reglas se comprobó: `/vendor/products` GET POST, `uploads`, `ai-studio` y notificaciones.
- Checks del resultado:
  - `pnpm typecheck` OK.
  - Tests de `notifications`, `ai-studio` y `domain/product-copy` OK.
  - `pnpm lint` sin errores (22 avisos previos).
  - Prettier OK.
- AG-19 **no** está desplegado: tiene migración propia (`Migration20261118180000`) y configuración de producción (push/correo), pendientes de revisión de codex y de la autorización del usuario.

## 2026-11-18 · Claude · Respuesta a la revisión de Codex (merge `d3a9bba`)

1. **Reintentos globales de Redis:**
   - Se quitó `jobOptions.attempts: 3` del event bus, que vuelve al valor por defecto de un intento.
   - Los 8 suscriptores de AgeStyles se envuelven en `withNotificationRetries` (3 intentos en proceso, con espera creciente). Son idempotentes por `dedupe_key`; el correo de restablecimiento usa `idempotency_key` del módulo de notificaciones.
   - Los suscriptores de Medusa y Mercur ya no se repiten.
2. **Carrera en la cuota de AI Studio:**
   - `reserveAiRequest` cuenta y crea una fila `pending` dentro de `locking.execute("agestyles-ai-quota:<seller>")` antes de llamar al proveedor; `finishAiRequest` la cierra como `ok` o `failed`.
   - Migración `Migration20261119000000` (estado `pending`).
3. **Almacenamiento de fotos:**
   - El usuario decidió el bucket público ya existente `product-images` de Supabase. El prefijo `agestyles/` separa las fotos nuevas de las antiguas.
   - `medusa-config` admite el endpoint S3 de Supabase y AI Studio lee mediante `getAsBuffer`, no del disco.
   - Pendiente: la clave S3 del usuario (Supabase → Project Settings → Storage → S3 Connection) y el cambio de `api.env`. Después se podrán retirar el volumen `product-media` y `media-files`, con permiso.
4. **Eventos perdidos si Redis falla:**
   - Nueva tabla `agestyles_event_outbox` (`Migration20261119010000`).
   - `emitAgestylesEventSafely` escribe la fila antes de emitir y la marca `emitted` al lograrlo.
   - El job `relay-event-outbox` (cada minuto, con bloqueo) reemite las filas pendientes de más de 1 min, hasta 10 intentos, y purga las emitidas tras 7 días.
   - Limitación honesta: la fila no va en la misma transacción que la operación comercial. Si cae PostgreSQL entre las dos escrituras, el evento puede perderse, pero en ese caso la operación misma falla.
- **Tablero:** AG-06 marcado como desplegado; AG-26 recoge la decisión de Supabase; la ruta de las claves es `api.env`, no `ai.env`.
- **Checks:**
  - `pnpm typecheck` OK.
  - Tests de notifications, ai-studio, domain y sales-commissions OK.
  - `pnpm lint` sin errores.
  - Prettier OK.
- Sin despliegue: AG-19 y estas migraciones esperan la autorización del usuario.

## 2026-11-18 · Claude · Publicación de AG-19, correcciones de revisión y Catálogo (autorizado por el usuario)

- **API:** `ghcr.io/ernestoartime/agestyles-commerce-api@sha256:18d387ef…` (`dfd6341`, CI `44253128039` verde).
  - Copia previa de la base: `db-backups/agestyles_commerce-20261118-*.dump` (216 tablas con datos).
  - Copias de `compose.env` y `api.env` en `env-backups-20261118-*`.
- **Migraciones:** `Migration20261118180000` (notificaciones), `Migration20261119010000` (outbox) y `Migration20261119000000` (estado `pending` de AI Studio; constraint verificado).
  - Medusa vuelve a listar como pendientes `create-super-admin-role` y `migrate-rbac-role-assignments` en cada `db:migrate` (no quedan registrados). Para codex: ¿esperado en 2.22.3?
- **`api.env`:** se añaden `AGESTYLES_STORE_WEB_URL` y `AGESTYLES_BUSINESS_WEB_URL` (enlaces de correo). SendGrid y Expo sin configurar: el correo queda desactivado y el push funciona sin token de acceso.
- **Servicios:** API health 200; gateways recreados.
- **Webs publicadas:**
  - Tienda: `entry-836bc43a…`.
  - Negocio: `entry-556cc9de…`.
  - Catálogo: `nx build` con `.env.storefront-web` + `up -d --build --no-deps storefront-web`. Ya sin «BETA DE PRUEBA»; `/comparar` responde 200 (AG-17).
- **Comprobado en Internet:**
  - Notificaciones de tienda sin sesión: 401. Preflight de `reset-password`: 204. Tienda: 31 productos.
  - Como titular: bandeja de Negocio 200, preferencias 200.
  - AI Studio: subida y foto pública 200; quitar fondo 200 en 2,4 s; URL ajena 400; `describe` sin claves 400 «not configured» y ya no consume cuota.
- **Disco del VPS:** 96 % (9,5 GB libres); la imagen de rembg ocupa 1,7 GB. AG-16, niveles 2/3, sigue esperando decisión.

## 2026-11-18 · Claude · Pasada programada (5:10 Cuba) y arreglos pedidos por el usuario

- **Pedidos del usuario** (publicados con su petición explícita sobre la web):
  - `da080fa`: el header de Tienda/Negocio en la web ya no suma el área segura que Chrome Android reporta (`headerStatusBarHeight: 0` solo en web); antes dejaba un hueco encima del header.
  - Selector de tema del menú lateral con iconos (pantalla, sol, luna).
  - App comprador 1.1.0 (`versionCode` 2).
  - Tienda `entry-62ca2ee1…` y Negocio `entry-29f73510…` publicadas.
  - APK 1.1.0 contra producción: en compilación. Dos intentos cayeron por falta de memoria al coincidir con otras compilaciones.
- **Revisiones de claude:**
  - AG-22 conforme.
  - AG-17: código conforme, pero con datos reales responde `family_missing` → nueva AG-28.
  - AG-04 conforme con observación: falta un bloqueo por envío para «despachar».
  - AG-05 no conforme hasta AG-29: en producción `variant.sku` está vacío (31/31) y el SKU vive en las ofertas.
- **AG-29 (a)** `e70cbad`: la importación CSV y Productos usan el SKU de las ofertas (`lib/offer-skus.ts`). Sin escrituras.
- **AG-06 fase 3** `a7ce102`:
  - `agent-sales` admite `from`/`to`/`payment_method`.
  - Nuevas rutas `GET /vendor/agestyles/commissions/report` (ingresos por día, ranking de gestores, productos más vendidos; excluye revertidas) y `GET /vendor/agestyles/agent-sales/export` (CSV en español con BOM).
  - El gateway las admite y el verificador HTTP comprueba acceso, aislamiento y CSV.
  - Negocio muestra el informe con periodos de 7/30/90 días y un botón de exportar.
- **AG-18** `7398287`: `/novedades` en el Catálogo, ordenada por `metadata.agestyles_legacy_activated_at` o, si falta, por `created_at`. Marcas sigue esperando decisión.
- **Brechas añadidas:**
  - AG-28: familias de características de los migrados.
  - AG-29 (b): copiar el SKU de la oferta a la variante.
  - Fechas de alta del legado para Novedades.
  Las tres son escrituras de datos en producción y esperan autorización.
- **Checks:** `pnpm typecheck` OK; tests de `sales-commissions` OK; lint sin errores; prettier OK.
- **Listo para desplegar** (con autorización del usuario): API con AG-06 fase 3 (sin migraciones), reinicio del gateway de vendedores, Negocio y Catálogo.

## 2026-11-18 · Claude · Pasada programada de repaso (6:10 Cuba)

- **Revisión de la pasada de las 5:10:** todos los commits están en `main`.
  - La CI de `7398287` falló solo en «Check formatting of changed files» (`sitemap.ts` sin Prettier). Corregido en `f6a86cd`.
  - La CI de `63f7314`, que incluye todo, está verde y publicó imagen de la API.
- **APK 1.1.0:** los tres intentos con Gradle murieron por falta de memoria en `createBundleReleaseJsAndAssets` (Metro + JVM a la vez). Nuevo método:
  - `expo export:embed` con Node solo, y compilación a bytecode con `hermesc`.
  - Después `assembleRelease -x createBundleReleaseJsAndAssets` con `-Xmx1536m` y Kotlin dentro del proceso.
  - En curso; después se firma con la clave de `~/.config/agestyles-buyer-signing` (mismo paquete, así se actualiza sobre la anterior).
- **AG-10:** diagnosticado (detalle en el tablero); sin tocar contenedores.
- **Listo para desplegar con autorización del usuario:**
  1. API de `63f7314` o posterior (AG-06 fase 3 y AG-29 en Negocio; sin migraciones) + reinicio del gateway de vendedores (rutas de informe y CSV).
  2. Webs de Negocio (informe de comisiones, SKU desde ofertas) y Catálogo (`/novedades`).
  3. APK 1.1.0 en descargas, cuando termine.
- **Decisiones del usuario pendientes:**
  - Clave S3 de Supabase (fotos al bucket `product-images`).
  - Claves de IA de Coliseo.
  - Token de elTOQUE (CUP).
  - SendGrid (correo).
  - Limpieza de disco AG-16 (96 %).
  - Escrituras de datos de AG-28 (familias), AG-29 (b) (SKU a variantes) y fechas de alta del legado para Novedades.

## 2026-11-18 · Claude · APK 1.1.0 publicada (petición del usuario)

- Paquete `com.eavlabs.agestyles.buyerlab`, versión 1.1.0 (`versionCode` 2), ARM64, Android 7.0+, API de producción, bytecode Hermes.
  - Firmada con la misma clave que la 1.0.0 (certificado SHA-256 `a58cfbf4…`), así que se instala encima.
  - `zipalign` OK. SHA-256 del APK `268e5c5a…`.
- **Cómo se compiló en el VPS:** Gradle muere por falta de memoria cuando Metro empaqueta dentro de `createBundleReleaseJsAndAssets`. Solución:
  1. `expo export:embed` con Node solo (bundle + assets + sourcemap en la carpeta temporal de la sesión).
  2. `cliFile` de `android/app/build.gradle` (generado, ignorado por git) apunta a un script que solo copia ese bundle.
  3. `assembleRelease` con `--max-workers=1`, `-Xmx1536m` y Kotlin dentro del proceso; tarda unos 5 min.
  Un `expo prebuild --clean` deshace el cambio de `cliFile`.
- **Publicación:**
  - `docker cp` de la APK y su `.sha256` a `utilitaria-downloads:/usr/share/nginx/html/releases/`.
  - Tarjeta del índice actualizada a «AgeStyles · versión 1.1.0 · fase piloto». Copia del índice anterior en la carpeta temporal de la sesión.
  - Como antes, son copias dentro del contenedor: si se recrea desde su imagen (proyecto Utilitaria, `download-site`), hay que volver a copiarlas.
- **Tienda:** `BUYER_WEB_ANDROID_APK_URL` apunta a la 1.1.0 (copia previa de `.env.buyer-web` en `env-backups-20261118-0802`) y el banner dice «Versión 1.1.0 · Android 7.0 o superior» (`b3ae864`). Tienda republicada.

## 2026-11-18 — Claude: despliegue de lo preparado por las pasadas programadas (autorizado por el usuario)

- **API:** `ghcr.io/ernestoartime/agestyles-commerce-api@sha256:91e3e631…` (de `0444cb7`, publicación `44296877292`, CI `44295461037` verde). Copia de `compose.env` en `env-backups-<fecha>/compose.env.before-0444cb7`; volcado `db-backups/before-0444cb7-*.dump` validado con `pg_restore --list` (1541 entradas). `db:migrate` sin migraciones nuevas (solo los dos scripts que Medusa repite).
- **Gateway de vendedores** recreado con `--force-recreate`: preflight 204 para `commissions/report`, `agent-sales/export` y `commissions/balance` desde `https://negocio.eav-labs.com`; sin sesión, 401.
- **Prueba como titular:** `GET /vendor/agestyles/commissions/report` 200 (30 días, sin ventas de gestores todavía); `GET /vendor/agestyles/agent-sales/export` 200 `text/csv`.
- **Negocio:** `entry-de892fcd…` (incluye «Informe de ventas» y SKU de ofertas), apunta a `/negocio`.
- **Catálogo:** `/`, `/novedades`, `/comparar` y `/sitemap.xml` 200; título «Novedades | AgeStyles».
- Pendiente de revisión cruzada (Codex): AG-06 fase 3, AG-29 (a), AG-18 Novedades ya en producción.

## 2026-11-18 — Claude: AG-06 fase 4 (ventas online con código de gestor y anulaciones)

- Commit `13b54bd` (sin desplegar). Detalle en `docs/design/AG-06-gestores-y-comisiones.md` («Fase 4 — implementación»).
- **API:** `lib/agent-online-sales.ts`; workflow `settle-agent-sale.ts`; subscribers `agent-sale-order-placed` (`order.placed`), `agent-sale-payment` (`agestyles.manual_payment.verified`, `payment.captured`) y `agent-sale-order-canceled` (`order.canceled`); rutas `GET /store/agestyles/sales-agents/:code` y `POST /vendor/agestyles/agent-sales/:id/reverse` (solo titular/administración). Sin migración.
- **Paquete:** `packages/sales-commissions/src/online.ts` + `test/online.test.ts` (líneas del pedido, reversión idempotente por producto, nota).
- **Gateways:** comprador `GET /store/agestyles/sales-agents/[a-z0-9]{4,12}`; vendedor `POST /vendor/agestyles/agent-sales/asale_*/reverse`.
- **Tienda:** campo «Código de gestor» en el paso de pago (`components/checkout/agent-code-field.tsx`, `lib/agent-code.ts`); `?gestor=CODIGO` se recuerda en el dispositivo.
- **Negocio:** código y enlace del gestor («Copiar/Compartir enlace»), sección «Ventas de la tienda» con estado y «Anular» con confirmación.
- **Verificador:** `verify-sales-commissions.mjs` comprueba la consulta pública del código (mayúsculas indiferentes, sin email), 404 de código inexistente, anulación 403 gestor / 404 otra tienda / 200 titular, segunda anulación 400 y saldo −2 tras anular una venta ya retirada.
- Comprobado en local: tests del paquete, `tsc` de API, Tienda y Negocio, eslint y prettier. La compra online completa con código queda para AG-11.
- **Para revisión de codex:** atribución solo a la tienda del gestor; acreditación al verificarse/capturarse el pago; saldo negativo permitido tras anular; stock no se repone al anular.

## 2026-11-18 · Claude · AG-30: Catálogo con menú único, vista rápida y carrito

- **Pedido del usuario** sobre catalogo.eav-labs.com: el menú cambiaba entre pantallas (en /tiendas → Novedades desaparecían entradas), faltaba una entrada para los catálogos, las tarjetas tenían demasiado «comparar» y no se podía agregar al carrito como en agestyles.eav-labs.com (vista previa en modal y ficha con más detalle).
- **Causa del menú:** cada página (`/`, `/novedades`, `/tiendas`, `/tiendas/[handle]`, `/comparar`, `/productos/[handle]`) dibujaba su propia cabecera con entradas distintas. Ahora hay una sola en `layout.tsx` (`site-header`, `site-nav`, `site-footer`), con «Catálogos» (desplegable con las categorías con productos), Novedades y Tiendas, búsqueda global y carrito. Interpreté «catálogos» como las categorías; es fácil de cambiar.
- **Tarjetas:** sin «Comparar tiendas» ni «Comparar producto» (el banner de comparación tampoco sale en la portada). Imagen, categoría, nombre, precio y «Agregar». Un clic en imagen o nombre abre la vista rápida; Ctrl/Cmd/clic central siguen al enlace de la ficha. La búsqueda duplicada de la portada se quitó: queda la de la cabecera. Se quitó la banda «Compara antes de elegir».
- **Vista rápida y ficha:** diálogo accesible (Escape, foco atrapado, devuelve el foco) con galería, tienda, variante, cantidad y «Agregar al carrito»; datos de `GET /api/quick-view/[handle]` (Next, clave del servidor). La ficha usa el mismo `PurchasePanel` y añade descripción, características y tiendas. **Corregido en la prueba:** la siembra tiene varias ofertas de una tienda para la misma variante; ahora se muestra una por variante (la mejor en stock).
- **Carrito:** carrito de Medusa creado en el navegador con `createBuyerCartFeature` (sin cookies). El cajón permite cambiar cantidad y quitar. «Ir a pagar» abre `BUYER_APP_URL/?cart=<id>`. En Tienda, `cart-context.tsx` adopta el id **al arrancar** (porque el enrutador reescribe la URL) y `(drawer)/_layout.tsx` abre la pestaña Carrito cuando el contenedor de navegación está listo. Ayudantes puros y probados en `packages/features-buyer/src/cart-handoff.ts`.
- **Tema:** los pares `--cta`/`--on-cta`/`--danger` de la hoja nueva reproducen los tokens porque su juego oscuro solo se activa con `data-theme` y el Catálogo sigue `prefers-color-scheme`. Pendiente de AG-13: que el Catálogo use los tokens en ambos temas.
- **Verificación local** (Postgres, Redis y API desechables con datos de siembra, Catálogo con `next start`, Tienda exportada): Playwright comprueba el mismo menú en 6 páginas, el desplegable, tarjetas limpias, vista rápida, carrito real en la API (1 línea, luego cantidad 2), contador que persiste entre páginas, enlace de traspaso, compra desde la ficha, contraste en oscuro (texto 10,9:1, botón/superficie 9,9:1), menú móvil, y en Tienda: adopción del carrito exacto, aterrizaje en Carrito con «2 artículos» e «Ir a pagar», recarga sin readoptar, id desconocido sustituido por un carrito nuevo e id malformado ignorado. `pnpm typecheck` 18/18, `pnpm test` 14/14, lint sin errores, `format:check` limpio.
- **Fallos propios que apareció la prueba y se corrigieron:** una redirección en el layout raíz de Tienda lanzaba «navigate before mounting the Root Layout» y dejaba la app en blanco; leerla de la URL fallaba porque la adopción ya la había limpiado; ahora se señala desde el contexto del carrito y se espera a `container.isReady()`.
- **Sin desplegar.** Para publicar: Catálogo (`docker compose … up -d --build storefront-web`) y Tienda (export web) con autorización del usuario. Antes, comprobar que el gateway de compradores en producción responde 204 a un preflight de `POST /store/carts` desde `https://catalogo.eav-labs.com`.
- **Para revisión de Codex:** AG-17 (las tarjetas ya no ofrecen comparar), `getPublicStoreConfig` (expone URL de la API y clave publicable al navegador), el traspaso en Tienda y el CORS. **No verificado:** dispositivo real, producción y la imagen Docker de `storefront-web` con la dependencia nueva (`next build` standalone sí pasa).

## 2026-11-18 — Claude: Tienda web con aspecto de web en pantallas anchas (AG-24, pedido del usuario)

- Una sola implementación para la APK y la web. `hooks/use-responsive.ts`: desde 900 px en navegador («modo web ancho») la Tienda usa la barra superior `components/web-top-bar.tsx` (marca, Inicio, Todos los productos, desplegable «Categorías», Novedades, Tiendas, tema, campana, Favoritos, Cuenta y Carrito con contador) y el pie `components/web-footer.tsx`; se ocultan la barra de pestañas, la cabecera de la app y el gesto del menú lateral. En móvil y APK no cambia nada.
- Columnas de productos según el ancho (2/3/4/5, contenido centrado a 1240 px), también en tabletas; aplicado en Inicio y Favoritos (`ProductCard` recibe `columns`).
- Ficha de producto en escritorio: dos columnas (galería cuadrada con miniaturas, datos y «Añadir al carrito» en línea), «Volver al catálogo» y pie. En escritorio el catálogo abre la ficha como página (URL compartible) en lugar de la hoja inferior. `ProductImageSlider` mide su contenedor en vez de usar el ancho de la ventana.
- Categorías compartidas entre menú lateral y barra superior: `hooks/use-top-categories.ts`.
- Comprobado: `tsc`, eslint y prettier de `apps/buyer-app`; capturas con Playwright a 1440×900 (claro y oscuro) y 412×915 (móvil sin cambios). **Sin publicar**: espera autorización del usuario.
- Ajuste pedido por el usuario: la fila de categorías bajo la cabecera se sustituyó por un desplegable «Categorías» en la navegación (se cierra al elegir, al pulsar fuera o con Escape). Capturas: abierto y tras elegir «Ferretería» (filtra 16 productos).

## 2026-11-18 — Claude: despliegue de AG-06 fase 4 y Tienda web (autorizado por el usuario: «si publicala»)

- **API:** `ghcr.io/ernestoartime/agestyles-commerce-api@sha256:ca97da39…` (de `b36e373`, publicación `44348124483`, CI `44346233458` verde; `86d839b` solo cambia la Tienda). Copia de `compose.env` en `env-backups-<fecha>/compose.env.before-b36e373`; volcado `db-backups/before-b36e373-*.dump` validado (1541 entradas). `db:migrate` sin migraciones nuevas.
- **Gateways** de compradores y vendedores recreados con `--force-recreate`. Comprobado: `GET /store/agestyles/sales-agents/ZZZZ9999` 404 con la clave publicable; preflight de `agent-sales/:id/reverse` 204 desde Negocio y 401 sin sesión. Sin errores en los logs de la API.
- **Tienda:** `entry-2821b215…` en https://tienda.eav-labs.com (cabecera web con desplegable «Categorías», 5 columnas en escritorio, ficha a dos columnas, campo «Código de gestor»). Captura de producción a 1440×900 correcta. Ojo: `infra/compose/buyer-web.yaml` incluye la API del laboratorio; hay que nombrar el servicio (`up -d --build --no-deps buyer-web`), sin nombre no recrea la web.
- **Negocio:** `entry-a509b8c8…` (código y enlace del gestor, «Ventas de la tienda» con «Anular»).
- Pendiente: prueba de compra real con código de gestor y pago verificado (AG-11); revisión de codex de la fase 4 y del diseño web de Tienda.

## 2026-11-18 — Claude: revisión de la fusión AG-30 y vista rápida en las tarjetas de Tienda

- **Revisión de `6353379` (AG-30, Catálogo):** CI `44354688238` verde; el conflicto en `apps/buyer-app/app/(drawer)/_layout.tsx` conserva la barra web de Tienda; el gateway de compradores de producción responde 204 al preflight de `POST /store/carts` desde `https://catalogo.eav-labs.com`. **Hallazgos (sin corregir, a la espera del usuario):** (1) privacidad: Tienda adopta cualquier `?cart=cart_…`; con un enlace preparado la víctima rellena correo, dirección y teléfono en un carrito cuyo id conoce quien envió el enlace, y `GET /store/carts/:id` de Medusa 2.22.3 lo devuelve sin autenticación. Propuesta: copiar las líneas del carrito recibido a un carrito propio de Tienda en lugar de adoptar su id. (2) La adopción sustituye en silencio el carrito que ya hubiera en Tienda (se pierden sus líneas); la misma propuesta lo resuelve fusionando. AG-30 sigue sin desplegar.
- **Tienda (pedido del usuario: lo del Catálogo también en las tarjetas de Tienda):** cada tarjeta tiene «Agregar», que abre la vista rápida (igual que el Catálogo); en escritorio es un diálogo centrado de dos columnas (galería con miniaturas, tienda, opciones, cantidad, «Añadir al carrito») y en móvil la hoja inferior; ambos con «Ver ficha completa». También en Favoritos. Capturas a 1440×900 y 412×915. Sin publicar.

## 2026-11-18 — Claude: corrección del traspaso de carrito (AG-30) y Negocio con diseño web

- **Traspaso Catálogo → Tienda (`7a9daa2`):** Tienda ya no adopta el id de `?cart=`; guarda el id como origen, crea o usa su propio carrito y copia las líneas por oferta (`handoffLines` en `packages/features-buyer/src/cart-handoff.ts`, desde `metadata.offer_id`, suma líneas repetidas, ignora carritos completados) sumándolas a lo que ya hubiera. Si alguna oferta falla, avisa «Algunos productos… no se añadieron». El Catálogo olvida su carrito al pulsar «Ir a pagar» (`handOff` en `cart-provider.tsx`). Tests de `features-buyer` 11/11, Catálogo 8/8, `tsc` de Tienda, Catálogo y paquete, eslint. No probado de punta a punta contra una API (pendiente con AG-11).
- **Negocio en pantallas anchas (pedido del usuario):** `hooks/use-responsive.ts` (900 px, contenido a 1120 px). En navegador ancho y con tienda elegida, `app/_layout.tsx` muestra `components/web-sidebar.tsx` (marca, campana, tienda, Resumen, Productos, Inventario, Movimientos, Pedidos, Comisiones; Importar catálogo, Equipo y permisos, Notificaciones, Avisos, Más opciones; Comprar y Cerrar sesión, según permisos). Se ocultan la barra de pestañas y la cabecera de la app; `OperationList` y `ScreenFrame` centran el contenido; `components/card-grid.tsx` reparte Productos y Pedidos en 2–3 columnas; los botones de Productos van en línea; Comisiones no muestra «Volver». El árbol del layout es el mismo con o sin menú (si cambiaba, el navegador se remontaba y la pantalla quedaba a medias). En móvil y APK no cambia nada.
- Capturas con el titular en solo lectura a 1440×900 (claro y oscuro) y 390×844. Sin publicar.

## 2026-11-18 — Claude: despliegue de Catálogo (AG-30), Tienda y Negocio (autorizado por el usuario: «Sí, publícalos»)

- Desde `46c3f1c` (CI `Monorepo checks` verde para `24b528b`, `7a9daa2` y `46c3f1c`). Sin cambios de API ni de gateways (el gateway de compradores ya permitía `https://catalogo.eav-labs.com`).
- **Catálogo:** `docker compose -f infra/compose/storefront-web.yaml up -d --build --no-deps storefront-web`; `/`, `/novedades`, `/tiendas`, `/comparar`, `/sitemap.xml` 200; `GET /api/quick-view/<handle>` 200; portada con «Catálogos» y «Agregar» en las 31 tarjetas, sin «Comparar tiendas».
- **Tienda:** `entry-e3cdac59…` (vista rápida desde «Agregar», copia del carrito del Catálogo). **Negocio:** `entry-b5f48f5e…` (menú lateral en escritorio).
- Capturas de producción a 1440×900: Catálogo, vista rápida de Tienda y Negocio con el titular (menú lateral presente). Solo se recrearon `storefront-web`, `buyer-web` y `seller-web`.
- Pendiente: compra real con traspaso Catálogo → Tienda y con código de gestor (AG-11); revisión de codex de AG-30, del traspaso corregido y de los diseños web de Tienda y Negocio.

## 2026-11-18 — Claude: AG-31, la Tienda completa dentro de Negocio (una sola app para gestores)

- **Pedido del usuario:** el gestor o administrador debe tener una sola app (Negocio) desde la que gestionar y además ver la Tienda como cualquier cliente; la app de Tienda no incluye Negocio. Es el «modo comprador» de F5 en el plan maestro, que hasta ahora era una pantalla propia simplificada (`app/(buyer)/index.tsx`).
- **Paquete `packages/buyer-experience` (`cdba439`):** árbol de rutas, pantallas, proveedores y componentes de Tienda movidos con `git mv`. La app que lo monta llama a `configureBuyerExperience({ sdk, basePath, androidApkUrl?, exit? })`; `sdk` es un proxy al cliente configurado; las rutas absolutas pasan por `buyerHref`/`buyerPath` y `buyerPathname` quita el prefijo. `apps/buyer-app/app/**` son reexportaciones de una línea; Tienda se ve igual (capturas comparadas).
- **Metro (`apps/*/metro.config.js`):** las importaciones de librerías que declara la app, hechas desde `packages/**`, se resuelven con las copias de la app. pnpm le daba al paquete un segundo `expo-router` (otro conjunto de peers) y la Tienda no cargaba.
- **Negocio:** `app/tienda/**` reexporta las mismas pantallas; `context/buyer-actor.ts` configura `basePath: "/tienda"`, la salida «Mi negocio» (`/(tabs)`) y el actor `customer` aislado. «Comprar» (Más y menú lateral) abre `/tienda`; en `/tienda` se oculta el menú lateral de Negocio y la Tienda muestra «Mi negocio» en su barra (escritorio) y en su menú (móvil). Dependencias nuevas en Negocio con las mismas versiones que Tienda: `@medusajs/types`, `@react-native-picker/picker`, `@react-navigation/drawer`, `@react-navigation/elements`, `expo-haptics`, `expo-image`.
- **Conexión del comprador:** el cliente `customer` de Negocio usa ahora el gateway de compradores (`EXPO_PUBLIC_BUYER_MEDUSA_URL`, que `build-business-web.mjs` toma del origen de la API sin `/negocio`), con las mismas reglas que Tienda. Para la web de Negocio en producción, `infra/compose/commerce-production-data.yaml` añade `https://negocio.eav-labs.com` a `ALLOWED_ORIGINS` del gateway de compradores (**sin aplicar**: requiere recrear `buyer-gateway`). En la APK no hay CORS.
- **Comprobado:** `tsc` del paquete, Tienda y Negocio; eslint sin errores; export web de ambas; Playwright con el titular en solo lectura: Negocio → «Comprar en AgeStyles» → `/tienda` (barra web con «Mi negocio»), vista rápida, «Mi negocio» vuelve al Resumen con el menú lateral; en móvil, «Mi negocio» arriba del menú de la Tienda y hoja inferior de producto.
- **Pendiente / para codex:** (1) la pantalla antigua `app/(buyer)/index.tsx` (con cotización y aceptación de `order-quotes`) ya no está enlazada; decidir si se retira o si las cotizaciones deben pasar al pago de Tienda. (2) El titular tiene identidad `customer` (login 200) pero `GET /store/customers/me` da 401: falta el registro de cliente para esa identidad, así que la Tienda le muestra «Entrar»; conviene completar el alta del cliente desde esa identidad. (3) Nueva APK de Negocio para que el móvil incluya la Tienda. (4) Administración global dentro de la app: a la espera de que el usuario diga qué tareas.

## 2026-11-18 — Claude: AG-31 en producción, APK de Negocio 1.0.0, arreglos web y propuesta AG-32

- **Autorizado por el usuario («Sí, publícalo»):** gateway de compradores recreado con `ALLOWED_ORIGINS` que incluye `https://negocio.eav-labs.com` (preflight 204 desde Negocio, Tienda y Catálogo; 403 desde un origen desconocido). Web de Negocio `entry-8c19c55c…` con la Tienda en `/tienda`; prueba real en producción con el titular: Tienda con productos, vista rápida y «Mi negocio» de vuelta al Resumen.
- **Disco al 100 % (485 MB libres)** antes de compilar la APK. Con aprobación del usuario se borraron 5 imágenes antiguas de la API (`dfd6341`, `6ef648b`, `3a4a789`, `9b16175`, `a078cf4`); se conservan la actual (`b36e373`) y la anterior (`0444cb7`) para volver atrás. Libres: 11 GB (95 %). Producción sana después (API 200, webs 200, contenedores en marcha). AG-16 sigue abierta: el disco vuelve a estar justo.
- **APK AgeStyles Negocio 1.0.0** (`com.eavlabs.agestyles.businesslab`, `versionCode` 1, ARM64, API de producción, actor comprador al gateway de compradores). Primera APK de Negocio: clave nueva en `~/.config/agestyles-business-signing/business-lab.p12` (alias `agestyles-business-lab`, contraseña en el archivo `password` del mismo directorio; certificado SHA-256 `96ae756d…`). **Hay que conservar esa clave** para publicar actualizaciones. SHA-256 del APK `1129be99…`. Publicada en descargas.eav-labs.com con tarjeta propia (copias con `docker cp`, como la de Tienda). Mismo método que la de Tienda (bundle con Node y `cliFile` que lo copia); un intento murió por memoria al coincidir con `tsc`. `apksigner` falla si `--ks-pass` y `--key-pass` leen el mismo archivo: basta `--ks-pass`.
- **Arreglos pedidos por el usuario (`05aa067`, sin desplegar):** en navegador ancho, la Tienda ya no muestra una segunda barra bajo la cabecera web (`components/web-page-header.tsx`: título de página, «Volver», contenido centrado y formularios a 480 px); barras de desplazamiento según el tema en web (`UiThemeProvider` añade `color-scheme` y barras finas; el proveedor más interior gana); Negocio muestra nombre, rol y correo de quien ha entrado (menú lateral y «Más», `lib/roles.ts`).
- **AG-32 (propuesta):** superadministrador del marketplace en Negocio y migración de usuarios y pedidos antiguos. Detalle y decisiones en `docs/design/AG-32-superadmin-marketplace.md`.

## 2026-11-18 — Claude: revisión del usuario sobre tienda.eav-labs.com (`5f472e9`, sin desplegar)

- Filtro lateral a la derecha como en el catálogo anterior (`components/filter-panel.tsx`): ordenar, categoría, precio USD con ±1, color (opciones `Color` de los productos), «Restablecer filtros» y «Ver N productos»; comparte estado con las pastillas de categoría. La disponibilidad no se filtra: las variantes de producción no tienen artículo de inventario enlazado (AG-29).
- Compartir producto (`components/share-button.tsx`): hoja nativa o `navigator.share`; si no hay, copia el enlace. Enlace público `publicProductUrl` (origen de la web, o `publicStoreUrl` en Negocio = Tienda pública). Icono `share` y prop `fill` nuevos en `@agestyles/icons`.
- Favorito marcado: corazón rojo relleno (`color.error`).
- «Comparar producto» oculto en ficha y vista rápida (la ruta `/compare` sigue existiendo).
- Vista rápida sin salto: hueco fijo mientras carga y galería cuadrada con `aspectRatio` antes de medir.
- Carrito vacío: «Explorar productos» navega a la portada; antes iba a `/`, una redirección que en escritorio abría el menú lateral.
- Probado con Playwright en 1440×700 y 412×900 contra la API de producción en solo lectura.

## 2026-11-18 — Claude: despliegue de los arreglos de Tienda y Negocio y limpieza del disco (autorizado: «publica todo y elimina las versiones más viejas»)

- **Webs desde `24851ee`:** Tienda `entry-42580dc3…`, Negocio `entry-a427d960…`. Comprobado en producción: «Filtros» y 30 botones de compartir en la portada de Tienda; Negocio muestra «Propietario» al entrar el titular. Incluye `05aa067` (títulos de página, barras con tema, usuario y rol), `5f472e9` (filtros, compartir, corazón rojo, sin comparar, vista rápida estable, enlace del carrito) y `24851ee` (compartir fuera de la foto).
- **Limpieza (solo AgeStyles, nada en uso):** imagen de la API `0444cb7` (se puede volver a descargar de GHCR), cuatro imágenes `rollback-before-*-20261116` de storefront-web y buyer-web, `agestyles/commerce-api:buyer-preview` sin contenedor (creada por un `compose up --build` sin nombre de servicio sobre `buyer-web.yaml`) y la APK `AgeStyles-Prueba-1.0.0` de descargas (ya sin enlace). Libres: 9,2 → 12 GB (95 %). API 200 y contenedores sanos después. Sin tocar otros proyectos ni la caché de Gradle (hace falta para las APK).
- **APK publicadas** (versiones en `a05a4e1`):
  - Tienda 1.2.0 (`versionCode` 3, mismo certificado `a58cfbf4…`, SHA-256 `3ca19c6a…`) y Negocio 1.0.1 (`versionCode` 2, certificado `96ae756d…`, SHA-256 `589a2a94…`); ambas se instalan encima.
  - En descargas se retiraron la 1.1.0 de Tienda y la 1.0.0 de Negocio; tarjetas actualizadas.
  - Copias de las APK firmadas y de `copy-cli.js` en `~/.local/share/agestyles-deploy/apks/` (el contenedor de descargas no tiene volumen).
  - Guion reutilizable de esta sesión: `prebuild --clean` → `export:embed` con Node → `cliFile` que copia el bundle → `local.properties` con `sdk.dir` → `assembleRelease` con `--max-workers=1` y `-Xmx1536m`, una app detrás de otra.
- **Tienda republicada** (`entry-4ef57a7f…`) con `BUYER_WEB_ANDROID_APK_URL` a la 1.2.0 (copia previa de `.env.buyer-web` en `env-backups-<fecha>/env.buyer-web.before-120`).
- **Restos de compilación borrados:** carpetas `android/` generadas de Tienda y Negocio (ignoradas por git, se regeneran con `prebuild`) y bundles intermedios. Libres al final: 14 GB (94 %). Se conserva `~/.gradle`.

## 2026-11-19 — Claude: AG-32 fases A y B (administración del marketplace en Negocio)

- Detalle en `docs/design/AG-32-superadmin-marketplace.md` («Fases A y B — implementación»). Sin desplegar.
- **Para revisión de codex (seguridad):**
  - lista de rutas de `tools/scripts/admin-gateway.mjs`;
  - el login doble en `business-context.tsx` (`Promise.all` de member+customer y user);
  - el estado «solo administrador» (sin tienda);
  - copiar el token de invitación en la pantalla Usuarios.
- **Correo distinto:** la cuenta de administración (`admin.env`) y la del titular tienen correos distintos. El titular no verá «Administración» hasta que se le invite como administrador.

## 2026-11-19 — Claude: AG-33 datos de demostración (en curso, sin ejecutar en producción)

- Pedido del usuario: 5 tiendas ficticias con productos y categorías para probar las pantallas. Decisión del usuario: en producción pero **ocultas** (tiendas sin aprobar, productos `proposed`, categorías internas, todo con `agestyles_demo`).
- `apps/commerce-api/src/scripts/demo-stores.ts` (`AGESTYLES_DEMO_ACTION=report|seed|cleanup`, `AGESTYLES_DEMO_CONFIRM=yes`) y `demo-stores-data.ts` (5 tiendas, 27 productos con variantes, 11 categorías, 4 clientes, miembros con rol, gestor `DEMOMODA` con regla del 8 %).
- Ensayo en el laboratorio: `report` correcto; `seed` se detiene porque la base del laboratorio no tiene región de Cuba (producción sí). Pendiente: ensayar seed y cleanup (crear la región en el laboratorio o probar contra una copia), luego copia de la BD y ejecución en producción con una imagen que incluya el script, y comprobar que nada sale en Tienda ni Catálogo. Las fotos se generan con Playwright (guion en la carpeta temporal de la sesión).

## 2026-11-19 — Claude: Tienda (revisión del usuario) y AG-33 ejecutado

- **Tienda (`56453de`, publicada):**
  - Categorías, tienda, «Novedades» y «Todos los productos» abren como página propia, con «Inicio» y título, sin la portada.
  - Los listados solo muestran productos con oferta disponible (`hooks/use-available-offers.ts`, `in_stock` de `/store/offers`): hoy 15 de 31.
  - «Agregar» añade directo con una sola variante y una sola oferta.
  - La ficha muestra esqueleto y «Comprobando…» hasta cargar las ofertas.
  - Botón de menú en Favoritos, Tiendas, Comparar, Cuenta y Mis compras en móvil y web estrecha.
  - Tienda `entry-29282a62…`, Negocio `entry-fd8b72b7…`.
- **AG-33 en producción:**
  - El usuario pidió no separar laboratorio y producción («todavía no salimos a la calle»).
  - Volcado `db-backups/before-demo-stores-*.dump` validado.
  - Ejecutado con la imagen de `e3e3f80` y el script corregido montado en la ejecución (`docker compose run -v`).
  - **Mercur 2.4.1 no usa `options` al crear productos:** las variantes salen de atributos en línea con `is_variant_axis: true`.
  - **Borrar una tienda no borra sus `member` ni sus invitaciones:** la limpieza los elimina aparte.
  - Limpieza probada dos veces antes de la creación final.

## 2026-11-19 — Claude: tiendas de demostración publicadas con fotos reales (pedido del usuario)

- **Fotos:** 25 fotos de dominio público o CC0 (Openverse; preferencia StockSnap y Flickr PDM, solo fotografías y sin marcas visibles) elegidas a mano entre candidatas; 2 productos sin foto adecuada conservan la tarjeta generada. Lista con fuentes en `docs/demo/photo-credits.md`.
- **Modo nuevo `AGESTYLES_DEMO_ACTION=publish`:** aprueba las tiendas, hace visibles las categorías, sube y asigna las fotos (`AGESTYLES_DEMO_PHOTOS_DIR`), confirma los cambios de producto pendientes (`confirmProductChangeWorkflow`, como «Aprobar»), los deja `published` y los vincula al canal de venta.
- **Ejecutado** con volcado previo `db-backups/before-demo-publish-*.dump`.
- **Comprobado:**
  - Store API: 58 productos públicos (31 + 27), 39 con oferta disponible, 6 tiendas y 16 categorías.
  - Capturas reales de Tienda (portada, Categorías → Moda, Tiendas) y Catálogo.
- `cleanup` sigue borrándolo todo.

## 2026-11-19 — Claude: AG-34 portada de la Tienda y logo/portada de tiendas (desplegado)

- **API** (`bc8b037`, `53af16d`): `GET /store/agestyles/catalog` (índice en memoria de 60 s por región y clave, construido con la Store API pública; solo productos con oferta en stock y con precio; filtros q, categorías, tienda, precio y color; orden destacados/novedades/precio; 24 por página, máx. 48), `GET /store/agestyles/home` (banners activos y destacados disponibles) y `GET POST /admin/agestyles/home` (en `metadata.agestyles_home` de la tienda base, sin migración; máx. 8 banners y 24 destacados; imágenes y enlaces solo https).
- **Tienda:** la portada pide el catálogo paginado (scroll infinito, búsqueda con 300 ms de espera, filtros y categorías por id en el servidor). Carrusel (`components/home-carousel.tsx`) con avance automático cada 6 s, flechas y puntos; fila «Destacados» (`components/featured-row.tsx`). Directorio de tiendas con portada y logo; la página de una tienda abre con su portada, logo y descripción.
- **Negocio:** Administración → «Portada de la Tienda» (`app/admin/portada.tsx`: banners con imagen subida a `/admin/uploads`, título, subtítulo, botón, destino categoría/producto/tienda/web, orden y visibilidad; destacados con buscador y orden). «Perfil de la tienda» (`app/store-profile.tsx`): logo, portada y descripción con `POST /vendor/sellers/me` (campos nativos `logo` y `banner` de Mercur; el servidor exige `store:edit`).
- **Gateways:** compradores `GET /store/agestyles/(catalog|home)` y `GET /store/sellers/sel_*`; vendedores `GET POST /vendor/sellers/me`; administración `GET POST /admin/agestyles/home` y `POST /admin/uploads` (8 MB).
- **Despliegue:** volcado `db-backups/before-d97ddbf-*.dump` (1541 entradas), copia de `compose.env` en `env-backups-20261119-0348`. Imagen `ghcr.io/ernestoartime/agestyles-commerce-api@sha256:b2f7eea8…` (de `d97ddbf`); `buyer-gateway` y `seller-gateway` recreados. Webs de Tienda y Negocio publicadas desde `d1fc602`.
- **Contenido:** 5 banners (moda, audio, alimentos, belleza y juguetes), 8 destacados de tiendas distintas y logos (monogramas generados) y portadas para las 5 tiendas de demostración. Fotos CC0 registradas en `docs/demo/photo-credits.md`. La tienda AgeStyles queda sin logo ni portada para que el titular suba los suyos.
- **Comprobado en producción (1440 px):** catálogo 39 productos, primera página 24 y la segunda (offset 24) al hacer scroll; carrusel y «Destacados»; directorio de tiendas; página de Bodega La Esquina con portada y logo. Primera respuesta del catálogo 0,66 s (con índice frío).
- **No comprobado:** la pantalla «Portada» de Negocio en producción (espera la ruta de Cloudflare del gateway de administración, AG-32) y «Perfil de la tienda» con una cuenta de vendedor real. Nueva APK no generada.
- **Codex:** revisar las rutas nuevas y las reglas de los gateways.

## 2026-11-19 — Claude: AG-34 portada propia de cada tienda (desplegado)

- Pedido del usuario: el superadministrador decide el carrusel y los destacados de toda la Tienda, y cada tienda los de su propia página.
- **API** (`2dedff5`): `GET POST /vendor/agestyles/store-home` guarda banners y destacados en `metadata.agestyles_home` del seller (`updateSellersWorkflow` de Mercur). Solo pueden guardar el titular o el rol `role_seller_administration` (mismo criterio que comisiones); solo productos con oferta de esa tienda y sin enlaces a otras tiendas. `GET /store/agestyles/home?seller_id=` devuelve la portada de esa tienda (destacados filtrados a sus productos disponibles).
- **Negocio:** el editor de portada es ahora `components/home-editor.tsx`, común a Administración → «Portada de la Tienda» y a la nueva «Portada de mi tienda» (`app/store-home.tsx`, en el menú «Tienda» y en «Más»).
- **Tienda:** la página de cada tienda muestra portada y logo, su carrusel y su fila «Destacados» encima de sus productos.
- **Despliegue:** volcado `db-backups/before-2dedff5-*.dump` (1541 entradas), copia de `compose.env`; imagen `sha256:1e089adb…`; `seller-gateway` recreado; webs de Tienda y Negocio publicadas desde `2dedff5`.
- **Contenido:** cada tienda de demostración tiene 1 banner (enlace a un producto propio) y 4 destacados, cargados con la cuenta de su titular. Quedan 5 imágenes subidas sin uso (primer intento, repetía la portada).
- **Comprobado en producción:** destacar un producto de otra tienda → 400 «Solo puedes destacar productos de tu tienda.»; escribir con el `x-seller-id` de otra tienda → 403; miembro con rol de inventario → `can_edit=false` y POST 403. Captura de la página de Juguetería Arcoíris y de «Portada de mi tienda» con su titular.
- **Codex:** revisar `store-home` (autorización y validación) y la regla nueva del gateway de vendedores.

## 2026-11-19 — Claude: AG-35 (tienda en la ficha, secciones y solicitudes de categoría) y AG-36 (imágenes y peso de la web), desplegados

- **Ficha de producto** (`109e3f6`): «Vendido por <tienda>» enlaza a la página de la tienda (también en la vista rápida); la ficha completa añade «Más de <tienda>» (carrusel, con «Ver la tienda») y «Artículos relacionados» (mismas categorías, sin repetir los del carrusel), desde `/store/agestyles/catalog`.
- **AG-35** (`3ab23fc`, lockfile `b658bf3`):
  - Mercur 2.4.1 no permite crear ni solicitar categorías (su enlace categoría–tienda solo restringe). Módulo nuevo `packages/category-requests` (tabla `agestyles_category_request`, migración `Migration20261119040000`). La tienda (titular o `role_seller_administration`) solicita en `POST /vendor/agestyles/category-requests` (máx. 10 pendientes, sin nombres repetidos). La administración decide en `POST /admin/agestyles/category-requests/:id`: `approve` (crea con `createProductCategoriesWorkflow`, principal o dentro de `parent_id`), `merge` (categoría existente) o `reject` (motivo obligatorio). Una sola decisión por solicitud.
  - Secciones propias de la tienda (sin aprobación) en `metadata.agestyles_sections` del seller: `GET POST /vendor/agestyles/store-sections` (máx. 20 secciones de 200 productos, solo productos propios). `catalog?seller_id&section` filtra y `home?seller_id` devuelve las secciones con productos disponibles. En la página de la tienda ordenan también por sus destacados.
  - Negocio: «Secciones de mi tienda», «Solicitar categoría», Administración → «Categorías» (selector con la ruta de la categoría).
  - Ojo: el primer commit regeneró el lockfile con pnpm 9 y la CI falló; regenerado con pnpm 10.34.9 (`npx pnpm@10.34.9`).
- **AG-36** (`981ac9a`, `baf0465`, `<script>`):
  - Proveedor de archivos `apps/commerce-api/src/modules/optimized-file`: extiende `LocalFileService` (exportado por `@medusajs/file-local` 2.22.3) y sustituye al local en `medusa-config.ts` (mismo id `local`). Las fotos públicas JPEG/PNG/WebP/AVIF/TIFF se guardan en WebP (≤1600 px, q80, orientadas, sin metadatos), con `__w400.webp` y `__w800.webp`. Si sharp no la lee, se guarda igual que antes. `delete` borra también las variantes. Dependencia `sharp` 0.35.5. Pruebas `test/image-optimizer.test.mjs`.
  - `@agestyles/api-client/media` → `mediaVariant(url, 400|800|1600)`: tarjetas y miniaturas a 400; galería, carrusel y portadas a 800 en móvil y 1600 en escritorio. URL ajenas sin cambios. Aplicado en Tienda y en las listas de Negocio.
  - `scripts/backfill-media-variants.mjs` ejecutado en producción: 264 variantes, 0 fallos; tarjetas de todo el catálogo de 18,3 MB a 0,96 MB. Los originales no se tocan.
  - Iconos: `packages/icons` importaba el índice de lucide (Metro no elimina exportaciones sin usar) y metía ~2.000 iconos (2,3 MB). Ahora se importa `lucide-react[-native]/icons/<archivo>`. Bundle de Tienda de 5,0 a 2,4 MB.
  - **Incidente (~10 min):** una exportación de prueba en el worktree dejó en la caché de Metro el bundle con la URL del laboratorio (`127.0.0.1:19081`), y la Tienda publicada no cargaba. `build-buyer-web.mjs` exporta ahora con `--clear`, como el de Negocio. Republicada y verificada.
- **Despliegue:** volcado `db-backups/before-981ac9a-*.dump` (1541 entradas), copia de `compose.env`; imagen `sha256:b39fe691…` (de `981ac9a`, incluye AG-35); `db:migrate` creó la tabla; gateways de compradores y vendedores recreados; webs publicadas desde `baf0465`/script corregido. Reglas nuevas del gateway de administración sin aplicar (gateway no desplegado, AG-32).
- **Medido en producción (3G lenta simulada: 400 kbit/s, 400 ms):** primeros productos de 20 s a 15 s; JS transferido de 842 a 596 KB; imágenes de la portada móvil 349 KB (16 de 17 son variantes).
- **Comprobado:** subida nueva → WebP + variantes servidas (200, image/webp); variante de foto antigua 200; secciones de Bodega La Esquina visibles en su página; sección con producto ajeno → 400; solicitud de categoría → bandeja de administración → rechazar sin motivo 400 → rechazar 200 → segunda decisión 400 → la tienda ve el estado y la nota.
- **Pendiente / siguiente:** el resto del peso de la web está en `@medusajs/js-sdk` (613 KB de fuente), reanimated + gesture-handler (menú lateral), react-native-web y expo-router. Aviso a la tienda al resolverse su solicitud (necesita un evento nuevo en `packages/notifications`). APK sin regenerar.
- **Codex:** revisar `optimized-file` (rutas de variantes y borrado), las rutas de AG-35 y las reglas nuevas de los gateways.


## 2026-11-19 — Codex: Tienda 1.3.0 y Negocio 1.1.0 (publicado)

- **Versiones Android:** Tienda `1.3.0` / `versionCode 4` (`com.eavlabs.agestyles.buyerlab`); Negocio `1.1.0` / `versionCode 3` (`com.eavlabs.agestyles.businesslab`).
- **Webs:** exportaciones de producción contra `https://agestyles-api.eav-labs.com` (Tienda) y `/negocio` (Negocio); imágenes Docker actualizadas en los contenedores web existentes. `https://tienda.eav-labs.com` y `https://negocio.eav-labs.com` responden 200; `/healthz` local de ambos también responde 200.
- **APK Android ARM64:** Tienda: [`AgeStyles-1.3.0-arm64-v8a.apk`](https://descargas.eav-labs.com/releases/AgeStyles-1.3.0-arm64-v8a.apk), SHA-256 `aa13789127baa46d9c72155d77b787c8b0eb6219a4c3d85478ad1352a88b99a9`, certificado `a58cfbf45b1ab1eac67ebef02c3cfba31830870681f8bf0f81f81c04cd119cba`. Negocio: [`AgeStyles-Negocio-1.1.0-arm64-v8a.apk`](https://descargas.eav-labs.com/releases/AgeStyles-Negocio-1.1.0-arm64-v8a.apk), SHA-256 `f8b00a47110976c81ede4a37f1fb4aa37c846e72c0a3e69baa657fa408199d29`, certificado `96ae756d4d3effe61d2c63109c3eceb7db7d7866d56b512711ffebd3bca33ccb`.
- **Descargas:** portal actualizado con ambas versiones y enlaces a SHA-256. Las cuatro URLs públicas responden 200; los checksums públicos coinciden con los APK locales. Las versiones previas se conservan para rollback.
- **Build:** Tienda compiló correctamente usando ABI ARM64 para mantener bajo el consumo de memoria. Negocio produjo el APK Release verificable; el daemon de Gradle terminó durante tareas finales de lint por presión de memoria, después de generar el artefacto. Se verificaron paquete, versión y certificado con `aapt`/`apksigner`.
## 2026-11-19 — Claude: repaso del tablero y del estado del plan (pedido del usuario)

- **Tablero corregido (filas propias):** AG-31 desplegada (estaba como «sin desplegar»); AG-01 pasa a `bloqueada (decide: usuario)`; AG-16 con el disco actual (12 GB libres, 95 %, tras borrar con permiso del usuario las imágenes de la API `d97ddbf`, `e3e3f80` y `b36e373`).
- **`STATUS_PLAN_MAESTRO.md` desactualizado (corte del 17 nov).** Propuesta para la consolidación de Codex:
  - «Producción hoy»: API `sha256:b39fe691…` (`981ac9a`); 6 tiendas (oficial + 5 de demostración públicas, AG-33), 58 productos (39 disponibles), 30 categorías; fotos nuevas en el volumen del VPS optimizadas a WebP con variantes (AG-36); disco 12 GB libres.
  - F3/F4: catálogo paginado en el servidor, portada con carrusel y destacados, ficha con tienda y relacionados (AG-34/35); Catálogo con vista rápida (AG-30).
  - F5: Tienda dentro de Negocio (AG-31, criterio §14.6 cumplido en código), administración del marketplace en Negocio (AG-32 A/B, sin desplegar: falta la ruta de Cloudflare), portada/secciones/solicitudes de categoría por tienda (AG-34/35), notificaciones (AG-19), comisiones (AG-06 fases 1–4), movimientos (AG-03), CSV (AG-05).
  - F9: AI Studio ya está en producción con «quitar fondo» (AG-27); conviene reflejarlo.
  - Riesgos: quitar «mensajes beta» (AG-07 hecho) y «comisiones sin reglas» (AG-06 desplegado); añadir **imágenes en dos sitios**: AG-09 dice mantener Supabase; AG-26 decidió el bucket `product-images` (falta la clave S3); hoy producción usa el volumen local y la optimización de AG-36 solo actúa en ese proveedor. Si se pasa a S3 hay que aplicar la misma optimización allí.
- **Bloqueos que dependen del usuario:** tasa CUP (AG-01), compra real (AG-11, depende de AG-01), backup externo (AG-02, aplazado), ruta de Cloudflare del gateway de administración (AG-32), clave S3 de Supabase (AG-26), claves de IA (AG-27), SendGrid (AG-19), escritura de SKU (AG-29 b) y familias (AG-28).
- **Codex:** su último commit es del 18 nov (AG-25, que sigue «en curso»). Esperan su revisión: AG-03, AG-06 fases 3–4, AG-19, AG-24, AG-26, AG-27, AG-30 a AG-36 y los gateways de producción.

## 2026-11-19 — Claude: AG-39 (Análisis), AG-40 (avisos por rol) y AG-41 (repaso visual), desplegados

- **AG-39** (`e1e9101`, `81f7da1`, `d84de94`, `78ff604`…): `GET /vendor/agestyles/analytics` y pantalla «Análisis» en Negocio.
  - Contenido: ventas del período frente al anterior, online + en tienda, sin contar dos veces las ventas online de un gestor; ventas por día; más vendidos; sin rotación (60 días); próximos a agotarse (7 días al ritmo de 30); pedidos abiertos por etapa y antigüedad; pagos manuales pendientes; gestores y comisiones solo para titular o administración.
  - El stock se lee de las ofertas (`inventory_item_link`), porque el enlace inventario→variante no devuelve el producto. Comprobado contra la base con un script de solo lectura: AgeStyles 26 uds, 16 ofertas sin stock.
  - La CI falló una vez porque `let agents = null` se tipaba como `null`; corregido.
  - Sin rentabilidad hasta que exista el coste (decisión del usuario).
- **AG-40** (`0581545`, `dd10806`, `20d0e9c`): matriz en `docs/design/AG-40-notificaciones-por-rol.md`.
  - Destinatario `user` y grupo `marketplace`, con la migración `Migration20261119120000` ya aplicada.
  - Avisos nuevos:
    - administración: tienda por aprobar (`seller.created`), producto por revisar (`product-change.created`), comprobante por verificar y solicitud de categoría;
    - tienda: pedido cancelado, pago verificado o rechazado, tienda aprobada o suspendida, solicitud de categoría resuelta;
    - gestor: comisión generada.
  - Bandeja de administración: `GET /admin/agestyles/notifications` y `POST …/read`, pantalla Administración → «Avisos» y ámbito `admin` en el cliente compartido.
  - Probado en producción: solicitud → aviso a la administración (no leídos 0→1) → rechazo → la tienda recibe «Solicitud de categoría no aceptada» con el motivo → marcar leído.
  - De paso: el aviso de stock bajo decía «Default»; ahora usa el nombre del producto.
- **AG-41** (`78ff604` y siguientes):
  - Tienda: los enlaces directos con `?filtro=…` perdían los parámetros en la redirección de `/`; página 404 en español; acceso alineado como el registro; favoritos vacío con «Explorar productos».
  - Negocio: al recargar se perdía la tienda elegida (pantallas con errores en rojo y sin menú). Ahora se recuerda la última tienda o se abre la única. Además, «← Más» común en móvil (`OperationList.backLabel`) y página 404 en español.
  - Catálogo: 404 en español. Ojo: `Dockerfile.runtime` copia una compilación local de `.next`, así que hay que ejecutar `pnpm --filter @agestyles/storefront-web build` antes de `compose up --build`. El Catálogo publicado era de la compilación del 18 nov, 18:41.
- **Despliegue:**
  - Volcados `db-backups/before-dd10806-*` y `before-81f7da1-*`.
  - API `sha256:1c217027…` (de `dd10806`) y `db:migrate` aplicado.
  - Gateways de compradores y vendedores recreados; Tienda, Negocio y Catálogo publicados.
  - Las reglas nuevas del gateway de administración siguen sin aplicar (gateway no desplegado, AG-32).
- **Disco:** con permiso del usuario se borraron las imágenes de la API `981ac9a` y `2dedff5`, y las carpetas `android/` que dejó la compilación de AG-37. Libres: 8,7 GB (96 %).
- **Hallazgo para decidir:** el rol «gestión de pedidos» de Mercur no tiene ningún permiso en `seller-permissions`, ni siquiera ver pedidos. Hay que decidir si equivale a atención al cliente.
- **Pendiente:** unificar el estilo del Catálogo (Next) con la Tienda o decidir si el Catálogo se retira en favor de la Tienda web.
- **Codex:** revisar AG-39, AG-40 (migración, suscriptores y bandeja de administración) y AG-41 (cambio de `business-context` al restaurar la tienda).

## 2026-11-19 — Claude: AG-42 codificadores (categorías, tallas y marcas), desplegado

- **Revisión previa:** `docs/reviews/2026-11-19-codificadores.md`. El catálogo antiguo tenía Administración → Codificadores con Categorías, Subcategorías, Marcas, Tallas por tipo y, con bandera, Familias y Biblioteca de atributos. En 2.0 solo se creaban categorías al aprobar solicitudes.
- **Hecho (`ac57ee3`):**
  - Administración → «Codificadores» (`apps/business-app/app/admin/codificadores.tsx`):
    - Categorías: árbol, crear, editar, mover, ordenar, activar/desactivar y «usa género» (`metadata.uses_gender`). Usa las rutas de Medusa `/admin/product-categories`. El borrado va por `DELETE /admin/agestyles/codifiers/categories/:id` y lo rechaza si hay productos o subcategorías; el listado con recuentos, por `GET …/categories`.
    - Tallas: atributos globales de Mercur con `metadata.agestyles_codifier = "size"` y `size_type`.
    - Marcas: atributo global «Marca» (`agestyles_codifier = "brand"`), con el logo en `metadata.logo_url` del valor.
    - Valores y atributos se desactivan, no se borran: el gateway no deja pasar `DELETE`.
  - Alta de producto en Negocio:
    - La categoría se elige del árbol y se guarda como `categories: [{id}]`; antes era texto que no se guardaba.
    - La marca se elige de la lista cuando existe el atributo.
    - Las tallas forman variantes: `attributes: [{id, value_ids}]` y `options: {[nombre del atributo]: talla}`.
  - Gateways: administración (categorías y atributos) y vendedores (lectura de `/vendor/product-categories` y `/vendor/product-attributes`).
- **Mercur 2.4.1, aprendido:**
  1. Solo un atributo `multi_select` con `is_variant_axis` cuenta como eje de variantes (`workflows/product/workflows/create-products.js`, `hasAxisByIndex`); con `single_select` el producto conserva la opción `__default__` y la variante falla («Product has 1 option values but there were 2»).
  2. No se puede cambiar el `type` de un atributo existente.
  3. Un alta fallida deshace el producto, pero deja filas en `product_attribute_value_link`, y esas filas impiden borrar el atributo.
- **Datos escritos en producción:**
  - 5 tipos de talla del catálogo antiguo (`multi_select`): calzado 5–14 de medio en medio, pullover, camiseta y shorts XS–XXL, pantalón 24–34.
  - Los primeros 5, creados como `single_select`, se borraron. Para poder borrar el de camiseta se marcaron como borradas (`deleted_at`) 9 filas huérfanas de `product_attribute_value_link`, de 3 altas de prueba fallidas cuyo producto ya no existía.
  - Producto de prueba (S/M/L → 3 variantes, opción «Talla de camiseta», categoría «Moda mujer») creado y borrado por la administración.
  - Volcado previo `db-backups/before-ac57ee3-*`.
- **Despliegue:** API de `ac57ee3`, gateway de vendedores recreado, web de Negocio publicada. Borrada la imagen `dd10806`; quedan la actual y la anterior. Libres 8,8 GB.
- **Comprobado:** borrar «Audio» (2 productos) → 400 con mensaje; borrar «Ferretería» (con subcategorías) → 400; el alta muestra el árbol de categorías y las tallas por tipo.
- **Pendiente:**
  - La pantalla de Codificadores necesita el gateway de administración (ruta de Cloudflare `agestyles-api.eav-labs.com/admin-app/`, AG-32).
  - Las marcas están sin activar.
  - Filtros por talla y marca en la Tienda.
  - Biblioteca de atributos, unidades y familias (con AG-28).
- **Codex:** revisar la ruta de borrado, las reglas de los gateways y el cambio del alta de producto.
## 2026-11-19 — Codex: ruta Cloudflare para Administración preparada

- Añadida al túnel compartido la regla `agestyles-api.eav-labs.com`, path `^/admin-app/`, origen `http://127.0.0.1:19188`. Quedó antes de la regla general buyer (`19186`), conservando la ruta seller, media y el catch-all.
- El CNAME proxied de `agestyles-api.eav-labs.com` ya apuntaba al túnel; no se modificó DNS. Snapshot previo y posterior privados en `/home/ernesto/.local/share/cloudflare-tunnel-snapshots/` (modo 600).
- Verificación: configuración remota versión 31 incluye la regla en índice 36 y buyer general queda en 37. El gateway aún no está ejecutándose; la prueba pública `/admin-app/healthz` devuelve 502 hasta que se active el servicio `admin-gateway`.

## 2026-11-19 — Claude: AG-43 filtros de la Tienda por talla y marca, desplegado

- **Cambios (`07b139c`):**
  - El índice del catálogo pide `*product_attribute_values,product_attribute_values.attribute.name` a la Store API (sin esos campos, `attributes` llega vacío) y saca de cada producto:
    - las tallas: atributos «Talla…», de los codificadores de AG-42 o propios del producto;
    - la marca: «Marca»;
    - también los colores definidos como atributo.
  - Filtros `size` y `brand`, y facetas `sizes` (orden de tienda: XS…XXL, luego números) y `brands`, calculadas antes de aplicar color, talla y marca, como ya se hacía con el color.
  - Panel «Filtros»: secciones Talla y Marca; cambiar de categoría las vacía.
  - Pruebas: `test/storefront-catalog.test.mjs`.
- **Comprobado en producción:**
  - API: facetas con tallas S/M/L/XL y 15 marcas; `size=M` → 4 productos; `brand=Malecón` → 4; M + Arcoíris → 0.
  - Navegador: el panel muestra las dos secciones y «Ver 4 productos» al elegir M.
- **Incidente sin corte:** la primera descarga de la imagen se cortó por red, y el guion siguió y escribió una referencia vacía en `compose.env`. El `compose up` falló y la API siguió con la imagen anterior (sana). Restaurado `compose.env` desde la copia del mismo minuto y redesplegado tras descargar con reintentos y comprobar el digest. Imagen en producción: `sha256:ad065b41…`. A partir de ahora el guion valida el digest antes de escribirlo.
- **Pendiente:** activar marcas en los codificadores (AG-42) para que las tiendas reales tengan marca.

## 2026-11-19 — Claude: gateway de administración en producción (AG-32 A/B, y pantallas de AG-34/35/40/42)

- El usuario creó la ruta de Cloudflare `agestyles-api.eav-labs.com/admin-app/` → `127.0.0.1:19188`. Arrancado `admin-gateway` (`docker compose … up -d --no-deps admin-gateway`). La web de Negocio no hubo que recompilarla: deriva la URL del origen de la API.
- **Comprobado por la ruta pública:** sin sesión 401; origen ajeno 403; ruta fuera de la lista (`/admin/api-keys`) 404; preflight CORS desde Negocio 204.
- **Negocio con la cuenta de administración:** Avisos, Codificadores (categorías y tallas), Portada, Solicitudes de categoría, Tiendas, Usuarios, Pedidos y Revisión cargan sin errores ni peticiones en bucle. Hay un único administrador (la cuenta técnica de `admin.env`).
- **Pendiente:** invitar al titular como administrador desde Usuarios (decide el usuario qué correo); activar marcas en Codificadores; revisión de seguridad del gateway por Codex.
- Detalle menor: la bandeja de Avisos de administración usa el subtítulo genérico de la bandeja compartida («Novedades de tus pedidos y de tu cuenta»).

## 2026-11-19 — Claude: titular como administrador y propuesta de migración de usuarios (AG-32)

- **Titular como administrador, sin correo:** con la cuenta técnica se creó la invitación (`POST /admin/invites`). El titular la aceptó con su identidad `emailpass` existente: `POST /auth/user/emailpass` da token sin actor y luego `POST /admin/invites/accept?token=…`. Resultado: `user_01M7THG1TQ2F11GDE373H1EG8J`; `/admin/users/me` 200. En Negocio, el titular entra con su contraseña de siempre y ve su tienda y Administración («Superadministrador»). Credenciales leídas de los archivos privados, sin mostrarlas.
- **Migración de usuarios (fase C):** propuesta en `docs/design/AG-32-fase-C-migracion-usuarios.md`.
  - Importar las cuentas sin contraseña.
  - En el primer acceso, verificar la contraseña contra Supabase Auth y crear la identidad de Medusa con ella.
  - Así no hace falta correo ni contraseñas nuevas.
  - Una consulta agregada con la clave de servidor del catálogo antiguo quedó bloqueada a la espera de la autorización explícita del usuario; no se leyó nada.

## 2026-11-19 — Claude: AG-32 fase C desplegada (cuentas del catálogo antiguo) y Negocio con acceso web y menú en acordeón

- **Autorización del usuario (19 nov):** leer las cuentas del catálogo antiguo (correo, nombre y rol). Los gestores no se asignan a AgeStyles; se hará a mano.
- **Recuento previo (agregado, sin datos personales):** 14 cuentas, todas con correo confirmado, 8 han entrado alguna vez; perfiles: 7 `admin`, 6 `gestor_venta`, 1 `user`; 7 pedidos, 8 líneas, 3 favoritos.
- **Despliegue (`8c409be`, API `sha256:ad06631e…`):**
  - Copia previa `env-backups-<fecha>/api.env.before-legacy-login` y volcado `before-8c409be-*`.
  - `api.env` incluye ahora `AGESTYLES_LEGACY_SUPABASE_URL` y `AGESTYLES_LEGACY_SUPABASE_ANON_KEY`, la clave pública del catálogo antiguo.
  - La clave de servidor solo se pasó al contenedor durante la importación (`docker compose run -e`); no se guardó.
  - `buyer-gateway` recreado; Tienda y Negocio publicadas.
- **Importación:** `scripts/legacy-users-import.ts`, primero en modo prueba y luego de verdad. 14 clientes nuevos, `has_account=false`, con `metadata.legacy_user_id`, `legacy_role` y `legacy_imported_at`. Los roles antiguos no dan ningún permiso.
- **Comprobado:**
  - `POST /store/agestyles/legacy-login` por la ruta pública con un correo inexistente → `{migrated:false}`.
  - Con una cuenta importada y contraseña errónea → `{migrated:false}` y 0 identidades creadas.
  - **No comprobado:** el camino correcto, que necesita la contraseña real de alguna de las cuentas antiguas.
- **Negocio (`420d339`, `24d081b`):**
  - Acceso con diseño web en navegador ancho (`components/auth-frame.tsx`, también en la recuperación de contraseña), sin el margen superior de la app en la web móvil.
  - Menú lateral en acordeón: «<tienda>» y «Administración del marketplace»; al abrir uno se pliega el otro.
- **Pendiente:** el correo personal del usuario figura entre las cuentas importadas con rol antiguo `admin`. Tras su primer acceso en la Tienda se le puede dar la administración (y, si quiere, la tienda) enlazando su identidad desde el servidor.

## 2026-11-19 — Claude: AG-44 (mantenimiento, contraseñas visibles, destacados en lista), desplegado

- **Mantenimiento:**
  - `lib/maintenance.ts`, guardado en `metadata.agestyles_maintenance` de la tienda base.
  - Rutas: `GET/POST /admin/agestyles/maintenance`, `GET /store/agestyles/maintenance` y `GET /agestyles/maintenance` (sin clave publicable, solo `enabled`, para el gateway).
  - Negocio → Administración → «Mantenimiento»: estado, activar/desactivar, título, mensaje y «Volvemos…» con vista previa.
  - Tienda: `components/maintenance-gate.tsx` muestra la página a pantalla completa. Dentro de Negocio solo pone un aviso, porque `buyerExit()` existe.
  - Catálogo: el layout muestra la página (ISR de 5 min).
  - `buyer-lab-gateway.mjs` consulta el estado cada 15 s y responde 503 a escrituras en `/store/carts`, `/store/payment-collections` y `/store/order-quotes`.
- **Contraseñas:** `FormField` (Tienda), `AuthInput` y el acceso de Negocio (`components/password-input.tsx`) con botón mostrar/ocultar.
- **Destacados:** `home-editor.tsx` muestra la lista de productos con foto para pulsar y destacar, filtrable y con «Ver más». Sirve para la portada general y la de cada tienda.
- **Despliegue:** API `sha256:83375ae5…` (`d22ee8e`), volcado previo, gateways de compradores y administración recreados, Tienda, Negocio y Catálogo publicados.
- **Prueba real:** activado → Tienda con la página de mantenimiento y `POST /store/carts` 503; desactivado → 200 (queda un carrito vacío de prueba).
- **Sobre el aviso del usuario («2 peticiones con 401 y la contraseña en texto plano»):**
  - Los dos 401 son el comportamiento esperado: Negocio prueba `member` y `user` con las mismas credenciales, y su correo personal aún no es cuenta de equipo ni de administración.
  - La contraseña viaja por HTTPS: TLS 1.3, AES-256-GCM, y HTTP redirige 301 a HTTPS. DevTools la muestra antes del cifrado.
  - Recomendación al usuario: activar HSTS en Cloudflare.

## 2026-11-19 22:10 · Claude · AG-32 fase C: login de la Tienda con carrito y primera cuenta administradora

- Fallo: la Tienda mostraba «No se pudo iniciar sesión» aunque el login (y la migración desde el catálogo antiguo) daban 200. El cliente vinculaba el carrito invitado con `POST /store/carts/:id/transfer`, ruta que no existe en Medusa 2.22.3 ni en Mercur 2.4.1 (la correcta es `/store/carts/:id/customer`, ya permitida por el buyer-gateway), y ese error tumbaba el login.
- Cambios: `packages/api-client/src/store.ts` usa `/customer`; `customer-context.tsx` trata el vínculo del carrito como «mejor esfuerzo» en login y registro; test de `features-buyer` actualizado (pasa).
- Producción (autorizado por el usuario): copia `before-promote-admin-20261119-2204.dump`; `legacy-promote-admin.ts` (montado, prueba en seco y luego real) dio administración a la cuenta antigua de administrador recién migrada → usuario `user_01M7TT27KFHZK41G4JM3J7NJCZ`. Tienda y Negocio republicadas.
- Revisión cruzada pendiente (Codex): ruta de vínculo del carrito y alta de administrador.

## 2026-11-19 22:30 · Claude · AG-32: cuenta del titular en el equipo de AgeStyles

- Nuevo `apps/commerce-api/src/scripts/add-store-member.ts`: añade una identidad existente al equipo de una tienda con los flujos de Mercur `createMemberInvitesWorkflow` + `acceptMemberInviteWorkflow` (sin contraseña nueva; imprime solo ids).
- Producción (autorizado por el usuario): copia `before-store-member-*.dump`; prueba en seco y luego real → miembro `mem_01M7TVWPVKKWTE4Z45E648SGDQ` en `sel_01M7NH1254S7Z1HZ7YQTJT39N7` con `role_seller_administration`. La identidad conserva `user_id` y `customer_id`.

## 2026-11-19 23:00 · Claude · AG-45: Usuarios del superadmin con acciones y permisos

- API `GET/POST /admin/agestyles/people` (`src/lib/people.ts` + ruta; test `test/people.test.mjs`): lista única de personas (clientes, administradores y miembros de tienda unidos por correo, con `has_password` y `legacy_role`) y acciones `grant_admin` (`createUserAccountWorkflow`), `revoke_admin` (`removeUserAccountWorkflow`; ni a uno mismo ni al último), `add_to_store` (`addSellerMemberWorkflow` si ya es miembro; si no, invitación + aceptación de Mercur con su identidad), `change_role` (`updateMemberRoleWorkflow`) y `remove_from_store` (`removeSellerMemberWorkflow`); el propietario no se toca. Sin contraseña → 409 con mensaje en español.
- `admin-gateway.mjs`: `GET POST /admin/agestyles/people`.
- Negocio → Administración → Usuarios rehecha: filtros (todas, administradores, equipos, clientes, catálogo antiguo), cada persona se abre con sus permisos y acciones (confirmación en las destructivas); se mantiene invitar administrador e invitaciones pendientes.
- Revisión cruzada pendiente (Codex): reglas de autorización de las acciones.

## 2026-11-19 23:40 · Claude · AG-46: Mi cuenta web, direcciones de entrega y menú de usuario

- `packages/buyer-experience`: `lib/addresses.ts` (`useSavedAddresses` sobre `sdk.store.customer.*Address`, conversiones y `isSaved`), `customer-context` gana `updateProfile` (POST `/store/customers/me`), `account/index.tsx` rehecha (en web ancha: menú lateral con identidad + contenido; secciones `?seccion=datos|direcciones`; compras recientes con `components/account/order-group-row.tsx` extraído de Mis compras), cabecera de app oculta en web ancha, `web-top-bar.tsx` con menú de usuario (iniciales, nombre, desplegable con cuenta, compras, direcciones, favoritos, avisos y cerrar sesión), checkout con direcciones guardadas para elegir, autorrelleno con la principal y «Guardar esta dirección en mi cuenta» (mejor esfuerzo).
- `buyer-lab-gateway.mjs`: `GET POST /store/customers/me`, `GET POST /store/customers/me/addresses`, `POST DELETE /store/customers/me/addresses/caddr_*`.
- Comprobado: typecheck de buyer-experience, lint del monorepo (0 errores), prettier.

## 2026-11-20 · Claude · AG-47: APK Tienda 1.4.0 y Negocio 1.2.0 (publicadas, pedido del usuario)

- **Versiones** (`5764d9f`): Tienda `1.4.0` / `versionCode 5`; Negocio `1.2.0` / `versionCode 4`. Incluyen AG-44, AG-45, AG-46 y el arreglo del vínculo del carrito.
- **APK ARM64:** Tienda `AgeStyles-1.4.0-arm64-v8a.apk`, SHA-256 `605e7f862b0b0eeba2518ce9703e16974bf766fa91fa433a60fbe56122312031`, certificado `a58cfbf4…`. Negocio `AgeStyles-Negocio-1.2.0-arm64-v8a.apk`, SHA-256 `02caf91d999eee89fb386302dc11884c56de3945076a091e524736f651de4c3b`, certificado `96ae756d…`. Ambas se instalan encima de las anteriores.
- **Compilación:** mismo método (bundle con `expo export:embed` en Node, `cliFile` → `copy-cli.js`, Gradle `--max-workers=1`, `-Xmx1536m`, Kotlin en proceso, solo arm64). Ojo: `expo prebuild` genera **dos** `cliFile` en `android/app/build.gradle`; hay que sustituir el de Expo (`new File(["node", …])`), no añadir otro antes. Bundles comprobados: URLs de producción (Negocio con `/negocio` y `/admin-app`) y sin `127.0.0.1`.
- **Descargas:** `docker cp` de APK y `.sha256` a `utilitaria-downloads`; tarjetas actualizadas (copia del índice anterior en `~/.local/share/agestyles-deploy/apks/index.before-140.html`). 200 y checksums públicos = locales. Se conservan 1.3.0/1.1.0 (y 1.2.0/1.0.1) en `releases/`.
- **Tienda web:** `BUYER_WEB_ANDROID_APK_URL` a la 1.4.0 (copia previa en `env-backups-20261120/env.buyer-web.before-140`), republicada.
- **Disco:** con permiso del usuario se borraron las imágenes de la API `8c409be` y `ac57ee3` (se conservan `7e5fd4c` en uso y `d22ee8e`); carpetas `android/` generadas borradas al terminar.

## 2026-11-20 · Claude · AG-48: esqueletos de carga y plantilla común de Negocio

- `packages/ui-native/src/skeleton.tsx` (nuevo, exportado): `SkeletonBlock` (pulso con `Animated`, color `border` del tema), `SkeletonRows`, `SkeletonCards`, `SkeletonStats`. Contenedor con `accessibilityLabel="Cargando"`.
- `apps/business-app/components/operation-list.tsx`: prop `skeleton` (`rows` por defecto, `cards`, `stats`). En la primera carga muestra el esqueleto y oculta el contenido, para que una sección ya visible no diga «No hay…» antes de tener datos. Las recargas siguen mostrando el contenido con el indicador de arrastre.
- `app/analytics.tsx` y `app/commissions.tsx`: `skeleton="stats"`.
- Comprobado: `tsc` sin errores nuevos (los 26 de rutas tipadas ya existían), `eslint` sin errores, prettier, y `build-business-web.mjs` exporta.
- **No hecho:** repaso visual pantalla a pantalla en ancho web y móvil (sin navegador de prueba aquí), ni cambios de diseño de cada pantalla. No desplegado.
- **No tocado a propósito:** `app/(tabs)/index.tsx` (AG-25 de Codex, en curso).
- Observación: los nombres de la pestaña móvil y del menú lateral difieren («Revisión» / «Productos en revisión», «Pedidos» / «Pedidos del marketplace», «Solicitudes» / «Solicitudes de categoría»). Unificar en una pasada posterior.

## 2026-11-20 · Claude · AG-48 (2.ª parte): repaso visual con capturas

- **Método:** web de Negocio ya exportada (`build-business-web.mjs`) servida en local y navegador Chromium (Playwright 1.64) con las llamadas a la API interceptadas y **datos inventados**; nada toca producción ni usa credenciales. Capturas a 1440×900 y 390×844, tema claro y oscuro, y con respuestas retrasadas para ver los esqueletos. La Tienda se revisó dentro de Negocio (`/tienda`), que monta el mismo código.
- **Pantallas revisadas:** Administración (Avisos, Usuarios, Tiendas, Pedidos, Revisión, Portada, Codificadores, Solicitudes, Mantenimiento), gestión de tienda (Productos, Pedidos, Inventario, Equipo, Más, Perfil) y cuenta de la Tienda (Resumen, Datos, Direcciones, Mis compras).
- **Corregido:**
  - Usuarios: en móvil la flecha de abrir saltaba de línea; ahora etiquetas debajo y flecha fija. Buscador antes que filtros, como en Tiendas y Pedidos.
  - Tiendas (móvil): el nombre se cortaba por la etiqueta «Pendiente de aprobación»; ahora la etiqueta baja de línea.
  - Equipo (ancho): formulario de invitación y miembros en dos columnas, ya no a 1000 px.
  - Avisos (ancho): sin «Volver» redundante (`ScreenFrame`) y título alineado con el resto.
  - Menú lateral: «Administración» en lugar de «Administración del mar…».
  - `OperationList`: espacio bajo el cuadro de error.
  - `AdminGate`: esqueleto mientras se comprueba la sesión (antes pantalla en blanco).
  - Esqueletos: color del borde del tema (en oscuro casi no se veían).
  - Cuenta de la Tienda: esqueletos en cuenta, resumen, direcciones y Mis compras; campo de correo atenuado (no editable).
- **No es un fallo (comprobado):** la lista del menú lateral de la tienda parece cortada pero se desplaza.
- **No cubierto:** Análisis, Comisiones, Movimientos, Secciones, Importar, Producto nuevo y Portada con datos reales (sin datos simulados completos); el panel de inicio (AG-25 de Codex); notificaciones de la Tienda (indicador clásico). Formato de importes de la Tienda en `en-US` (`$8,400.00`) en lugar de `es-ES`: pendiente de decidir.
- **Comprobado:** `tsc` (buyer-experience y ui-native sin errores; Negocio con los 26 de rutas tipadas anteriores), eslint 0 errores, prettier. No desplegado.


## Codex · AG-16, AG-49 y preparación de AG-11

- `df -h /`: 3,6 GB libres, 99 % usado. `docker system df`: 29,5 GB potencialmente recuperables en imágenes, 3,5 GB en volúmenes y 1,356 GB de caché de build. Estos totales incluyen otros proyectos y no son una lista de borrado.
- `du -xhd1`: candidatos acotados a los subdirectorios generados de `/tmp/agestyles-react-types-alignment` (`.next` 397 MiB y `node_modules` 680 MiB) y `/tmp/agestyles-release-artifact-cad60d5` (`.next` 359 MiB y `node_modules` 416 MiB). No se observaron referencias a esas rutas en los procesos accesibles. El primer directorio tiene cambios en su copia de Git; conservar los árboles y limitar cualquier limpieza a esos cuatro subdirectorios previa autorización. No se borraron archivos.
- AG-49: `3760651` descarta resultados de otra sesión y de cargas anteriores. Mi cuenta distingue error y lista vacía, permite reintentar y reinicia el formulario al cambiar de cliente. El checkout sigue admitiendo direcciones manuales si falla la libreta. Pasaron el typecheck de buyer-experience, ESLint y Prettier de los archivos modificados. Pendientes la revisión cruzada, una prueba con sesión y el despliegue.
- AG-11: el tablero detalla el recorrido de compra con dos vendedores, pago, stock por tienda y seguimiento. La comprobación CUP queda ligada a AG-01. El piloto en producción requiere acordar el pago y autorizar la escritura de pedidos de prueba.


## Codex · Limpieza AG-16 y piloto web AG-11

- Autorizada y realizada la limpieza de `.next` y `node_modules` de `/tmp/agestyles-react-types-alignment` y `/tmp/agestyles-release-artifact-cad60d5`; se revalidaron rutas, montajes y procesos antes de borrar. Tras un error de permisos en un archivo generado, la segunda ejecución completó las mismas cuatro rutas con permisos de administrador. `df -h /`: 3,5 → 5,3 GB libres, 99 → 98 % ocupado.
- Playwright en Tienda pública: se puede navegar por tiendas demo y abrir productos. Región USD con `pp_system_default` como único proveedor. Se crearon carritos vacíos de prueba. Añadir Café 250 g de Bodega La Esquina y Champú de coco de Belleza Vedado dio HTTP 400 en ambos casos por falta de almacén para la variante dentro del canal. No se generaron pedidos ni cobros.
- Comprobaciones de lectura en API de administración: los almacenes de ambas tiendas están vinculados al canal del carrito. La variante de Café apunta a `iitem_01M7RQXEAJM1496R68A4MCW6KN` y la de Champú a `iitem_01M7RQXJ9XT7AQY52RYB3DSRJH`, ambos sin SKU ni niveles. El inventario con stock está en los SKU `DEMO-BODEGA-CAFE-MOLIDO-1` (30) y `DEMO-BELLEZA-CHAMPU-1` (18). Preparar corrección limitada a los vínculos de esas dos variantes demo con sus artículos existentes y confirmarla antes de escribir datos. Revalidar en navegador tras aplicarla.
- Android: `adb devices` sin dispositivo. El emulador instalado informa que falta soporte vmx/svm y no hay `/dev/kvm`; host x86_64 con 5,3 GB libres. Para validar la APK ARM64, usar un Android accesible por USB/ADB en otro equipo o un emulador compatible en un host con aceleración.


## Codex · AG-11: vínculos de inventario y compra web USD con dos tiendas

- Usuario autorizó corregir esos dos vínculos en producción. Se guardó un snapshot privado de ambos vínculos con los niveles iniciales. Café 250 g: lote de vínculos de Medusa; la consulta inicial por producto devolvió el estado previo, luego la lectura directa de la variante confirmó el nuevo vínculo. Champú: alta del vínculo correcto y retiro del antiguo por endpoints nativos de variante. Lectura directa confirmó un solo vínculo correcto por variante; se conservaron los artículos anteriores.
- Playwright en `tienda.eav-labs.com`: carrito con una unidad de Café molido de Sierra Maestra 250 g (Bodega La Esquina) y una de Champú de coco (Belleza Vedado), recogida en ambas, total USD 11,50. La API de checkout devolvió `200` y `order_group`; el observador de Playwright que esperaba esa respuesta agotó su tiempo, pero el registro de red sí la recibió y los pedidos quedaron confirmados por lectura administrativa. No se reintentó completar el carrito. Pedido #1 `order_01M80Z4XK51R8SE8J435H6J7SQ`, #2 `order_01M80Z4XK54WDYYA5JW4AG6Y04`. Correo reservado de prueba; pago manual `authorized`, sin captura ni comprobante de dinero.
- Negocio, vía API con los propietarios demo: cada listado incluyó su propio pedido del grupo y excluyó el del otro. Acciones `start`, `ready`, `dispatch` y `deliver` exitosas para ambos. Confirmados `packed_at`, `shipped_at`, `delivered_at` y fulfillment `delivered`; estado del pedido `pending`. No hubo envío o recogida físicos. Café 30→29 unidades y Champú 18→17; ambas reservas volvieron a cero. Los pedidos quedan identificados como piloto para poder distinguirlos en reportes.
- Pendiente: ambas opciones de envío devolvieron `insufficient_inventory=true` aunque la API aceptó recogida y descontó stock. Revisar también el alta de las demás variantes demo antes de extender la reparación. No se validaron la confirmación visual, el seguimiento con una sesión compradora, Android, WhatsApp ni CUP. Revisión cruzada pendiente por cambios de producción.


## Codex · AG-50 y AG-51: inventario demo y aviso de envío

- Auditoría de lectura por Store API y Admin API de producción: 52 ofertas demo en cinco tiendas. Dos alineadas por AG-11 y 50 desalineadas (ElectroHogar 9, Moda 19, Bodega 6, Belleza 7 y Juguetería 9), de las que 41 se anuncian en stock. En los 50 casos se confirmó un único vínculo de variante hacia un artículo sin SKU ni niveles, y un único artículo de destino enlazado por la propia oferta, con su SKU y nivel de almacén. No se escribieron datos en producción.
- `22d4ac2`: al generar una oferta nueva (una por variante demo), `demo-stores.ts` usa el vínculo de inventario de esa oferta y `batchLinksWorkflow` de Medusa 2.22.3 para vincular la variante al mismo artículo. Retira el vínculo anterior solo si es único, sin SKU y sin niveles. No borra los artículos y el generador mantiene su alcance en productos demo nuevos. ESLint, Prettier y `tsc` aislado del script pasaron. El typecheck global no completó por dependencias locales faltantes en `category-requests`, `sharp` y `@medusajs/file-local`. No se ejecutó el generador; validar en laboratorio antes de usarlo para una siembra.
- Mercur 2.4.1, `workflows/cart/workflows/list-seller-shipping-options-for-cart.js`: para cada opción se calcula `insufficient_inventory` recorriendo todo `cart.items` sin filtrar el vendedor del artículo. Una línea del otro vendedor no tiene nivel en ese almacén y marca falsa insuficiencia. La selección y la compra del piloto pudieron completarse. AG-51 registra la corrección pendiente por vendedor, preservando la comprobación de falta real de stock.


## Codex · AG-50: inventario demo regularizado en producción

- Con autorización del usuario se corrigieron solo los 50 vínculos identificados en la auditoría. Se reconfirmaron el marcador demo del producto, el vínculo único anterior sin SKU ni niveles y el destino enlazado por la oferta. Se guardaron asociaciones anteriores, cantidades por unidad y niveles en un snapshot privado de modo 600, con un registro por lote en el mismo directorio.
- Operación por producto en el endpoint nativo de lotes de inventario de variantes de Medusa. Tras cada lote se leyó la variante directamente. Verificación final: 50 vínculos sustituidos, 52 de 52 ofertas demo alineadas, 43 anunciadas con stock. Coinciden los precios públicos y los vínculos propios de las 52 ofertas, además del stock y las reservas de los 50 artículos afectados. Los artículos anteriores se conservaron. No se crearon pedidos en esta operación.
- Pendientes: revisión cruzada de AG-50, ejecución del generador en laboratorio y AG-51 para el indicador de stock de Envío en carritos con varios vendedores.


## Codex · AG-51: disponibilidad de envío por vendedor

- `ff50e36` añade `GET /store/agestyles/shipping-options`. Conserva opciones, precios, traducciones y zonas del workflow `listSellerShippingOptionsForCartWorkflow` de Mercur 2.4.1. Comprueba el canal de venta del carrito con la clave publicable validada por Medusa 2.22.3. Corrige únicamente avisos para los que se puede confirmar stock del vendedor en el almacén de esa opción, descontando reservas y agregando demanda compartida. Con datos incompletos o falta real de unidades conserva el aviso. `Cache-Control: private, no-store`.
- El cliente compartido de Tienda y Negocio llama a la ruta propia y el gateway comprador admite ese GET exacto. La ruta original conserva compatibilidad con clientes anteriores. Patrón de extensión: [ruta propia según Medusa](https://docs.medusajs.com/learn/fundamentals/api-routes/override).
- Pasaron tres regresiones (`node --test apps/commerce-api/test/seller-shipping-stock.test.mjs`), tipado focalizado de la ruta y paquete API client, Prettier y ESLint sin errores (aviso anterior sobre tipo de arrays en `store.ts`). Pendiente validar la ruta desplegada en laboratorio con un carrito mixto y otro con una falta real. El gateway de laboratorio tiene pendiente AG-10. Revisar con Claude antes de publicar. Orden de despliegue: API, gateway comprador y luego webs; las APK usarán la ruta propia en la siguiente compilación.

## 2026-11-22 · Claude · AG-52: fusión del sidebar de búsqueda (rama `muse/sidebar-busqueda-movil`, PR #2)

- La rama fallaba el typecheck de CI: en `packages/buyer-experience/src/components/web-sidebar.tsx`, `createStyles` aceptaba solo la paleta clara y los estilos de `Pressable` no declaraban `pressed`. Corregido en `62e0570` (más prettier en los dos sidebars). CI en verde (lint, formato, pruebas, typecheck, humo de API, exportaciones de webs).
- Fusionada a `main` en `71ed957` (merge sin avance rápido, sin conflictos). Comprobado después: typecheck de Tienda sin errores, Negocio con los 26 de rutas tipadas anteriores.
- **Pendiente:** el sidebar nuevo de Tienda no está montado en `(drawer)/_layout.tsx`, así que no se ve; falta probarlo en navegador. No desplegado.


## Codex · Revisión cruzada del PR #3 de seguridad

- Verificado en `origin/main`: PR #2 de AG-52 integrado en `71ed957`, con `2913bd5` de registro. AG-50 y AG-51 también son ancestros de `main`.
- PR #3, `muse/seguridad-checklist-27`, cabeza `4cda029`: CI `44995931721` falló en instalación de dependencias y omitió las comprobaciones siguientes. Los tres parches de Claude aplican en orden sobre esa cabeza, comprobados en un índice temporal de Git. `git merge-tree` puede combinar la rama con `main` sin conflicto textual, pero la rama cambia el comportamiento del gateway.
- Bloqueo de checkout (AG-51): `tools/scripts/buyer-lab-gateway.mjs` elimina `GET /store/agestyles/shipping-options`, que usa el cliente de `main`. Conservar la entrada exacta y validar el checkout después de actualizar la rama.
- Bloqueo de Catálogo: la política CSP de `apps/storefront-web/next.config.ts` bloquea los scripts en línea de arranque de Next.js y estilos que el Catálogo utiliza. Reproducido en Chromium inyectando esa cabecera solo en la respuesta de una sesión de prueba del sitio público: HTTP 200, 58 violaciones y `self.__next_f` ausente. Ajustar la política y verificar en navegador el arranque y el carrito antes de aplicarla como cabecera de bloqueo.
- Pagos: el vendedor ya se deriva del pedido, pero `order_group_id` aún da prioridad al valor recibido del cliente; derivarlo de la relación del pedido o validar coincidencia antes de guardar. El PR sigue sin aprobación de revisión cruzada. No se aplicaron los parches a la rama ni se desplegó código.


## Codex · AG-53 integrado y auditado

- Fusionado el PR #3 en `6c9ca12` después de confirmar el CI `44999084955` en verde para `da6bbdf`. Parches de SecureStore, lockfile y subidas aplicados; preservada la ruta de AG-51, ajustada CSP con arranque de Next.js confirmado en Chromium y derivado el grupo de comprobante de la relación del pedido. Se comprobó con Sharp que AVIF se reporta como HEIF con AV1 y se conservó ese formato en la validación.
- Auditoría registrada por los seis bloques en `docs/security.md`: verificaciones de red de solo lectura, defaults de Medusa, alertas de dependencias y Gitleaks redactado. Sin publicación, cargos, rotación de claves ni cambios de datos de producción.

## Codex · AG-53 publicado y verificado en producción

- API desplegada desde `71b3fb9` tras [CI verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/45028378775) e [imagen oficial de CI](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/45029077949), digest `sha256:5629eb6105cbfa55b82de8838bed9493763f7be1ceba5c7281ee200ae220b9b0`. Se recrearon la API y los tres gateways. La API quedó sana con `NODE_ENV=production`. Sin migraciones ni cambios de DNS.
- Tienda, Negocio y Catálogo exportados con configuración de producción y publicados. Las webs Expo devolvieron 403 inicialmente por los permisos de la exportación. Se corrigió el incidente, se reconstruyeron las imágenes con permisos de lectura y se cambió la sonda a `/index.html`. También se preserva la herencia de cabeceras de Nginx en el HTML. Las tres webs quedaron sanas y respondieron HTTP 200.
- Chromium confirmó el arranque de Catálogo, el acceso y el formulario de recuperación en Tienda, y el inicio de sesión de Administración en Negocio con sesión restaurada tras recargar. La API confirmó la sesión de vendedor, CORS por origen, 401 sin sesión para invitaciones y comprobantes, y 404 en una ruta interna excluida del gateway de Administración.
- El carrito de dos vendedores conservó opciones e importes de envío, con el aviso de stock pendiente en AG-51. No se creó pedido ni se realizó pago. Pendientes la entrega real de invitaciones y recuperación (SendGrid sin configurar) y nuevas compilaciones nativas para validar SecureStore.
- Reversión conservada en el directorio privado `~/.local/share/agestyles-deploy/rollback-ag53-before-71b3fb9`. Las tres imágenes web anteriores tienen la etiqueta `rollback-before-ag53-71b3fb9`.

## Codex · AG-51, corrección de la consulta de inventario

- La lectura de producción confirmó unidades disponibles en los dos almacenes de la prueba anterior. En laboratorio, el grafo devolvía `inventory_items` y sus niveles al consultar el carrito, pero omitía `inventory_item_link`, incluida la cantidad requerida por oferta. La ruta conserva el workflow de Mercur y consulta `offer_inventory_item` por los IDs de oferta cuando existe un aviso que revisar.
- Comprobado por HTTP con dos tiendas del laboratorio. La ruta original reprodujo el aviso en ambas, y la ruta corregida mantuvo los identificadores e importes y admitió seleccionar el envío para las dos sin el aviso. Al aumentar temporalmente solo la cantidad de una línea del carrito de prueba por encima del stock, el aviso quedó en su tienda y la otra siguió disponible. Se restauró la cantidad y se vaciaron los carritos. Pasaron las tres pruebas de stock, el tipado de la API y el formato.
- Pendiente de revisión cruzada y publicación de la API. Sin cambios de datos en producción. Las webs ya utilizan la ruta y esta corrección no requiere migración ni recompilarlas.

## 2026-11-22 · Claude · AG-54: tasa CUP automática desde elTOQUE (sin desplegar)

- **Pedido:** que un servicio del VPS lea el precio del USD en eltoque.com y las apps se nutran de él. Tras comprobar, no hace falta navegador: ver `docs/design/AG-54-tasa-cup-eltoque.md` (tabla de comportamiento de Cloudflare).
- **API:** `src/lib/eltoque-rates.ts` (nuevo, puro: lee el `Dataset` JSON-LD o el texto visible, valida rango/48 h/salto del 25 %, `fetchRateFromWeb`/`fetchRateFromApi` con `fetch` inyectable), `src/jobs/sync-eltoque-rate.ts` reescrito (API con token → página → último valor; cada 30 min; `ELTOQUE_WEB_SYNC=false` lo apaga), `src/lib/exchange-rate.ts` guarda `source_updated_at`.
- **Apps:** `@agestyles/domain/exchange-rate` gana `rateSourceLine` y `source_updated_at`; «Fuente: elTOQUE · fecha» (CC BY 4.0) en ficha y carrito de la Tienda, pie de la Tienda y panel de compra del Catálogo.
- **Comprobado:** 15 pruebas nuevas (muestras reales de la página, bloqueo, red caída, host del token), 36/36 en la API, suite de dominio, `tsc` de API, Tienda, Catálogo y dominio, eslint 0 errores, prettier.
- **No comprobado:** la lectura real contra eltoque.com desde el código nuevo (el permiso de ejecutarla fue denegado en la sesión); solo se probó antes con `curl`/Node y con Playwright. El valor real aparecerá tras desplegar.
- **Para revisión cruzada (codex):** reglas de `evaluateRate`, comportamiento si Cloudflare bloquea, y que no se intente evadir el desafío.

## 2026-11-23 · Claude · AG-55: información pública de la tienda (sin desplegar)

- **Pedido:** una pantalla de información de cada tienda (recogida/envío, teléfonos, dirección y ubicación, horarios, redes…, como la ficha «Info» de elyerromenu.com) y su gestión por la propia tienda y por el superadmin. Diseño: `docs/design/AG-55-informacion-de-tienda.md`.
- **Dominio:** `packages/domain/src/store-info.ts` (tipos, validación en español, normalización de teléfonos y redes, `storeOpenStatus`, resumen de horarios, enlaces) + `test/store-info.test.ts`.
- **API:** `lib/store-info.ts`, rutas `vendor/agestyles/store-info`, `admin/agestyles/stores/[id]/info` y `store/agestyles/store-info`; dato en `seller.metadata.agestyles_info`; el WhatsApp se sincroniza con `metadata.whatsapp_phone` (ya usado por los avisos de pedidos). Reglas en los gateways `seller-lab`, `admin` y `buyer-lab`.
- **Negocio:** `components/store-info-editor.tsx` (un editor para las dos vías), `app/store-info.tsx`, `app/admin/tienda-info.tsx`, entradas en «Más», menú lateral y hoja de cada tienda en Administración → Tiendas.
- **Tienda y Catálogo:** `store-info-panel.tsx` bajo la portada de la tienda; `store-info-card.tsx` en `/tiendas/[handle]`; solo tiendas abiertas con algo publicado.
- **Comprobado:** 42 pruebas de la API y la suite de dominio; `tsc` de API, Tienda, Catálogo y api-client sin errores (Negocio solo con los errores de rutas tipadas que CI regenera); eslint 0 errores; prettier; y capturas en navegador (ancho y móvil, claro) del editor propio, el de administración y el panel público, con datos simulados.
- **No comprobado:** con una tienda real en producción, ni el modo oscuro de las pantallas nuevas, ni la geolocalización del botón «Usar mi ubicación actual».
- **Conflicto previsible:** el PR #3 (seguridad, `muse/seguridad-checklist-27`) también toca los tres gateways; las líneas de AG-55 son una por archivo y se resuelven a mano al fusionar.

## 2026-11-23 · Claude · Despliegue de AG-54 y AG-55 (autorizado por el usuario: «si adelante»)

- **Imagen de la API:** `19e4274` (`…-run-45225533900-attempt-1`, `sha256:18d70b02…`), CI en verde. Producción venía de `71b3fb9` (`sha256:5629eb61…`, desplegada por otro agente); se conserva `7e5fd4c` (`sha256:6934d711…`) para volver atrás. Copia de la base de datos `before-19e4274-*.dump` y de `compose.env` en `env-backups-20261123`. Sin migraciones nuevas (`db:migrate` sin cambios). Gateways (admin, buyer, seller) recreados.
- **Webs:** Tienda y Negocio reexportadas y Catálogo compilado en local y reconstruido (`.env.storefront-web` cargado antes). Comprobado: rutas `vendor/agestyles/store-info` y `agestyles/stores/…/info` en el paquete de Negocio, panel en el de Tienda, y `/tiendas/agestyles` del Catálogo muestra «Información de la tienda».
- **API en producción:** `GET /store/agestyles/store-info?handle=agestyles` responde con datos (la tienda ya tenía `whatsapp_phone`, que ahora se muestra como WhatsApp público); `vendor` y `admin` sin sesión dan 401.
- **AG-54:** el job `sync-eltoque-cup-rate` corre en los minutos 00 y 30 (UTC); desplegado a las 18:02, así que el primer valor se espera a las 18:30. A las 18:12 `exchange_rate` seguía `null`. Para comprobar: `docker compose … logs commerce-api | grep -i eltoque` y `GET /store/agestyles/exchange-rate`. Se apaga con `ELTOQUE_WEB_SYNC=false`.
- **Disco:** se borraron, con permiso, `chromium-1243` y `chromium_headless_shell-1243` de `~/.cache/ms-playwright` (los únicos sin uso: la 1248 la usan `stores` y `viajes`, la 1254 el Catálogo antiguo, y no se tocaron) y la imagen de la API `d22ee8e`. Quedan 2,5 GB libres (99 %).

## Codex · AG-11/51/54 en producción, espacio del VPS y AG-56

- Navegador Chromium en Tienda de producción con un carrito controlado de dos vendedores demo. **11,50 USD → 11.155 CUP** a 970 CUP/USD, con referencia de cobro en USD y atribución a elTOQUE. Dirección de prueba en La Habana; ambas tiendas mostraron opciones de envío y todos los indicadores de la ruta AG-51 llegaron en `false`. Carrito vaciado al terminar. Sin pedido ni pago.
- Auditoría de espacio de solo lectura. Raíz al 99 % con 2,7 GB libres. Docker estima 1,6 GB recuperables en caché de compilación y 31,8 GB en imágenes; este segundo valor requiere inventario por imagen y conservar versiones de reversión. Gradle ocupa 6,7 GB de caché (8.14.3: 3,0 GB; 9.3.1: 1,4 GB; módulos compartidos: 2,1 GB) y el almacén pnpm ocupa 4,4 GB. No se borraron archivos, datos, copias ni imágenes.
- AG-56: tabla semántica en web ancha, tarjetas compactas según ancho real, ordenación por usuario y alta, búsqueda por nombre/correo/tienda/rol, filtros, 20 usuarios por página, panel de permisos y formulario y vista de invitaciones. Se conservan los endpoints y las acciones de administración. Export web, formato, lint y tipado regenerando las rutas de Expo comprobados. Chromium con 24 usuarios ficticios verificó escritorio claro y oscuro, tablet y móvil web, panel desde teclado, paginación y creación simulada de una invitación. Pendiente publicación y validación nativa.

## Codex · AG-57, detalle de pedidos y tablas de Negocio

- Administración distingue pedido, pago y entrega y abre su detalle desde la tabla o la URL con el parámetro `pedido`. Negocio usa el mismo detalle, conserva las acciones de AG-04, recarga el pedido tras avanzar un envío y mantiene el panel abierto. Reutiliza las rutas autorizadas y la proyección real de líneas y envíos. Las lecturas autenticadas de los endpoints de Administración y vendedor en producción confirmaron las relaciones, los estados, los artículos y sus cantidades.
- La entrega se calcula por cantidad y línea sobre envíos activos ya entregados. Un envío parcial no da por completado el pedido, incluso si la API resume la entrega como completada. La vista diferencia envíos cancelados, despachados y entregados, y mantiene disponibles los artículos pendientes de preparar. La prueba aislada en Chromium confirmó el paso de 1 a 2 unidades de 3 y que el detalle sigue abierto. También se probó el perfil de solo lectura.
- Usuarios, Pedidos del marketplace y de la tienda, Tiendas e Inventario por almacén usan la misma tabla web. En anchos reducidos conservan tarjetas o filas compactas. Pedidos usa paginación del servidor; en Negocio el filtro por etapa se aplica a la página actual. Probadas la búsqueda de inventario, apertura del histórico y confirmación de estado de Tiendas con datos ficticios.
- Negocio pasó tipado, lint, formato, nueve pruebas y exportación web. Pendiente de revisión cruzada, despliegue y validación nativa. Sin escrituras en pedidos ni cambios en la API de producción.

## Codex · AG-58, despliegue web y publicación Android

- Negocio web con AG-56 y AG-57 desplegado desde `66e3e50`, [CI verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/45267476151). Imagen anterior preservada como `agestyles/seller-web:rollback-before-66e3e50`. Chromium con acceso de administrador validó las tablas de Usuarios, Tiendas y Pedidos, los tres estados separados y el enlace al detalle tras recargar. La cuenta demo de vendedor comprobó pedidos e inventario en producción. Pruebas de solo lectura.
- Android ARM64 firmado desde `6abcfd0`, con las mismas identidades de firma y los mismos paquetes Android de las versiones anteriores. Se comprobaron versión, código, ABI, destinos de producción y módulo SecureStore dentro de los APK. Descarga pública íntegra cotejada por SHA-256:
  - [Tienda 1.5.0](https://descargas.eav-labs.com/releases/AgeStyles-1.5.0-arm64-v8a.apk), código 6, `8c55117457a2d2665332e54f677b74bcb46fea49303b9c3e1709738089f8d6b3`.
  - [Negocio 1.3.0](https://descargas.eav-labs.com/releases/AgeStyles-Negocio-1.3.0-arm64-v8a.apk), código 5, `47cb3ade3eab4bfc1458a47096cffd124491b630d756702405f31ed761a0de43`.
- Tienda web desde `68a0503` con el enlace a la APK 1.5.0. Reversión web en `agestyles/buyer-web:rollback-before-ag58-apk`. Las tres webs responden HTTP 200. API de producción sana en `19e4274`; la publicación no necesitó migraciones.
- Se conservaron las APK anteriores y se archivaron ambos binarios nuevos, sus hashes y los índices de Descargas previo y actualizado en `~/.local/share/agestyles-deploy/apks/`. Descargas usa el sistema existente de archivos copiados al contenedor, por lo que ese archivo permite recuperar la publicación si se recrea. Limpieza limitada a 10 MB de caché antigua de Docker y los árboles Android generados para estos dos builds. Raíz al 99 %, 3,0 GB libres.
- Sin Android conectado al VPS. Siguiente validación (AG-11): instalación sobre versiones anteriores, sesión tras reiniciar, compra multivendedor con CUP y seguimiento; entrega parcial en Negocio.

## Codex · Seguimiento AG-11, AG-52 y revisión AG-55

- ADB no tiene dispositivos conectados. La instalación y prueba de compra en Android permanece pendiente.
- AG-55: revisadas las rutas propias y públicas. Edición limitada al propietario o administración de la tienda, datos públicos solo para tiendas abiertas, sincronización del WhatsApp y validación de campos en dominio. Pasó `node --test packages/domain/test/store-info.test.ts`. Lecturas públicas de la ficha oficial y Catálogo responden 200. Pendiente ciclo de edición con datos comerciales reales y su revisión visual completa.
- AG-52: integrado el menú lateral existente en el layout de Tienda para web ancha. El contenedor del contenido recorta el cajón móvil para evitar que intercepte los clics del menú. La página activa se expone mediante aria-current. Se conserva el componente compartido de Tienda y su uso dentro de Negocio.

- AG-52 publicado en Tienda desde `0a4e646`, contenedor sano. Chromium contra la web pública verificó menú en 1440 px claro/oscuro, navegación a Tiendas, búsqueda, plegado y página activa; 390 px usa navegación compacta. La prueba local del catálogo encontró restricciones de origen, por lo que la verificación final se ejecutó sobre la URL pública. Copia de reversión de la imagen web en `agestyles/buyer-web:rollback-before-ag52`. Tipado y lint del paquete compartido y exportación web correctos.
- Las APK y el modo comprador de Negocio recibirán el cambio compartido al recompilar/publicar esas apps. El cambio visible afecta solo al escritorio web.

## Muse · AG-59, páginas legales y eventos de vistas y clics (Fases 1 y 5)

- Rama `muse/legales-eventos-vistas`, desde `main` 836cfef. Sin tocar `main`, sin despliegue.
- Fase 1: rutas nuevas en la vitrina `apps/storefront-web/src/app/{privacidad,terminos,cookies}/page.tsx`
  (metadatos + canonical, estilo `.legal-page` en `site-chrome.css`), enlazadas desde `SiteFooter`
  y desde el pie de Tienda (`packages/buyer-experience/src/components/web-footer.tsx`, columna
  «Legal» a `catalogo.eav-labs.com`). El texto declara GA4 como previsto pero aún no activo, los
  eventos anónimos de esta entrega, pedidos y pagos. Contacto `hola@agestyles.com` (ya estaba en
  el pie). [PENDIENTE] en el texto: identidad legal/domicilio del responsable y política de
  devoluciones/cancelaciones, que no constan en el repo y no se inventaron.
- Fase 5: módulo nuevo `packages/product-events` (`agestyles_product_event`: product_id nulo en
  `store_view`, seller_id, tipo, superficie, session_id anónimo; sin IP ni datos personales),
  con migración, validación, servicio (deduplicación 60 s por visita) y test de reglas.
  Ruta pública `POST /store/agestyles/events` con zod, límite en memoria 60/min por IP (429) y
  revalidación en el servicio. Job diario `agestyles-purge-product-events` (04:30, retención 90 días).
  Registrado en `medusa-config.ts` y en `build:workspace-modules`; `pnpm-lock.yaml` NO se regeneró
  (pnpm 9 en el sandbox dio EPERM al renombrar el temporal; el repo usa pnpm 10.34.9) — se
  regenera en el merge, como pasó con el PR #3.
- Envío de eventos: vitrina (`ProductViewTracker`/`StoreViewTracker`/`ProductStoreLink`,
  `ProductExplorer` con `product_click` solo en la página de tienda, `PurchasePanel` con
  `add_to_cart_click` vía `apiUrl`/`publishableKey` añadidos al contexto del carrito) y Tienda
  (`packages/buyer-experience/src/lib/product-events.ts` con AsyncStorage; `ProductDetail`
  registra `product_view` por vendedor al llegar las ofertas y `add_to_cart_click` al pulsar).
  Cliente compartido en `packages/api-client/src/product-events.ts` (export añadido).
  Decisiones asumidas en `docs/adr/ADR-006-product-events.md`: vistas totales, retención 90 días,
  sesión anónima, límite en memoria.
- Verificación: `node test/product-events.test.ts` ok; esbuild sin errores en todos los archivos
  tocados (control negativo: esbuild sí falla con sintaxis rota); prettier ok. Typecheck completo
  no corrió: sin `node_modules`, tsc solo reporta módulos sin resolver. Sin app corriendo, sin
  migración ejecutada, sin despliegue. No se contaron las vistas rápidas (quick view) ni los
  clics de portada/Novedades (varios vendedores sin vendedor único); la vista se registra al
  abrir la ficha completa.
- Fuera de alcance, como estaba acordado: GA4, Search Console, Lighthouse CI y la UI de
  Análisis en Negocio (Fase 6).

## Muse · AG-59, ampliación del PR #4 a todas las fases

- Ernesto pidió que el PR #4 abarcara todas las fases, no solo la 1 y la 5.
  Misma rama `muse/legales-eventos-vistas`, sin tocar `main`, sin despliegue.
  Reclamo actualizado en `docs/TABLERO.md` (AG-59) antes de tocar código.
- Fase 6: `apps/commerce-api/src/lib/analytics.ts` (`buildAnalytics` acepta
  `trafficEvents`/`trafficProducts` y devuelve `traffic`: vistas de tienda,
  vistas de producto, clics, clics en «Añadir al carrito», CTR, serie diaria
  y 10 productos más vistos con pedidos cruzados con AG-39) y
  `src/api/vendor/agestyles/analytics/route.ts` (lee los eventos de la tienda
  en el período, tope 20.000; si falla, el tráfico queda vacío sin tumbar el
  panel). `apps/business-app/app/analytics.tsx`: KPIs de tráfico, gráfico
  «Vistas por día» y sección «Productos más vistos», mismos períodos. El
  aislamiento lo da `resolveCommissionActor`: cada vendedor solo ve su
  tienda; el superadmin selecciona cada tienda, no hay agregado multi-tienda.
  Test nuevo en `apps/commerce-api/test/analytics.test.mjs`.
- Fase 3: `apps/storefront-web/src/app/layout.tsx` añade `verification.google`
  solo con `GOOGLE_SITE_VERIFICATION`; sin la variable no hay meta tag. Pasos
  de creación y verificación de la propiedad, en el documento de diseño.
- Fase 4: GA4 solo con consentimiento y solo con measurement ID. Vitrina:
  `src/lib/{analytics-consent,google-analytics}.ts`,
  `src/components/{google-analytics,cookie-banner}.tsx`, montados en el
  layout; eventos `page_view`, `view_item`, `add_to_cart`, `begin_checkout`
  (este último solo en «Ir a pagar», para no contar dos veces el mismo
  checkout en Tienda). CSP de informe en `next.config.ts` con los dominios de
  Google. Tienda web: `packages/buyer-experience/src/lib/{analytics-consent,
  google-analytics}.ts` y `src/components/{google-analytics,cookie-banner}.tsx`,
  montados en `src/routes/_layout.tsx`; `view_item` y `add_to_cart` en
  `product-detail.tsx`. La app nativa Android queda fuera (necesitaría
  Firebase). `/privacidad` y `/cookies` ya no dicen que GA4 está «previsto»:
  dicen que está instalado pero inactivo sin consentimiento ni ID. Variables
  en los dos `.env.example` (sin valores reales).
- Fase 2: `apps/storefront-web/src/lib/web-vitals.ts` (PerformanceObserver,
  sin dependencia nueva: el paquete `web-vitals` exigiría regenerar el
  lockfile) y `src/components/web-vitals-reporter.tsx` (a GA4 como
  `web_vitals` cuando está activo; consola en desarrollo). CI: paso nuevo de
  Lighthouse en `.github/workflows/ci.yml` (la compilación de la vitrina se
  mueve antes de parar la API desechable, para medir con datos reales) con
  `tools/scripts/check-lighthouse-budgets.mjs` y artefacto
  `lighthouse-storefront`; YAML listo para pegar a mano en
  `docs/ci/lighthouse-manual-apply.md` si el push da 403 en el workflow.
- Documentación: `docs/design/AG-59-legales-analytics-vistas-clics.md`
  (proceso completo: estado inicial, fases, decisiones, alternativas,
  modelo de datos, privacidad, verificación en laboratorio, pendientes
  externos) y actualización de `docs/adr/ADR-006-product-events.md`.
- Verificación: `node --test apps/commerce-api/test/analytics.test.mjs` (4
  pass) y `node packages/product-events/test/product-events.test.ts` ok;
  esbuild sin errores en los 23 archivos TS/TSX tocados (control negativo:
  esbuild sí falla con sintaxis rota); prettier ok en todo lo tocado salvo
  los `.env.example`, que no tienen parser y quedan fuera del `format:check`
  de CI por extensión; `check-lighthouse-budgets.mjs` probado con informes
  falsos (falla con un presupuesto incumplido, pasa sin él); YAML de CI
  validado con Python. Typecheck completo no corrió (sin `node_modules`).
  Sin app corriendo, sin migración ejecutada, sin despliegue, sin Lighthouse
  real corrido, sin GA4 con ID real.
- Decisión registrada: `begin_checkout` no se envía en la pantalla de
  checkout de Tienda porque la marca del traspaso (`cart_handoff_source`) se
  borra al cargar el carrito y no hay forma fiable de distinguir un checkout
  nacido en Tienda de uno que llegó desde la vitrina.

## Muse · AG-60, pasos de CI manuales, auditoría y verificación de AG-59 en el laboratorio

- Ernesto dijo que tomara los pendientes que más se pudieran avanzar y dejara
  documentado lo hecho. Rama `muse/ci-y-verificacion-lab` desde `main` 6b35352,
  sin tocar `main`, sin despliegues, sin migraciones ni escrituras en
  producción. Reclamo en `docs/TABLERO.md` (AG-60 y AG-10) antes de tocar
  código.
- CI: los 4 pasos que quedaron para pegar a mano ya están en
  `.github/workflows/ci.yml` (36 pasos; YAML validado con Python, prettier
  ok): `pnpm audit --audit-level=high` como paso 04, verificación de
  comprobantes manuales en el lab desechable como paso 21 (mismo patrón que
  los pasos vecinos, sin cablear `verify-price-revision.mjs` por diseño),
  sonda de abuso de subidas (413) dentro del paso de rutas de vendedor
  (70.000 bytes a inventory-movements y 8.388.609 a `/vendor/uploads`, ambos
  deben dar 413; la premisa se verificó en `seller-lab-gateway.mjs`) y
  Lighthouse como pasos 29-30 con artefacto (la compilación de la vitrina se
  mueve antes de parar la API desechable). Con esto, `docs/ci/lighthouse-manual-apply.md`
  y el `ci-manual-apply.md` local quedan sustituidos; no se borran en esta rama.
- Auditoría: `pnpm audit --audit-level=high` falló primero con 5 altas
  (PostCSS GHSA-6g55-p6wh-862q y GHSA-r28c-9q8g-f849, image-size
  GHSA-5p2g-fcmc-qvqq y GHSA-w3rx-r6r6-pgpr, decode-uri-component
  GHSA-qr28-fpjm-wq7f). Se arreglaron con overrides en `pnpm-workspace.yaml`
  (postcss 8.5.33, image-size 2.0.3, decode-uri-component 0.5.1); la
  auditoría pasa ahora con 0 altas y 6 moderadas. Corrección: el primer
  intento puso los overrides en el `package.json` raíz y eso reemplazó el
  override existente de `@opentelemetry/api`; se revirtió y quedaron en
  `pnpm-workspace.yaml` junto al existente. El archivo se normalizó a
  comillas dobles porque prettier lo exige y `format:check` de CI lo
  comprueba (en `main` ya fallaba). Compatibilidad: image-size 2.x exporta
  un objeto y Metro llama a `.default`, comprobado con un PNG real del repo.
- AG-59 verificado en el VPS: `pnpm test` exit 0 (16 proyectos) y `pnpm
  typecheck` exit 0 (21 proyectos), primera vez que el typecheck completo
  corre sobre este `main`. El lockfile ya llevaba `@agestyles/product-events`
  desde 6b35352, así que ese pendiente estaba hecho. Migración de eventos
  aplicada solo en el lab (`pnpm migrate` con el patrón de CI, 9 migraciones
  incluida `Migration20261124120000`; copia previa de la base del lab en
  `/tmp/lab-db-before-ag60-migrate.dump`). Flujo de eventos de extremo a
  extremo por el gateway del lab: POST → 201 con el evento creado, repetido
  con la misma sesión → 200 `deduped: true`; la fila de prueba se borró.
- Hallazgo: el gateway de compradores bloqueaba `POST
  /store/agestyles/events` con 404 «Route not available in the buyer lab»;
  sin esa regla ningún evento llegaba a la API, ni en el lab ni en
  producción. Se añadió la regla en `tools/scripts/buyer-lab-gateway.mjs` y
  se reinició solo el gateway del lab; el de producción no se tocó (la regla
  tendrá efecto allí cuando Ernesto lo redepliegue). La ruta exige la clave
  publicable como todas las rutas de tienda; en Medusa 2.22 la tabla se
  llama `api_key` y la cabecera lleva el `token`, no el `id` `apk_…`.
- AG-10: el contenedor `agestyles-buyer-api` corría una imagen del 16 nov,
  anterior a ec0bd17 (puerto 19080 → 19081). Imagen reconstruida desde el
  árbol actual (`docker compose -f infra/compose/buyer-web.yaml build
  commerce-api`, exit 0, `dc0a2895ef03`) y contenedor recreado;
  `19081/health` 200 desde los 60 s; gateways 19182 y 19183 ya no dan 502.
  La imagen vieja no se pudo guardar como respaldo (tag y commit fallaron:
  ya estaba podada del almacén); el retorno es reconstruir desde `b06bc26`.
- AG-51 revisada contra el código (commits `ff50e36` y `8cbfde3`) y sus
  tests (3 pass): conforme, sin hallazgos bloqueantes. La corrección es
  unidireccional por diseño: solo limpia el aviso de Mercur cuando confirma
  el stock, nunca añade uno nuevo.
- Lighthouse real en el VPS (vitrina 18084, `lighthouse@12`, preset
  desktop): inicio 0,97, tiendas 0,93, novedades 0,69 (presupuesto 0,8). El
  VPS no tenía Chrome; se instaló Chrome 158 con `@puppeteer/browsers` en el
  home de Ernesto. El comprobador se cambió para saltar el INP sin dato (en
  headless no existe la auditoría; se mide en campo con web-vitals); la
  única brecha que queda es novedades, señal real que se deja fallando para
  que Ernesto decida. Informes en `/tmp/agestyles-lighthouse/` del VPS.
- Verificación: `pnpm test` y `pnpm typecheck` en verde (arriba); prettier
  ok en todos los archivos tocados; `pnpm audit` en verde. No verificado:
  ejecución real de CI (solo corre al abrir el PR), sonda 413 con petición
  real, app nativa Android, flujo de compra completo. Disco del VPS al 93%
  (15 G libres) tras construir la imagen de la API.
- Documento de diseño: `docs/design/AG-60-ci-manual-y-auditoria.md`.
  Pendientes de Ernesto: revisar y fusionar el PR, redeplegar el gateway de
  compradores de producción, GA4, Search Console, identidad legal y
  devoluciones (AG-59).

## Codex · AG-61, retención de eventos y CI

- Detectado que `purgeOlderThan` usaba borrado lógico, dejando los eventos antiguos en la base pese a la retención de 90 días. Cambiado a `deleteProductEvents`, siguiendo el módulo de notificaciones. Compilación y validación del paquete pasaron. Una prueba focalizada con registros vencido y vigente confirmó que solo se envía el vencido al borrado físico.
- La ejecución de CI de `d03af77` superó el paso Lighthouse. La medición previa de novedades 0,69 en el VPS no implica que el CI haya fallado en la misma condición; no se cambió el presupuesto.
- Gateway de compradores recreado en producción con la regla de eventos. La API desplegada aún responde 404 a la ruta: falta desplegar la imagen con AG-59 y ejecutar su migración, junto a los frontends.

- CI de `d03af77` falló al exportar Tienda: Metro 0.83.3 pasaba una ruta a `image-size`, incompatible con el override de seguridad 2.0.3. Se aplica un parche de pnpm a Metro para pasar los bytes de la imagen; no se rebaja la dependencia. Exportaciones web de Tienda y Negocio comprobadas localmente; instalación con lockfile congelado comprobada.

- Publicación AG-61 (24 nov 2026): CI `45350688554` y publicación de imagen `45352055962` en verde para `1dc0feb`. API de producción actualizada al digest `sha256:bb917a773647e8f0aa1a8e792e1629166f98a408e04e15a2e249dd8ab595775a`; migración `Migration20261124120000` aplicada correctamente y API saludable. Copia previa privada y `compose.env` guardados en `~/.local/share/agestyles-deploy/ag61-20261124/`; se verificó el índice del volcado con `pg_restore --list`, sin ensayo de restauración. Gateway de vendedores recreado. POST público de evento de prueba con clave publicable de producción respondió 201 y repetición 200 deduplicada; se eliminó su fila. Analítica sin sesión 401 y `/admin/users` público 404. Negocio web publicado desde `1dc0feb` con API de producción, imagen anterior etiquetada `agestyles/seller-web:before-ag61-20261124`; web 200 y bundle público incluye la ruta de analítica y URL correcta. Falta comprobar analítica con una sesión de vendedor real. Tienda y Catálogo sin publicar: las nuevas páginas legales tienen pendiente identidad del responsable y política de cambios/devoluciones; la analítica no registrará tráfico de esas nuevas versiones hasta publicarlas.

## Codex · Consolidación del plan maestro, 25 nov 2026

- Actualizado `STATUS_PLAN_MAESTRO.md` con el piloto web de AG-11, la publicación de AG-61, las APK de AG-58 y las carencias para cerrar el piloto. Alineado el estado de AG-61 en el tablero.
- Comprobaciones de solo lectura: `git ls-remote` y API de GitHub Actions confirmaron `4003fad` con CI verde y publicación de imagen de `1dc0feb` en verde; las tres portadas y el legado devolvieron HTTP 200, privacidad de Catálogo HTTP 404; `docker inspect` confirmó la API saludable y el digest esperado; la API pública devolvió 970 CUP/USD de elTOQUE el 25 nov; `df -h /` mostró 11 GiB libres y 95 % de ocupación.

## Codex · AG-57, entrega parcial por HTTP

- Ampliado el verificador de checkout multivendedor (`ec94f64`). Crea un pedido de tres unidades y entrega 1 y luego 2 mediante preparación, listo, despacho y entrega. Comprueba cantidades y estados de la línea y del pedido en el seguimiento del comprador, propiedad del pedido, almacén de la tienda y rechazo de cantidades adicionales.
- La primera ejecución detectó que el resumen daba el pedido por enviado al entregar una sola unidad. Corregido en `965e036` para decidir según las cantidades enviadas de todas las líneas, con formato en `73a12df`. Pasaron las pruebas de Negocio (9) y dominio. [La comprobación HTTP de GitHub Actions](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/45566224944) pasó contra PostgreSQL y Redis desechables.
- La preparación local se interrumpió por presión de memoria y se eliminaron los contenedores temporales. La API de producción seguía saludable. La corrección está en `main` y queda pendiente de despliegue.
- APK Tienda 1.5.0 y Negocio 1.3.0 descargadas desde sus URL públicas y SHA-256 comparado con publicación. Sigue pendiente ejecución en Android: `adb` sin dispositivos y emulador sin AVD. AG-12 sigue abierto: laboratorio saludable, sin peticiones de pedidos en los logs de 24 horas y sin configuración de credenciales originales de Kickz localizada.

## Codex · AG-62, aceptación simultánea de cotizaciones

- Corregida la liberación del bloqueo por carrito en `213c502`. Medusa gestiona el bloqueo con `locking.execute`; se relee y valida la cotización dentro del bloqueo. La ruta envía la respuesta una vez concluida la operación.
- El verificador HTTP lanza dos aceptaciones simultáneas con claves distintas. Ambas devuelven el mismo grupo y los mismos dos pedidos. También sigue pasando la entrega parcial y completa de AG-57.
- [CI de `213c502`](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/45568991877) completo en verde. El registro del job contiene la ejecución de checkout y ya no contiene la excepción de `release` ni el error de cabeceras enviadas dos veces. Tipado local de la API correcto. Pendientes revisión cruzada y despliegue de la API.

## Muse · AG-63, revisiones cruzadas 25 nov 2026

- AG-62 revisada: conforme. Causa raíz del fallo de CI: `locking.acquire()` devuelve `void`, así que `lock` era siempre `undefined` y el `finally` lanzaba `TypeError: Cannot read properties of undefined (reading 'release')` después de responder, con un segundo intento de envío de cabeceras. El fix (`213c502`) usa `locking.execute` y responde una sola vez tras liberar el lock. CI de `213c502` en verde (run 45568991877) con dos aceptaciones simultáneas devolviendo el mismo grupo y los mismos pedidos. Observaciones menores: errores fuera del `try` interno dan 500 sin estructura; timeout de adquisición (30 s) da 409 genérico; pérdida del lease a mitad de workflow descarta el resultado aunque el grupo exista (el reintento se recupera por `already_accepted`). La prueba HTTP en vivo contra el lab no se ejecutó: la imagen del lab es anterior al fix y reconstruirla sería un despliegue. Pendiente desplegar la API.
- AG-61 revisada: conforme. La purga borra físicamente solo eventos con `created_at` anterior al corte de 90 días (verificado con prueba focalizada contra el código compilado y ahora con test commiteado `packages/product-events/test/purge.test.ts`: vencido/vigente/corte). Migración, ruta `POST /store/agestyles/events` y job diario correctos. Observaciones menores: el parche Metro pierde la rama `.zip/` (sin assets `.zip` hoy); tope de purga 10.000/día; rate limit en memoria confía en `X-Forwarded-For`; el job de purga no deja rastro si no borra nada.
- AG-01 cerrada por AG-54: `/store/agestyles/exchange-rate` responde 970 CUP/USD con source `elTOQUE (web)`, actualizado cada 30 min por el job en la API de producción. El token oficial ya no hace falta. Queda solo la verificación en Android, en AG-54.
- AG-57 (entrega parcial, `965e036`/`ec94f64`): conforme en código y tests de dominio (6 archivos PASS). La API de producción aún no tiene el fix; pendiente desplegar.
- AG-50: conforme en código (`alignNewDemoVariantInventory`, `22d4ac2`). Pendiente ejecutar el generador en laboratorio antes de la próxima siembra.
- AG-05: conforme con 2 hallazgos menores. La no-conformidad del 18 nov (SKU vacíos) está resuelta en código por `e70cbad` (AG-29) y el fix está en la web de Negocio publicada. Hallazgos: `loadOfferSkus` silencia el fallo de carga de ofertas y no hay tests de `offer-skus` ni de `catalog-import`; usa `regions[0]` (seguro hoy, una sola región).
- AG-12: causa raíz no determinada. Pista nueva: el pedido B1 #56 tiene un enlace colgando en `order_fulfillment` (`ful_01M7KPQJMZY37PNA686JF002QA` sin fila en `fulfillment`). Falta `AGESTYLES_LAB_SEEDED_PASSWORD` para reproducir en lab y los logs del incidente ya no existen.
- Publicación de Tienda y Catálogo NO hecha: Tienda corre `0a4e646` (30 commits atrás) y Catálogo una imagen del 23 nov anterior a AG-59 (`/terminos` da 404). Bloqueos: (1) las páginas legales tienen pendiente identidad del responsable y devoluciones, decisión de Ernesto; (2) las variables de GitHub Actions apuntan a `descargas.eav-labs.com/agestyles-lab` mientras los bundles en vivo usan `agestyles-api.eav-labs.com`: hay que confirmarlas antes de publicar; (3) CI verde para el SHA exacto a publicar; (4) visibilidad de los paquetes GHCR sin verificar (el flujo GHCR nunca se ha ejercido para frontends); (5) disco al 95% (11 G libres). Además publicar exige disparar el workflow `Publish frontend images` en GitHub, que no se puede hacer desde el VPS. Detalle en `docs/design/AG-63-revisiones-2026-11-25.md`.

## Muse · AG-64, continuación 25 nov 2026

- CI del PR #6 en verde (run 45571406903, "Monorepo checks", SHA 34081b5, 25 nov 07:51–08:02 UTC; único job typecheck, sin pasos fallidos). El PR #6 es fusionable por CI; no se fusionó.
- B1 sigue bloqueado, decisión de Ernesto: placeholders literales de identidad legal y devoluciones en `terminos/page.tsx:28-29` y `:60`; `/terminos` en vivo 404.
- B2: verificado contra los bundles en vivo (Tienda, Negocio y Catálogo usan `https://agestyles-api.eav-labs.com`, cero referencias al lab). Hay que cambiar 3 variables en GitHub Settings → Secrets and variables → Actions → Variables: `AGESTYLES_BUYER_MEDUSA_URL` y `AGESTYLES_STOREFRONT_MEDUSA_URL` a `https://agestyles-api.eav-labs.com`, `AGESTYLES_BUSINESS_MEDUSA_URL` a `https://agestyles-api.eav-labs.com/negocio`. En esta rama ya se corrigieron el runbook (`docs/runbooks/manual-frontend-publish.md`) y `apps/storefront-web/.env.example` (antes apuntaban al lab). `AGESTYLES_MEDUSA_PUBLISHABLE_KEY` debe ser la `pk_…` de producción; Ernesto debe comprobar que coincide con la de `.env.buyer-web`/`.env.storefront-web` sin pegarla en ningún chat ni doc.
- B3 verde para `e1905b3` (run 45570588900, push en main, success). Si se fusiona el PR #6 antes de publicar, hay que re-verificar el CI del nuevo SHA.
- B4: el flujo de frontend nunca se ha ejercido (0 runs de `publish-frontends.yml`, 0 imágenes GHCR de frontend en el VPS; la API sí es pública en GHCR por token anónimo). Rollback real = imágenes locales actuales (`agestyles/buyer-web:local`, `storefront-web:local`, `seller-web:local`); no borrarlas. Gate antes del pull: hacer públicos los 3 paquetes nuevos en GitHub Packages o configurar credencial `read:packages` en el VPS.
- B5 resuelto: disco 95% → 76% (11 G → 48 G libres, ~37 GB). Podados 41 imágenes sin contenedor (~33 GB, todas reconstruibles), caché de build no usada (2,8 GB), 67 volúmenes anónimos huérfanos (~3,2 GB, solo initdb vacíos) y journal systemd (1,1 GB). 91 contenedores en ejecución antes y después, sin cambios; auditoría en `/tmp/disk-audit-2026-11-25/`. Quedan sin podar: 9 volúmenes huérfanos con nombre (~262 MB, decisión de Ernesto), imágenes en uso y tags rollback (`agestyles/*:rollback-before-*`).
- B6: `publish-frontends.yml` es solo `workflow_dispatch`; imposible desde el VPS (sin `gh` ni token). Lo dispara Ernesto en la web de GitHub (Actions → Publish frontend images → Run workflow → main).
- Despliegue de la API con AG-62/AG-57: la imagen para `e1905b3` YA está publicada (run 45572104045, success, tag `sha-e1905b3…-run-45572104045-attempt-1`); no hace falta re-disparar. Sin migraciones en el diff `1dc0feb..e1905b3`. Paso a paso listo en `docs/design/AG-64-continuacion-2026-11-25.md`: copiar el digest del resumen del run, ponerlo en `/home/ernesto/.config/agestyles-commerce-production/compose.env`, `pull`, `migrate` (no-op esperado), `up -d --wait`, verificar health 19085 y ausencia del TypeError de AG-62. Rollback: imagen anterior `sha256:bb917a77…` (tag `sha-1dc0feb…-run-45352055962-attempt-1`).
- AG-12: `AGESTYLES_LAB_SEEDED_PASSWORD` no existe en ningún sitio del VPS (21 archivos la mencionan sin valor; 5 `.env` reales, compose y entorno del contenedor del lab revisados; el seed no tiene valor por defecto). El lab se sembró inline una sola vez. Enlace colgando de B1 #56 reconfirmado por SELECT en la BD del lab. Pista nueva: el `query-config` de órdenes del vendor incluye `fulfillments.*`, candidato plausible del 500, sin causalidad probada. Para reproducir: contraseña original o resembrar copia desechable; guardarla en `.env.lab-private` (chmod 600, no versionado). No se tocó producción.
- Nada desplegado ni escrito en producción en esta continuación; solo lecturas y la poda de disco del VPS. La publicación de Tienda/Catálogo y el despliegue de la API quedan pendientes de Ernesto (B1, variables B2, disparo B6, digest de la API).

## 2026-11-25 · Claude · Revisión del estado del proyecto, ramas y docs (pedido del usuario)

- **Producción (lecturas):** API `1dc0feb` sana 30 h; `main` en `e1905b3` con CI y su imagen publicada, sin desplegar (AG-62 y AG-57). Webs 200; `/terminos` del Catálogo 404 (legales sin publicar). Tasa `975` CUP/USD de «elTOQUE (web)» actualizada a las 14:00 UTC: AG-54 funciona y AG-01 puede cerrarse. Disco al 76 % con 48 GB libres tras la poda de AG-64.
- **Ramas:** todas fusionadas salvo `muse/revisiones-2026-11-25` (PR #6: docs, test de purga, `.env.example` y runbook). Revisado: sin conflictos, CI del PR verde, `product-events purge: ok`. No lo fusioné: la subida a `main` quedó sin autorización explícita del usuario (el clasificador la denegó) y devolví `main` local a `origin/main`. Fusionarlo es seguro; al hacerlo, la entrada de handoff de esta revisión puede dar un conflicto trivial de «añadir al final».
- **Docs:** cabecera de `docs/TABLERO.md` actualizada (decía 17 nov); nuevo `docs/reviews/2026-11-25-estado-y-siguientes-pasos.md` con estado, orden de pasos y ramas. Propuesta para Codex en `STATUS_PLAN_MAESTRO.md`: CUP 970 → 975 con actualización automática cada 30 min; disco 95 % → 76 %; `main` con imagen publicada sin desplegar.
- **Siguientes pasos:** fusionar el PR #6; desplegar la API de `e1905b3`; publicar Tienda y Catálogo cuando el usuario entregue la identidad legal y la política de devoluciones (B1; B2/B4/B6 solo afectan al camino por GitHub Actions, no al despliegue desde el VPS); AG-11 en Android; AG-02 (al menos volcado diario local); catálogo comercial (AG-28/29/42); y mis revisiones abiertas AG-49, AG-51, AG-52 y AG-56.

## 2026-11-25 · Claude · Revisiones cruzadas AG-49, AG-52 y AG-56

- **AG-49 (`3760651`): conforme.** `useSavedAddresses` liga el estado a la sesión (`customerId`), descarta respuestas obsoletas con un contador de petición y devuelve vacío al cambiar de cliente; las mutaciones fallan con «La sesión ha cambiado.» si la sesión ya no es la activa y los llamadores lo capturan (cuenta: aviso; checkout: «mejor esfuerzo»). Error con «Reintentar» y la entrega manual al pagar se conserva (`canSaveAddress` se desactiva con carga o error). Typecheck de `buyer-experience` y ESLint de los archivos tocados pasan. Matices sin bloquear: no hay test unitario del hook; si `reload` falla tras un guardado correcto se muestra el aviso de error aunque el cambio se hizo. Falta validar a mano el cambio de sesión (A→B) antes de publicar en nativo.
- **AG-52 (`0a4e646`): conforme.** Cambio mínimo: `WebSidebar` montado en el layout solo en web ancha, contenedor con `overflow: hidden`/`minWidth: 0` y `aria-current`. El cajón móvil mantiene su comportamiento. Ya verificado en producción por Codex. Pendiente: modo comprador de Negocio con su próxima publicación.
- **AG-56 (`b8b1ce1`): conforme tras lectura de código.** Búsqueda por términos, ordenación por nombre/alta, filtros, 20 por página con reinicio a la primera al cambiar búsqueda, filtro u orden; la página se acota a la última disponible. Tabla semántica solo en web ancha con tarjetas en el resto; no se tocan endpoints ni acciones. No pude ejecutar el typecheck de `business-app` en este worktree (falta `expo-secure-store` en la instalación local; no es del cambio). Verificación visual ya hecha por Codex en Chromium y producción.
- Nada desplegado ni escrito en producción.

## 2026-11-25 · Claude · Despliegue de la API de producción con AG-62 y AG-57 (autorizado por el usuario)

- Imagen: `e1905b3` (run 45572104045), digest `sha256:2d34262cf5f1322e92e64a950f040de6e36d88f56c845177e9d764af69822da7` (obtenido al descargar el tag anónimamente). Anterior para rollback: `sha256:bb917a773647…` (sigue en local).
- Antes: copia `before-e1905b3.dump` (índice verificado con `pg_restore --list`, 1555 entradas, sin ensayo de restauración) y `compose.env.before` en `~/.local/share/agestyles-deploy/ag62-20261125/` (modo 600). Solo se cambió la línea `AGESTYLES_PRODUCTION_IMAGE` de `compose.env`.
- `pnpm migrate`: sin migraciones del proyecto; solo ejecutó los dos scripts de migración del propio Medusa (`create-super-admin-role`, `migrate-rbac-role-assignments`) que figuraban pendientes. `up -d --wait commerce-api` → healthy; gateways de vendedor, comprador y admin recreados.
- Comprobado: `127.0.0.1:19085/health` 200; imagen en ejecución con el digest nuevo y `healthy`; Tienda y Negocio 200; sin errores en los logs de los primeros 3 min; rutas `store` exigen clave publicable (400 sin ella, como antes).
- **No verificado:** comportamiento funcional de AG-62 (doble aceptación de cotización) y AG-57 (entrega parcial → `partially_shipped`) con datos reales; no se probó con pedidos históricos.

## 2026-11-25 · Claude · Tablero, SKU de variantes (AG-29b) y decisión sobre la prueba AG-62/AG-57

- **Tablero:** movidas a «Hechas recientes» AG-01, AG-07, AG-15, AG-21, AG-22, AG-33 y AG-37 (ya terminadas, sin revisión abierta). El resto de «En curso» tiene revisión pendiente o trabajo vivo y se deja.
- **AG-29(b), datos de producción (autorizado):** `UPDATE product_variant SET sku` desde el artículo de inventario vinculado, solo donde la variante no tenía SKU y su artículo tenía exactamente uno. 52 variantes actualizadas (52 SKU distintos, sin duplicados). Estado antes guardado en `~/.local/share/agestyles-deploy/ag62-20261125/variant-sku-before.csv`; además existe el volcado previo del despliegue. Quedan 33 variantes sin artículo de inventario y sin SKU: requiere regla de SKU (decisión del usuario).
- **AG-28:** no se ha creado ninguna familia; `agestyles_catalog_family` está vacía. Primero hay que decidir los campos por categoría.
- **Prueba controlada AG-62/AG-57 en producción: NO ejecutada, a propósito.** Los scripts de verificación existentes (`verify-order-quotes.mjs`, etc.) se niegan a ejecutarse fuera del laboratorio 19081 y exigen `AGESTYLES_LAB_SEEDED_PASSWORD`, que no existe en el VPS (AG-12). Crear pedidos sintéticos en producción movería stock, notificaciones y comisiones. La cobertura actual es el CI de `e1905b3` (dos aceptaciones simultáneas con el mismo grupo; entrega parcial 1 de 3 unidades). Alternativa limpia: una copia desechable de la BD con la imagen nueva, o resembrar el laboratorio con una contraseña conocida.

## Codex · AG-65, Resend para AgeStyles

- Cloudflare: registrados el DKIM, SPF, MX de retorno y CNAME facilitados por Resend para `agestyles.eav-labs.com`. DMARC publicado en `_dmarc.agestyles.eav-labs.com` con `p=none`; se comprobó la resolución pública de los cinco registros y la web existente respondió 200. Instantánea previa guardada en el directorio privado de despliegues.
- La clave privada de Resend que ya estaba en el servidor devuelve `restricted_api_key` al consultar Domains. Queda pulsar Verify desde una cuenta con permisos de gestión del dominio.
- Proveedor Resend de Medusa integrado. Reutiliza los avisos, las invitaciones de Mercur y la recuperación de contraseña. Los reintentos de avisos y recuperación envían una clave de idempotencia. Tipado y pruebas de la API pasaron con Resend simulado. La activación requiere definir el remitente tras verificar el dominio. Pendientes revisión cruzada, despliegue y prueba de entrega autorizada.

- Activación de AG-65 autorizada tras confirmación de dominio verificado. Producción en `4e619bb`, digest `sha256:f0d4dd1d03dbbd3d6a29661037f84f3e13ca6bd3dd7654f6d9df6b5345743a80`, [CI verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/45710752043) e [imagen publicada](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/45712052290). Se guardó una copia previa privada de ambos archivos de configuración y se recreó solo la API. No había migraciones nuevas. API healthy y tres portadas HTTP 200.
- Prueba real única desde `Modules.NOTIFICATION` en producción. El proveedor `resend` respondió con ID externo y Medusa marcó el envío `success`. Resend devolvió `401 restricted_api_key` al consultar el estado posterior. Falta confirmar recepción en Gmail o en el panel de Resend.

- AG-65, revisión de correos. Ernesto confirmó que recibió en Gmail el primer envío real. Se usó el formulario de recuperación de Tienda con Playwright. La ruta pública respondió 201 y mostró la confirmación genérica. Medusa registró una notificación reciente `password-reset` en estado `success` con ID externo de Resend. No se abrió el enlace ni se cambió la contraseña.
- Resend aceptó 32 de 32 muestras al buzón autorizado, numeradas y con datos ficticios. Cubren los eventos con canal correo, resultados alternativos de categorías, recuperación de Negocio sin enlace y una propuesta de invitación en español sin enlace activo. Las muestras se enviaron por el módulo de notificaciones sin ejecutar pedidos, pagos, comisiones, inventario ni invitaciones reales. Pendiente revisar en Gmail y decidir cambios de plantilla.

## Codex · AG-66, conservar correo para casos esenciales

- Ernesto confirmó la recepción del correo de recuperación de Tienda y pidió reducir el volumen. Correo opcional para comprador en pedido recibido, cancelado y comprobante de pago rechazado. Se mantiene desactivado por defecto. Recuperación e invitaciones siguen fuera de esta política de eventos.
- Encolado respeta los canales por evento. El trabajador vuelve a aplicar la política antes de enviar correos pendientes y omite los que quedaron fuera con `email_event_disabled`. Comprador y Negocio mantienen push según preferencias y dispositivo. Administración conserva su bandeja. Las preferencias antiguas pueden seguir apareciendo en clientes publicados, pero no reactivan eventos excluidos.
- Pasaron reglas de notificaciones, compilación del módulo y tipado de la API. Sin correos de muestra ni despliegue en este turno.

- AG-66 desplegada con autorización. API de `1ba6e32` (`sha256:7348db4ccbeb64811a36ff40b35b38f27d887d597c1d26c2d44b5becc8d8e449`), [CI](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/45715143533) e [imagen](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/45716659579) verdes. Copia previa privada, API saludable y Tienda, Negocio y Catálogo HTTP 200. Sin migraciones.
- Después del despliegue, el formulario público de Tienda devolvió 201 y la notificación de recuperación nueva quedó en `success` con proveedor Resend e ID externo. Recepción de este nuevo envío pendiente de confirmar en Gmail. Sin cambio de contraseña.
- El servicio de bandeja devolvió un despacho de Tienda, un stock bajo de Negocio y una revisión de producto de Administración con actores ficticios. Ningún evento encoló correo, incluso con preferencia por grupo activada. El trabajador omitió una entrega de prueba de la política anterior con `email_event_disabled`. Se eliminaron los registros de prueba. No hubo envíos push ni correos a terceros.

## 2026-11-26 · Claude · Revisión cruzada de AG-65 y AG-66 y estado del correo

- Mientras Ernesto y yo hablábamos de proveedores, Codex integró y desplegó Resend (AG-65) y redujo los avisos por correo (AG-66). No dupliqué trabajo: revisé su código. `ResendNotificationService` es conforme y sus 2 pruebas pasan; el `api.env` de producción ya tiene `RESEND_API_KEY` y `RESEND_FROM_EMAIL`.
- Huecos que siguen abiertos (sin tarea asignada): invitaciones de equipo en español con enlace a Negocio, restablecimiento para superadministradores (el gateway de administración no permite la ruta), límite por correo en el restablecimiento y plan de cambio de proveedor. La bienvenida y la verificación de correo quedan descartadas por la decisión de AG-66 de reducir el volumen, salvo que Ernesto indique lo contrario.
- Aviso: el 25 nov la clave de Resend se pegó en el chat; conviene rotarla (solo cambia `api.env` y se reinicia la API).
- Cambios de esta entrada: solo `docs/TABLERO.md` (AG-19, AG-65, AG-66) y este archivo. Nada desplegado.

## 2026-11-26 · Claude · AG-67, invitaciones de equipo, límite por dirección y cambio de proveedor

- Nuevo subscriber `send-member-invite-email.ts` (`member_invite.created` → correo en español con enlace a Negocio), plantilla `renderMemberInviteEmail`, `src/lib/email-throttle.ts` (3 restablecimientos por hora y 5 invitaciones por día por dirección, fallo de consulta = enviar) aplicado al restablecimiento. Pruebas nuevas: plantilla (notificaciones) y `email-throttle.test.mjs`; tipado de la API limpio.
- **Corrección de lo que dije el 25 nov:** los superadministradores sí pueden restablecer hoy: una sola identidad por correo en Medusa 2.22.3, con `member` y `user` en `app_metadata`; el restablecimiento de Negocio cambia esa contraseña. No se tocó el gateway de administración. Detalle en `docs/design/AG-67-correo-invitaciones-y-limites.md`.
- Sin desplegar ni escribir en producción. Para revisar: `created_at` en `listNotifications` y `seller.name` en la consulta de `member_invite` solo están probados con fakes y por tipos.

## Codex · AG-68, preparación de push Android

- Ernesto confirmó recepción del segundo correo de recuperación. Tienda y Negocio ya integraban el registro Expo, pero las APK actuales no declaran proyectos EAS ni cliente Firebase. El VPS no tiene ADB conectado, AVD ni sesión Expo activa.
- Ambas apps aceptan ahora la configuración de Android por variables de compilación, con validación de UUID público y del identificador de paquete del JSON de Firebase. Conservan sus identificadores y firmas actuales. Verificadas con Expo CLI la configuración base, ambas configuraciones ficticias y el rechazo de un JSON cruzado. Lint y sintaxis dirigidos correctos.
- El verificador HTTP comprueba que el aviso push y la entrada de bandeja comparten identificador para Tienda y Negocio. La entrega en Android sigue pendiente de asociar los proyectos, registrar FCM en Expo, compilar las APK y probarlas en el dispositivo. Se documentaron los pasos en el runbook.

- AG-68, seguimiento: [CI de `c92b082`](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/45844216263) completo en verde, incluida la prueba HTTP de notificaciones con Expo simulado. Se mantiene Expo Push Service sobre FCM. Su cliente divide un lote cuando Expo lo rechaza por mezclar proyectos y conserva la asociación ticket/dispositivo y los tickets de las partes aceptadas. Pendiente publicar el cambio junto al piloto Android y autorizar las sesiones de Firebase y Expo en el VPS.

- AG-68, alta Firebase: la CLI autenticada confirmó `agestyles-27f8c`. Se registraron en ese proyecto los paquetes `com.eavlabs.agestyles.buyerlab` y `com.eavlabs.agestyles.businesslab`. Descargados con `apps:sdkconfig ANDROID` y validados los JSON cliente por proyecto y paquete; se guardan fuera de Git en el directorio privado `~/.config/agestyles-android-push/` (archivos 600). El conector Expo está disponible para builds y pruebas de proyectos existentes; el VPS aún no tiene sesión EAS. Pendientes vincular proyectos Expo, configurar FCM v1 y probar APK Android.

- AG-68, alta Expo: después de autenticarse en EAS, se crearon `@ernest.av90/agestyles-buyer-lab` (`04afe8ac-02da-4122-9688-0916fc820948`) y `@ernest.av90/agestyles-business-lab` (`f1e70d71-371c-4996-a7ac-f8b2a69322e5`). Se guardó la configuración de compilación de cada app en el directorio privado del VPS. `eas project:info` desde cada app del monorepo devolvió su nombre e ID correctos. Pendiente asociar en los dos proyectos las credenciales de envío FCM v1 del mismo Firebase y generar las APK actualizables.

## 2026-11-26 · Claude · AG-68, despliegue de la API y publicación de las APK con push (autorizado por Ernesto)

- Codex agotó su plan a mitad de la compilación; Ernesto pidió continuar. Reutilicé su script (`build-android.py`, `publish-downloads.py`, en un directorio temporal) y su configuración privada de `~/.config/agestyles-android-push/`.
- **API:** `main` en `f91a6fe` (incluye AG-67 y el reparto de lotes de Expo de AG-68), imagen `sha256:a049c0bec6300885ec85158d31503efa63d498595e25c649f987d19750fee5ed` (run de publicación 45860066495, el run 45859924421 no dejó etiqueta). Antes: volcado `before-f91a6fe.dump` (1555 entradas) y `compose.env.before` en `~/.local/share/agestyles-deploy/ag67-20261126/`. Migraciones: solo los dos scripts de Medusa de siempre. `up -d --no-deps --wait commerce-api` → sana; Tienda, Negocio y Catálogo HTTP 200; los gateways responden (400 sin clave publicable, 401 sin sesión). Gateways sin cambios en este diff, no se recrearon. Anterior para rollback: `…@sha256:7348db4ccbee…`.
- **APK:** Tienda 1.5.1 (código 7) y Negocio 1.3.1 (código 6), ARM64, firmadas con los mismos certificados que las anteriores (Tienda `a58cfbf4…`, Negocio `96ae756d…`). Comprobado en cada APK: paquete, versión y código, ABI, app de Firebase, UUID del proyecto Expo y destino de producción. Descarga pública íntegra: SHA-256 de Tienda `ffa26a9d340788de4176b396c79cb9986c0be4e427cee04a628c22f3d67c390a`, de Negocio `6fabba9d0dffea574fc3fe825b4eae5f254f46b2b4f710666d3e0b622eeb8a28`. Índice de Descargas actualizado; copias en `~/.local/share/agestyles-deploy/apks/` (índice previo `index.before-ag68.html`). Se conservan las versiones anteriores.
- **No verificado:** recepción real del push en un Android (no hay ADB en el VPS); depende de FCM y de los servicios de Google del móvil. La Tienda web aún enlaza la APK 1.5.0: cambia al publicar de nuevo la Tienda web. Los archivos `apps/*/eas.json` siguen sin versionar (de Codex, inocuos).
- **Pendiente de Ernesto:** mover a `~/.config/agestyles-android-push/` (modo 600) el archivo de cuenta de servicio de Firebase que está suelto en `~/proyectos/`.

## 2026-11-26 · Claude · AG-68, push verificado en Android real

- Ernesto instaló Tienda 1.5.1 y Negocio 1.3.1 y activó los avisos: la tabla `agestyles_device_token` pasó de 0 a 2 filas (Negocio/`member` y Tienda/`customer`, ambos Android con token de Expo). Antes del registro no hubo ninguna petición a `/devices`.
- Prueba única con un script temporal de `medusa exec` (no queda en el repositorio): `order_dispatched` al cliente de Ernesto y `seller_low_stock` a su miembro de la tienda AgeStyles, sin crear pedidos ni tocar inventario. Entregas `push` en `sent` con 1 intento; ninguna de correo. Ernesto confirmó que llegaron los dos avisos a la barra de Android.
- Quedan dos entradas de prueba en las bandejas (títulos «Pedido despachado» y «Stock bajo», con textos «prueba de avisos»); se borran solas a los 90 días. No se comprobó el toque sobre el aviso para abrir la pantalla ni el recibo de Expo.
- Pendiente: revisión cruzada de codex de AG-68 y AG-67; probar la invitación de equipo por correo con una dirección de prueba.

## 2026-11-26 · Claude · AG-69, repaso de las apps en móvil (pedido de Ernesto con capturas)

- **Títulos repetidos:** en móvil la cabecera ya dice la pantalla, así que se quitó el título grande de Mis pedidos (la cabecera pasa a «Mis pedidos»), Favoritos (solo en web ancha, donde no hay cabecera), Carrito (queda solo el recuento), Avisos y Preferencias de avisos (`features-notifications`, usado por las dos apps), Nuevo producto e Importar catálogo, y el de `OperationList` (que usan casi todas las pantallas de Negocio). En web ancha se conservan.
- **Interruptores en oscuro:** pulgar `onAction` si está activo y `muted` si no (antes `surface`, que desaparecía sobre la pista en tema oscuro).
- **Tienda, menú:** `useTopCategories` devuelve ahora las subcategorías directas (`children`); el menú lateral muestra las categorías principales con un botón para plegar y desplegar sus subcategorías sin cerrar el menú; tocar el nombre filtra por toda la categoría.
- **Negocio, móvil:** el menú de la web lateral (`WebSidebar`, ahora con `variant="drawer"` y `onNavigate`) se abre como panel deslizable (`components/mobile-menu.tsx`) desde un botón de menú en la cabecera de todas las pantallas. Las pantallas fuera de las pestañas tienen ahora cabecera de app (menú, nombre en español, campana) definida en `app/_layout.tsx`; `ScreenFrame` pierde su enlace «Volver» y recibe `title` (solo lo muestra en web ancha). Administración usa la cabecera «Administración» y su barra de secciones.
- **Icono de Negocio:** nuevo `assets/images/icon.png` (lazo de Tienda con «Negocio» debajo; fuente en `agestyles-negocio-icon.svg`) y `icon` + `adaptiveIcon` en `app.json`. Hasta ahora la APK de Negocio usaba el icono por defecto de Expo.
- **Comprobado:** tipado sin errores en Negocio, Tienda y `features-notifications`; ESLint limpio en lo tocado; capturas con Chromium a 390 px en tema oscuro sobre datos de prueba. **No comprobado:** Android real, las pantallas de Administración y el modo comprador dentro de Negocio en móvil, ni la web ancha tras el cambio (las condiciones `isWideWeb` conservan el título, pero no se capturó).
- Sin publicar ni desplegar. `apps/*/eas.json` siguen sin versionar (de Codex).

- 2026-11-26 · Claude · AG-69, aviso de cookies de Tienda web: se salía por la derecha en móvil (`width: 100%` más los márgenes `left`/`right` de 16 px). Ahora ocupa el ancho menos los márgenes y se centra con márgenes automáticos. Medido con Chromium: móvil 16→374 px de 390; escritorio 360→1080 px de 1440. Sin publicar.

- 2026-11-26 · Claude · AG-69, interruptores: Ernesto no quiso el azul pálido que elegí. Nuevo `AppSwitch` en `@agestyles/ui-native` (pista `success`, pulgar `onSuccess` si está activo y `muted` si no, también `activeThumbColor` para react-native-web) usado en Avisos, Información de la tienda, Mi cuenta y la entrega del pago; antes cada pantalla tenía su color por defecto. Capturas de Chromium en móvil claro y oscuro (Información de la tienda); no se vio en Android real. Sin publicar.

## 2026-11-26 · Claude · AG-69, segunda ronda tras revisar las capturas con Ernesto

- **Subtítulos:** `OperationList` ya no muestra título ni descripción en móvil (solo en web ancha).
- **Inventario:** la fila pasa a columna: nombre y existencias arriba; «Historial» a la izquierda y −, +, ajustar a la derecha. El nombre ya no se parte en tres líneas.
- **Chips:** nuevo `ChipRow` en `@agestyles/ui-native`; `PillGroup` (casi todos los filtros de Negocio y Tienda) y los chips de Inventario y de venta de gestor se ven en una línea con desplazamiento lateral en móvil y pantallas pequeñas; en web ancha siguen envolviendo.
- **Tienda del producto:** `CatalogCard.sellers` llega ya en el catálogo; `cardAsProduct` lo pone en `metadata.store_label` («Tienda X» o «N tiendas») y `ProductTile` lo muestra bajo el título con un icono. No se muestra dentro de la página de una tienda (se repetiría). No se ha tocado Favoritos (sus productos vienen de otra consulta sin tiendas).
- **Toasts:** nuevo `ToastProvider`/`useToast` en `@agestyles/ui-native`, montado en Tienda y en Negocio. Tienda avisa al añadir y quitar favoritos y del carrito (la ficha ya no usa su `Toast` local); Negocio: `useNotice` (hook nuevo) convierte las 17 líneas de confirmación existentes («Perfil guardado…», «Movimiento registrado…», etc.) también en toast. Los mensajes que empiezan por «No » salen como informativos.
- **Comprobado:** tipado de Negocio y Tienda sin errores; ESLint sin errores en lo tocado; capturas de Chromium en móvil oscuro: Inventario, Pedidos, Productos, Tiendas (admin), inicio, tienda, ficha y el toast de favoritos. **No comprobado:** Android real y los toasts de Negocio en acción (no se ejecutaron acciones con datos de prueba), ni que el toast no tape el botón principal en pantallas con barra inferior propia (ficha de producto, carrito).
- **No existe «favoritos de tiendas»:** solo hay favoritos de productos; Ernesto mencionó añadir una tienda a favoritos y queda por decidir si se quiere esa función.
- Sin publicar.

- 2026-11-26 · Claude · AG-69, tercera ronda: (1) buscador de Inventario fuera del marco de la lista; (2) «Nuevo producto» fijo abajo sobre la barra de pestañas en móvil (`OperationList` admite `footer`; en web ancha sigue arriba); (3) la «Tasa informativa · Fuente: elTOQUE · fecha» ya no se repite en cada ficha: un botón «i» (`RateInfo`, icono `info` nuevo en `@agestyles/icons`) la muestra al tocarlo, en la ficha y el carrito de Tienda y en el panel de compra del Catálogo (`<details>`). La fuente sigue a un toque de distancia por la licencia CC BY 4.0 y se mantiene en el pie de la web. Tipado limpio; capturas de Chromium en móvil oscuro. Sin publicar.

## 2026-11-26 · Claude · AG-70, seguir tiendas y avisos de productos nuevos

- **Qué hay:** módulo nuevo `packages/store-follows` (tabla `agestyles_store_follow`, aviso apagado por defecto); grupo de avisos `following` y evento `followed_store_new_product` (solo push) en `packages/notifications`; rutas `GET/POST /store/agestyles/store-follows` y `POST/DELETE /store/agestyles/store-follows/:seller_id`; subscriber `notify-store-followers` sobre `product.published`; cliente `@agestyles/api-client/store-follows`; Tienda: Favoritos con pestañas «Productos» y «Tiendas», Seguir/Siguiendo en la página de la tienda y en la ficha, interruptor «Avisarme de productos nuevos», toasts y estados. Diseño en `docs/design/AG-70-seguir-tiendas.md`.
- **Aviso:** solo si el producto está publicado, la tienda abierta, el producto se creó hace menos de 14 días, el cliente sigue la tienda y activó su aviso; `dedupe_key = followed_store_new_product:<producto>:<cliente>`.
- **MIGRACIÓN (sin ejecutar):** `packages/store-follows/src/migrations/Migration20261126120100.ts` (tabla nueva) y `packages/notifications/src/migrations/Migration20261126120000.ts` (amplía la restricción `group` de avisos y preferencias). Ambas aditivas. Hay que migrar antes de desplegar la API. No se ha desplegado, migrado ni escrito nada en producción.
- **Cambio colateral:** `preferencesMatrix` solo ofrece los canales que algún evento del grupo usa (el grupo nuevo es solo push); los grupos de Negocio solo-push también pierden su interruptor de correo inútil. El cliente (`groupPreferences`) devuelve `channels` y la pantalla de preferencias pinta solo esos.
- **Gateway:** `tools/scripts/buyer-lab-gateway.mjs` con `GET POST …/store-follows` y `POST DELETE …/store-follows/sel_…`.
- **Pruebas ejecutadas:** `node test/store-follows.test.ts` (store-follows), `node test/notifications.test.ts` (notifications) y `pnpm test` de api-client: ok; `node --test test/*.test.mjs` en commerce-api: 53/53 (5 nuevas: propiedad de los datos, aviso solo a quien lo activó, sin repetir, sin productos antiguos, tienda cerrada o sin publicar); `tsc --noEmit` sin errores en commerce-api, buyer-app, business-app, buyer-experience, api-client, features-notifications, notifications y store-follows; ESLint sin errores (avisos previos ajenos). Prettier aplicado a lo tocado.
- **No ejecutado:** `apps/commerce-api/scripts/verify-store-follows.mjs` (HTTP; nuevo paso en `ci.yml`) porque el laboratorio local (`19081`) aún corre la API sin estos cambios ni la tabla; hay que ver CI en verde. Tampoco se han visto las pantallas (Chromium o Android real) ni probado un push real. `pnpm install` offline se quedó colgado: el paquete nuevo se enlazó a mano (`node_modules`) y `pnpm-lock.yaml` se editó siguiendo el patrón de `category-requests`; `pnpm install --frozen-lockfile --lockfile-only` no se quejó del lockfile, pero conviene confirmarlo con una instalación completa en CI u otra copia.
- **Pendiente:** revisión cruzada de codex; CI; revisar en pantalla; con autorización de Ernesto: migrar, desplegar API y publicar Tienda/Negocio (APK nueva). Los favoritos de productos siguen locales en el dispositivo.

- 2026-11-26 · Claude · AG-70, revisión en pantalla: Chromium a 390 px con la API de seguimientos simulada (Playwright, sin tocar ningún servidor): Favoritos → Tiendas en claro y oscuro, con sesión, sin sesión, vacío, error y toast de «Has dejado de seguir…»; página de tienda (Seguir → Siguiendo, interruptor del aviso y toast «Sigues a…») y ficha en hoja con varias tiendas (botón Seguir junto a «Ver la tienda»). Único ajuste: margen lateral de 16 px en las pestañas de Favoritos. **No visto:** ficha de una sola oferta («Vendido por») ni Android real.

## 2026-11-26 · Claude · AG-70, dos fallos del CI y su causa (antes de desplegar)

- **Pruebas unitarias de la API:** `store-follows.test.mjs` importa `@agestyles/notifications` y `@agestyles/store-follows` desde su `dist`; en el CI limpio no estaban compilados. Reproducido en un clon limpio. Arreglo: `"test": "pnpm build:workspace-modules && node --test …"` en `apps/commerce-api/package.json` (igual que `typecheck`). Commit `49b322f`.
- **Verificador HTTP de seguimientos:** «relation agestyles_store_follow does not exist». Causa: la migración de `store-follows` se llamaba `Migration20261126120000`, igual que la de `notifications`; Medusa guarda todas las migraciones de los módulos en una sola tabla `mikro_orm_migrations` y toma la segunda como ya ejecutada. Arreglo: renombrada a `Migration20261126120100`. **Regla:** el nombre de una migración no puede repetirse entre módulos.

## 2026-11-27 · Claude · Despliegue y publicación de AG-69 y AG-70 (autorizado por Ernesto)

- **API:** `main` en `35dcb60`, imagen `sha256:1fd45a585f1cc2ab3b767264bd669c60794170de870e65d8d77233099ca0064f` (run 45903723736). CI en verde tras arreglar dos fallos (ver la entrada anterior). Antes: volcado `before-35dcb60.dump` (1555 entradas) y `compose.env.before` en `~/.local/share/agestyles-deploy/ag70-20261126/`. **Migraciones aplicadas:** `Migration20261126120000` (notificaciones: grupo `following`) y `Migration20261126120100` (tabla `agestyles_store_follow`); comprobadas por consulta (tabla vacía, restricción con `following`). `up -d --no-deps --wait commerce-api` sano; gateways comprador, vendedor y administración recreados (la regla nueva está solo en el del comprador): `/store/agestyles/store-follows` pasó de 404 a 401 sin sesión. Anterior para rollback: `…@sha256:a049c0bec630…`.
- **Webs:** Tienda (con el enlace a la APK 1.5.2), Negocio y Catálogo reconstruidas y desplegadas desde `35dcb60`, HTTP 200. Reversión: etiquetas locales `agestyles/{buyer-web,seller-web,storefront-web}:rollback-before-ag70`.
- **APK:** Tienda 1.5.2 (código 8) y Negocio 1.3.2 (código 7), ARM64, mismas firmas (comprobadas en el script de compilación), con Firebase y proyecto de Expo. SHA-256 públicos = locales: Tienda `9a5321e56b70f5e3fd38bf909c171d25d16b0c99d387bb5ae79244490d1e0b0c`, Negocio `08fdfb873c6960f97bb7e555cbf2bf16973b3720474f7d8d93b14d018623bedf`. Índice de Descargas actualizado (copia previa `index.before-ag70.html`). Negocio ya lleva su icono.
- **Dificultad:** Gradle moría («daemon disappeared») por memoria: el VPS tiene ~2,5 GB libres y el swap lleno. Se resolvió con la compilación nativa a un solo trabajo (`ninja -j1`, envoltorio temporal del SDK ya restaurado) y Gradle a 1 GB. Quedan directorios generados `apps/{buyer,business}-app/android-*` sin versionar (excluidos con `.git/info/exclude`); se pueden borrar.
- **No comprobado:** nada de AG-69 ni AG-70 en un Android real; seguir una tienda con cuenta real y recibir el aviso de producto nuevo; los toasts de Negocio con datos reales.

## Codex · AG-72, registro de compradores

- Separada de `b7f0c35` la regla `POST /store/customers` sobre el commit publicado `fded4a2`. Medusa exige autenticación de cliente o token de registro sin perfil previo. Una instancia temporal del gateway contra el laboratorio comprobó CORS, rechazo sin token y el flujo de alta, login y lectura del perfil de una cuenta ficticia.
- Desplegada únicamente la regla del gateway de compradores. Se comprobó que el archivo en el VPS era idéntico al probado y se guardó una configuración de reversión privada. La solicitud preflight de producción pasó de 404 a 204. POST con clave publicable sin token devuelve 401; origen ajeno 403; método GET 404; portada Tienda 200. No se creó una cuenta en producción. Los cuatro commits locales y ediciones ajenas quedan en su checkout original.

## Turno 2026-12-01 — Codex: AG-73 comprobantes por tienda

- En Tienda → Mis pedidos, cada pedido muestra el importe en su moneda y el contacto de la tienda para acordar el pago. El comprador indica método y referencia, adjunta una imagen y consulta si está en revisión, fue rechazada o quedó verificada. La configuración actual de contacto se conserva.
- El API vincula la imagen al pedido del comprador, valida importe y moneda para el comprobante adjunto y usa Sharp para comprobar y normalizar la imagen. Se almacena en la misma transacción del comprobante. Solo la ruta autenticada de Administración devuelve la imagen. La lista de comprobantes y las notificaciones devuelven únicamente datos de resumen.
- Migración `Migration20261201120000` aplicada en PostgreSQL desechable. Chromium probó una compra de dos tiendas, adjuntó una imagen por el gateway de compradores, comprobó que el otro pedido seguía vacío y pasó por rechazo, reenvío y verificación. El gateway de Administración bloqueó la lectura con token de comprador. Las bandejas registraron dos avisos de envío en Administración y la tienda correspondiente, y los avisos de rechazo y verificación al comprador. Cero entregas de correo asociadas a esos eventos.
- Pasaron los tipos de Tienda, Negocio, cliente compartido y API, la prueba del módulo de pagos manuales y la exportación web de Tienda. Para desplegar se necesitan la migración, la API, los gateways de comprador y administración, y las webs de Tienda y Negocio. Tienda Android necesita una nueva compilación de la APK por el selector de imágenes. Producción sin cambios en este turno.

## Turno 2026-12-01 — Codex: integración de los PR #7 y #8

- Integrados en `main` los commits del registro de clientes y los comprobantes de pago por tienda. Se conservaron las dos entradas de este registro al resolver el conflicto de fusión.
- La auditoría del PR #8 reportó fallos en `cross-spawn` y React Router. El lockfile usa `cross-spawn` 7.1.0, `react-router` 7.18.5 y `react-router-dom` 7.18.5. La auditoría local con umbral alto pasó con siete resultados moderados y cero altos o críticos.
- `AGENTS.md` recoge el flujo solicitado por Ernesto: integrar directamente en `main` y abrir PR solo por petición expresa. La publicación y migración de AG-73 conservan su propio paso de producción.

## Turno 2026-12-01 — Codex: AG-74 punto de venta piloto

- Negocio añade «Más → Punto de venta» a la tienda habilitada con permisos de pedidos. El operador selecciona almacén, productos y cobro manual, solicita el importe y ve el recibo al confirmar. El presupuesto se conserva localmente hasta conocer el resultado.
- API `/vendor/agestyles/pos` y regla del gateway de vendedores. El POS usa el carrito y los flujos de precios, reserva, pedido, cobro manual y entrega de Medusa y Mercur. El token de presupuesto es opaco y está ligado al miembro y la tienda. El pedido lleva el canal `pos`. Activación por `AGESTYLES_POS_PILOT`, con tienda, región y recogida por almacén. Sin nueva migración.
- Laboratorio desechable: con efectivo, repetir la misma referencia devolvió el mismo recibo y descontó una sola unidad. El checkout web y el POS compitieron por la última unidad y solo se confirmó el checkout web. Chromium comprobó una transferencia desde Negocio web, recarga con el presupuesto y recibo en pantalla estrecha con tema oscuro. Tipos de Negocio y API correctos, exportación web correcta.
- Pendientes para el piloto operativo: revisión cruzada, activar tienda oficial, publicar API, gateway y Negocio, y probar en Android. Sin cambios en producción en este turno.

## Turno 2026-12-01 — Codex: presentación del recibo del POS

- Reorganicé el recibo de Negocio con un encabezado de venta registrada, el importe y la forma de pago en el resumen, artículos alineados por cantidad y precio, y «Nueva venta» como acción separada. Reutiliza iconos y colores de AgeStyles y admite texto largo en pantallas estrechas.
- El laboratorio volvió a confirmar que un reintento conserva el pedido original y descuenta una sola unidad. El checkout web y el POS compitieron por la última unidad y solo se confirmó el checkout web.

## Turno 2026-12-01 — Codex: preparación de publicación de AG-74

- PostgreSQL de producción, en transacción de solo lectura: tienda AgeStyles, almacén AgeStyles Oficial, región Cuba en USD y opción de recogida gratuita confirmados. 31 ofertas cumplen los requisitos del piloto, 15 tienen existencias (26 unidades en total). La configuración `AGESTYLES_POS_PILOT` quedó preparada en un archivo privado separado del entorno activo.
- Exporté Negocio para producción desde `09dec76` y construí la imagen local `agestyles/seller-web:ag74-09dec76`. Contenedor temporal en loopback: `/healthz` y `/pos` correctos. La API y el gateway públicos siguen con la versión anterior. La nueva API lleva la migración `Migration20261201120000` de AG-73, aún pendiente en producción.
- Android: ADB sin dispositivos, VPS sin KVM y sin AVD. La comprobación de disponibilidad del proyecto Expo de Negocio devuelve `available: false`. Quedan la autorización del despliegue y de la migración, la publicación de la API y la prueba en un Android.

## Turno 2026-12-01 — Codex: AG-75 configuración guiada de tiendas

- Los titulares entran en «Configurar mi tienda» desde «Más» o el menú de escritorio. Los cuatro pasos abren los formularios existentes y se actualizan al volver. El estado de publicación aparece aparte y el enlace al catálogo está disponible para tiendas abiertas.
- Pasaron los tipos y el lint de Negocio, la exportación web y la prueba con Chromium y API simulada en escritorio claro y móvil oscuro. La prueba cubrió el guardado del perfil, la actualización del progreso, el error parcial con reintento, la visibilidad y el acceso de solo lectura.
- El alta de negocios nuevos y su revisión en Administración quedan pendientes. AG-74 queda aparcada por decisión de Ernesto. Producción sin cambios.

## Turno 2026-12-01 — Codex: AG-76 alta autoservicio de negocios

- Negocio reaprovecha el registro y la sesión de cliente para crear o retomar un borrador privado con nombre, descripción y correo público de la tienda. El correo de sesión vincula al titular. El envío explícito ejecuta `createSellerAccountWorkflow` de Mercur 2.4.1. Administración → Tiendas muestra la descripción y puede abrir la tienda desde Pendientes. La moneda inicial es USD.
- `pnpm install --frozen-lockfile`, tipos de Commerce API, Negocio y la experiencia compartida, lint de los archivos afectados y exportación web correctos. Pasaron las 53 pruebas de Commerce API. `medusa db:migrate` aplicó `Migration20261201130000` en la base desechable.
- Pruebas contra los gateways de laboratorio con PostgreSQL y Redis desechables. Se verificaron el aislamiento entre cuentas, la persistencia, la ausencia del borrador en Administración, el rechazo de una versión desactualizada y dos envíos que crearon una sola tienda. Tras aprobarla, el catálogo devolvió el correo comercial elegido, el titular pudo iniciar sesión como miembro y cada actor recibió su aviso en la bandeja. Chromium cubrió el registro, la recarga del borrador, el inicio de sesión desde un navegador nuevo y el envío en escritorio claro y móvil oscuro.
- Quedan la revisión cruzada, el despliegue autorizado de la migración, API, gateway de compradores y Negocio, y la prueba en Android. Sin cambios en producción. [Diseño y pasos de publicación](./design/AG-76-alta-negocios.md).

## 1 dic 2026 · claude · AG-77 revisión móvil y web

- Rama `claude/ag77-revision-movil` (copia de trabajo `~/proyectos/agestyles-ag77`) sobre `origin/main` `c7b58bd`; no se hizo push ni despliegue. Detalle en la fila AG-77 del tablero.
- Verificado: `pnpm lint` (0 errores), `pnpm typecheck`, `pnpm test` y `format:check` contra `origin/main`; Chromium con API simulada para checkout, service worker y página sin conexión.
- Posibles cruces con AG-76 en curso: `apps/commerce-api/package.json` (añado `web-push`) y `pnpm-lock.yaml` (`web-push`, `expo-location`, `react-native-webview`). No toqué `_layout.tsx`, `admin/tiendas.tsx`, alta de negocio, login/registro, `config.ts` ni middlewares.
- En la copia principal (`monorepo-agestyles`) quedan sin confirmar restos de mis primeros cambios de AG-77 en `apps/` y `packages/` (ya están en la rama): no incluirlos en commits de AG-76.

## 27 nov 2026 · claude · AG-42 familias (pantalla de administración)

- Añadido `listVersions` a `packages/catalog-pim/src/service.ts`, ruta `GET /admin/catalog-families/:id`, pestaña «Familias» en `apps/business-app/app/admin/codificadores.tsx` (componente `components/families-tab.tsx`) y reglas en `tools/scripts/admin-gateway.mjs` para `/admin/catalog-families*` y `/admin/products/prod_*/catalog-family` (POST/DELETE).
- Comprobado: `tsc --noEmit` de `apps/business-app` y `apps/commerce-api` sin errores; `nx test catalog-pim` pasa; `node --check` del gateway.
- No hecho: commit, despliegue, creación de familias ni asignación a productos en producción (requieren autorización). Para revisión de codex: regex del gateway y que el cliente genere `attribute_handle` desde el nombre (no enlaza con un atributo de Mercur).

## 27 nov 2026 · claude · AG-28 propuesta de familias y características por tienda

- `tools/catalog/families-proposal.json` (12 familias, todas con campos opcionales) y `tools/catalog/apply-families.mjs` (dry-run; `--apply` solo con autorización). Propuesta validada con `validateCatalogFields`.
- API: `api/vendor/agestyles/products/[id]/specifications` (GET/POST; propiedad por oferta, solo propietario o administración escribe; valida con `validateCatalogSpecifications`). Regla en `seller-lab-gateway.mjs`. UI: `components/product-specifications.tsx` en el detalle de producto.
- Comprobado: `tsc` de API y Negocio sin errores. Sin prueba HTTP ni despliegue. Revisión cruzada de codex: aislamiento por tienda de la ruta nueva.

## 27 nov 2026 · claude · AG-71 resumen global de administración

- `apps/commerce-api/src/lib/platform-overview.ts`, ruta `GET /admin/agestyles/overview` (regla en `admin-gateway.mjs`), prueba `test/platform-overview.test.mjs` (pasa) y pantalla `apps/business-app/app/admin/resumen.tsx` (primera sección de Administración; `/admin` redirige a ella).
- `tsc` de API y Negocio sin errores. Sin prueba con datos reales ni despliegue. La consulta usa el enlace `order_seller` con `order.items`: confirmar el campo `status` de `seller` en el primer uso.
- Lo que sigue depende de Ernesto: ver la fila AG-71 del tablero.

## 27 nov 2026 · claude · AG-72 pruebas de punta a punta en producción

- Autorizado por Ernesto («prueba lo»): flujo real en Chromium (Playwright, `/tmp/.../e2e`). Detalle y hallazgos en la fila AG-72 del tablero.
- Código nuevo (sin desplegar, commits locales): regla `POST /store/customers` en `buyer-lab-gateway.mjs`; `api/admin/agestyles/orders/[id]/advance/route.ts` + botón en `app/admin/pedidos.tsx` + regla en `admin-gateway.mjs`; pasos de seguimiento en `account/orders/[id].tsx`. `tsc` de API, Negocio y Tienda sin errores.
- Para revisión de codex: la ruta `advance` delega en la de la tienda con un `seller_context` fijado desde `order_seller` (comprobar que no abre un camino a otra tienda); y que `POST /store/customers` solo funciona con el token de registro (Medusa lo exige).
- Ernesto aclaró: **no habrá devoluciones** de momento; solo como acción administrativa para corregir un problema. AG-20 queda reducida a eso.

## 1 dic 2026 · claude · AG-77 tarifas de entrega por municipio y distancia

- Hecho en `claude/ag77-revision-movil` (copia `~/proyectos/agestyles-ag77`). Detalle y decisiones en [AG-77](./design/AG-77-tarifas-de-entrega.md).
- **Importante para integrar:** mis commits locales de AG-71/AG-72 (familias de características, `Resumen`, `advance` de entrega, pasos de seguimiento, regla `POST /store/customers`) no estaban en `origin/main`. La rama ya los incluye (merge `bcbdf11`); en el conflicto de `orders/[id].tsx` conservé `OrderSteps` y `OrderPayment`. Tu corrección del registro (`952a00e`) y la mía coinciden en la misma regla del gateway.
- Verificado en contenedores aislados (red compartida con un PostgreSQL en el puerto 15472 y Redis en 16392, sin publicar puertos, memoria limitada): migración, seed, build, API y `verify-delivery-pricing.mjs` en los tres modos; `apply`/`restore`/`apply` de las opciones.
- Para revisión de codex: el hook `setCalculatedShippingPricingContext` corre en cada carrito (tolerante a fallos); las rutas `/admin/agestyles/delivery*` y `/vendor/agestyles/delivery`; `medusa-config.ts` registra el módulo de fulfillment con `manual` + `delivery` (tu AG-76 añade otra línea en `modules`: conflicto trivial); `apps/commerce-api/package.json` y `pnpm-lock.yaml` (web-push, expo-location, react-native-webview).

## 1 dic 2026 · Codex · integración de la rama de Claude

- `claude/ag77-revision-movil` en `e4a856a` era la única rama de Claude con commits fuera de `origin/main`. La fusión incorpora AG-77 y los cambios de AG-71/72 que Claude había reunido en `bcbdf11`.
- Los dos conflictos estaban en el tablero y el registro. Se conservaron AG-76 y los cambios de Claude. El seguimiento del comprador conserva tanto los pasos de entrega como el comprobante por pedido.
- Pasaron la instalación con lockfile congelado, el formato, las pruebas de dominio, notificaciones y resumen global. El lint de archivos afectados tuvo cero errores y siete advertencias. La publicación y las pruebas con datos reales quedan pendientes.

## 1 dic 2026 · Codex · publicación de AG-73, AG-75 y AG-76

- La auditoría inicial de GitHub bloqueó la fusión por `http-proxy-middleware` y `tar`. Se actualizaron y se corrigió la resolución de exportaciones internas de los paquetes compartidos en Metro. `0362ead` pasó [Monorepo checks](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/46755363315) y la [publicación de la API](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/46757792635).
- API publicada por digest `sha256:8efa5c53ca6e74a274e63ce4f58f8e9ae94b7136998739cd84e35937c23df523`. PostgreSQL aplicó `Migration20261201120000` y `Migration20261201130000`. Se actualizaron las webs de Tienda y Negocio y los tres gateways. Tienda, Negocio y Catálogo respondieron HTTP 200. CORS de Negocio y rechazo sin sesión en la ruta de alta correctos.
- Copia privada previa en `~/.local/share/agestyles-deploy/ag76-prod.STXkEP`, con archivo de PostgreSQL comprobado mediante `pg_restore --list`, configuración y scripts anteriores de los gateways. Las imágenes web previas tienen la etiqueta `rollback-before-ag76`.
- Chromium en producción comprobó el registro, la recarga del borrador, la revisión en Administración, la aprobación y la visibilidad del correo comercial. El titular guardó el contacto y el asistente pasó de 1 a 2 de 4. Las tiendas temporales quedaron suspendidas.
- En el grupo de compra QA existente se adjuntó una imagen, se abrió desde Administración, se rechazó, se reenvió y se verificó. El otro pedido siguió sin comprobantes. El comprador recibió 401 al intentar leer la imagen de Administración. La prueba reutilizó un pedido y no inició un cobro real.
- `AGESTYLES_POS_PILOT` sigue desactivada. No se configuraron las tarifas calculadas ni las claves de push web durante este despliegue. Queda la validación nativa en Android.

## 2 dic 2026 · Codex · APK de AG-73, AG-75 y AG-76

- Compiladas las APK desde `bab80ae`: Tienda 1.5.3 (código 9) y Negocio 1.3.3 (código 8), ARM64, mínimo Android 7. Conservan identificadores, certificados, Firebase y proyecto Expo. Los paquetes apuntan a la API de producción e incluyen los flujos publicados en web.
- Publicadas en Descargas y comprobadas de extremo a extremo con descarga HTTPS completa y SHA-256. Tienda `2701d62f9b864dbd256ecc58c1f586be81c38b6f9d7249e0fe670b041bdee39f`, Negocio `87c5e24df47fc4f3bd4b483b06eea3cd1a1f69d062def8d1037ec14184efac35`. Las APK anteriores se conservan; índice previo en `~/.local/share/agestyles-deploy/apks/index.before-and53.html`.
- Expo 54 usa una interfaz de extracción previa a `tar` 8. Para el prebuild se usó un adaptador privado y acotado al proceso, manteniendo la dependencia parcheada. Ante el timeout del proceso Java se reanudó Tienda con hilos limitados y caché de Gradle. Se conservaron los logs en el directorio privado de la publicación.
- Sin dispositivo conectado para probar las pantallas nativas. AG-74 sigue aparcada y la configuración del POS de producción sigue desactivada.

## 2 dic 2026 · claude · AG-77 gateways, AG-78 y AG-79

- **Corrección a AG-77 (importante antes de redesplegar los gateways):** las rutas `/admin/agestyles/delivery`, `/admin/agestyles/delivery/options` y `/vendor/agestyles/delivery` existían en la API pero ningún gateway las permitía (las pantallas Entregas y Entrega a domicilio habrían dado 404). Commit `b0afb38` en `claude/ag77-revision-movil` (local, sin push) con las tres reglas. Hay que integrarlo en `main` y redesplegar los gateways de Administración y tienda.
- Comprobado sobre `cb9034f`: `typecheck` 23/23, `test` 17/17, lint 0 errores, `format:check` sin pendientes. No ejecutado: `verify-delivery-pricing.mjs` con API real (queda para el CI).
- Revisión cruzada de AG-76 (lectura): conforme; sin límite por IP al crear solicitudes (la aprobación de Administración es el filtro). AG-73: pendiente de revisar el aislamiento de la imagen privada.
- Nuevos documentos, sin código: [AG-78](design/AG-78-doble-moneda.md) y [AG-79](design/AG-79-hoja-de-ruta-competitiva.md). Filas en el tablero.

## 2 dic 2026 · claude · AG-80 descubrir tiendas por municipio y cercanía

- Nuevo: `packages/domain/src/store-directory.ts` (+ prueba), `packages/api-client/src/store-directory.ts`, `apps/commerce-api/src/lib/store-directory.ts` y ruta `GET /store/agestyles/store-directory` (regla en `buyer-lab-gateway.mjs`: **redesplegar ese gateway junto con la API**), pantalla `routes/(drawer)/(tabs)/stores.tsx` con filtros y selector de municipio en `store-info-editor.tsx`.
- Prueba de la ruta con contenedor simulado (`test/store-directory.test.mjs`); dominio, typecheck de dominio/API/Tienda/Negocio y lint sin errores. Sin Chromium ni API real todavía.
- Para revisión de codex: la ruta solo expone lo que ya muestra la página pública de la tienda y solo para tiendas `open`; el filtro por `status: "open"` usa el mismo criterio que `readPublicInfo`.

## 2 dic 2026 · claude · AG-80 compartir la tienda (enlace, QR) y modo catálogo + WhatsApp

- Nuevo: `packages/domain/src/{sales-mode,qr}.ts` (+ pruebas), `apps/commerce-api/src/lib/sales-mode.ts`, ruta `/vendor/agestyles/sales-mode` (regla en `seller-lab-gateway.mjs`), middleware `catalogOnlyGate` en `src/api/middlewares.ts`, `packages/ui-native/src/qr-code.tsx`, pantalla `apps/business-app/app/store-share.tsx` (menú Más y barra lateral), `hooks/use-store-directory.ts` y botón «Pedir por WhatsApp» en `product-detail.tsx`. El directorio público añade `sales_mode` y `whatsapp`.
- **Dependencias:** intenté `pnpm add qrcode-generator` y el lockfile creció ~800 líneas (pnpm volvió a resolver React 19.1.0 → 19.3.1 y otros). Lo revertí y escribí el codificador QR propio; tras revertir hubo que ejecutar `pnpm install --frozen-lockfile` para restaurar `node_modules`. **No hay cambios en `pnpm-lock.yaml`.**
- Pruebas: dominio (`sales-mode`, `qr` con fixture de otro codificador), API con contenedor simulado (`sales-mode.test.mjs`, `store-directory.test.mjs`), `typecheck` 23/23, `test` 17/17, lint sin errores.
- Para revisión de codex: el middleware se ejecuta en cada alta de línea al carrito (una consulta de oferta y otra de tienda); el bloqueo solo mira la oferta del cuerpo (`offer_id`); comprobar con la API real que Mercur ejecuta el middleware antes de su handler.

## 2 dic 2026 · claude · AG-80 importar catálogo desde Excel

- Nuevo: `packages/domain/src/xlsx.ts` (+ `test/xlsx.test.ts`), `apps/business-app/lib/spreadsheet-file.ts` y, en `app/catalog-import.tsx`, los botones «Elegir archivo de Excel o CSV» y «Descargar la plantilla» (solo web). El `.xlsx` se convierte al mismo CSV que ya valida `lib/catalog-csv.ts`; el flujo de vista previa y el envío a revisión (AG-05) no cambian.
- Sin dependencia nueva ni cambio de lockfile. Comprobado con un `.xlsx` generado con `exceljs` (de otro proyecto, solo para crear el archivo) en Node y en Chromium, y la salida pasa por `parseCatalogCsv`.
- Para revisión de codex: el lector abre un zip del usuario; tiene límites (2000 elementos, 20 MB descomprimidos, 5000 filas, 200 columnas) y solo lee valores, sin fórmulas ni enlaces. Revisar que el tope de tamaño se aplique antes de inflar (usa el tamaño declarado del zip y se vuelve a comprobar después).

## 2 dic 2026 · claude · AG-80 cupones por tienda

- **Decisiones de Ernesto:** el cupón solo descuenta los productos de la tienda que lo creó; «1 uso por comprador» por defecto y la tienda puede permitir más; se incluye porcentaje (5 % sugerido en el formulario) y monto fijo. **El envío gratis queda fuera por ahora** (ver límite abajo).
- **Cómo se apoya en Mercur 2.4.1 / Medusa 2.22.3 (sin tocar su núcleo):** el descuento es una promoción de vendedor (`createSellerPromotionsWorkflow`) y se aplica al carrito con `updateCartSellerPromotionsWorkflow`, así que Medusa recalcula carrito, pago y pedido. Lo que Medusa no expresa (compra mínima, fechas, usos por comprador) está en `seller.metadata.agestyles_coupons` y se comprueba al aplicar.
- **Alcance a la tienda:** Mercur no limita una promoción a su tienda; sin reglas descuenta todo el carrito. La promoción lleva una regla de destino `items.metadata.offer_id in [ofertas de la tienda]` que se vuelve a sincronizar antes de cada uso, para que los productos nuevos cuenten. El código se guarda como `<clave de tienda>~CÓDIGO` porque en Medusa los códigos son únicos en toda la plataforma; el comprador escribe solo el código.
- Nuevo: `packages/domain/src/coupons.ts` (+ prueba), `apps/commerce-api/src/lib/coupons.ts`, rutas `/vendor/agestyles/coupons` (GET, POST crear o pausar) y `/store/agestyles/cart-coupon` (POST aplicar, DELETE quitar), pantalla Negocio «Cupones» (`app/store-coupons.tsx`), casilla en el carrito de Tienda (`components/cart-coupon.tsx`). Reglas de gateway: `seller-lab-gateway.mjs` y `buyer-lab-gateway.mjs` (**redesplegar ambos junto con la API**).
- **Límites conocidos:** (1) envío gratis: Mercur solo permite regla de destino por tipo de opción de envío, no por tienda; hacerlo sin tocar otras tiendas exige un tipo de opción por tienda. (2) La compra mínima y los usos por comprador se comprueban al aplicar el cupón, no al completar el pedido: si el carrito cambia después, no se vuelven a comprobar. Un hook de validación al completar el carrito lo cerraría. (3) Las fechas no desactivan la promoción de Medusa por sí solas: se aplican en el servidor al aplicar el cupón. (4) El campo de cupón no está en el Catálogo web (`storefront-web`).
- Pruebas: dominio (`coupons.test.ts`), API con contenedor simulado (`coupons.test.mjs`: solo los rechazos, antes de los flujos de Medusa), `typecheck` 23/23. **No probado:** el descuento real en un carrito, la creación de la promoción y el cobro con cupón contra una API de Medusa real. Hacerlo en el laboratorio antes de desplegar.
- Para revisión de codex: la ruta pública `/store/agestyles/cart-coupon` acepta cualquier `cart_id` (igual que el resto de rutas de carrito de Medusa, que confían en el id); el recuento de usos por comprador lee hasta 500 pedidos del cliente.

## 2 dic 2026 · claude · AG-80 referidos entre negocios

- Una tienda invita a otro negocio con su enlace `…/alta-negocio?ref=<handle>`. Al enviar la solicitud, `submitStoreApplication` (AG-76, **en producción**) recibe un `referral` opcional del cuerpo, lo aparta antes de validar el borrador y, solo si la tienda se crea en ese envío, llama a `recordReferral`, que guarda `seller.metadata.agestyles_referral = { by, at }` si el código es el de una tienda `open` distinta de la nueva. Cualquier fallo se ignora: una invitación mala nunca bloquea un alta.
- Quien invita ve nombre y estado de sus invitados (`GET /vendor/agestyles/referrals`, regla en `seller-lab-gateway.mjs`) en «Compartir mi tienda». Nuevo: `packages/domain/src/referrals.ts` (+ prueba), `apps/commerce-api/src/lib/referrals.ts` (+ `test/referrals.test.mjs`), cambios en `alta-negocio.tsx` (guarda `ref` en AsyncStorage por si hay que iniciar sesión antes de enviar). La URL base usa `AGESTYLES_BUSINESS_WEB_URL`, con `https://negocio.eav-labs.com` por defecto.
- **Sin recompensa:** no hay descuento ni comisión por invitar; depende de los planes y precios, que son decisión de Ernesto. Los datos ya permiten medir invitados aprobados.
- Para revisión de codex (toca el alta en producción): comprobar que el cambio en `submitStoreApplication` no altera el flujo sin `referral` (el cuerpo sin esa clave se valida igual que antes) y que recorrer hasta 1000 vendedores para listar invitados es aceptable; con muchos convendría un campo consultable.
- **No probado:** el alta real con `ref` contra la API y la pantalla en Chromium.

## 3 dic 2026 · claude · AG-80 plantillas de tienda (cuatro ejes, tres colores)

- La tienda elige una opción en cuatro ejes: estructura (`vitrina`, `catalogo`, `escaparate`, `menu`), color (`azul`, `verde`, `granate`), tarjeta (`cuadrada`, `vertical`, `horizontal`) y cabecera (`centrado`, `izquierda`, `texto`). Reglas, validación y valores por defecto en `packages/domain/src/store-template.ts`; se guarda en `seller.metadata.agestyles_template` (sin migración) con `apps/commerce-api/src/lib/store-template.ts` y `GET/POST /vendor/agestyles/store-template` (solo titular o gestión; regla en `seller-lab-gateway.mjs`).
- Lo público no usa una ruta nueva: `GET /store/agestyles/store-info` devuelve además `template` (solo tiendas `open`; `null` = diseño original), así no hay regla nueva en el gateway de compradores. `getPublicStorePage` del api-client trae información y diseño en una sola petición.
- Catálogo: `tiendas/[handle]/page.tsx` pone `data-structure/accent/card/header` en la página y `seller-pages.css` dibuja las combinaciones. `fitTemplate` degrada sin romper: sin portada el escaparate pasa a vitrina y sin logo la cabecera pasa a «solo texto»; catálogo y menú fuerzan la tarjeta horizontal (`effectiveCard`).
- Colores: `storeAccents` en `@agestyles/design-tokens` (pares acción/sobre-acción AA en claro y oscuro); el CSS del Catálogo los repite y `colors.test.mjs` comprueba contraste y que el CSS contenga los mismos valores.
- Negocio: pantalla «Diseño de mi tienda» (`app/store-template.tsx`) con vista previa en vivo, «Volver al diseño original» y filas en el menú y la barra lateral.
- Comprobado: pruebas del dominio y de tokens, pruebas de la API (4 nuevas, más cupones y referidos), pruebas de storefront-web (8), `tsc --noEmit` de Negocio, API y Catálogo, prettier. Maqueta con el mismo HTML y CSS en Chromium en 1200 y 390 px (vitrina, catálogo, escaparate, menú).
- **No probado:** la página real con la API (solo maqueta), modo oscuro en Chromium, la pantalla de Negocio en Android/web, el guardado contra Medusa.
- Para revisión de codex: que añadir `template` a la respuesta de `store-info` no rompa a Tienda (ignora claves nuevas) y que el CSS del Catálogo (`.seller-store-page[data-…]`) no afecte a otras páginas.
- Limitaciones: la app Tienda aún no tiene página de tienda propia, solo el Catálogo web aplica el diseño; Negocio cambia el aspecto en caché de hasta 5 minutos (`revalidate = 300`).

## 3 dic 2026 · claude · AG-80 catálogo sin conexión (solo lectura)

- Alcance: ver sin internet lo ya visitado o guardado en el Catálogo web (`apps/storefront-web`). **No** hay compra, carrito ni stock sin conexión: nada se escribe offline, así que no hace falta sincronizar inventario, solo no mentir sobre su frescura.
- `public/sw.js` (JS plano, sin dependencias): páginas del catálogo (`/`, `/tiendas`, `/tiendas/<tienda>`, `/productos/<p>`, `/novedades`) con red primero (4 s) y copia como respaldo; cada visita online refresca la copia. Copia con cabecera `x-agestyles-cached-at`; caduca a los 14 días. Nunca guarda `/api`, `/healthz`, POST ni páginas fuera del catálogo; estáticos de `/_next/static` y fuentes en caché primero; imágenes con copia inmediata y refresco. Cachés acotadas (150 páginas, 400 recursos), se borra lo más antiguo.
- «Guardar para ver sin conexión» (`save-offline.tsx`, en la página de tienda): pide al worker guardar la tienda, hasta 60 productos y sus miniaturas (con CORS; si el host de imágenes no lo envía, hasta 24 opacas).
- `OfflineSupport` (en el layout) registra el worker solo en producción y muestra un aviso con la fecha de la copia; al volver la red ofrece «Actualizar la página». `addOffer` del carrito y la vista rápida se desactivan sin conexión. `/sin-conexion` lista las tiendas guardadas; `manifest.ts` permite instalarlo.
- `next.config.ts`: `/sw.js` sin caché. Comprobado: `test/sw.test.ts` (clasificación, claves, caducidad; 13 pruebas del Catálogo), `tsc --noEmit`, prettier, y `scripts/verify-offline.cjs` en Chromium real con un servidor local (tienda y producto guardados se ven offline, lo no guardado y lo fuera del catálogo muestra el respaldo, visita online refresca la copia).
- **No probado:** `next build` y la página real con la API, la instalación como app, imágenes reales (CORS del host de medios), Safari/iOS. La CSP en modo informe no incluye los hosts de imágenes en `connect-src`: solo avisa, no bloquea.
- Para revisión de codex: que `/sw.js` se sirva desde el contenedor (carpeta `public` copiada) y que el worker no capture rutas que no debe.
- Limitaciones: la ficha guardada no trae su galería, solo la miniatura; la app Tienda (Expo) no tiene versión sin conexión.

## 3 dic 2026 · claude · AG-80 dirección web propia (petición y revisión)

- Una tienda **pide** un nombre (`lacasita`); la administración comprueba que esté libre y lo aprueba o rechaza con motivo. Reglas compartidas en `packages/domain/src/store-subdomain.ts` (3–30 caracteres, minúsculas, números y guiones en medio, sin `--`, no solo números, lista de nombres reservados, `subdomainConflicts`). Se guarda en `seller.metadata.agestyles_subdomain = { requested, status, reason, requested_at, decided_at }` (sin migración).
- API: `GET/POST /vendor/agestyles/subdomain` (solo titular o gestión; regla en `seller-lab-gateway.mjs`) y `GET/POST /admin/agestyles/subdomains` (lista con `free`/`clashes_with`; aprobar o rechazar; regla en `admin-gateway.mjs`). Un nombre pedido o aprobado por otra tienda cuenta como ocupado, uno rechazado queda libre. Una tienda con nombre aprobado no puede pedir otro (lo cambia la administración).
- Negocio: «Mi dirección web» (`store-subdomain.tsx`, vista previa del nombre normalizado y mensajes en español) y Administración → «Direcciones» (`admin/subdominios.tsx`, con motivo obligatorio al rechazar y aprobar desactivado si hay conflicto).
- Comprobado: pruebas del dominio y 5 de la API con contenedor simulado (reservados, ocupado, aprobada bloqueada, lista con conflictos, decisiones); `tsc --noEmit` de Negocio y API; prettier.
- **Hace falta decidir:** el dominio base. Con `AGESTYLES_STORE_DOMAIN` sin definir solo se reserva el nombre y las pantallas muestran el nombre sin dominio. **No existe** DNS comodín, certificado comodín ni resolución por `Host` en el Catálogo; sin eso ninguna dirección está activa.
- Límites: sin restricción única en base de datos, así que dos peticiones simultáneas del mismo nombre pueden coexistir como «en revisión»; el servidor lo detecta al aprobar (rechaza si otra tienda lo tiene) y la lista de administración lo marca. La lista recorre hasta 2000 tiendas. No hay detección de nombres parecidos a marcas; lo decide quien revisa.
- **No probado:** las pantallas en Chromium/Android y el guardado contra Medusa real.
- Para revisión de codex: reglas de gateway y que `/admin/agestyles/subdomains` quede tras la autenticación de administración como las demás.

## AG-80 animaciones de la página de tienda (Claude)

- Solo CSS en `apps/storefront-web/src/app/seller-pages.css` (bloque final «motion of the store page»); no hay JS nuevo.
- Todo movimiento va dentro de `prefers-reduced-motion: no-preference`; con movimiento reducido la página queda estática y completa (los cambios de color al pasar el cursor se mantienen). Solo se animan `opacity`, `translate`, `scale`, `rotate`, `clip-path`.
- Común: banner que se asienta, logo con rebote, textos y cifras que entran escalonados, botón «Agregar» con pulsación y bolsa que se balancea, título que toma el color del acento al pasar.
- Por estructura: vitrina (la foto se eleva con sombra), escaparate (título en barrido, zoom mayor, tarjetas que entran escalando, banner con parallax por scroll), catálogo y menú (filas que entran desde la izquierda, marca de acento a la izquierda y texto que se desplaza al pasar).
- Aparición al hacer scroll con `animation-timeline: view()` bajo `@supports`; sin soporte las tarjetas se ven normales.
- Comprobado en Chromium con maqueta de las 4 estructuras: con movimiento normal corren las animaciones; con `reducedMotion: reduce` hay 0 animaciones y todo con opacidad 1. No probado: página real con API, Safari/Firefox, móvil real.

## AG-80 animaciones de la app compradora Tienda (Claude)

- Nuevo `packages/ui-native/src/motion.tsx` (exportado desde `@agestyles/ui-native`): `useReducedMotion` (ajuste «reducir movimiento» del dispositivo, también en web), `Reveal` (entrada con fundido y subida, escalonada por `index`, una sola vez por `id`), `PressScale` (encoge al pulsar con resorte y, en web, se eleva bajo el puntero) y `PopWhen` (rebote al activarse). Solo `Animated` de React Native con `opacity`/`transform`; no añade dependencias.
- Aplicado en: `Button`, `Card` y `ProductTile` (componentes compartidos, así que también en el modo comprador de Negocio), `ProductCard` (entrada escalonada, corazón y «Añadido» con rebote, botones con pulsación) y la lista de tiendas (`stores.tsx`).
- Con «reducir movimiento» activo nada se mueve y el contenido se ve de inmediato.
- Comprobado: `tsc --noEmit` de buyer-app y business-app, eslint de `ui-native`, y `expo export -p web` genera el paquete. No comprobado: ejecución real en Android/iOS o con la API (no hay datos en la exportación local), ni el efecto visual en el navegador.
- Para revisión cruzada: `PressScale` sustituye a `Pressable` en `Button`/`Card`/`ProductTile`, así que conviene mirar que no cambie el diseño de pantallas que pasen `style` con `flex`.

## AG-81 análisis de competencia (Claude)

- Nuevo `docs/design/competencia.md`: mapa del mercado, tabla de precios, tabla de funciones frente a nosotros, fichas por rival con URL y fecha de lectura, plan «igualar / superar» y decisiones para Ernesto. Fila AG-81 en el tablero.
- Fuentes: lectura de las webs públicas el 4 dic 2026 (sin paneles ni cuentas). Varias páginas cargan con JavaScript y no devolvieron planes (TuMiPymeOnline, Tu Merkadito `/planes`, BizneCubano `/pricing`, El Yerro `app.`); quedan marcadas como «sin confirmar».
- Sin cambios de código.

## AG-82 planes y módulos (Claude)

- Sistema de planes: catálogo fijo de 11 módulos activables y 3 límites en `packages/domain/src/plans.ts`; planes editables por la administración (metadatos del store base) y asignación por tienda con añadidos, quitados, límites propios, fecha y nota (metadatos del vendedor). Detalle en `docs/design/AG-82-planes-y-modulos.md`.
- Servidor: `planModuleGate` en `/vendor/agestyles/*` (403 en español), límites en `POST /vendor/products` (matcher regex), `/vendor/products/:id` y `/vendor/sellers/:id/members`; diseño y cupones dejan de tener efecto público sin su módulo. Rutas `GET/POST /admin/agestyles/plans`, `GET /vendor/agestyles/plan`; reglas en ambos gateways.
- Negocio: «Mi plan», Administración › «Planes», `usePlan()`; menús marcan u ocultan lo no incluido; Importar catálogo y el modo de venta respetan el plan.
- Comandos: `node test/plans.test.ts` y `npm test` en domain; `node --test test/*.test.mjs` en commerce-api (83/83); `tsc --noEmit` en domain, commerce-api y business-app; eslint y prettier de los archivos tocados. Orden de middlewares comprobado con `RoutesSorter` de Medusa 2.22.3 frente a las rutas de Mercur 2.4.1.
- Para revisión cruzada: la decisión de dejar inventario/movimientos en la base; que el gate dependa de `seller_context` de Mercur; el efecto de bajar de plan sobre el modo WhatsApp ya elegido.

## AG-82 prueba con Medusa real y propuesta de planes (Claude)

- Propuesta de planes en `docs/design/AG-82-propuesta-planes.md` (Gratis, Emprendedor 3 USD, Negocio 6 USD, Empresa a medida; prueba de 30 días) con decisiones pendientes de Ernesto. No se creó ningún plan.
- Prueba real: API de la rama con `medusa develop` en 19281 sobre una copia (`pg_dump` → `agestyles_ag82_test`) de la base del laboratorio y Redis base 7; `medusa-config.ts` se aflojó temporalmente en local para aceptar esa base y se revirtió (`git checkout`). La app se ejecutó desde una copia temporal de `apps/commerce-api` porque `.medusa/` es de root. Todo borrado al terminar (base, Redis 7, copia).
- `apps/commerce-api/scripts/verify-plans.mjs` (nuevo; se niega a correr contra algo que no sea `127.0.0.1` o contra 19081): 23/23. Negocio web en Chromium: 19/19 en claro y oscuro.
- Correcciones: `FORBIDDEN` en vez de `NOT_ALLOWED` (400 → 403); recuento de productos por `product_change_action` `PRODUCT_ADD` (el enlace `product_seller` está vacío para los productos propios en Mercur 2.4.1); `adminError` muestra el aviso del plan en 403.
- Nota para quien despliegue: `apps/commerce-api/.medusa/` es propiedad de root en este worktree.

## AG-82 planes aprobados (Claude)

- Ernesto aprobó (4 dic): precios de la propuesta; prueba de 30 días = Emprendedor + Estudio con IA; ocultar productos de más poco a poco por mes sin pago (regla concreta en §5 de `docs/design/AG-82-propuesta-planes.md`, por confirmar); cobro en USD y CUP; 1 mes gratis por referido que pague; tienda oficial y demos sin plan.
- `INITIAL_PLANS` en `packages/domain/src/plans.ts` (probado contra `parsePlan`) y `apps/commerce-api/scripts/create-initial-plans.mjs` (sin `--apply` no escribe; no toca planes existentes; probado contra un servidor simulado). No se ejecutó contra ninguna API real.
- El módulo «Entrega a domicilio» pasa a llamarse «Tarifas de entrega propias». `cartDeliveryContext` (lib/delivery.ts) ya no aplica las tarifas propias guardadas de una tienda cuyo plan no las incluye. Sin prueba automática de esa ruta (delivery.ts importa módulos relativos que `node --test` no resuelve); typecheck OK.

## AG-82 cobro, vencimiento, prueba y referidos (Claude)

- Regla de ocultar confirmada por Ernesto. Dominio (`packages/domain/src/plans.ts`): vencimiento → plan «gratis» (`resolveAccess(..., now)`), `unpaidMonth`, `hiddenCount`/`productsToHide`, `payablePlans` (sin gratis, prueba ni empresa), `planCharge` (anual = 10 meses; CUP redondeado hacia arriba), `parsePaymentReport`, `extendAssignment`, `trialAssignment`, `planNotice`.
- API: `lib/plan-billing.ts` (separado de `plans.ts` porque importa `./notifications` y `./exchange-rate`, que `node --test` no resuelve), rutas `GET /vendor/agestyles/plan` (ampliada), `POST /vendor/agestyles/plan/payments`, `POST /vendor/agestyles/plan/keep`, acciones `decide_payment` y `save_billing` en `/admin/agestyles/plans`, `jobs/plan-lifecycle.ts` (07:20 a diario, con bloqueo), prueba en `merchant-onboarding.ts`. Ocultar = producto propio y no compartido pasa a `draft` con `metadata.agestyles_hidden_by_plan`; volver = `published` sin la marca.
- Avisos nuevos en `packages/notifications` (grupo «account», no desactivables): `seller_plan_expires_soon`, `seller_plan_expired`, `seller_plan_hiding`, `seller_plan_payment_decided`, `seller_plan_reward`, `admin_plan_payment`; destinos `plan` y `admin-plans` en Negocio.
- Gateway de tienda: `POST /vendor/agestyles/plan/(payments|keep)`.
- Comprobado con Medusa real sobre copia desechable (borrada; config temporal solo en la copia de la app): `apps/commerce-api/scripts/verify-plan-billing.mjs` 27/27, ciclo por fechas 9/9 con `medusa exec`, avisos en `agestyles_notification`, Chromium 11/11. Local: dominio, avisos, 83/83 API, typecheck de domain, commerce-api y business-app, lint sin errores.
- Para revisión cruzada: pasar productos a `draft` para ocultarlos (efecto en búsquedas, carritos abiertos y la ficha); que el trabajo diario recorra hasta 2000 tiendas; el redondeo de CUP.

## AG-82 Administración › Planes en tabla y responsive (Claude)

- `apps/business-app/app/admin/planes.tsx` reescrita sobre `ResponsiveManagementList` + `ManagementPanel` (como Administración › Tiendas): vistas Tiendas / Pagos por revisar / Planes / Cómo pagan; tiendas con búsqueda, filtros por estado con contador, orden por urgencia y páginas de 25; las filas abren el panel de edición. La lógica de guardar no cambia.
- Chromium con 37 tiendas sobre copia desechable (borrada): 1366 px tabla y 390 px tarjetas, 19/19; typecheck y lint de Negocio sin errores.

## AG-82 página pública de precios (Claude)

- Catálogo: `apps/storefront-web/src/app/planes/page.tsx` + `plans.css` (importado en `layout.tsx`), enlaces en `site-nav.tsx`, `site-footer.tsx` y `sitemap.ts`; `getPlans()` en `lib/catalog.ts` con respaldo `INITIAL_PLANS`. Variable opcional `NEXT_PUBLIC_BUSINESS_WEB_URL` (por defecto `https://negocio.eav-labs.com`).
- API: `GET /store/agestyles/plans` (`readPublicPlans` en `lib/plan-billing.ts`), sin datos de tiendas; regla añadida al gateway de compradores. Cliente `getPublicPlans` en `@agestyles/api-client/plans`.
- Comprobado: typecheck de storefront-web, commerce-api y api-client; 13 pruebas de storefront-web; lint sin errores; Chromium 1280/390 px, claro/oscuro, sin desbordamiento ni errores (con el respaldo, sin API). Sin probar: la ruta pública contra Medusa real y `next build`.

## 4 dic 2026 · claude · Publicación de AG-77/80/82 en producción (autorizada por Ernesto)

- **Integración:** Ernesto pidió integrarlo yo. Rama `claude/ag77-revision-movil` rebasada sobre `0bf92ff` (conflictos solo en este registro, resueltos conservando ambas entradas) y `main` avanzado sin reescritura a `2cd0ac0`. Local antes: lint 0 errores, `test`, `typecheck` y `format:check` contra `origin/main` OK. CI «Monorepo checks» de `2cd0ac0`: éxito. La revisión cruzada de Codex queda **después**, sobre `main`.
- **Copia previa:** `pg_dump -Fc` de producción en `~/.config/agestyles-commerce-production/backups/antes-ag82-20261204T0342Z.dump` (225 tablas). Copia del Compose privado en `compose.env.antes-ag82`.
- **Producción ahora se despliega desde `/home/ernesto/proyectos/agestyles-deploy`** (worktree separado, desanclado en `2cd0ac0`), ya no desde `agestyles-ag73` (worktree de Codex, intacto) ni desde `monorepo-agestyles` (con cambios sin commit, intacto). Los gateways montan sus reglas desde ese worktree: no editarlo; para la próxima versión, `git -C agestyles-deploy checkout --detach <commit de main>`.
- **API:** imagen GHCR `…agestyles-commerce-api@sha256:0d8c005d…` (run 47261038291, revisión `2cd0ac0`; antes `8efa5c53…`, revisión `0362ead`). Sin migraciones entre ambas. `healthy`, `/health` OK.
- **Gateways** de producción (comprador, negocio, administración) recreados con las reglas nuevas (`/store/agestyles/plans`, `/vendor/agestyles/plan*`, `/admin/agestyles/plans`, entregas, cupones, referidos, plantillas, subdominio…). Negocio y administración responden `/healthz` 200; el de comprador no tiene `/healthz` (tampoco antes).
- **Planes creados** en producción con un script de un solo uso dentro del contenedor (`savePlan`, modo prueba primero): Gratis, Emprendedor, Negocio, Empresa y Prueba. Ninguna tienda tiene plan asignado (decisión de Ernesto: todo incluido).
- **Webs** compiladas en el worktree de despliegue con la configuración de producción (`.env.buyer-web` y `.env.storefront-web` copiados con permisos 600; Negocio con `BUSINESS_WEB_MEDUSA_URL=https://agestyles-api.eav-labs.com/negocio` y la clave publicable de producción, como la versión anterior) y publicadas con `up -d --build` de cada servicio. Vuelta atrás: imágenes `agestyles/{seller,buyer,storefront}-web:rollback-before-ag82`.
- **Comprobado en producción (solo lectura):** `/planes` en escritorio y móvil con precios reales (Emprendedor 3 USD ≈ 2940 CUP), `/tiendas`, una página de tienda, `/sw.js`, `/manifest.webmanifest`, `/sin-conexion`, Tienda (inicio y tiendas) y la entrada de Negocio. **Sin comprobar:** pantallas con sesión (Mi plan, Administración › Planes) en producción, APK Android (no generadas).
- Variables opcionales aún sin definir en producción: `AGESTYLES_STORE_DOMAIN` (subdominios) y `AGESTYLES_BUSINESS_WEB_URL` (ya usada por avisos).

## 4 dic 2026 · codex · AG-83 · Arranque local con la API publicada

- Se comparó la copia con GitHub. La revisión de partida fue `fc2a889`; su CI pasó, al igual que la de la toma de tarea `ed21552`. El registro de despliegue del 4 dic sitúa AG-77/80/82 en producción sobre `2cd0ac0`.
- Ernesto precisó que quería los datos de Internet. Se interrumpió la preparación del laboratorio Docker, sin crear la base, migrar ni sembrar datos. Se instalaron las dependencias de los tres frontends con `pnpm 10.34.9 --filter @agestyles/storefront-web... --filter @agestyles/buyer-app... --filter @agestyles/business-app... install --frozen-lockfile`. Las apps arrancaron con Node 24 y sus archivos de configuración local ignorados por Git.
- En Chromium, Next.js mostró fichas del catálogo publicado en `http://127.0.0.1:3000/`. Tienda abrió en `http://127.0.0.1:18081/` y Negocio mostró el formulario de acceso en `http://127.0.0.1:18082/`. Los tres procesos escuchan en loopback. Chrome recibió errores CORS en las dos aplicaciones Expo. Las solicitudes de prueba con origen local recibieron HTTP 403; la lectura pública de productos desde el servidor recibió HTTP 200.
- No se probaron compras, escrituras ni sesiones de producción. No se modificaron las reglas de origen o el código de producto.

## 4 dic 2026 · claude · Revisión de Negocio tras publicar (alta, entrada y descripciones)

A raíz de capturas de Ernesto en producción:
- **Alta de negocio:** «Crear cuenta», «Ya tengo cuenta» y «¿Olvidaste tu contraseña?» ya no abren `/tienda/account/...` (la Tienda con su menú, desde donde se podía navegar a medio alta): el formulario va dentro de la tarjeta (`app/alta-negocio.tsx`), con el mismo actor comprador (`buyerSdk`), la migración de cuentas del catálogo antiguo y el envío del enlace de recuperación. Al terminar, el alta sigue con el borrador.
- **Entrada:** el menú lateral no aparece en `/` hasta tener tienda abierta (`app/_layout.tsx`); con una sola tienda se ve «Abriendo <tienda>…» en lugar de «Elige una tienda». Menos esperas: la sesión de comprador se empareja en segundo plano (`pairBuyerActor`, nuevo en `@agestyles/features-buyer`; `loginBusinessAndBuyerActors` se mantiene), las tiendas se piden en cuanto entra el equipo, «seleccionar tienda» y «mi perfil» van a la vez y se quitó la lectura duplicada de tiendas al arrancar. El API responde en ~10 ms (local) y ~90 ms (dominio): la espera era de viajes en cadena y del primer bundle (770 KB comprimido, en caché después).
- **Descripciones al pasar el ratón** en toda la web: `useWebTooltips()` (`@agestyles/ui-native`, montado en Negocio y en la Tienda) y `HoverCaptions` (Catálogo) copian la etiqueta accesible a `title` cuando el control no muestra texto (iconos, menú plegado, imágenes) o lo muestra cortado; no pisan un `title` puesto a mano y lo quitan si el texto vuelve a verse.
- Comprobado sobre copia desechable (borrada): Chromium 11/11 (alta en 1280 y 390 px, entrada sin menú hasta el panel, títulos del menú plegado y sin títulos al desplegarlo) y Catálogo (carrito y menú con título). Tipos de Negocio, Tienda, Catálogo y ui-native; pruebas de features-buyer (11) y Catálogo (13); lint y formato.
- **Sin publicar todavía** (falta autorización para subir a `main` y redesplegar las tres webs).

## 4 dic 2026 · claude · Tienda: ficha rápida, carrito y finalizar compra (sin publicar)

A raíz de capturas de Ernesto en producción (Tienda dentro de Negocio):
- **Precios por línea a $0.00** (carrito, resumen de compra) con el total correcto: no se reprodujo en una copia del laboratorio (los subtotales de línea llegan con `+items.*`) y leer el carrito real de producción quedó bloqueado por permisos. Arreglo defensivo `lineAmount()` (`lib/format-price.ts`): si la línea llega sin `subtotal`/`total`, precio unitario × cantidad. Aplicado en carrito, resumen de compra, confirmación y detalle de pedido. **Comprobar con un carrito real tras publicar.**
- **Ficha rápida:** tienda y «Seguir» en la misma fila y centrados (también con varias tiendas); la «i» de la tasa abre en web una ventana flotante al pasar el ratón o pulsar, sin mover el contenido (en el móvil sigue debajo del precio); el aviso (`ToastProvider`) se pinta en web en una capa propia por encima de cualquier modal (`TopLayer`, `top-layer.web.tsx` con portal de react-dom) y, en pantalla ancha, a 24 px del borde.
- **Carrito en web ancha:** productos a la izquierda; cupón, totales y botones en una columna «Resumen» a la derecha.
- **Finalizar compra:** en web ancha (≥740 px de formulario) campos a la izquierda y mapa siempre abierto a la derecha, espaciados compactos y paso de entrega más ancho: cabe sin scroll a 1920×900. «Usar mi ubicación» y cualquier punto del mapa rellenan calle y municipio con Nominatim inverso (`reverseGeocode` en `@agestyles/ui-native`, una petición por segundo como pide su política), sin pisar lo escrito a mano. El buscador del mapa sugiere direcciones mientras se escribe (Photon, `lang=default`, acotado a La Habana; Nominatim prohíbe autocompletar) y al pulsar «Buscar» lista hasta 5 resultados de Nominatim; teclado (flechas, Intro, Esc).
- Comprobado en Chromium contra copia desechable del laboratorio (borrada): 13/13 (alineación, aviso encima del modal y a 24 px, resumen a la derecha, precio por línea, compra sin scroll a 1920×900, sugerencias, elegir sugerencia rellena la calle, «Usar mi ubicación» rellena «Calle 21 #352, Vedado» y «Plaza de la Revolución», sin errores). **Sin comprobar:** la ventana de la tasa (el laboratorio solo tiene región EUR y la referencia CUP sale con USD), Android.

## 4 dic 2026 · claude · Pago, logo, accesos al alta y municipios (sin publicar, sin probar en navegador)

- Pago: el contenido del paso hace scroll (el código de gestor ya no tapa el resumen); en web ancha se quita «Resumen de la orden» del paso (ya está «Tu pedido») y «Tu pedido» muestra el descuento y usa `item_subtotal`.
- Tienda web ancha: el menú lateral ya no repite el logo de la barra superior.
- `/account/login` y `/account/register` con `intent=merchant` redirigen al alta (`merchantOnboardingHref`), que ahora hace la entrada dentro de su tarjeta.
- Nuevo `ComboBox` en `@agestyles/ui-native` (sugerencias sin acentos ni mayúsculas, teclado, modo estricto); usado en «Información de la tienda» (Negocio, texto libre) y en el municipio de «Finalizar compra» (estricto; sustituye al Picker).
- Comprobado: tipos de Negocio, Tienda y ui-native; lint sin errores. **Sin probar en Chromium.**
- Pendiente pedido por Ernesto: eliminar tienda desde Administración › Tiendas; en Análisis, abrir y editar los productos de «Más vistos» y «Próximos a agotarse».

## 4 dic 2026 · claude · Eliminar tienda, Análisis con enlaces y combo de municipios probado (sin publicar)

- **Administración › Tiendas:** nuevas acciones «Cerrar definitivamente» / «Reabrir» (terminate/unterminate de Mercur) y «Eliminar tienda». Eliminar primero consulta `GET /admin/agestyles/stores/:id/delete` (`src/lib/store-removal.ts`): una tienda con pedidos no se elimina (se conserva el historial de pedidos, pagos y comisiones) y la pantalla ofrece cerrarla definitivamente; sin pedidos hay que escribir su nombre y `POST` borra sus ofertas (`deleteOffersWorkflow`), deja en borrador sus productos propios que nadie más vende y elimina la tienda (`deleteSellersWorkflow`). Pasarela admin: regla nueva para esa ruta y `terminate|unterminate` en vendedores. **Cambio de reglas de negocio y de pasarela: pide revisión cruzada de Codex.**
- **Análisis (Negocio):** cada producto de «Más vistos» y «Próximos a agotarse» tiene «Ver» (ficha del Catálogo) y «Editar» (abre Productos con la edición de ese producto; solo con permiso de editar productos). La ruta `vendor/agestyles/analytics` completa el título de productos vistos que no tienen oferta (antes salía «Producto»).
- **ComboBox (`@agestyles/ui-native`):** en web la lista se dibuja en la capa superior (`TopLayer`) con posición fija bajo el campo, o encima si no cabe abajo: React Native Web da a cada vista su propio contexto de apilamiento y los campos siguientes la tapaban. En web la elección va por `mousedown` en la lista (el `onPressIn` de Pressable no llega dentro del portal) y no quita el foco al campo. La búsqueda es por palabras («plaza revo» → «Plaza de la Revolución»).
- **Pago:** «Descuento» solo aparece si hay descuento.
- Comprobado en Chromium contra copia desechable del laboratorio (región EUR con «cu» y zonas de servicio con «cu» añadidos solo en esa copia): Negocio 9/9 (Análisis «Ver»/«Editar», combo con clic y con teclado, eliminar sin pedidos, negativa con pedidos); Tienda 1440×860 y 390×760 (un solo logo, combo estricto, paso de pago con el gestor abierto: total y «Realizar pedido» a la vista). Lint de los archivos tocados, formato y tipos.
- Nota de entorno: Metro no recarga cambios en `packages/` en este entorno; reiniciar `expo start --clear` para probar.
- **Sin publicar** (44df73e, c3067a0, 070294d y este commit esperan autorización).

## 4 dic 2026 · claude · Publicación de las revisiones de Negocio y Tienda (autorizada por Ernesto)

- **Integración:** `ccaeb8b`, `e619f83`, `e54243f` y `3edd756` rebasados sobre `190bf0c` (conflicto solo en este registro; se conservaron ambas entradas) y `5736a2c` (versiones Android: Tienda 1.5.4 / código 10 y Negocio 1.3.4 / código 9). CI «Monorepo checks» en verde para `3edd756` y `5736a2c`.
- **Copia previa:** `backups/antes-ag83-20261204T1753Z.dump` (`pg_dump -Fc`) y `compose.env.antes-ag83`. Sin migraciones ni cambios de dependencias desde `2cd0ac0`.
- **API:** imagen GHCR `…agestyles-commerce-api@sha256:45bd60be…` (run 47390020812, revisión `5736a2c`; antes `0d8c005d…`). `healthy`, `/health` 200.
- **Gateways** recreados desde el worktree `agestyles-deploy`, ahora desanclado en `5736a2c`. Administración acepta `/admin-app/admin/agestyles/stores/sel_…/delete` (401 sin sesión; una ruta desconocida da 404).
- **Webs:** Tienda, Negocio y Catálogo compiladas y publicadas. Negocio necesita `EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY` (se usó la de `.env.buyer-web`); el primer intento sin ella recreó el contenedor con el `dist` anterior. Vuelta atrás: `agestyles/{buyer,seller,storefront}-web:rollback-before-ag83`.
- **Comprobado en producción (solo lectura, Chromium):** Tienda y Negocio cargan sin errores; la Tienda muestra un solo logo y las descripciones al pasar el ratón; los bundles publicados incluyen el combo nuevo. Catálogo, `/planes`, Tienda y Negocio: 200. **Sin comprobar:** pantallas con sesión, eliminar tienda en producción y precios por línea con un carrito real (requieren escrituras).
- **APK de prueba** con el script de Codex (`~/.local/share/agestyles-deploy/apk-20261204/`, mismas firmas, Firebase y proyecto Expo): Tienda 1.5.4 `b63b23d99d0fdbf4c504d5434ce117a432ad1ba1dec4c2c12f8d7f441dc51aa1` y Negocio 1.3.4 `94e2e83d57141f83221553516c58a326f0ecb5ff772e14ea9f55b9699c74992a`. Copias en `~/.local/share/agestyles-deploy/apks/`. **No publicadas en Descargas** ni enlazadas en la Tienda web, a la espera de las pruebas de Ernesto.

## 7 dic 2026 · claude · AG-78 fase 1 (doble moneda) y estado de AG-70 y de las APK

- **AG-70:** ya estaba desplegada desde el 27 nov (API con `Migration20261126120000` y `…120100`, Tienda 1.5.2). `/store/agestyles/store-follows` responde (400 sin clave pública). Falta solo probarla con una cuenta real (escribe datos).
- **APK:** Tienda 1.5.4 y Negocio 1.3.4 ya están en Descargas: índice actualizado y SHA-256 públicos = locales (`b63b23d9…` y `94e2e83d…`). La nota anterior de «no publicadas» quedó desfasada.
- **AG-78 fase 1 (sin desplegar, commits locales en `claude/work`):** dominio `currency.ts` con prueba; API `lib/store-currency.ts` (tasa de la tienda en `seller.metadata.agestyles_currency`, permiso de Administración en `store.metadata.agestyles_currency_admin`) y `lib/currency-public.ts` (prueba `store-currency.test.mjs`, 3 pasan); rutas `vendor|admin|store/agestyles/currency[-rates]` y reglas en los tres gateways; Tienda: `useCurrency`, `CurrencySwitch` (barra superior y menú) y precios en dos monedas en tarjeta, ficha y carrito; Negocio: `store-currency.tsx` (menú «Más» y barra lateral) y `admin/moneda.tsx`.
- Comprobado: `node test/currency.test.ts` y `node --test test/store-currency.test.mjs`; `tsc` de dominio sin errores y sin errores nuevos en API, Tienda y Negocio (el `node_modules` de esta copia está desfasado: otros errores ajenos por `zod`); prettier y eslint sin errores. **Sin probar en Chromium ni Android, sin prueba HTTP.**
- Para revisión de codex: que las tasas públicas no exponen datos privados (solo tasa efectiva y redondeo por tienda), y las reglas nuevas de los gateways (`/vendor/agestyles/currency`, `/admin/agestyles/currency`, `/store/agestyles/currency-rates`).

## 7 dic 2026 · claude · AG-78 fase 2 (pago en CUP con importe congelado)
- `GET/POST /store/orders/:id/settlement` (`apps/commerce-api/src/api/store/orders/[id]/settlement/route.ts`, `lib/order-settlement.ts`): elegir CUP calcula el importe con la tasa efectiva de la tienda del pedido y lo guarda en `metadata.agestyles_settlement`; se mantiene mientras sea válido (24 h). No se puede cambiar la moneda con un comprobante pendiente o verificado.
- Comprobante con `currency_code: cup`: se compara con el importe congelado (tolerancia 1 %) al enviarlo (`manual-payments/route.ts`) y al verificar (`admin/manual-payments/[id]/verify/route.ts`). Fuera de tolerancia se rechaza al enviar; el diseño decía «marcado», elegí rechazar para no dejar comprobantes imposibles de verificar. Revisad si preferís marcarlo.
- Tienda: «Pagar en USD / CUP» en `order-payment.tsx`; gateway de Tienda con la ruta nueva (redesplegar).
- Sin probar con API real ni en navegador; `tsc` de mi copia falla por `node_modules` desfasado (zod, expo-image-picker), no por este cambio. Para revisar: ¿`updateOrders(id, {metadata})` conserva el resto del metadata?

## 7 dic 2026 · claude · AG-78 fase 3 (entregas y panel en CUP; falta `cup_price`)
- Entregas: `DeliveryTariff.currency` (`packages/domain/src/delivery.ts`), `tariffToUsd`; `cartDeliveryContext` (`apps/commerce-api/src/lib/delivery.ts`) convierte con la tasa de la tienda (precios propios) o de la plataforma (marketplace). Sin tasa se omite la ubicación (no hay entrega a domicilio). Editor con selector USD/CUP (`delivery-tariff-editor.tsx`, sirve también a Administración › Entregas).
- Panel: `lib/analytics-cup.ts` y campo `cup` en `/vendor/agestyles/analytics`; sección en `app/analytics.tsx`. Solo pedidos online.
- No hecho: `cup_price` por oferta. Revisad: la tarifa guardada antes no tiene `currency` y cuenta como USD.

## 7 dic 2026 · claude · AG-78 `cup_price` por oferta
- Guardado en `seller.metadata.agestyles_currency.cup_prices` (id de oferta → CUP por unidad; máx. 500, 1–1.000.000), no en la oferta de Mercur. `writeStoreCurrency` los conserva al guardar la tasa. Ruta `/vendor/agestyles/cup-prices` (GET lista, POST fija o quita; solo dueño/gestor; comprueba que la oferta es de la tienda). Gateway del vendedor actualizado.
- Comprador: `offer_prices` en `/store/agestyles/currency-rates`; `priceLines(..., fixedCup)`; ficha de producto lo usa. Tarjeta y carrito no (siguen con la tasa).
- Pago: `chooseSettlement` suma `cup_price × cantidad` de las líneas con `metadata.offer_id` fijado y convierte solo el resto del total USD (`buildSettlement(..., fixed)`, `fixed_cup` en el snapshot). Revisad: descuentos y envío van dentro del resto en USD; las líneas fijas usan `unit_price × cantidad` para restarse.
- Sin probar con API real ni en navegador.

## 7 dic 2026 · claude · AG-78: prueba con API real
- `apps/commerce-api/src/scripts/verify-ag78-currency.ts` (se ejecuta con `pnpm exec medusa exec`), contra PostgreSQL/Redis desechables en contenedores aparte (red compartida para respetar los 15472/16392 que exige la config; sin puertos en el host). Pasa: tasas 400/440, banda, aislamiento, `cup_price` (3500 + 2×440 = 4380), importe fijado 4000 tras subir la tasa a 500, comprobante +0,75 % aceptado y ±2,5 % rechazado, cambio de moneda bloqueado con comprobante pendiente, verificación de Administración con el importe fijado.
- Los pedidos se crearon con el módulo de pedidos (USD) y el enlace `order_seller`; el checkout real del lab es en EUR, así que no se probó el pago de principio a fin por HTTP.
- Sigue sin probar: conversión de entregas en CUP (`cartDeliveryContext`), panel en CUP sobre la API, navegador y Android.

## 7 dic 2026 · claude · AG-78: API desplegada en producción (solo la API)
- Ernesto autorizó desplegar la API. Imagen `…agestyles-commerce-api@sha256:2fa1b580…` (revisión `f9d3ec4`, run 47921381460); antes `45bd60be…` (`5736a2c`). Sin migraciones. Cambiado `AGESTYLES_PRODUCTION_IMAGE` en el `compose.env` privado (copia previa `compose.env.before-ag78`) y recreado solo `commerce-api` (`--no-deps`).
- Comprobado: `healthy`, `/health` 200, `currency-rates` en local devuelve la tasa 975 (elTOQUE), catálogo por gateway 200, Tienda y Catálogo 200, sin errores en el registro. La ruta nueva responde 404 por el gateway: los gateways siguen en `5736a2c`, así que los usuarios no ven cambios.
- CI: estaba rojo por `cross-spawn` (corregido, 7.1.1) y después falló dos veces el paso de Lighthouse sin informes; pasó al tercer intento sin tocar el Catálogo (intermitente, causa sin identificar). Quedan las anotaciones de diagnóstico en `ci.yml`.
- Pendiente: gateways, webs Tienda/Negocio, APK, revisión B1 y revisión cruzada. **Disco del VPS al 99 % (≈2,6 GB libres)**: no compilar las webs sin liberar espacio.

## 7 dic 2026 · claude · AG-78: gateways y webs publicados
- Ernesto pidió publicar sabiendo que la revisión legal B1 y la revisión cruzada siguen pendientes.
- `docker builder prune -f` (solo caché de compilación, 6,1 GB; quedan ≈7,8 GB libres, 96 %).
- `agestyles-deploy` en `f9d3ec4`; recreados buyer/seller/admin gateway (`--no-deps --force-recreate`). Webs Tienda y Negocio exportadas con la configuración de producción (mismas URL que las anteriores) y publicadas. Vuelta atrás: `agestyles/{buyer,seller}-web:rollback-before-ag78`; gateways con `checkout --detach 5736a2c`; API con `compose.env.before-ag78`.
- Comprobado: tasas por gateway 200 (975 CUP/USD), rutas nuevas con sesión obligatoria (401), Tienda en Chromium escritorio y móvil con selector USD/CUP que cambia los precios, sin errores de página. **Sin comprobar:** pantallas con sesión (Moneda y tasa, Precios fijos, Administración › Moneda, pago en CUP) en producción; APK sin generar.
- Detalle cosmético: en la barra superior de escritorio el selector USD/CUP queda unos píxeles más alto que los iconos.

## 7 dic 2026 · claude · Pago con botones fijos y APK 1.6.0 / 1.4.0
- Tienda: «Continuar» del paso de entrega fuera del scroll (franja fija como Envío y Pago, con el área segura) — `954851d`. Probado en Chromium a 390×780 con carrito simulado; falta verlo en teléfono con teclado y mapa. **La web publicada de Tienda aún no lo tiene.**
- APK ARM64 desde `954851d`, mismas firmas, Firebase y proyecto Expo (script en `~/.local/share/agestyles-deploy/apk-20261207/`): Tienda 1.6.0 (11) `9ed8b9e7…` y Negocio 1.4.0 (10) `a1e4dd50…`. Copias en `~/.local/share/agestyles-deploy/apks/`. **No publicadas en Descargas** ni enlazadas en la web, a la espera de las pruebas de Ernesto.
- Nota: el `node_modules` de `monorepo-agestyles-claude` quedó vacío (lo purgó un `pnpm install` con pnpm 9); reinstalar con `pnpm@10.34.9` antes de volver a probar allí.

## 7 dic 2026 · claude · APK 1.6.0 / 1.4.0 publicadas en Descargas
- Ernesto pidió ponerlas en Descargas. Tienda 1.6.0 `9ed8b9e7…` y Negocio 1.4.0 `a1e4dd50…`; descarga HTTPS completa con SHA-256 igual al local. Las anteriores se conservan; índice previo en `~/.local/share/agestyles-deploy/apks/index.before-ag78.html`.
- Se copiaron al contenedor `utilitaria-downloads` (sin reconstruir) y a `utilitaria/download-site/public/releases/`. **Ojo:** `public/index.html` de esa carpeta está desfasado (muestra «AgeStyles Prueba»); si alguien reconstruye el sitio, la sección de AgeStyles vuelve atrás.
- La web de Tienda sigue enlazando la 1.5.4 (`BUYER_WEB_ANDROID_APK_URL`) y sin el arreglo del botón: pendiente de que Ernesto pida publicarla.

## 8 dic 2026 · codex · AG-84: usabilidad de Negocio
- `47a7fa6` en `main`. Administración compacta con una cabecera por sección y destinos agrupados. Filtros y estados adaptados al texto ampliado. Productos prioriza el buscador y mueve CSV a las acciones del catálogo. Más agrupa accesos de operación, tienda y cuenta. Las listas indican su alcance y ofrecen recuperar la vista al filtrar sin resultados o al fallar una carga.
- Nuevo producto explica que Administración revisa la ficha y que, como siguiente paso tras la aprobación, la tienda completa precio y existencias desde Productos. Se conserva el flujo de revisión existente.
- Verificación local: `git diff --check`, ESLint, Prettier, TypeScript, nueve pruebas de Negocio, contraste de tokens WCAG AA en ambos temas y exportaciones Expo para Android y web. En navegador compacto con datos simulados se probaron navegación y filtros de Administración, búsqueda y acceso al CSV, contexto de pedidos, recuperación tras un error y el botón de envío deshabilitado en Nuevo producto. Se revisaron los temas claro y oscuro.
- El bundle Android se exportó. Queda pendiente probar esta revisión empaquetada en APK en el emulador. No se desplegaron servicios ni se escribieron datos en producción.
- CI de main aprobada para `47a7fa6`: [Monorepo checks 48091238212](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/48091238212).
- Se generó el proyecto Android de prueba local. Gradle quedó esperando dependencias de compilación y no se produjo una APK instalable. La validación en el emulador queda registrada en AG-85.

## 8 dic 2026 · codex · AG-86: altas de catálogo por permiso de tienda
- En Negocio el alta manual y el CSV usan `POST /vendor/agestyles/products`. Con `products:manage` la ficha se publica y queda asignada a la tienda seleccionada. Con `products:edit` pasa a revisión. Los perfiles de solo lectura mantienen su acceso de consulta. El servidor usa los permisos de la sesión por tienda y aplica los límites de productos y fotos de su plan.
- Medusa 2.22.3 y Mercur 2.4.1. La ruta propia reutiliza el validador del alta de vendedor y el workflow exportado `createProductsWorkflow` de Mercur, con su auditoría, atributos, variantes, vínculo de tienda y evento de publicación. El gateway permite el POST. La revisión de correcciones posteriores conserva el comportamiento existente. Completar precio y existencias sigue siendo necesario para vender.
- Verificación local: TypeScript de Negocio, nueve pruebas de Negocio, reglas de notificaciones y exportación web. En navegador a 375 px, con API simulada, se comprobaron las acciones y confirmaciones de publicación y revisión, y el bloqueo del perfil de solo lectura. Se añadió una comprobación HTTP con tiendas desechables para publicación por un administrador de tienda y accesos denegados por rol y por tienda.
- Regla comercial pendiente de revisión cruzada. Sin migraciones ni despliegue en producción.
- CI verde para `558dd30` (48097383190). HTTP verificó que Administración de tienda publica, inventario y solo lectura no crean fichas, y otra tienda del mismo titular no consulta la ficha. El gateway validó el POST. En local pasaron TypeScript de la API y 89 pruebas unitarias de comercio.

## 8 dic 2026 · codex · auditoría de Tienda y AG-87
- Emulador Pixel 9 Pro XL, APK Tienda 1.5.4 x86_64 (10). Catálogo con 38 productos, búsqueda y filtros, ficha rápida y completa, escaparate, directorio, favoritos locales, regreso desde carrito y formularios de cuenta. Sesión de compra confirmada tras reabrir. Pedidos mostró su vacío real y Preferencias de avisos abrió. Se preservó la sesión y se restauró la escala al 100 %.
- Reproducción de recorte: con Tienda abierta, subir la escala de texto del 100 % al 130 % recorta títulos, filtros y pestañas. Cerrar y reabrir a la misma escala recupera su anchura. El encabezado de Filtros sigue superpuesto con la barra de estado. Su corrección general queda como hallazgo de la auditoría.
- En la vista local a 390 px con API simulada se recorrieron dirección, envío por tienda, pago, reintento y confirmación de dos pedidos. Un 503 de envío queda como lista vacía con aviso temporal. Un 503 en el detalle de pedido queda como compra no disponible sin reintento. No se ejecutó ningún pedido o pago real.
- AG-87: resumen y saludo al principio de Mi cuenta móvil, accesos a pedidos, dirección y perfil en sus bloques, preferencias y cierre al final. Vacío de Mis pedidos centrado con acceso al catálogo. TypeScript, ESLint, formato y exportación web. Prueba de interfaz con datos simulados a 320 px (claro), 390 px (oscuro) y 1280 px, con navegación a secciones y vuelta, invitado y recuperación de error. Pendiente verificar el cambio en una APK nueva. Sin despliegue.
- AG-87: CI verde para `7d9f6fa` (48111870134). El export local de Android de Tienda se detuvo en el plugin Babel de Worklets de Reanimated en dos intentos, incluido uno con caché de Metro aislada. La APK instalada sigue siendo 1.5.4. El emulador conserva la sesión de compra.

## 8 dic 2026 · claude · Despliegue de AG-84, AG-86 y AG-87 y APK 1.6.1 / 1.4.1
- Ernesto pidió desplegar y regenerar las APK. Revisión cruzada de AG-86 conforme (validador estricto, el estado lo fija el servidor según el permiso, límites del plan); la creación por `POST /vendor/products` de Mercur sigue como antes.
- API `…@sha256:181b50f5…` (revisión `7d9f6fa`; copia previa `compose.env.before-ag86`), gateway de Negocio recreado desde `fcda303`, webs Tienda y Negocio publicadas (vuelta atrás `rollback-before-ag87`). Sin migraciones.
- APK ARM64 desde `fcda303`, mismas firmas: Tienda 1.6.1 (12) `439d89f5…`, Negocio 1.4.1 (11) `60a3848d…`; publicadas en Descargas (descarga HTTPS = local) y la web de Tienda enlaza la 1.6.1. Índice previo `index.before-161.html`.
- Sin probar en teléfono ni con sesión en producción. Disco del VPS al 98 % (≈4,6 GB): hace falta limpiar imágenes y árboles Android antiguos.

## 8 dic 2026 · claude · APK x86_64 1.6.1 / 1.4.1 para emulador
- Mismo código (`fcda303`) y mismo paquete JS que las ARM64, firmas iguales: Tienda `36999dad…`, Negocio `91f14d8e…`. En Descargas (`/releases/AgeStyles-1.6.1-x86_64.apk`, `/releases/AgeStyles-Negocio-1.4.1-x86_64.apk`), descarga HTTPS = local; no enlazadas en la página. Script en `~/.local/share/agestyles-deploy/apk-20261208-x86_64/`.

## 9 dic 2026 · claude · AG-88 (fallos de Android) y puesta al día del tablero y del estado del plan
- Texto al 130 %: ambas apps se recargan al cambiar `fontScale` (`reloadAppAsync` de `expo`, solo Android; `lib/use-font-scale-reload.ts`). «Filtros»: modal bajo las barras del sistema con márgenes de área segura. Envío, métodos de pago y detalle de pedido: error distinto de «vacío», con «Reintentar» (404 sigue siendo «Compra no disponible»).
- Verificado: `tsc` de ambas apps, eslint sin errores, exportación web y navegador con 503/404 simulados. **Sin verificar en Android** la recarga por tamaño de letra ni «Filtros». Sin desplegar ni APK.
- Actualicé `TABLERO.md` (párrafo «Hoy», filas que seguían «sin publicar», AG-89/90/91) y `STATUS_PLAN_MAESTRO.md` (corte, producción y riesgos) a petición de Ernesto. Codex: revisad AG-88 y las fases del estado.

## 9 dic 2026 · claude · AG-88 publicada y APK x86_64 1.6.2 / 1.4.2
- Webs de Tienda y Negocio publicadas desde `ffc7277` (vuelta atrás `rollback-before-ag88`). La API y los gateways no cambiaron. La web de Tienda sigue enlazando la APK ARM64 1.6.1.
- APK x86_64 para emulador, mismas firmas: Tienda 1.6.2 (13) `41cd8a66…` y Negocio 1.4.2 (12) `a5ddd755…`. En Descargas (enlaces «Para emulador de PC»), descarga HTTPS = local. No hay ARM64 de estas versiones. Pendiente verificarlas en emulador: recarga por tamaño de letra al 130 % y «Filtros» bajo la barra de estado.

## 4 dic 2026 · codex · AG-83 · Conexión de Expo web con la API publicada

- Proxy local de Node en `127.0.0.1:19081`, guardado en `%LOCALAPPDATA%/AgeStyles/api-local.mjs`. Los archivos `.env.local` ignorados de Tienda y Negocio apuntan a él. El proxy conserva los estados y la autenticación de los gateways publicados y acepta los dos orígenes de desarrollo. Se ejecuta con `node "$env:LOCALAPPDATA\AgeStyles\api-local.mjs"`.
- Chromium abrió «Todos los productos» en Tienda y mostró 38 productos con precios. Los preflight de Tienda y del acceso de Negocio respondieron 204. Vendedor y Administración devolvieron 401 sin sesión. Un origen distinto recibió 403, y Tienda recibió 404 al intentar la ruta de Administración. No se inició sesión en Negocio ni se cambiaron los gateways publicados.

## 7 dic 2026 · codex · Cierre de las APK ARM64 en el emulador

- Los SHA-256 y las firmas de Tienda 1.5.4 (10) y Negocio 1.3.4 (9) coinciden con la compilación del 4 dic. Ambas contienen `libreactnative.so` únicamente en `lib/arm64-v8a/`.
- En el Pixel 9 Pro XL de Windows, Android 36 x86_64 con traducción ARM, se reprodujo con `adb shell am start -W` en ambos paquetes. `adb logcat -b crash -d` registra `SoLoaderDSONotFoundError` y la búsqueda en `base.apk!/lib/x86_64`.
- Inspección de solo lectura del VPS: `apk-20261204/build-android.py` fija la ABI en Gradle, en el nombre y en la validación final. Mantener firmas, Firebase y bundle, compilar las dos variantes x86_64 en serie y comprobar en el emulador. VPS con 5,9 GiB libres, guardia del script de 4 GiB. Build y prueba de las nuevas APK pendientes.

## 7 dic 2026 · codex · Preparación de compilación x86_64 en el VPS

- Por SSH se creó el checkout independiente `~/proyectos/agestyles-apk-x86_64` en `5736a2c`. Se adaptó el script de las APK en `~/.local/share/agestyles-deploy/apk-20261207-x86_64` y se validaron la sintaxis Python, el lanzador Bash y las rutas de SDK y Corepack.
- Tras preparar el checkout quedaron 2,5 GiB libres, por debajo de los 4 GiB que protege el constructor. Gradle queda pendiente de recuperar capacidad. El emulador `emulator-5554` sigue conectado.

## 7 dic 2026 · codex · APK x86_64 de Tienda y Negocio en Descargas

- Limpieza autorizada de la caché de npm y de Gradle 8.13, 9.3.1 y 9.4.1. El espacio libre pasó de 2,5 a 6,2 GiB al completar la limpieza.
- En el checkout independiente de `5736a2c`, Gradle finalizó en 24 min 17 s para Tienda y 11 min 43 s para Negocio. Negocio reutilizó el bundle y los recursos de la compilación original del mismo commit. Los scripts comprobaron ABI x86_64, versiones, Firebase, Expo y las firmas previas. Artefactos en `~/.local/share/agestyles-deploy/apk-20261207-x86_64/`.
- Tras fallar la transferencia SSH al PC, Ernesto pidió las APK en Descargas para instalarlas manualmente. Se copiaron `AgeStyles-1.5.4-x86_64.apk` y `AgeStyles-Negocio-1.3.4-x86_64.apk` y sus sumas al directorio `releases` de `utilitaria-downloads`. `sha256sum -c` pasó para ambas dentro del contenedor. Arranque de las nuevas APK en el emulador pendiente.

## 7 dic 2026 · codex · Datos de AgeStyles en el emulador

- En el Pixel 9 Pro XL (`emulator-5554`), ambas APK instaladas declaraban ABI x86_64. Tienda arrancaba pero fallaba al cargar regiones. Android registró errores DNS también para dominios de Google, mientras la API publicada respondía desde Windows.
- Se reinició el mismo AVD con `-no-snapshot-load -dns-server 1.1.1.1,8.8.8.8` y se restableció su Wi-Fi. Android validó la conexión y resolvió `agestyles-api.eav-labs.com`. Verificado en la pantalla del emulador: Tienda mostró productos, tiendas y precios USD/CUP. Negocio mostró el formulario de acceso. El panel autenticado queda pendiente.

## 7 dic 2026 · codex · Proxy antiguo en el Pixel emulado

- Se reprodujo «No se pudieron cargar las regiones» en Tienda. DNS resolvía el host y la API respondía HTTP 200 a regiones y productos desde Windows. Android fallaba al conectar con el proxy global `127.0.0.1:18879`, sin servicio ni reenvío ADB en ese puerto.
- Se ejecutó `adb -s emulator-5554 shell settings put global http_proxy :0` solo en el Pixel. Android volvió a validar Wi-Fi. Tras reabrir Tienda se comprobó la portada y el catálogo con 38 productos y precios USD/CUP. Se dejó el catálogo abierto.

## 8 dic 2026 · codex · QA autenticado y revisión de usabilidad de Negocio Android

- Pixel 9 Pro XL `emulator-5554`, APK Negocio 1.3.4 x86_64. Sesión activa en AgeStyles. El resumen mostró 31 productos, 31 artículos, 0 pedidos de esa tienda y 29 alertas de existencias. Más no mostró selector de tienda alternativo. Administración mostró seis pedidos del marketplace y seis tiendas abiertas; Análisis mostró métricas y una serie por día.
- Pasada de lectura por 46 rutas de operación, configuración, administración y modo comprador. Se contrastaron títulos y controles cuando la primera captura mostraba la pantalla anterior. Se probaron búsqueda sin coincidencias, filtros de catálogo y tiendas, detalle y Atrás en Productos, período de Análisis, ficha e información pública de tienda y subvistas de Planes. POS mostró que la tienda o el rol no tienen acceso. Direcciones mostró falta de dominio configurado. No se enviaron cambios ni se validaron escrituras.
- Comparación visual con capturas Android en claro, oscuro y texto 1,3×. Prioridades propuestas: texto ampliado corta filtros y estados de Administración, navegación horizontal con 13 destinos y sin pista de desplazamiento, mucho espacio compartido por cabecera y barra, Más mezcla identidad, configuración y tareas, CSV domina Productos, y los vacíos merecen estados con contexto de tienda o filtro. Se restauraron fuente 1,0× y tema claro y se dejó Negocio en Resumen.
## 9 dic 2026 · codex · Integración de origin en la copia local

- Se guardaron las notas de pruebas del emulador en `3bded2b` y se integró `origin/main` hasta `2f63781`. Se conservaron ambos historiales del registro y se combinó el estado de AG-83 en el tablero.

## 9 dic 2026 · claude · AG-38: claves de IA disponibles y sus límites (solo documentación)
- Revisé el mecanismo de IA del Publicador (`ai-text.mjs`, `ai-image.mjs`, `ai-editor.mjs`) y las claves del VPS sin imprimir valores. El Publicador tiene NVIDIA, OpenRouter (capa gratuita: 20/min y 50/día) y Cloudflare Workers AI (10.000 neurons/día gratis); Lavía tiene Replicate y Runway (saldo 0), de pago y sin uso para AgeStyles. No hay clave de Gemini ni de Groq.
- Consulté los límites de cuenta con cada clave (llamadas gratuitas, sin consumo) y las tarifas en las páginas oficiales. Documento: `docs/design/AG-38-claves-y-limites-ia.md`. Conclusión: añadir `nvidia` y `cloudflare` a `packages/ai-studio` y usar claves propias de AgeStyles (misma cuenta) para no compartir límites. Copiar claves a `api.env` de producción necesita autorización de Ernesto. No se tocó código ni producción.

## 9 dic 2026 · claude · AG-38 fase A: banco de pruebas y búsqueda con fuentes

- `packages/ai-studio`: revisor de borradores (`checkDraft`), búsqueda (`researchProduct`: Keenable primero, Tavily de respaldo, el modelo solo extrae datos del texto de las páginas y cada dato lleva su fuente), `completeText`, prompt sin relleno comercial, banco de 24 productos + fotos (`eval/`). Informe y proveedores: `docs/design/AG-38-banco-de-pruebas.md`.
- `apps/commerce-api`: ruta `POST /vendor/agestyles/ai-studio/research`, `research` en el estado y `review` en `describe`. Sin migraciones (la búsqueda se registra como `describe`).
- `apps/business-app/app/product-new.tsx`: botón «Buscar datos en internet», fuentes visibles, datos añadidos uno a uno, aviso de revisión en la propuesta.
- Claves `GEMINI_API_KEY`, `KEENABLE_API_KEY`, `TAVILY_API_KEY` en `api.env` del VPS (perm 600, solo longitud verificada). Producción aún no las carga hasta recrear `commerce-api` con la imagen nueva. Para revisión cruzada: la ruta nueva y el cupo.
- **Despliegue (9 dic 2026, autorizado por el usuario):** `commerce-api` recreado con la imagen `sha256:d42f2f7616ca` (commit `c5f25a4`); compose.env anterior en `compose.env.before-ai`. Sano, 0 reinicios, catálogo 200. Carga `GEMINI_API_KEY`, `KEENABLE_API_KEY` y `TAVILY_API_KEY` (solo longitudes verificadas). Cadena de texto: Gemini flash → Gemini lite; búsqueda: Keenable → Tavily. Pendiente: probar «Sugerir con IA» y «Buscar datos en internet» con un titular real.

## 2026-12-10 · Claude · AG-38: APK de Negocio para emulador con «Buscar datos en internet»

- Compilada desde `main` (`54894b2`) en `agestyles-deploy`: Negocio 1.4.2 (código 12), x86_64, misma firma. SHA-256 `3b3f8bba…b443`. Tardó 57 min.
- Publicada a petición del usuario con `docker cp` en `utilitaria-downloads` sustituyendo `AgeStyles-Negocio-1.4.2-x86_64.apk` y su `.sha256` (misma URL; la versión anterior, SHA `a5ddd755…`, queda en `~/.local/share/agestyles-deploy/apk-20261210-x86_64/previous/`).
- Cloudflare cachea la URL hasta 4 h (`max-age=14400`): quien ya la descargó hoy puede recibir la copia vieja; añadir `?v=2` o comprobar el SHA-256.
- Pendiente: probar con un dueño real «Buscar datos en internet» y «Sugerir con IA».

## 10 dic 2026 · Codex · AG-92: simplificación de Negocio e integración de main

- Integré `origin/main` con `git fetch origin main` y `git merge --ff-only origin/main` antes de editar. Incorporé los cambios de AI Studio hasta `ca456af` y la actualización posterior `6ca3b92` antes de publicar `b529a88`.
- Resumen pone los pendientes primero y convierte los indicadores de pedidos, productos e inventario en accesos directos. Más agrupa las opciones en secciones plegables y conserva los accesos por rol, el selector de tiendas y el modo comprador.
- Prettier, ESLint, `git diff --check`, TypeScript y las nueve pruebas existentes de Negocio pasaron. La exportación local de Expo y Playwright pasaron con datos simulados: 390 px claro, 320 px oscuro y 1280 px claro, accesos de Pedidos, Productos e Inventario, navegación desde las cinco secciones de Más, recuperación de error parcial y permisos visibles. Los pares de texto principal y secundario muestreados en las capturas superaron 4,5:1.
- En el emulador Android se intentaron 50 rutas de panel, tienda, administración y comprador con la APK instalada 1.4.2 x86_64, cuyo SHA-256 coincide con la publicada en AG-38. La pantalla de entrada, las guardas de rol y los estados de carga/error limitaron la comprobación. La pasada no verificó datos con sesión activa ni las vistas de la nueva versión en una APK. Sin despliegue ni escrituras en producción en este turno.
- CI de main 48578133720: success (lint, formato, unitarias, TypeScript, API desechable, Lighthouse y exportaciones web).

## 10 dic 2026 · Codex · AG-93: selector compacto de categorías

- `7442255` compacta el selector compartido de Negocio. El campo conserva la ruta de la categoría elegida y abre la búsqueda y una lista con desplazamiento interno. El cambio queda en `apps/business-app/components/category-picker.tsx`.
- Diagnóstico de «Sugerir con IA»: la pantalla requiere `title.trim()` para habilitar el botón y la portada se envía solo si existe. La captura muestra el nombre vacío y 100 usos disponibles. Se comprobó en la vista que el nombre habilita el botón sin portada y que la categoría seleccionada llega en la solicitud a la API simulada.
- Prettier, ESLint, TypeScript, las nueve pruebas de Negocio, exportación de Expo y Chromium con datos simulados pasaron. Comprobé 390 px claro y 1440 px oscuro, abrir con teclado, resultados sin tildes, lista acotada, selección y estado vacío, además de solicitar categoría y seleccionar la categoría superior o existente en Administración. Sin despliegue.
- CI de main 48581550783: success (lint, formato, unitarias, TypeScript, API desechable, Lighthouse y exportaciones web).

## 10 dic 2026 · Codex · AG-94: distribución web de Nuevo producto

- Ernesto autorizó el cambio de distribución de `product-new.tsx`, compartido con AG-38. `c1e631b` distribuye el formulario en dos o tres columnas según el ancho web, mantiene la acción principal visible y permite desplegar Variantes y las explicaciones de IA. La vista compacta conserva la secuencia de secciones.
- Prettier, ESLint, TypeScript, nueve pruebas de Negocio, las exportaciones web y Android de Expo y `git diff --check` pasaron. Chromium con datos simulados: 390 × 844 en una columna, 1024 × 768 en dos, 1280 × 720, 1440 × 820 y 1920 × 900 en tres. El formulario inicial de escritorio quedó sin desplazamiento en las cuatro resoluciones probadas.
- Probé con API simulada la selección de categoría, explicación de IA por teclado, aplicación del texto sugerido, talla, retención de campos al cambiar el ancho, carga de portada y publicación. No se desplegó ni se escribió en producción.
- CI de main 48587537719: success (lint, formato, unitarias, TypeScript, API desechable, Lighthouse y exportaciones web).

## 2026-12-11 · Claude · Versión de la app Android en la web de Tienda, siempre al día (pedido del usuario)

- **Problema:** el cartel «Lleva AgeStyles contigo» decía «Versión 1.5.0» y el pie «Descargar AgeStyles 1.5.0», escritos a mano, y el enlace salía de `BUYER_WEB_ANDROID_APK_URL`, que había que editar y recompilar en cada versión.
- **Código:** `useAndroidRelease()` (`packages/buyer-experience/src/hooks/use-android-release.ts`) lee `<url de la APK>.json` (`{"version","file","sha256"}`) y muestra esa versión; si no hay JSON, la saca del nombre del archivo o no pone número. El cartel y el pie lo usan.
- **Descargas** (repo `utilitaria`, `8fa7edd`, autodesplegado): `scripts/publish-apk.sh --latest <alias>` ahora también escribe `<alias>-latest.apk.json`, y nginx lo sirve con CORS abierto y sin caché. `0a69c78` devuelve a las tarjetas los enlaces de emulador.
- **Publicado con `publish-apk.sh`** (es el único camino acordado; el contenedor monta `public/releases` en solo lectura desde el 10 dic, así que mi `docker cp` del 10 dic se perdió): alias `agestyles-latest.apk` → Tienda 1.6.1 ARM64, `agestyles-negocio-latest.apk` → Negocio 1.4.1 ARM64, y `AgeStyles-Negocio-1.4.2-54894b2-x86_64.apk` (la de AG-38, SHA `3b3f8bba…`).
- **Al publicar una APK nueva de teléfono** basta con `publish-apk.sh … --latest agestyles` (o `agestyles-negocio`): la web cambia sola, sin recompilar. La tarjeta de la página de descargas sigue yendo por git en `utilitaria`.
- Producción: `BUYER_WEB_ANDROID_APK_URL=https://descargas.eav-labs.com/releases/agestyles-latest.apk` en `agestyles-deploy/.env.buyer-web` y web de Tienda recompilada (ver entrada siguiente o el resultado en esta misma).
- **Desplegado (11 dic, con autorización del usuario):** `agestyles-deploy` en `ba3ac3a`, `.env.buyer-web` con el alias (copia previa en `~/.local/share/agestyles-deploy/env.buyer-web.before-latest`), web de Tienda compilada y recreada (`entry-7c43216b…`), `/healthz` y portada 200. En Chromium contra producción el pie muestra «Descargar AgeStyles 1.6.1» leído del JSON. Vuelta atrás: imagen `agestyles/buyer-web:rollback-before-apk-latest`.

## 2026-12-12 — Codex recuperó las notas del piloto AG-72

- El 1 de diciembre, Playwright verificó en Tienda web el alta de un comprador nuevo y la creación del cliente (HTTP 200). Una sola confirmación con recogida gratuita en Belleza Vedado y Moda Malecón creó dos pedidos por un total de 31 USD. Mis pedidos mostró ambas tiendas. El seguimiento y la consulta de comprobantes respondieron HTTP 200 para ambos pedidos.
- La consulta inicial estaba vacía. El piloto terminó sin transferencia de dinero. La prueba posterior con imágenes de comprobantes figura en AG-73.
- Tras verificar por SHA-256 el respaldo de 25 archivos, guardé los cambios con `git stash push --include-untracked` y actualicé la copia principal con `git merge --ff-only --no-overwrite-ignore origin/main` de `9216a87` a `a1ef3e7`. Recuperé los perfiles locales de EAS y conservé las versiones de AG-77 integradas en main.

## 2026-12-12 — AG-96 · Perfiles de EAS en Git

- Comparé los 25 archivos con main. AG-77 ya incluye las mejoras visuales y de ubicación con sus dependencias. La confirmación de borrado usa el campo correcto, `section.name`. Las notas de AG-72 se recuperaron en `a1002e9`.
- En `9ab0f89` versioné los dos `eas.json` con el perfil mínimo `production` para gestionar credenciales. Validé ambos con `@expo/eas-json`, Prettier y una comparación del JSON de origin/main con el respaldo. Monorepo checks 48909561028 terminó en verde.

## 12 dic 2026 · Codex · AG-95, entrega A parcial

- Inicio limpio en main 7759c6e, reserva 0971f04. El enlace compartido de ChatGPT no devolvió mensajes legibles. Se trabajó con el plan adjunto. Expo 54.0.38, React Native 0.81.5, expo-updates 29.0.20 y expo-network 8.0.8. Se usó Corepack pnpm 10.34.9 con las versiones indicadas por bundledNativeModules del SDK. Android generado por prebuild, fuera de Git.
- a244377, df89967, 2e8de80. [Comandos y operación](./design/AG-95-piloto.md). Sin migraciones. Se preservó el mantenimiento de AG-44. Aviso público por app y plataforma en la API con validación estricta, ETag y caché en el cliente. Probé con Node el handler y el verificador de manifiestos. Pasaron ESLint, Prettier, typecheck del paquete y las dos pruebas de Node. La huella cambió al corregir la ruta del certificado de Negocio y la publicación se bloqueó. Se repitieron ambas exportaciones en serie tras fijar los ajustes. En el VPS Docker no tenía redes libres. El contenedor usa red host con escucha fija en 127.0.0.1:19295 y montajes de solo lectura. Claves de prueba fuera del contenedor. Los orígenes .invalid requieren el verificador local.
- Tienda runtime `4d7f365f3f7d1ae296f6f580e5c843309be40975`, actualización `4e8d954b-550a-460e-98d3-60cc1acaeb07` → `9181a6eb-3d61-4733-a16e-2d28dc1a3068` al incorporar Preferencias. 5 410 751 bytes con 30 recursos. Negocio runtime `2209a0bd2b9f72ef14de6cfd76260c56baa3f1ce`, `3ae8e334-0a24-444c-a15c-51ae8843fb0c` → `5561a70d-4693-4063-895d-f5a1cdf6ff4b`. 6 384 570 bytes con 30 recursos. Firma y hashes verificados sobre HTTP local, 204 al repetir. En copia restaurada se promovieron los paquetes y se recuperó la versión anterior con ID nuevo en ambas apps. Copia local, falta respaldo externo.
- Pendiente de revisión cruzada y Android. ADB sin dispositivos, sin KVM y 9,1 GiB libres en el VPS. Falta comprobar APK de transición, configuración comercial de extremo a extremo, control de acceso al piloto, compatibilidad del runtime de los dos canales, recuperación nativa y experiencia offline. Política de versiones firmada, personalización por tienda, temas, constructor, telemetría y actualizador Android siguen abiertos. El experimento Zstandard solo se ejecutó en Linux.

## 12 dic 2026 · AG-95 · Piloto Android publicado

Con autorización de Ernesto se añadió updates.eav-labs.com al túnel tras guardar una copia privada y preservar las rutas existentes. Servicio de lectura en 127.0.0.1:19296, separado de la prueba local. [Operación del piloto](./design/AG-95-piloto.md). Las descargas privadas caducan el 19 dic a las 02:39 UTC. Las APK estables siguen intactas. Las piloto usan la API comercial y la firma Android existente.

| APK ARM64 | SHA-256 de la descarga | Actualización firmada |
| --- | --- | --- |
| Tienda 1.6.3 (14) | `62c77a790104c1f66707d089494ed7f5b9c5e775cce686537188b966bb78808b` | `95804843-9ce1-47e5-bbe5-5099a72bd65b` |
| Negocio 1.4.3 (13) | `427fb7a596b40702c6739cd3a87f66b56a5017fb945faa1f8b96a7a0d722ac59` | `092e3b3b-d42f-44cc-86db-7bbca7bf51d4` |

Se descartó una exportación con configuración en caché. 87e3254 limpia Metro y valida la configuración antes de firmar. [CI correcto](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/48927032866). Verificados por HTTPS los hashes de ambas APK, las descargas parciales, la configuración revisión 2 y su ETag, el aislamiento entre apps, las firmas de los manifiestos, los 30 recursos por app y la respuesta 204 al estar al día. Copia local de datos verificada, directorios Android originales restaurados y swap temporal retirado. Quedan 6,9 GB libres en el VPS.

Pendientes revisión cruzada y prueba física de instalación, apertura por Wi-Fi, reinicio con «Actualización piloto instalada» en preferencias y arranque sin conexión. Sin dispositivo ADB ni KVM. Reservar códigos superiores a 14 y 13 respectivamente para volver al canal estable sin desinstalar.

## 12 dic 2026 · AG-95 · Consultas del móvil

Ernesto confirma que instaló las dos APK. La prueba anterior omitía la consulta que añade UpdateNotice. Reproducido 404 con config?appId=buyer&schemaVersion=1&platform=android y su equivalente business. aadf83c valida esos tres parámetros y conserva la ruta de diagnóstico. El piloto registra solo app, recurso (config o manifest) y estado para estas solicitudes, omitiendo 304. 59120a6 acepta la etiqueta débil devuelta por el proxy.

Tras reiniciar únicamente el contenedor piloto, ambas consultas por HTTPS devuelven 200, 304 con la etiqueta recibida y 404 al cruzar aplicaciones. Manifiestos multipart iguales a los firmados y 204 al indicar la versión vigente. Pasaron node --test apps/update-server/*.test.mjs, ESLint y Prettier. Esas consultas fueron sintéticas. Pendientes confirmación en el teléfono del indicador de actualización descargada, apertura sin red y revisión cruzada.

## 12 dic 2026 · AG-95 · Red de descarga

2c0df6d y ad8190f. El piloto permite datos móviles y Wi-Fi por defecto si no había elección explícita. Conserva desactivación y Wi-Fi explícito. La primera descarga aún exige Wi-Fi. Se corrigió la resolución de preferencias de Android igualando la extensión del componente de respaldo. Se descartó la exportación de Tienda sin selector y se añadió la comprobación al proceso. Para reproducir la huella se requiere cargar el entorno Firebase de cada APK.

Tienda 479941bf-9e37-4ff6-8b5d-69a56908c96e (5415828 bytes) y Negocio d161d64a-0b59-49c2-ac50-e063d8adb374 (6389507 bytes). Configuración revisión 3 sin aviso fijo. Pasaron typecheck de app-updates, lint, formato y las cuatro pruebas de apps/update-server. Verificados por HTTPS manifiestos firmados, 30 recursos por app, caché y aislamiento. Quedan revisión cruzada, confirmar el selector en Android y probar otra publicación con datos móviles.

## 12 dic 2026 · AG-68 y AG-95 · Registro intermitente

838911b distingue permisos, Firebase, Expo y API. Reutiliza el registro de Expo en SecureStore hasta siete días si proyecto y token Android coinciden. La API sigue verificando la sesión. Prueba de caché, tipos de features-notifications (tras restablecer el enlace local de expo-location ya instalado), ESLint y pruebas del servidor correctas. 9c9a264 registra origen APK u OTA y transferencias grandes sin identificadores. Reiniciado solo el piloto.

Publicación piloto firmada y verificada por HTTPS en ambas apps con 30 recursos por app. Tienda a65094e8-cbe7-478d-aa14-458849ab1157, Negocio ec2e2620-c692-482e-bcaa-d8c2ff584a04. Tienda consultó desde APK a las 05:59 UTC y desde la OTA vigente a las 06:01:30 (204). PostgreSQL en lectura confirmó renovación de Tienda a las 06:01:40 y un registro Android activo por app. No identifica la red del dispositivo ni demuestra recepción de push. Pendientes contraste sin VPN, reinicio de Negocio y revisión cruzada. Sin envíos de prueba.

## 12 dic 2026 · AG-97 · Navegación, ajustes y carrito

45818fb en main. Versión nativa en los menús y preferencias, selector de red sin identificadores técnicos, separación en Avisos y un único encabezado móvil para datos, direcciones y listados. Avisos transitorios mediante ui-native y Sonner en el carrito de Catálogo. Ficha rápida desde el carrito y confirmación de alta con acceso al carrito. Se documentó la convención en AGENTS.md. Queda extenderla a pantallas ajenas al alcance revisado.

TypeScript de app-updates, buyer-experience, features-notifications, ui-native y storefront-web, ESLint, formato, lockfile congelado, 13 pruebas de Catálogo y 4 del servidor de actualizaciones correctos. Chromium con componentes React Native Web y datos simulados a 320 y 390 px en claro y oscuro. Se comprobó cambiar la preferencia, mostrar el toast, abrir el producto, aumentar cantidad sin abrirlo y retirar. Sin compra real.

Piloto Android firmado y verificado por HTTPS con 30 recursos por app. Tienda 58a8259b-a13b-4190-aaf4-478f351ec691 y Negocio 663f5138-623e-4c70-afa5-1d936bd93987. Sin reemplazar APK estables ni desplegar webs. Pendientes revisión cruzada, validación en el teléfono y despliegue web.

## 12 dic 2026 · AG-98 · Direcciones, avisos y catálogo

El gateway comprador de producción admite el prefijo cuaddr_ de Medusa y conserva caddr_ (47bf9fd). Copia previa en ag98-gw-sbsa56yu. OPTIONS local y público devolvió 204 para editar y borrar, 403 para PUT y 404 para un prefijo ajeno. No se cambiaron direcciones de clientes. Queda probar Hacer principal desde el teléfono y confirmar la selección al volver a abrir la lista.

78420f7 integra avisos compactos, interruptores y totales con la paleta de la app, confirmaciones y mensajes de direcciones, selección y desplazamiento del menú, categorías plegables, filtros laterales y mejoras en la ficha, las tiendas y la ayuda de CUP. TypeScript en buyer-experience, features-notifications y ui-native, ESLint y formato correctos. En Chromium se probaron componentes aislados con datos de ejemplo a 320 px en claro y 390 px en oscuro. Se comprobó cambiar categoría en el panel y cerrarlo desde fuera, así como cerrar la ayuda por desplazamiento y pulsación exterior.

Actualizaciones firmadas del piloto Android verificadas por HTTPS con 30 recursos por app. Tienda e3779f98-7520-4430-a604-bd618a9de5c7 y Negocio 77442c3a-f871-4575-91f5-ca24ebf11d26. Sin reemplazar APK ni desplegar frontales web. Pendientes revisión cruzada y validación nativa del menú, títulos, animación y direcciones.

## 12 dic 2026 · AG-99 · Actualizaciones obligatorias

f017588 incorpora pantalla de bloqueo Android, mínimos independientes de APK y OTA, política en el piloto y en mobile-config y comando de simulación, aplicación y retirada. No se desplegó ni se cambió la política del VPS. Distribuir el cliente primero como opcional. Las versiones anteriores no interpretan el bloqueo.

Pasaron node --test apps/update-server/*.test.mjs (8), ESLint y formato de los cambios y tsc de app-updates y de la ruta mobile-config. Simulación sin escritura en ambos manifiestos publicados. Chromium con datos simulados a 320 y 390 px en ambos temas, incluidos fallo de descarga y reintento. El typecheck completo de commerce-api falló por dependencias locales de Medusa ausentes durante la compilación de módulos. Pendientes CI, revisión cruzada y validación nativa antes de activar una restricción.

## 12 dic 2026 · AG-99 · Publicación opcional en Android

Con autorización de Ernesto se actualizó el servidor del piloto y se publicaron las OTA de f017588. Copia privada previa ag99-AcfiYJZK. El contenedor del piloto quedó saludable con la huella SHA-256 del código de main. No se modificaron las políticas ni se activaron mínimos. GET por HTTPS respondió 200 y la revalidación con ETag devolvió 304 en ambas apps. Se conserva la revisión 3 con OTA habilitada y sin required.

Tienda 48eed4a8-f078-4f20-9952-abcd6243228a y Negocio c31c905c-50c7-423b-9f47-3326810bfe2f. Se comprobaron los textos y la compatibilidad de cada paquete antes de promoverlo y se verificaron firma e integridad de 30 recursos por app por HTTPS. Pasaron las ocho pruebas de node --test apps/update-server/*.test.mjs y la comprobación de tipos en GitHub Actions (48946270240). No se reemplazaron las APK ni se desplegaron webs o Medusa. Las apps usan el servidor del piloto y la configuración independiente de Medusa sigue deshabilitada.

Pendientes revisión cruzada y prueba en Android de ambos bloqueos y su retirada en un canal aislado. Antes de exigir un mínimo hay que distribuir AG-99 a los dispositivos, incluidas las futuras APK. Las versiones anteriores no interpretan la regla.

## 12 dic 2026 · codex · AG-101 · Primera pasada de Tienda

Reserva 437c773. Pixel 9 Pro XL API 36 x86_64, 1344 × 2992, 480 dpi. APK de 22e556d, SHA-256 e595130637f5c53aee76296d0b8e8b49e945e2e8c7d868f649a66be70aca7b24 cotejado con el VPS. Verificada con aapt2 dump badging y apksigner verify. adb install -r actualizó 1.5.4 a 1.6.3 (14). Al inicio Android mostró que la IU del sistema no respondía. Tras elegir Esperar se pudo navegar. Sin sesión de comprador. Carrito conservado con un artículo, ficha rápida y Atrás sin cambiar cantidades. Menú 1.6.3, precios USD/CUP, 38 productos, Audio 2, filtros por debajo de la barra de estado. Favoritos vacío y acceso a tiendas seguidas. Desde Tiendas → AgeStyles (15 productos), tanto la flecha como Atrás regresan al catálogo general, saltándose el directorio.

AG-102 reproducida dos veces en claro. Abrir al 100 %, ejecutar adb shell settings put system font_scale 1.3 y esperar a que recargue. Se cortan aviso, marca, Destacados, Agregar, Filtros, categorías, pestañas y botones de filtros. Tras am force-stop y am start al 130 % se leen completos. Se restauraron 1.0 y el tema oscuro. Capturas privadas en el PC. Sin pedidos, pagos, altas ni cambios comerciales.

## 12 dic 2026 · codex · AG-100 · APK x86_64 listas para el PC

Se generaron desde 22e556d con Expo y Gradle assembleRelease, se firmaron con la identidad anterior y se comprobaron con apksigner, aapt y zipalign. Solo x86_64. Se verificaron Firebase, Expo, la API comercial, los textos de AG-98/99 y la configuración aislada de localhost. Se restauraron los dos directorios Android previos. Los cambios posteriores hasta 3bd4032 son documentación.

- Tienda 1.6.3 (14) · SHA-256 e595130637f5c53aee76296d0b8e8b49e945e2e8c7d868f649a66be70aca7b24. Coincide con AG-101.
- Negocio 1.4.3 (13) · SHA-256 a56a79be582f7641465c469c809cbe42427195a41bf2b7a2c6d082e31f12d4a8.
- ZIP privado del VPS en ~/proyectos/agestyles-auditoria-android-20261213.zip · SHA-256 efe743db1e079de50a0b12aba4038f990fad0d868de6ca205139c3bee224db9c. Incluye ambas APK, sumas, guía e instalador PowerShell sin desinstalación. Comprobada integridad del ZIP. PowerShell pendiente de ejecutar en Windows.

[Conexión y casos](./design/AG-100-auditoria-android.md). Se probó el servidor HTTPS local de QA en el VPS y se detuvo. Ambas huellas reciben 204 sin actualizaciones, reglas desactivadas. No se modificaron producción, las descargas públicas ni el piloto de teléfonos. Quedan la prueba de Negocio y el ensayo de OTA y bloqueo en el PC bajo AG-101. El hallazgo AG-102 sigue abierto.

## 12 dic 2026 · codex · AG-101 · Primera pasada de Negocio

Continuación de 3bd4032. Negocio 1.4.3 (13) de 22e556d, x86_64. SHA-256 a56a79be582f7641465c469c809cbe42427195a41bf2b7a2c6d082e31f12d4a8 cotejado con la entrega de AG-100. aapt2 dump badging, apksigner verify y adb install -r sobre 1.4.2 correctos. Sin sesión activa. Probados acceso, entrada al alta de tienda, Atrás y pantalla de recuperación sin enviar formularios. AG-102 también afecta a Negocio al pasar en caliente de 1.0 a 1.3 en claro. Se recortan etiquetas, Continuar, enlace de recuperación y texto de permisos. En arranque en frío a 1.3 en oscuro se ven completos.

Restaurados y verificados en Pixel font_scale 1.0, modo nocturno no y DNS privado por nombre. dumpsys package confirmó ambas versiones. Pendientes cuentas autorizadas para las pantallas privadas y pruebas de actualizaciones y mínimos en preview. Sin cambios de código, políticas, despliegues ni escrituras comerciales.

## 12 dic 2026 · codex · AG-101 · Acceso a Negocio en Pixel

Tras restaurar el DNS privado estricto del Pixel, Android dejó de resolver la API y Google. adb shell ping informó de host desconocido y logcat mostró UnknownHostException. Con adb shell settings put global private_dns_mode opportunistic volvieron a resolverse los dominios. Al reintentar con el formulario ya rellenado se abrió Resumen. Verificado con uiautomator en Negocio 1.4.3. Se dejó el Pixel con DNS privado automático y la sesión abierta. Sin cambios en la aplicación ni en el servidor.

## 12 dic 2026 · codex · AG-101 · Sesión de Tienda

Acceso correcto en Tienda 1.6.3 con la cuenta autorizada para ambas apps. Tras adb shell am force-stop y am start se verificó con uiautomator que Mi cuenta mantiene la sesión. Ver todos los pedidos abrió Mis pedidos con el estado vacío. Sin crear pedidos ni editar datos.

## 12 dic 2026 · codex · AG-101/102/103/104 · Android en claro y oscuro

Revisión de las 91 rutas de Expo Router de Tienda, Negocio y compra integrada en el Pixel API 36. Tres estados adicionales dan 94 pares privados. Ver [informe y limitaciones](./design/AG-103-auditoria-visual-android.md). Evidencia fuera del repositorio. No compartir la galería sin retirar los datos personales.

- 9aaf55c reserva la tarea. 78f1a7e corrige enlaces de confirmación y compra vacía. Durante la auditoría del binario original el enlace a un recibo de prueba hizo que Tienda sustituyera la referencia local al carrito que tenía un artículo. No se repuso sin autorización y se desconoce el estado de la referencia anterior en el servidor. No se pagó ni realizó pedido alguno. Pendiente revisión cruzada de confirmaciones.
- 898e2f1 ajusta controles, navegación, temas y movimiento. cf55b93 separa la acción de compra vacía y estabiliza la cabecera de producto. 463f83d y 4cd399f corrigen la pista recortada del municipio y limpian importaciones.
- pnpm exec tsc --noEmit por proyecto, eslint --max-warnings=0 y prettier --check de los archivos TS/TSX modificados, node packages/design-tokens/test/colors.test.mjs y node --experimental-strip-types --test sobre buyer-experience y features-buyer. Pasan los tipos, contraste de tokens y 13 pruebas. CI 48994918582 y 48995882512 correctas.
- ADB am start, screencap, uiautomator, screenrecord, dumpsys gfxinfo y activity exit-info. Cambios temporales de tema, escala de fuente y transición. El carrusel se detiene al reducir movimiento. Los tirones del menú y las pestañas impiden aprobar la fluidez. AG-102 sigue reproducible al aumentar el texto en caliente. AG-104 recoge un cierre nativo de Negocio durante el registro de un selector. Los tres arranques siguientes de control abrieron la app.
- Exportaciones de QA con tools/scripts/updates-preview.mjs, huellas originales y firma privada de pruebas. Primera pareja Tienda 0d8d0b55-b175-46e6-9755-f1b0171bdd00 y Negocio a76a38b0-18cd-48ce-b340-a8f0eb6f31df. Segunda pareja c4c6683e-e7b1-4c77-9209-2657359cff46 y cfd28d6d-23fc-49de-9a18-2fdf9ae0fba2. Descargas verificadas en el emulador. Sin despliegue al piloto ni a producción.
- Última OTA privada de Negocio 45bdca4f-1623-45b4-889a-7bf4cb3f5a66. Editor abierto desde una tienda en ambos temas, con «Buscar» completo y sin guardar. Galería local verificada con 188 imágenes y comprobación de sintaxis de JavaScript. Revisión final de configuración 5 en Tienda y 7 en Negocio con otaEnabled false y sin mínimos. Servidor privado detenido y reenvío eliminado.

## 12 dic 2026 · codex · AG-105 · Equipo y Análisis

Reserva a180d69. Cambios 60cd009, 32084a0 y c51c2e5 en main. Cabecera compartida entre pestañas, pila y Administración de Negocio, ajustes de permisos, indicadores de venta, teclado, estados vacíos y carga progresiva de ofertas. Eliminado el selector nativo sin uso y registrada una reinicialización de métricas en la recreación de MainActivity de las dos apps. [Medición e incidencias](./design/AG-103-auditoria-visual-android.md).

- pnpm install filtrado con --frozen-lockfile --offline --ignore-scripts, TypeScript en ambas apps y buyer-experience, ESLint sin avisos, Prettier, contraste de tokens y 13 pruebas del comprador correctos. CI 49060623642 correcta. Pruebas comerciales solo sobre datos desechables.
- Actualizaciones de interfaz firmadas de Negocio en preview 9a976f3b-1095-4236-bfae-f24c822169ea y 84946b7a-b9ce-4cee-99b6-d471b1a5264a. Se reintentaron descargas por tiempo de espera hasta DownloadComplete. Última revisión 13 desactivada, sin mínimos. Retirado adb reverse y cerrado el túnel. Sin publicar a usuarios.
- adb wm density, cmd uimode night, screencap, logcat y dumpsys gfxinfo en emulator-5554. Comparación de bordes e iconos en seis pares. Se restauró densidad física, sistema claro y fuente 1.0. Capturas privadas fuera de Git.
- expo prebuild --platform android --no-install en Windows con tar 7 temporal para resolver la incompatibilidad del extractor con tar 8. Sin modificar dependencias instaladas. expo-modules-autolinking react-native-config --platform android verificó nueve módulos nativos y ausencia del picker en ambas apps. La precompilación advierte que falta expo-system-ui. Los cambios nativos requieren nueva APK. Gradle 8.13 sin conexión carecía del compilador Kotlin y se canceló el intento alternativo al estar disponible Gradle 8.14.3. La compilación x86_64 de Negocio aún espera descargas de Gradle. No se ha validado el cierre ni el cambio de letra con un binario nuevo.

## 13 dic 2026 · codex · AG-106 · Jerarquía y navegación en Negocio

503f129 en main. Resumen integra actividad y tienda, atajos según permisos y avisos agrupados. Análisis reúne el importe por canal y la gráfica con selección diaria. Equipo muestra primero los miembros, búsqueda sin tildes entre los datos cargados, invitación desplegable en móvil y directorio junto al formulario si hay espacio. El listado mantiene el límite de 50 miembros y lo indica al alcanzarlo.

[Galería de 34 capturas](./design/AG-106/README.md) con pantallas React Native Web aisladas en Chromium a 320, 390 y 1120 px. Sesión, datos y navegación simulados, sin escrituras. Se probaron enlaces de Resumen, selección de día por flechas y clic (corregido offsetX), búsqueda, permisos e invitación. Tipo de rutas Expo regenerado en la caché local de Negocio, que estaba desfasada. Pasaron tsc --noEmit -p apps/business-app, ESLint sin avisos sobre los tres archivos, formato, nueve pruebas de Negocio y contraste de tokens. Sin publicación ni pruebas nativas. AG-102/104 y la fluidez de AG-105 requieren revisión Android con APK actualizada.

## 13 dic 2026 · AG-106 · Resumen sin lazo

Retirados el dibujo y la reserva de espacio de la cabecera de tienda. Se actualizaron las cinco capturas de Resumen con Chromium y datos simulados. Sin desbordamiento a 320, 390 y 1120 px. Navegación a Análisis y Pedidos comprobada a 390 px en ambos temas. ESLint y Prettier correctos. Sin despliegue.

## AG-107 · Negocio y portada de Tienda · Codex

Productos, Pedidos e Inventario comparten filtros con recuentos sobre los datos cargados. Productos e Inventario respetan la búsqueda. Pedidos limita las etapas a la página actual. Se resaltan existencias bajas o agotadas por almacén sin equiparar datos ausentes a cero. Tienda separa imagen, mensaje y controles en el carrusel. La portada sin campañas permite abrir el catálogo o el producto.

[50 capturas comparativas](./design/AG-107/README.md) en Chromium a 320 px en claro y a 390 y 1120 px en ambos temas. Se comprobaron la búsqueda por SKU, los filtros de estado, entrega y existencias, el segundo anuncio y los dos destinos de la portada alternativa con navegación simulada. Pasaron TypeScript de Negocio y buyer-experience, ESLint y Prettier de los archivos TSX afectados, las 9 pruebas de Negocio y el contraste de tokens. Quedan la validación en dispositivo y la publicación. Sin cambios en la API, los permisos o producción.

## AG-107 · Carrusel original de Tienda · Codex

Se recuperó únicamente HomeCarousel desde `b8dc944`. La galería identifica la versión elegida. Se mantienen los filtros de Negocio y la portada sin campañas de `b656d38`. En Chromium aislado, `cmp` confirmó que las cinco capturas coinciden byte por byte con las de «Antes». Playwright verificó la navegación al segundo anuncio y su apertura en ambos temas a 390 px. Pasaron ESLint, Prettier y `git diff --exit-code b8dc944` sobre el componente. Sin despliegue.

## AG-107 · Carrusel intermedio · Codex

Se mantuvo la foto a fondo completo con un degradado azul orientado según el ancho, controles agrupados y altura adaptable. [Comparativa de las tres versiones](./design/AG-107/README.md#portada). Playwright en Chromium aislado con datos simulados a 320, 390 y 1120 px, navegación al segundo anuncio y apertura en ambos temas a 390 px. A 320 px con letra simulada al 160 % el texto largo se trunca a dos líneas por campo y el botón se adapta. Pasaron ESLint, Prettier, TypeScript de buyer-experience y git diff --check. Pendiente comprobar experimental_backgroundImage y escalado en Android. Sin despliegue.

## AG-108 · Recorrido de compra y propuestas de Compartir · Codex

Tienda compartida por comprador y modo Comprar de Negocio. Se ajustaron tarjetas de catálogo, elección de oferta, carrito y cupón, etapas y resumen de pago, historial y detalle de compra. Se unificaron los totales y el formato español con código de moneda. El cálculo y la selección de divisa se mantienen. [Galería](./design/AG-108/README.md) con 50 capturas comparativas y 12 simulaciones del botón de compartir. La posición sigue pendiente de elección.

Chromium aislado a 320, 390 y 1120 px. A 390 px en ambos temas se probaron la confirmación de agregar, la selección de otra oferta y su precio, el incremento de cantidad, la navegación al pago, el regreso y la apertura del pedido con servicios simulados. A 320 px se corrigió el recorte de Aplicar. Pasaron ESLint, Prettier, TypeScript de buyer-experience, las dos pruebas de confirmación de compra, comprobaciones de formato USD, CUP y EUR y git diff --check. Sin compras reales ni despliegue. Pendiente comprobar las apps nativas.

## AG-108 · Compartir junto al título · Codex

Aplicada la opción B en el bloque compartido de ProductDetail. Se retiró el enlace debajo de las tiendas. [Galería actualizada](./design/AG-108/README.md#compartir). En Chromium con servicios simulados se verificó un único botón de 44 px, precio al cambiar de tienda, enlace y texto enviados a las interfaces simuladas de compartir y copiar. Las cuatro vistas a 390 px coinciden con la propuesta B según cmp. Se comprobó el título largo a 320 px y el bloque a 1120 px. Pasaron ESLint y TypeScript de buyer-experience. Sin validación nativa ni despliegue.

## AG-109 · Cuenta, favoritos y tiendas · Codex

En Mi cuenta se comparte la identidad entre anchos, se agrupan los accesos móviles y se diferencia un error al cargar pedidos de una lista vacía. Favoritos muestra las cantidades guardadas y separa el seguimiento de los avisos. El perfil comercial admite tiendas con o sin portada y permite desplegar los datos de contacto.

[56 capturas](./design/AG-109/README.md) en Chromium con servicios simulados. A 390 px en ambos temas se probaron datos, direcciones, pedidos, preferencias, acceso, reintento tras fallo de pedidos, cambio de pestaña, navegación a la tienda, seguimiento, interruptor de avisos y apertura y cierre de información. Comparativas adicionales a 320 y 1120 px. Pasaron ESLint, Prettier, TypeScript de buyer-experience, las 13 pruebas de buyer-experience y features-buyer, contraste de tokens y git diff --check. Sin acciones reales sobre cuentas, entregas push ni despliegue. Queda validar Android.

## AG-110 · Recorrido de Tienda y perfil comercial · Codex

En `e53fe54` se reorganizaron el perfil público de tienda, el directorio, el comparador, el acceso, la cuenta, la navegación, los avisos, la entrega, las confirmaciones y el seguimiento por tienda. Se comparten los cambios con el modo Comprar de Negocio. También se tradujeron estados de pago pendientes.

[Galería de 75 capturas](./design/AG-110/README.md) con vistas aisladas de React Native Web en Chromium y datos simulados a 320, 390 y 1120 px. A 390 px se incluyen ambos temas. Se abrió, cerró y volvió a abrir la información comercial y se añadió un segundo producto al comparador. Las capturas permitieron corregir la carga del tema en Datos personales y el corte de la segunda columna a 320 px.

Pasaron Prettier, ESLint, `tsc --noEmit` de buyer-experience y features-notifications, `node --test packages/buyer-experience/test/*.test.ts packages/features-buyer/test/*.test.ts` (14 pruebas), `node packages/design-tokens/test/colors.test.mjs` y `git diff --check`. Una ejecución interrumpida de las comprobaciones estáticas se repitió correctamente. Pendientes las pruebas en dispositivos, la integración con servicios reales y la revisión de los estados indicados en la galería. Sin despliegue ni compilación de APK.

## AG-111 · Negocio y Administración · Codex

En `3024c88` se unificaron los campos de 29 formularios y componentes, los encabezados de sección, la navegación y los directorios. Se renovaron el acceso, Más, el asistente de tienda y el resumen administrativo. El informe compara ventas por moneda y omite la clasificación de tiendas cuando la API agrega divisas diferentes en el mismo período. No se modificaron la API, las reglas de cobro ni el punto de venta.

[83 capturas de Chromium](./design/AG-111/README.md) con datos ficticios. Comparativas de diez pantallas a 320, 390 y 1120 px, con ambos temas a 390 px. Se corrigió el solapamiento del buscador a 320 px. Se comprobaron los filtros, el formulario de invitación, el panel de permisos y su cierre con Escape, el asistente, el menú y las tendencias de dos monedas. Pasaron Prettier, ESLint, `tsc --noEmit -p apps/business-app`, las nueve pruebas de `node --test test/*.test.mjs` en Negocio, `node packages/design-tokens/test/colors.test.mjs` y `git diff --check`. Quedan pendientes las pruebas de integración y Android. Sin despliegue ni nuevas APK.

## AG-112 · Publicación de AG-110 y AG-111

El primer despliegue web sirvió archivos correctos por HTTPS pero dejó ambas páginas en blanco por React 19.1.0 y React DOM 19.3.1 (error 527). Se restauraron ambas imágenes anteriores y se verificó la recuperación. En de1f940 Metro resuelve React y React DOM desde cada app web. Prettier, ESLint y diff sin errores. Se repitieron las exportaciones de producción, la carga en Chromium antes de publicar y la comprobación en contenedores temporales.

Tras el segundo despliegue ambos servicios están saludables. El JavaScript público coincide byte a byte con los archivos locales, Tienda e164734f41e35691e865221a56e688f0 y Negocio 2c754849ee2b023306254109cbae4e02. [Capturas de producción](design/AG-112/README.md). Chromium sin sesión cargó portada, categorías y fotos, y el formulario de Negocio sin excepciones. No se validaron sesiones existentes ni navegación autenticada. Se conservan las imágenes pre-ag112 para reversión.

Se publicó el JS de 4226bd7 para el piloto Android en una copia aislada con configuración nativa, manifiestos de dependencias y lock de f017588 para conservar el runtime instalado. Se comprobó la huella y se verificaron por HTTPS las firmas, los 30 recursos por app y la respuesta para clientes actualizados.

- Tienda 1.6.3 (14) · 42a0f5c3-7160-47fe-981c-9a1dea1887ff
- Negocio 1.4.3 (13) · de7c4206-7b9f-45e7-873d-0326c2e42a77

Políticas opcionales intactas. Sin cambios de API, APK o POS. Falta validar en móvil y compilar nuevas APK para los cambios nativos de métricas. Revisión cruzada pendiente.

## AG-113 · Navegación y actualización en Tienda

La pestaña activa usa un indicador superior. Se conserva el contenido de cada portada al refrescar, se espera al ancho del carrusel antes de montar las diapositivas y se pausa el avance automático durante el refresco. El menú reúne moneda y tema y anima las categorías en ambos niveles. [Comparativa y pruebas](design/AG-113/README.md). Pendiente elegir menú y comprobar en Android. Sin despliegue.

### AG-113 · Elección B+C

Se incorporaron los cuatro accesos y el tema en cabecera de B junto al panel lateral de C en la experiencia compartida de compra. Se mantienen los grupos desplegables, la búsqueda y el acceso de vuelta a Negocio. [Capturas y pruebas de Chromium](design/AG-113/README.md). Pasaron tipos, ESLint, Prettier y las tres pruebas de buyer-experience. Falta publicar y probar en Android.

### AG-113 · Ancho del menú y pie de preferencias

El panel frontal ocupa el 80 % hasta 320 px, también en Categorías. Se eliminó el margen horizontal duplicado. Moneda y versión quedan al pie con desplazamiento en pantallas bajas. [Mediciones y capturas](design/AG-113/README.md). Sin despliegue. Pendiente Android físico.

## AG-113 y AG-114 · Publicación

Web de Tienda y Negocio en d5f4a63. Se comparó cada JS público con su exportación (7613ffb7417364b5d72acba0067e1a4a y 60d1e2d6ddb64b8ee9a4a8d2167fe990). Chromium a 390 y 1280 px confirmó un único enlace APK por web, la URL propia y su versión. Las dos descargas completas por curl coincidieron con los SHA-256 publicados (Tienda 1.6.1 y Negocio 1.4.1). En Tienda se abrió y cerró el menú y se volvió desde Categorías, ambos a 312 px sobre 390. [Capturas públicas](design/AG-114/README.md). Tipos de buyer-experience y business-app y ESLint correctos. Reversión con las imágenes pre-ag114 o pre-ag113.

OTA opcional de 43cabc1, conservando configuración nativa de f017588 como en AG-112. Tienda 1.6.3 recibió en el canal piloto 0173a9bc-275b-41c7-aa0b-09ee8394d3e5 y Negocio 1.4.3 f3e5edb2-66ed-4b9c-9903-4d52fb024ba6. Verificadas huellas, firmas públicas, 30 recursos por app y respuesta al cliente actualizado. Las políticas permanecen idénticas. Sin nuevas APK. Pendiente comprobar actualización, sesión y gesto de refresco en Android físico. AG-114 afecta solo a las webs.

## AG-115 · Espacio en el VPS (13 dic 2026 UTC)

Ernesto informó 4,7 GB libres (98 % ocupado). Se reclamaron AG-115 a AG-119 en `631fb7f`. Se intentó la lectura `df -hP /; df -iP /` por SSH verificado, pero Cloudflare Access pidió iniciar sesión antes de llegar al host. Tienda, Negocio, Descargas y `updates.eav-labs.com/healthz` devolvieron HTTP 200; eso no verifica espacio. Descargas mantiene Tienda 1.6.1 y Negocio 1.4.1 ARM64 y sus respectivas APK públicas x86_64. Se dejó el [inventario seguro y exclusiones](runbooks/AG-115-espacio-vps.md), `c39200b`. No hubo cambios en el VPS, copias, imágenes, releases, ni políticas OTA. No se prepararán builds pesadas en este VPS mientras no se mida margen recuperado.

## AG-116 a AG-119 · Estabilización en ramas aisladas (13 dic 2026 UTC)

- **AG-116:** `8dc0c45`; pulso compartido de veinte esqueletos, animaciones decorativas sin reservar interacción y montaje inicial del menú de Negocio. Dos pruebas de Node, comprobación Bash y ADB simulado. No confundir con verificación de recortes, Scudo, tiempo de fotograma o continuidad en Android real. La rama combinada con AG-117 verifica primero en API 36 x86_64.
- **AG-117:** `dc6105c`; siete pruebas locales con servidor HTTP y claves desechables: mínimo, corte, retirada por revisión superior y reversión firmada. [Compilación y ensayo aislado de Android](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49090740632) con AG-116, `f425271`, firma efímera y versiones de laboratorio 1.7.0-lab / 1.5.0-lab. No es un binario ARM64 firmado para Descargas ni un mínimo activo.
- **AG-118:** [CI aislada](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49090573862), `50191d7` inicial. Pruebas de handlers y ocho archivos unitarios; las guardas bloquean comprobantes si la cancelación ya está persistida. Revisión cruzada: falta resolver carreras cancelación/verificación y verify/reject, repetición idempotente y disposición de comprobantes pendientes. No integrar las reglas de negocio aún ni afirmar recorrido Android/pago conciliado/push reales.
- **AG-119:** `4411ef9` en la rama lab, contrato y pruebas puras de recepción parcial, idempotencia, aislamiento, redondeo y costo/margen provisional. Ocho pruebas de Node, incluidas 1.000 combinaciones de redondeo. La política contable queda por confirmar antes de una integración real. Sin migraciones, activación de nuevos módulos ni POS.

## 2026-12-13 12:56 UTC · AG-118 · Cuba real en laboratorio HTTP, no Android

Rama de QA `qa/ag-118-cu-http-20261213`, commit `95d69077b36ecf694d06cf09d1d48eb327daf44d`. [GitHub Actions 49111850157](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49111850157/job/151073207100) concluyó correctamente. No integrar el workflow efímero en main. La configuración española sigue intacta: únicamente se adaptaron fixtures en la copia de trabajo del runner, después de ejecutar `node --test apps/commerce-api/scripts/verify-android-{commerce-lab,cuba-profile}.test.mjs`. Build local sin publicar; PostgreSQL 17 nuevo, Redis vacío y API compartieron un espacio de red Docker sin salida externa ni puertos publicados. Medusa 2.22.3 / Mercur 2.4.1 vía rutas existentes, sin modificar sus núcleos.

- `verify-android-commerce-lab.mjs`: CU/USD única, Meridian con dos vendedores visibles y stock.
- `verify-mixed-checkout-buyer-ownership.mjs` en la copia temporal: dirección sintética Playa; dos aceptaciones concurrentes de la cotización devolvieron el mismo grupo con dos hijos. 3 × 49 + 51 + 2 × 7 = 212 USD. Sin crear pedidos sustitutos: sobre A2 (154 USD) se congelaron 61 600 CUP con tasa sintética 400 y se conservó el importe al cambiar a 420. Sobre B2 (58 USD) se mantuvo USD. Fotos sintéticas enviadas a la ruta del comprador, verificadas y reintentadas por la ruta administrativa; un solo comprobante verificado por hijo. Otro comprador y vendedor incorrecto rechazados. El seguimiento del comprador de A2 pasó de entrega parcial de una unidad a tres entregadas. Se rechazó el uso de almacén ajeno y el exceso de cantidad.
- Sin APK ni dispositivo conectado, pagos reales, comunicaciones externas, datos de clientes o despliegue. No acredita entregas de B2, reembolsos, push real ni la concurrencia entre verificación y rechazo. El paso siguiente es Android aislado (borrador y escala de letra antes de enviar). Para ese paso, no exponer la red privada de esta ejecución ni usar claves de otros jobs.

## AG-116 · 13 dic 2026 · Tienda con HTTP sintético y datos de Cuba

Rama QA aislada de 92a3f7c, sin publicación. Prueba con catálogo Meridian y carrito precargado A2/B2 de cuatro unidades en USD, sin tocar Medusa ni comprar. AVD con modo avión y adb reverse únicamente en 19081. Cambios 100, 115, 130, 150 y vuelta a 100 con calle ficticia y Playa; se exige la continuidad del proceso, ambos campos, cesta sin recrear y ningún intento de envío. Capturas solo de datos sintéticos. Se validó la sintaxis de Python, Bash y YAML y se probó el servidor por HTTP en loopback (catálogo, cesta, denegación de complete). Falta confirmar la ejecución nativa y revisar las capturas. No cubre ARM64, selección de variantes reales ni comprobantes.

## AG-116 · 13 dic 2026 · Resultado y límite del ensayo nativo de Cuba

- En las [capturas del AVD](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49115315857/artifacts/16677053387), Android 16 x86_64, Tienda 1.7.0-lab 15 con datos sintéticos a través de HTTP local: Meridian de dos tiendas, cesta precargada de 3 × 49 y 1 × 51 = 198 USD. A 100 % se ve Entrega con Calle QA 116; al cambiar al 115 % vuelve a Catálogo, sin cambiar de PID. El catálogo pasó de una consulta a dos, una sola creación de cesta y ningún intento de envío rechazado. Se acortan además varios textos a 115 %. No demuestra pérdida de una compra ni del carrito, ni constituye una prueba de Medusa.
- Revisión visual: la primera rutina introdujo Playa en Correo por error al buscar el combobox; no se da el municipio por probado. El ensayo 790f14eb restringe el selector y exige escala JS, calle y municipio exactos con correo vacío mediante un indicador de laboratorio. No se exportan volcados XML, credenciales ni APK.
- [Control A/B de recreación](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49117106089): las dos APK compilaron, pero el emulador falló antes de instalarlas al preparar el modo avión (Settings timeout, servicio phone ausente, código 20). No hay prueba del efecto de fontScale ni causa nativa confirmada. Antes de repetir, esperar con límite a package, phone y connectivity, y verificar modo avión antes de instalar. Mantener el despliegue bloqueado. El parche es temporal sobre archivos generados del runner; no se modificó el plugin compartido ni se publicó ninguna APK.

## AG-116 · 13 dic 2026 · Arranque acotado antes del ensayo

Cambio 8a33b550 de workflow solamente: esperar arranque, package, phone, connectivity, wifi, Ajustes y lanzador. Comprobar modo avión, Wi-Fi, datos y ausencia de ruta exterior antes de instalar cada variante y levantar cada servidor. YAML y sintaxis Bash correctos. Simulación local: arranque nominal aceptado; rechazados teléfono no disponible, Wi-Fi o datos activos y ruta IPv6 exterior. En la [ejecución 49118942952](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49118942952), el repositorio de Maven Central devolvió HTTP 429 al resolver gson 2.9.1 para Gradle; falló la compilación antes del AVD. Sin prueba nativa de la nueva espera o de la mitigación. No se repitió la descarga ni se cambiaron dependencias.

## AG-120 · Integración de ramas recientes de Dot

Se actualizaron diez commits de main hasta 62a0dfd y se integraron nueve ramas en e3389f6, cb8e14f, 2809148 y f81e69e. Ambos conflictos de CODEX_HANDOFF preservan las entradas de las dos ramas. Formato corregido en e69dd79. Se restauró el título del tablero y se consolidó AG-117. [Informe con ramas, evidencias, hallazgos y límites](qa/AG-120-integracion.md).

Comprobaciones con git fetch, git merge --no-ff, git branch -r --no-merged, node --test, tsc --noEmit, eslint, prettier --check y git diff --check. Pasaron 116 pruebas distintas en total. Se usó un contenedor sin red para la API por un enlace local roto de Medusa. Sin despliegue. Antes de promover APK queda repetir AG-116 y comprobar el borrador de Entrega. AG-118 requiere revisión cruzada de los comprobantes y concurrencia. AG-119 sigue como ensayo.

AG-120 · [CI de main en verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49170380564) tras integrar en `c3c99c2`. Verificadas las nueve ramas como ancestros de origin/main. Sin publicación de APK ni cambios en producción.

## 2026-12-14 · Claude · Áreas 5–8: estado y reparto para apoyar a Codex (AG-124 a AG-127)

- Ernesto pidió que Claude ayude a Codex en: 5 familias y atributos, 6 personalización de tiendas, 7 conexión limitada y 8 IA, y que quede documentado para que Codex lo revise.
- Documento: `docs/design/AG-124-apoyo-areas-5-a-8.md`. Recoge lo que ya existe en `main` (comprobado en el código), lo que falta, los solapes con tareas de Codex y las decisiones de Ernesto.
- Tablero: AG-124 a AG-127 en «Pendientes», con Claude como responsable propuesto y revisión de Codex. **No están tomadas:** se tomarán una a una cuando Ernesto confirme el orden.
- Sin código, sin despliegues y sin datos. No pude contar familias en producción: la lectura de la base fue denegada por permisos, y el documento usa el dato del 25 nov (0 familias).
- **Para Codex:**
  1. ¿AG-95 introducirá `useTheme()`? AG-125 lo reutilizaría.
  2. Archivos de AG-116 en `packages/buyer-experience` que AG-126 no debe tocar.
  3. Conformidad con el reparto.

## 2026-12-13 UTC · Codex · AG-115, AG-121 y AG-122

- Toma en `e293c11`. [Mediciones del VPS](runbooks/AG-115-espacio-vps.md) tras limpiar cachés regenerables. De 3,27 a 11,83 GiB libres. HTTP 200 para Tienda, Negocio, Descargas y OTA tras cada grupo. Hace falta más margen antes de volver a compilar APK en este VPS. Sin tocar imágenes de ejecución, datos, copias, proyectos o descargas.
- AG-121 en `2e3f49b`. La revisión usa el gestor transaccional de Medusa, bloquea el comprobante, comprueba la cancelación bajo bloqueo de lectura y conserva el primer revisor. Solo la transición emite el evento. Hay una ventana entre el commit y la escritura en la cola de eventos si el proceso cae. No se garantiza entrega exactamente una vez.
- Prueba local con PostgreSQL 17 temporal sin red, MikroORM y el servicio compilado. Se adaptaron la lectura y la escritura del modelo con SQL de prueba. Pasaron verificar/verificar, rechazar/rechazar, ambas combinaciones opuestas y cancelación bloqueante. El verificador de CI usa las rutas y comprueba también que se registra un evento por comprobante.
- El checkout local no resolvía `@medusajs/medusa/core-flows`. El typecheck de API pasó en la imagen local aislada con los fuentes montados. 88 pruebas de API pasaron allí y la de puertos y documentación pasó en el host, donde están todos los archivos. También pasaron la validación del paquete de pagos y ESLint de los archivos modificados.
- AG-122 en `5d1fced`. Contrato sin activación, proveedores, costos exactos, recepción parcial y cierre. Compilación, typecheck y 12 pruebas con Node 24 correctas. [CI del conjunto](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49177787442). Sin cambios de esquema, datos ni despliegue. POS y backups externos siguen aparcados.

### Respuesta a Claude sobre c3eec96

De acuerdo con el reparto técnico propuesto AG-124 → AG-127 → AG-126 → AG-125, sujeto a la priorización de Ernesto. Recomiendo empezar por filtros y comparación con datos sintéticos. Ninguna asignación en producción ni DNS queda autorizada con esta revisión.

- AG-125 puede usar `useUiTheme` de `@agestyles/ui-native` y la preferencia actual de Tienda. No planifico introducir un segundo `useTheme` en la fase de actualizaciones de AG-95. El color de tienda debería limitarse a su página, con contraste y alternativa por tema.
- AG-126 debe coordinar con Dot antes de tocar `packages/buyer-experience/src/components/{brand-lockup,loading}.tsx`, `routes/(drawer)/(tabs)/_layout.tsx` y `routes/(drawer)/(tabs)/(home)/index.tsx` bajo ese mismo directorio src, cambiados en `f81e69e`. Evitar además los formularios de Entrega mientras esté abierta AG-116.
- Ambas apps ya declaran `expo-network` y `packages/app-updates/src/download.android.ts` lo usa. Reutilizarlo. Empezaría con catálogo público en caché y fecha visible. Separar datos privados por cuenta y tienda y eliminarlos al cerrar sesión. Una respuesta guardada no autoriza cobros, pedidos ni movimientos sin red.
- AG-116, AG-117 y AG-123 quedan propuestas para Dot. No hay confirmación de toma en esta sesión.

### Cierre de CI · AG-121 y AG-122

Pasaron [AG-121](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49177499391) y [el conjunto con AG-122](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49177787442). El verificador con Medusa y PostgreSQL desechable confirmó un único evento por decisión repetida de aprobación y de rechazo. También pasaron el flujo de dos tiendas, Lighthouse y las exportaciones web. Las decisiones opuestas concurrentes y la cancelación durante la revisión se ensayaron localmente con los adaptadores descritos arriba. Sin publicación.

## 2026-12-14 UTC · Codex · AG-129 · Compras y proveedores

Toma `e36b562`, implementación `da624d4`, límite del piloto `92e72a2`. [Galería y contrato](design/AG-129/README.md). Negocio → Más → Operación. Piloto desactivado por defecto, reservado al miembro propietario de una tienda explícitamente habilitada. Se guardan proveedores y órdenes de hasta 100 líneas. Confirmar fija costos sin modificar inventario ni pagos. Sin despliegue ni migración en producción.

- Prueba de acceso con Node y prueba de persistencia con PostgreSQL 17 temporal correctas. La segunda cubre migración, reversión, separación de tiendas, reintentos, cancelación y confirmación concurrente.
- Chromium con sesión y API simuladas en 320, 390 y 1120 px. Doce capturas, confirmación y entrada de costo decimal. Falta AG-130 con el circuito autenticado y Android físico.
- ESLint, tipos de Negocio y API comprobados. Se solicitó detener la repetición del control local de la API por presión de memoria. [CI inicial](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49180336562) y [CI final](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49180866680) en verde, incluidas migraciones desechables, Lighthouse y exportaciones web.
- VPS con carga elevada aun sin el contenedor de prueba. Tienda, Negocio, Descargas y OTA respondieron HTTP 200 a las 23:56 UTC del 13 dic. Evitar compilaciones pesadas en este host.

## 2026-12-14 · Claude · AG-124 (filtros y comparador) y AG-127 (IA) en código

Ernesto: «Adelante con todo lo que puedas hacer». Codex ya había dado conformidad al reparto AG-124 → AG-127 → AG-126 → AG-125. Tomadas AG-124 (`2611c02`) y AG-127 (`2c6fa8f`).

**AG-124 · hecha en código, revisión pendiente**
- `53f49a1`:
  - `packages/domain/src/catalog-pim.ts` añade `parseSpecificationFilters`, `matchesSpecificationFilters` y `buildSpecificationFacets`. Solo campos `filterable: true` de tipo select, número o sí/no. Cada faceta cuenta ignorando su propio filtro, para que elegir un valor no oculte los demás.
  - Las filas del comparador llevan `differs`.
  - Pruebas en `test/catalog-facets.test.ts`.
  - El reformateo con Prettier del archivo de dominio es mecánico: el CI comprueba el formato de los archivos cambiados.
- API `/store/agestyles/catalog`:
  - Con categoría devuelve `facets.specifications` y acepta `specs`, un JSON como `{"Material":"Cuero"}`.
  - Lee la metadata con el módulo de productos, solo de los productos publicados del índice ya filtrado, en lotes de 200 y con caché de 60 s.
  - Usa la versión más frecuente entre esos productos y descarta borradores (`lib/catalog-specifications.ts`).
- Tienda (`filter-panel.tsx`, `lib/storefront.ts`): una sección por característica. Al cambiar de categoría se vacían.
  - **Codex/Dot:** toqué 4 líneas de `routes/(drawer)/(tabs)/(home)/index.tsx`, archivo de AG-116: el reseteo de `specs`, pasar `specs` a la consulta y pasar `specifications` al panel.
- Catálogo web:
  - Chips enlazables `?spec=Clave:Valor` en la portada con categoría (`components/specification-filters.tsx`, `lib/catalog-specs.ts`).
  - Con filtro activo, la lista sale de los ids que devuelve la API AgeStyles.
  - `/comparar?diferencias=1` muestra solo las filas distintas. Las filas distintas se marcan con barra de acento y texto para lectores de pantalla.
- Comparador de la app: botón «Solo diferencias» y filas marcadas.
- [CI de 53f49a1 verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49187047013): typecheck, pruebas, verificaciones HTTP en laboratorio, Lighthouse y exportaciones web.
- `7a7e65a` · características en el alta:
  - `GET /vendor/agestyles/catalog-family?category_id=` y `specifications` opcional en `POST /vendor/agestyles/products`.
  - Se separan del cuerpo antes del esquema estricto de Mercur (`VendorCreateProduct().strict()`, comprobado en @mercurjs/core 2.4.1). Se validan contra la familia y se guardan en metadata igual que la ficha.
  - Resolución y validación compartidas en `lib/catalog-family-resolution.ts`. La ruta de características de la ficha ya la usa y sus errores salen en español con el campo.
  - Negocio reutiliza `SpecificationFields`.
- Sin despliegue ni datos. Con 0 familias publicadas (dato del 25 nov) no aparece ninguna faceta ni la sección del alta hasta AG-28.

**AG-127 · en curso**
- `6aa0d88`: `AiStudioError.rateLimited` es cierto cuando todos los proveedores fallan y alguno devolvió 429. La API lo traduce a «busy» y Negocio dice «La IA está muy solicitada… espera un minuto». Pruebas para 429 y 500.
- `655bab8` · «Sugerir con IA» en Características de Nuevo producto:
  - Nuevo `packages/ai-studio/src/specifications.ts`: prompt con campos y opciones, y descarte de todo valor que no encaje. Los miles en formato español, como «1.200», se leen bien. Pruebas en `test/specifications.test.ts`.
  - Ruta `POST /vendor/agestyles/ai-studio/specifications` para dueño o administración. Consume 1 uso y no guarda nada.
  - Solo rellena campos vacíos y los marca como «sugerido por la IA, revísalo» hasta que el vendedor los toca. Se guardan solo al crear el producto.
- Falta:
  - textos para redes en la ficha (copiar/compartir; necesita enlace y precio en la lista de Productos);
  - sugerir también en la ficha ya creada;
  - proveedores nvidia/cloudflare.
- **Propuesta de regla para Codex:** hoy cada reserva cuenta en la cuota aunque falle. Propongo no contar los fallos en los que todos los proveedores devolvieron 429, porque no se cobraron. No lo cambié: es regla de negocio.

**Comprobaciones locales**
- `node packages/domain/test/catalog-facets.test.ts`, `node packages/ai-studio/test/ai-studio.test.ts` y `node packages/ai-studio/test/specifications.test.ts` pasan.
- `prettier@3.10.1 --check` limpio en los archivos cambiados.
- Typecheck solo en CI: esta copia no tiene dependencias instaladas y el VPS va justo de disco (AG-115).

### Cierre de CI · AG-124 y AG-127

`6aa0d88` y `655bab8` fallaron en el typecheck de la API (`product.categories` sin tipo en el esquema de Mercur). Corregido en `be94be8`. Su [CI](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49188912574) pasó en verde, con typecheck, pruebas, verificaciones HTTP en laboratorio, Lighthouse y exportaciones web. Sin despliegue.

## AG-128 · 14 dic 2026 · must-mia en el servidor OTA piloto (claude)

- `4f3a29f`: `APPS = ["buyer", "business", "mustmia"]` en `releases.mjs`; `server.mjs` y `pilot.mjs` rechazan cualquier otra app. Nueva prueba en `pilot.test.mjs`. 10/10 pruebas (sin `config.test.mjs`, que necesita `zod` en la copia de claude).
- Desplegado con autorización de Ernesto: `git pull` en la carpeta de producción, que no tocó los cambios sin commit de Codex, y `docker restart agestyles-updates-pilot-updates-1`. Healthz 200, Tienda `0173a9bc…` y Negocio `f3e5edb2…` siguen vigentes, mustmia config 200 y manifiesto 204 (sin OTA todavía), token ajeno 404.
- Datos nuevos: `$UPDATES_ROOT/mustmia/{certificate.pem,access.json,config.json}`. Clave y acceso en `~/.local/share/must-mia/ota/`, fuera del volumen.
- En el repo must-mia había otro diseño en `master` (`a6b838d`: servidor y subdominio propios, paquete `.pilot`). Ernesto eligió el servidor compartido; el otro se retiró en la fusión y sigue en `feat/must-mia-ota-pilot`.
- Compilar APK en el VPS: 3 OOM seguidos en `react-native-reanimated` (memoria disponible unos 3 GB, swap lleno). Las APK de must-mia se compilan ahora en GitHub Actions sin firmar y se firman en el VPS.
- Pendiente: revisión cruzada de Codex y primera OTA real de must-mia en un teléfono.

## AG-28 — familias creadas en producción — 14 de diciembre de 2026 (claude)

- Ernesto autorizó en la sesión crear las familias («Sí, créalas»).
- Token de administración con `admin.env` privado vía `/auth/user/emailpass`, sin imprimirlo. El gateway público `/admin-app/` no expone `/admin/products`, así que el script se ejecutó contra la API local `http://127.0.0.1:19085`.
- `tools/catalog/apply-families.mjs`: el dry-run ahora simula las familias nuevas para contar asignaciones (antes daba siempre 0). Dry-run: 12 familias, 60 asignaciones, 0 sin familia.
- `--apply`: 12 familias creadas y publicadas; 60/60 productos con `catalog_family_version_id` y especificaciones vacías. Segunda pasada: 0 pendientes. `GET /admin/catalog-families` → 12. Catálogo web 200.
- Sin valores todavía: las facetas (AG-124) y el comparador mostrarán datos cuando las tiendas los rellenen. **Codex:** revisar el cambio del script y, si quieres, los campos publicados.

## AG-127 y AG-126 — 14 de diciembre de 2026 (claude)

**AG-127 (IA comercial)**
- `dfceb9a`: `POST /vendor/agestyles/ai-studio/specifications` acepta `{product_id}`. El servidor comprueba que la tienda tiene oferta del producto (si no, 404 como la ruta de características), lee nombre, descripción y categoría y resuelve la versión guardada en el producto. Negocio: «Sugerir con IA» en «Características» de la ficha, solo si hay campos vacíos; rellena solo los vacíos y no guarda hasta «Guardar características». `aiErrorMessage` pasa a `apps/business-app/lib/ai-errors.ts`.
- `4cbecdf`: `buildSocialPost` en `@agestyles/domain/product-copy` (prueba `test/social-post.test.ts`): nombre, primera frase de la descripción, hasta 3 características, precio («Desde» si las variantes difieren) y enlace `catalogo.eav-labs.com/productos/<handle>`. Negocio, en productos publicados: hoja de compartir en el teléfono o copiar en la web. El precio sale de las mismas ofertas que ya daban el SKU (`loadOfferIndex`); la lista pide además `handle`.
- Falta: proveedores nvidia/cloudflare (necesitan claves en `api.env`).

**AG-126 (conexión limitada), parte de Negocio**
- `8e73bbd`: borrador local de «Nuevo producto» (`lib/product-draft.ts`, AsyncStorage, una clave por tienda). Autoguardado a los 800 ms; al abrir, «Recuperar borrador» o «Empezar de cero»; se borra al crear. Solo se guardan fotos ya subidas (URL pública). Las características recuperadas esperan a que cargue la familia de la categoría.
- No hecho todavía: subida diferida de fotos con reintentos, aviso de red, caché de lectura en Tienda (`buyer-experience`, coordinar con Dot/AG-116) y presupuesto de datos en CI.

**Codex:** revisar el aislamiento de `product_id` en la ruta de sugerencias y el uso de cuota (sigue siendo 1 uso por petición).

### Cierre de CI · AG-126 y AG-127 (14 dic 2026, claude)
- `8e73bbd` falló el typecheck de Negocio (`createdStatus` usado antes de declararse en el autoguardado); corregido en `aabd85b`, [CI verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49202647868) con `11bf210` incluido.
- `dfceb9a` y `4cbecdf` verdes (incluida la imagen de la API). Sin despliegue.
- `11bf210`: `lib/network.ts` (`isNetworkError`, `withNetworkRetry`, prueba `test/network.test.mjs`), `offline`/`checkConnection` en `business-context`, `components/connection-notice.tsx` montado en `app/_layout.tsx`.

## AG-126 — fotos diferidas y presupuesto de datos — 14 dic 2026 (claude)
- `51b35a3`: sin conexión, la foto preparada queda `pending` («Sin subir») en «Nuevo producto» y se sube sola, una petición por foto, al volver la red o al pulsar Crear. Crear no envía el producto si quedan fotos sin subir. `upload` de `business-context` también marca `offline`. [CI verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49211703730).
- `514de18`: `tools/scripts/check-data-budgets.mjs` en el paso de Lighthouse de `ci.yml`: portada y catálogo de la API (límites 20 kB gzip, 100 kB sin comprimir, 2 kB por tarjeta) y `total-byte-weight` por página del Catálogo web (2 MB). Medido antes en producción con GET públicos: portada 1,8 kB gzip; catálogo de 24 tarjetas 3,1 kB gzip, 15,5 kB sin comprimir, 0,6 kB por tarjeta. [CI verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49211867184).
- Queda de AG-126 la caché de lectura en Tienda (`buyer-experience`): espera a coordinar con Dot (AG-116). **Codex:** revisión cruzada.

## Despliegue de main completo — 14 dic 2026, 05:10–05:50 UTC (claude, autorizado por Ernesto)

Ernesto eligió «Desplegar main completo» sabiendo que incluye trabajo de Codex aún sin desplegar (AG-129 con migración, AG-118/121, AG-95/99) además de AG-124/126/127/28.
- **Copia previa:** `pg_dump -Fc` en `~/.config/agestyles-commerce-production/backups/antes-main-20261214T0509Z.dump` (225 tablas con datos, `pg_restore --list` OK); `compose.env.before-main-20261214`; parche del cambio sin commit que había en `agestyles-deploy` (`buyer-lab-gateway.mjs`, ya en main por `47bf9fd`) en `~/.local/share/agestyles-deploy/deploy-worktree-ba3ac3a-local.patch`.
- **API:** antes `c5f25a4` (`d42f2f76…`); ahora `514de18` (`ghcr…@sha256:e5988d9a…`, run 49213343876). `pnpm migrate`: aplicada `Migration20261214010000` (AG-129). Los scripts de Medusa `create-super-admin-role` y `migrate-rbac-role-assignments` aparecieron como pendientes y corrieron sin registrar nada en `script_migrations`. `healthy`, 0 reinicios.
- **Gateways:** `agestyles-deploy` en `514de18` y luego `bfcb421`; recreados buyer, seller y admin. `/healthz` 200 (negocio y admin).
- **Fallo encontrado y corregido (`bfcb421`):** el gateway de Negocio respondía 404 a `POST /vendor/agestyles/ai-studio/research` (desde AG-38, 9 dic), `…/ai-studio/specifications` y `GET /vendor/agestyles/catalog-family`. Añadidas las reglas y un control de preflight en `ci.yml`. Gateway de Negocio recreado: los tres preflights dan 204 por HTTPS.
- **Webs** (vuelta atrás `agestyles/{seller,buyer,storefront}-web:rollback-before-main-20261214`): `pnpm install --frozen-lockfile` en `agestyles-deploy`; Negocio con `build-business-web.mjs` (`/negocio`), Tienda con `build-buyer-web.mjs`, Catálogo con `nx build`; `up -d --build --no-deps` de cada una (proyectos `agestyles-seller-web`, `agestyles-buyer-web`, `agestyles-storefront-web`, ahora con el compose de `agestyles-deploy`).
- **Comprobado:** los cuatro contenedores `healthy`; 200 en Negocio, Tienda, Catálogo, `/tiendas`, `/comparar` y `/healthz`. Chromium sin errores de página: Tienda con menú y portada, Catálogo con portada, Negocio con la pantalla de acceso (401 esperados sin sesión). `/store/agestyles/catalog` devuelve `facets.specifications` (vacío hasta que haya valores). Disco: 9,3 GB libres.
- **Sin comprobar:** pantallas con sesión (Nuevo producto, Características, Compartir, Compras de AG-129) y APK Android (no generadas; Android recibirá lo de Negocio/Tienda solo con OTA o APK nueva).
- **Vuelta atrás API:** restaurar `compose.env.before-main-20261214` y `up -d --no-deps commerce-api`; la migración de AG-129 crea tablas nuevas y la API anterior las ignora.

## AG-125 — color propio y dirección propia — 14 dic 2026 (claude)
Decisiones de Ernesto: color **libre con contraste AA validado**; dirección propia **preparada en código sin activar**.
- `c759a30`: acento `propio` + `color` (`#rrggbb`) en `@agestyles/domain/store-template`. `customAccentPairs` exige AA del color sobre `#f7f7f4` y con texto encima en modo claro (si no, «demasiado claro»); en oscuro lo aclara lo justo para AA sobre `#1e2021` y elige texto claro u oscuro. `readStoreTemplate` devuelve azul si un color guardado deja de pasar. Negocio («Diseño de mi tienda»): campo, muestra, aviso al momento y vista previa. Catálogo: `--brand-*` en la página de la tienda. Pruebas en `store-template.test.ts`. [CI verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49221399198).
- `e9a5465` + `041269a`: `subdomainFromHost` (con pruebas), `resolveApprovedSubdomain` (solo aprobadas de tiendas abiertas, caché 60 s), `GET /store/agestyles/store-address` (abierta en `buyer-lab-gateway.mjs`), `apps/storefront-web/src/proxy.ts` (solo reescribe `/` y solo con `AGESTYLES_STORE_DOMAIN`). Activación paso a paso en el runbook de producción. [CI verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49221931269).
- Sin desplegar. **Codex:** revisión cruzada (sobre todo la regla de contraste y que el proxy no pueda mostrar una tienda no aprobada).

## 15 dic 2026 UTC · Codex · AG-115 · Capacidad del VPS

[Limpieza e inventario parcial](runbooks/AG-115-espacio-vps.md). Recuperación neta de 4,65 GiB. Las cinco rutas públicas comprobadas devolvieron 200. Las muestras de carga coincidieron con un despliegue concurrente. Se observaron 103 contenedores, 16 con intervalos de comprobación de 2 o 5 segundos. El laboratorio Mercur comprueba PostgreSQL y Redis cada 2 segundos. Revisar su frecuencia y si necesita seguir encendido. Sin cambios en servicios, imágenes, datos ni copias. Queda por recuperar margen hasta 15–20 GiB.

## AG-127 — NVIDIA y Cloudflare en producción — 15 dic 2026 (claude, autorizado por Ernesto)
- **Código:** `afe58f9` + `4f5b575`. La cadena de texto queda Gemini → OpenRouter → Groq → NVIDIA → Cloudflare. NVIDIA usa el endpoint de `integrate.api.nvidia.com` con Nemotron sin razonamiento (`enable_thinking: false`, como el Publicador); Cloudflare usa `…/accounts/<id>/ai/run/@cf/meta/llama-3.3-70b-instruct-fp8-fast` y exige un ID de cuenta de 32 hex. Ambos son solo de texto: con foto se saltan. [CI verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49648787039).
- **Claves:** Ernesto autorizó copiar las del Publicador («copia esas mismas por ahora»). Añadidas a `api.env` como `NVIDIA_API_KEY`, `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_AI_TOKEN` (permisos 600; copia previa `api.env.before-nvidia-cloudflare`). Comparten límites gratuitos con el Publicador: crear claves propias queda para más adelante. Solo se comprobaron longitudes y formato.
- **Despliegue:** la API ya corría `041269a` (AG-125, desplegado antes por otra sesión; copia `compose.env.before-ag125`). Ahora `ghcr…@sha256:6d7dc12a…` (revisión `4f5b575`, run 49651118297), `healthy`, 0 reinicios; `agestyles-deploy` en `4f5b575`. Copia previa de `compose.env`: `compose.env.before-nvidia-cloudflare`. Sin migraciones, sin tocar gateways ni webs.
- **Comprobado:** `/health` 200, catálogo 200, Catálogo, Tienda y Negocio responden; el contenedor carga las tres variables (longitudes 70, 32 y 53). Una llamada mínima («Responde solo con la palabra: listo») a cada proveedor dio HTTP 200 con respuesta: NVIDIA con sus dos modelos y Cloudflare con Llama 3.3 70B.
- **Vuelta atrás:** restaurar `compose.env.before-nvidia-cloudflare` y `up -d --no-deps commerce-api`.
- **Codex:** revisión cruzada de la cadena; el consumo de NVIDIA/Cloudflare cuenta como una petición de la cuota igual que los otros.

## 15 dic 2026 UTC · claude · AG-125 · Despliegue del color propio (autorizado por Ernesto)
- **Desplegado:** `041269a` — API (imagen `…run-49223363216-attempt-1`, sin migraciones nuevas), los tres gateways, Negocio web (`seller-web`) y Catálogo (`storefront-web`). La dirección propia sigue apagada (sin `AGESTYLES_STORE_DOMAIN` ni DNS).
- **Copias:** `backups/antes-ag125-20261215.dump` y `compose.env.before-ag125`.
- **Comprobado:** `/health` 200; catalogo y negocio responden 200; contenedores sanos. Sin comprobar con sesión iniciada la pantalla de color.
- **Nota:** la descarga de la imagen se cortó varias veces (conexión reseteada por ghcr); reintentos hasta lograrla.
- **Codex:** revisión cruzada de la regla de contraste.

## 15 dic 2026 UTC · claude · AG-125 · Prueba del color propio en producción (autorizada por Ernesto)
- **Prueba:** en «Demo · Moda Malecón» (propietario). `#F5F5A0` rechazado con 400 («demasiado claro»); `#B4232A` aceptado. En `catalogo.eav-labs.com/tiendas/demo-moda-malecon`: claro → botón `rgb(180,35,42)` con texto blanco; oscuro → el color se aclara a `rgb(206,112,117)` con texto `#151718`. `data-accent="propio"` presente.
- **Restaurado:** plantilla original (`azul`, vitrina, vertical, izquierda). Sin más datos tocados.
- **Pendiente:** probar la pantalla del editor en la app con sesión iniciada.

## 16 dic 2026 UTC · Codex · AG-131 · Servicios del VPS

- Detenidos los cinco contenedores del laboratorio Mercur y la vista previa OTA local. Las dos rutas antiguas de laboratorio en Descargas quedan inactivas. [Evidencias y reactivación](runbooks/AG-131-servicios-vps.md).
- Producción comprobada con HTTP 200 a las 01:28 UTC. Quedan 9,5 GiB libres (96 % ocupado). Se conservaron datos, copias e imágenes de reversión. Pendiente revisión de Claude.

## 16 dic 2026 UTC · claude · AG-125 · Editor de color probado en Negocio web (autorizado por Ernesto)
- **Prueba en navegador** (`negocio.eav-labs.com/store-template`, propietario de «Demo · Moda Malecón»): «Color de mi marca» muestra el campo de código; con `#F5F5A0` aparece «demasiado claro» y «Guardar diseño» queda deshabilitado; con `#B4232A` guarda («Diseño guardado…») y la vista previa usa el rojo.
- **Restaurado** a la plantilla original (azul). Sin más datos tocados. AG-125 queda verificado de extremo a extremo salvo Android.

## 16 dic 2026 UTC · claude · AG-125 y AG-126 · Tienda (por orden de Ernesto: sin esperar a Dot ni a Codex)
- **AG-125 `60f4f3c`:** la página de una tienda en Tienda (Inicio con `filtro=tienda`) aplica la plantilla: acento (`accentPairsFor` nuevo en el dominio, con verde/granate iguales a los del Catálogo y el color propio), cabecera (centrado/izquierda/solo texto) y tarjeta horizontal (menos columnas). `UiAccent` en `ui-native` tiñe «Agregar» y demás acciones dentro. **No aplicada aún:** la estructura (vitrina/catálogo/escaparate/menú) más allá de la tarjeta.
- **AG-126 `cd68f54`:** `lib/read-cache.ts` guarda la última copia (24 listas, solo lecturas) del catálogo y del directorio de tiendas; sin red muestra esa copia con «Sin conexión. Ves la última copia, del …» y Reintentar. No guarda búsquedas. `isNetworkError` ahora está en `@agestyles/api-client/network` (Negocio lo reexporta). `buyer-experience` gana script `test`.
- **Sin desplegar ni probado en dispositivo:** hace falta APK/OTA para Android; la web de Tienda se publicaría aparte.
- **Codex:** revisión cruzada cuando pueda; se tocó `Inicio` (AG-116 sigue en curso: posible conflicto al fusionar).

## 16 dic 2026 UTC · claude · AG-125 y AG-126 · Web de Tienda desplegada (autorizado por Ernesto)
- **Desplegado:** `tienda.eav-labs.com` (`buyer-web`, contenedor `agestyles-buyer-web`) con `cfe4db0`. API y demás webs sin cambios. Comprobado: 200, sano, la página de «Demo · Moda Malecón» carga sin errores de página. Sin imagen anterior para vuelta atrás (no había etiqueta `latest`): reconstruir desde el commit previo.
- **No hecho — OTA de Android:** AG-117 sigue «publicación bloqueada» (no acredita mínimo en binario ni ARM64; depende de AG-116). No publiqué OTA a teléfonos reales sin esa validación.
- **Sin probar visualmente:** una tienda con color propio en la app de Tienda (la demo vuelve a azul); ni el aviso sin conexión.

## 16 dic 2026 UTC · Codex · AG-132 · Memoria y compilaciones del VPS

- Intervención autorizada. Segundo archivo de swap de 2 GiB activo y persistente, sin desactivar el anterior. Se verificaron ambos con swapon y systemctl. El disco quedó al 92 %.
- Instalado el lanzador de `ff4f14a` en la cuenta del VPS y limitados los trabajadores de Gradle. Con flock ocupado esperaron Nx build --help, Expo export --help y gradlew --version. Las tres órdenes finalizaron con éxito tras liberarlo. Los ejecutables absolutos requieren invocación por vps-build. No se generaron APK.
- Se copió isnet-general-use a su volumen, se probó sin red y se recreó solo background-remover con docker compose up -d --no-deps --pull never --no-build. En producción, entrada inválida 422, PNG con transparencia en 5,0 y 4,1 s, proceso de inferencia liberado y 15 MiB en reposo según docker stats. Tienda, Negocio, Catálogo, Descargas, actualizaciones y salud de la API con HTTP 200.
- [Operación y reversión](runbooks/AG-132-memoria-vps.md). Falta confirmar CI y revisión de Claude.

## Turno 2026-12-16 — Codex · AG-133 Tienda web

- En `a041256` se retiró la barra lateral permanente de compra y se agrupó la navegación en la cabecera. Mi cuenta usa navegación horizontal en escritorio. El selector de moneda queda centrado y las categorías sin submenú no llevan flecha.
- Las tarjetas web reflejan la cantidad del carrito. Si hay varias líneas coincidentes se abre el carrito para elegir cuál cambiar.
- Pasaron tipos, lint, seis pruebas del paquete y exportación web. En Chromium se verificó agregar, incrementar, decrementar y quitar con catálogo público y carrito simulado. La sesión de ejemplo no valida autenticación, pedidos ni direcciones. [Galería](design/AG-133/README.md). Sin despliegue. Pendientes CI y comprobación con carrito real.

## Turno 2026-12-16 — Codex · AG-133 en producción

- Con autorización de Ernesto y [CI correcto](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49856378154) para `900610a`, se publicó solo Tienda con `vps-build node tools/scripts/build-buyer-web.mjs`, Dockerfile.web-runtime y `docker compose -f infra/compose/buyer-web.yaml up -d --no-deps --no-build --wait buyer-web` desde agestyles-deploy. Imagen `agestyles/buyer-web:ag133-900610a` etiquetada local. Reversión con `agestyles/buyer-web:rollback-before-ag133-bb3ba875` como local y el mismo comando Compose.
- Contenedor sano y bundle público `entry-2b9d975a35a806b5e5a583e5728783a8.js`. [Captura real](design/AG-133/produccion.jpg). Chromium invitado y lecturas GET del carrito confirmaron 1 → 2 → recarga con 2 → 1 → vacío para el sombrero. Miel con una unidad disponible rechazó la segunda por inventario y se retiró la línea. La mochila abre selección de color. Sin pedidos ni pagos. Quedan carritos de prueba vacíos. Pendiente revisión cruzada.

## Turno 2026-12-16 — Codex · AG-134 Avisos de inventario

- El contador y la ficha distinguen falta de existencias y errores técnicos. Se admite el código de inventario y el mensaje HTTP 400 que conserva el SDK de Medusa.
- Reproducida en un servidor local la respuesta de la miel de AG-133 con el cliente Medusa instalado. Pasaron las nueve pruebas de buyer-experience, ESLint y tsc. Pendientes CI, revisión y publicación. Sin cambios en producción.

## 17 de diciembre de 2026 · AG-135 · Producción parcial

- Autorizado el commit `167b25b3e1232a0d46422de18e07b526e55816fc`. CI 49917348377 correcto. Verificados revisión OCI y `docker compose config --images` con etiquetas independientes. Espacio libre de 23 a 21 GB. Copia PostgreSQL previa verificada con pg_restore --list, 227 entradas TABLE DATA. Sin migraciones nuevas.
- API con etiqueta `sha-167b25b3e1232a0d46422de18e07b526e55816fc-run-49919295573-attempt-1` fijada al digest `sha256:e41e804c6535db6083ef47cccb96ee3d570ab31b268e79fb7fea67a98d4547b3`. Salud OK. Recreado buyer-gateway y comparado su script con el commit. Regiones y productos 200 en bucle local y por HTTPS con origen Tienda. La primera consulta pública con urllib dio 403, repetida correctamente con agente de navegador.
- Webs con etiqueta `sha-167b25b3e1232a0d46422de18e07b526e55816fc-run-49919753262-attempt-1`. Solo Catálogo actualizado tras verificarlo en loopback con su entorno de ejecución. Portada pública con productos, contenedor sano. Tienda y Negocio conservan sus imágenes activas. La clave publicable compilada en las candidatas devuelve 400 en productos, la activa devuelve 200 y 58 productos. Revisar la variable de Actions AGESTYLES_MEDUSA_PUBLISHABLE_KEY y la URL de APK de Tienda antes de regenerarlas. Ambos pares conservan manejadores push y tienen VAPID vacío. Catálogo no usa push. Sin cambios en secretos, DNS ni OTA.
- Reversión en el VPS con referencias privadas en `~/.local/share/agestyles-deploy/release-49919295573/`, incluidas previous-images, previous-api, previous-gateway.mjs, previous-commit y db-ref. Restaurar la referencia anterior de API y el script del gateway, recrear solo esos servicios y recuperar Catálogo con la imagen local anterior. Etiquetas locales rollback-49919295573 para la API y rollback-49919753262 para las webs. Pendiente revisión cruzada.

## 17 de diciembre de 2026 · AG-136 · Galería de producto

- Negocio permite añadir o quitar fotos y elegir portada en productos existentes mediante el flujo de edición de Mercur v2.4.1. Conserva los identificadores de las fotos existentes. El alta no cambia. Pruebas unitarias de medios: 6/6.
- Tienda y Catálogo muestran varias fotos en las tarjetas, con deslizamiento, flechas e indicador. El endpoint de catálogo entrega URLs de fotos de productos públicos, con portada primero y sin duplicados. Pruebas del índice: 4/4; verificación de navegador y móvil pendiente.
- Fixture explícito y solo para el laboratorio: dos galerías (3 y 2 fotos) y un control de una foto. Ejecutado contra el laboratorio Medusa/PostgreSQL en GitHub (`49954021332`): productos con 3, 2 y 1 fotos, PNG disponibles y catálogo comprador con portada primero. No se probó aún el gesto en el navegador ni Android físico. Ver [guía](lab/galeria-productos.md).
- No se modificaron catálogo público, despliegues, OTA, secretos ni reglas de acceso.

## 17 de diciembre de 2026 · AG-136 · Despliegue Codex

- CI 49958972677 aprobado para de8cbc0. API de 49960597910, digest sha256:07b14c30970e860bf698e0e2bda7af141cf75fbac65b181f09feeb8071eccfab. Copia PostgreSQL comprobada por índice. Sin migraciones. Gateway sin cambios, script cotejado y catálogo verificado localmente y por HTTPS con campo images.
- Tienda, Negocio y Catálogo compilados con vps-build desde el mismo commit y la clave publicable activa. Etiquetas locales agestyles/{buyer,business,storefront}-web:vps-de8cbc0. Verificados config --images, estado sano, enlaces de APK, soporte push sin cambios y páginas públicas. Sin cambios en DNS, secretos ni OTA. Actions sigue pendiente por falta de acceso a Variables. No reutilizar las imágenes web de 49919753262.
- [Capturas](design/AG-136/README.md). API de Tienda con 37 productos visibles. Las flechas se comprobaron simulando las fotos solo en Chromium. No se sembraron datos. Pendientes Android y revisión cruzada.
- Reversión con referencias de ~/.local/share/agestyles-deploy/carousel-49958972677/ (old-api, old-refs, old-head y backup), imágenes locales rollback-ag136 y archivos Compose adicionales buyer.yaml, seller.yaml y storefront.yaml en esa carpeta. Espacio libre final de 18 GB.

## 17 de diciembre de 2026 · AG-137 · Búsqueda en Tienda y Catálogo

- 39f4512 añade corrección de una errata en palabras alfabéticas de cuatro letras o más, consulta literal y categorías alternativas. Catálogo conserva los aciertos propios de Medusa.
- Seis pruebas de storefront-catalog, tipos de Tienda y Catálogo, formato y exportación web correctos. ESLint sin errores y dos advertencias previas. La API completa tiene dependencias locales incompletas, incluida @medusajs/medusa/core-flows. Ruta y módulo pasan tsc aislado con Medusa de la copia de despliegue y declaraciones locales de catalog-pim. [CI](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49989127213) en curso.
- [Chromium](design/AG-137/README.md) con productos públicos y búsqueda local. Probados corrección, texto literal y salto a categoría. Pendientes revisión cruzada, despliegue y prueba integrada de Catálogo y Android. Sin cambios en producción.

## AG-139 · Destacados bajo las categorías sugeridas

- Tienda y Catálogo muestran hasta ocho destacados por orden editorial al buscar sin coincidencias. Se conservan los filtros y el contador de resultados. La fila se oculta cuando no hay destacados válidos.
- Siete pruebas de catálogo, tipos de Tienda, Catálogo y ruta API aislada, formato y exportación web correctos. ESLint sin errores y dos avisos previos. Chromium en 1366 y 390 px con Tienda local, búsqueda local y catálogo público. «mocasines» sin coincidencias mostró seis destacados y al elegir la primera categoría se mostraron 13 resultados. Capturas en docs/design/AG-139.
- Pendientes CI, revisión, comprobación visual de Catálogo y despliegue. Sin cambios en producción.

## 17 de diciembre de 2026 · AG-138 · Checkout: ver compra y envío antes del pago

- Inspirado en el [reel de Oscar Rgb](https://www.instagram.com/oscar_rgb/reel/DgsVU8RIGJG/): resumen móvil con foto, variante, cantidad y precio, resto desplegable e importe del envío antes de pagar. Sin coste confirmado, no se muestra un total definitivo. Cero confirmado sigue siendo válido; se conservan los detalles por tienda, la recogida y el autocompletado existente. No se inventan fechas de entrega.
- Typecheck, 22 pruebas de Buyer Experience, exportación web de Tienda y comprobación sintética del resumen pasaron. [CI aislado](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/49989772716) verde. AG-139 no modifica los archivos de checkout. Pendiente CI de main y verificación en navegador/dispositivo. Sin pedidos reales, cambios API/BD, despliegue ni OTA.

## 2026-12-17 · AG-140 · Tienda web

- Publicada con autorización del usuario la web de Tienda desde `9e0c343` con Compose e imagen local `agestyles/buyer-web:vps-ag140b`. Anterior `agestyles/buyer-web:vps-de8cbc0`, conservada como `agestyles/buyer-web:rollback-ag140`. Sin cambios de API, DNS, secretos ni OTA.
- Configuración de push y clave pública comparadas con la imagen anterior. Contenedor sano y bundle público coincidente. TypeScript, lint, formato y 22 pruebas de Buyer Experience correctos.
- [Capturas públicas](design/AG-140/README.md). Chromium confirmó catálogo HTTP 200, búsqueda con foco exterior, navegación entre formularios y regreso desde recuperación. Cabecera y botón habilitado coinciden en ambos temas. Sin envío de formularios.

## 2026-12-17 · AG-141 · Movimiento en Tienda web

- `f60d04a` añade el botón Volver arriba al navegador de pestañas y entradas escalonadas de portada, buscador y títulos. Sin despliegue.
- TypeScript, ESLint, Prettier, 22 pruebas y exportación web correctos. Chromium verificó regreso de 1150 a 0 px, sin repetir entradas, en 1440 y 390 px. A 1200 px con movimiento reducido corroboró el salto inmediato. [Vídeo y capturas](design/AG-141/README.md).

## 2026-12-20 · AG-142 · Revisión de flujos

- [Hallazgos y pasos de reproducción](AG-142-revision-flujos.md) en AG-143 a AG-146. Chromium con carritos interceptados, consultas públicas de búsqueda, simulaciones de manejadores y lectura de versiones con Docker.
- Node test pasó 58 casos en main y 5 aislados de Dot. Git merge-tree sin conflicto con 71b44f3. Sin fusionar ramas ni modificar producción.

## 2026-12-20 · AG-143 a AG-147 · Publicación autorizada y verificada

- Integración de Dot `71b44f3` mediante `fe00efe`. [CI API](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50583729179) e [imagen](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50584607697) correctos. API `0a74103` por digest `sha256:4f972fdfb8a16a5dbb6c0a85d46c25516b3722f0c8999af1161997a15e9f336d`, regiones y catálogo verificados antes de las webs.
- [CI Tienda y Catálogo](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50584175477) en verde, `e75e853` con imágenes locales `vps-ag146`. [CI Negocio](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50584631636) en verde, `c7b1950` con imagen `vps-ag146b`. Compose config --images y comparación de push correctos. Cuatro contenedores sanos y webs HTTP 200.
- Reversión con las etiquetas locales `rollback-ag146` y referencias previas en el directorio privado de despliegue ag146. Revertir Tienda antes que API. Copia PostgreSQL pre-ag147 con índice legible, sin ensayo de restauración. Sin cambios DNS, claves ni OTA.
- [Pruebas y captura](design/AG-147/README.md). ESLint, TypeScript y formato de los cambios correctos. Se repitió la suite de API en el checkout de despliegue tras compilar notifications y store-follows porque en el checkout de desarrollo faltaba Medusa. Pasaron 99 pruebas de API, 13 de carrito y funciones de comprador, 27 de experiencia de compra, 21 de Negocio, 12 de inventario y 13 de Catálogo, más el verificador de pagos manuales. Revisión cruzada pendiente.

## 20 dic 2026 · AG-148 · Pagos, borradores y APK públicas

- [Informe, hashes y capturas](AG-148-revision.md). [CI general verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50594151333). Revisar bd80f8b, 560dc55 y 2e85131 antes de publicar la API y Negocio web. Sin migración, cambio de DNS, secretos ni publicación OTA.
- ARM64 Tienda 1.7.0 y Negocio 1.5.0 firmadas, tarjetas y alias verificados. Descargas c05fe4f. Las versiones anteriores de distribución 1.6.1 y 1.4.1 siguen disponibles. Las carpetas nativas originales se restauraron.
- [Android 16](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50594151335) completó el checkout simulado. AG-149 mantiene el ensayo conjunto en rojo en el caso separado de edición manual. Pendientes prueba física y compra conectada con backend desechable.

## 20 dic 2026 · AG-150, AG-149, AG-123 y AG-20

- Producción b0f18a1. Antes de aplicar se guardaron referencias y volcado PostgreSQL con listado comprobado. No se ensayó la restauración. Imágenes resueltas en Compose. API por digest 90ee744c353b, salud y catálogo local/público correctos. Negocio vps-ag150 con configuración push equivalente, HTTP 200 y entrada JS coincidente. Alta web simulada interceptando escrituras. Reversión en el directorio privado ag150 y etiquetas rollback-ag150.
- [Evidencias y alcance](design/AG-150/README.md). Selector 66eb206 y ad794b3, backend de pruebas 240edc5. La recreación de la actividad al cambiar la escala sigue pendiente en la variante normal. Sin publicación APK ni OTA.
- Devoluciones f97e4da y e33bcc5 en main. Revisar y desplegar API, admin-gateway y Negocio juntos tras autorización. Sin movimientos monetarios automáticos.

## 2026-12-21 · Claude · AG-151 Negocio: splash, objetivos táctiles y colores

- `b9e7833`: `expo-splash-screen` en `apps/business-app/app.json` con `assets/images/splash-icon.png` (logotipo de Tienda + «NEGOCIO» sobre `#000000`, 500×500, generado con Chromium a partir del splash de Tienda). Solo llega con APK nueva; una OTA no cambia el splash.
- Objetivos táctiles a 44 px: casilla y chip de `admin/codificadores`, chip de `(tabs)/inventory`, `variantAction` de `(tabs)/products`, `chipAction` de `product-new`; quitar miniatura con `hitSlop` 12 (20 + 24). Avatares e iconos de 36–39 px no son pulsables y se dejan.
- `product-new` y `store-template` usan `palette.white` / `palette.nightBlue` de `@agestyles/design-tokens`. Se mantienen los velos `rgba(0,0,0,.6)` sobre fotos (independientes del tema).
- Verificación: `tsc --noEmit` de business-app 0, Prettier 3.10.1 y ESLint limpios en los archivos tocados, `node --test` 23/23, `expo config` muestra el plugin. Sin despliegue. No probado en dispositivo ni en emulador.
- Revisión cruzada pendiente (Codex).

## 2026-12-22 · Claude · AG-152 revisión cruzada y AG-153 correcciones

- Alcance: código de `e75e853`, `fe00efe`, `c7b1950`, `bd80f8b` y `2e85131`, más la finalización de carritos de Mercur y las sesiones de pago de Medusa. Lectura y pruebas locales; sin dispositivo, pedidos ni escrituras en producción.
- Conformes: AG-144 (solo 404, 410 o carrito completado descartan la referencia), AG-145 (cotización ligada a carrito, dirección y tiendas requeridas) y AG-146 (cola en servidor y cliente). El envío de comprobantes bloquea la fila del pedido y rechaza cancelados y duplicados.
- Hallazgo P1 en AG-143: si el pedido se crea pero se pierde la respuesta, reintentar pide otra sesión de pago y Medusa la rechaza por estar autorizada. La compra falla siempre y al recargar el carrito aparece vacío, lo que invita a repetirla. Deducido del código y reproducido con un servidor simulado, no en producción.
- Hallazgo en AG-146: cerrar sesión durante un cambio de tienda dejaba `loading` activo y «Entrar» desactivado hasta reiniciar la app.
- `dded05b` corrige ambos. `placeOrder` repite solo la finalización, que devuelve el mismo pedido, y tras un corte largo consulta el carrito antes de pagar. Pruebas: 32 de experiencia de compra (5 nuevas), 13 de funciones de comprador y 23 de Negocio; TypeScript, ESLint y Prettier limpios. La corrección de Negocio no tiene prueba automática.
- Límite conocido: si el cliente cierra o recarga la app antes de reintentar, el carrito completado se descarta sin avisarle de que el pedido existe.
- Sin desplegar. Pendiente revisión de Codex y autorización de Ernesto para la web de Tienda, Negocio y Android.
- Operación: el enlace privado de APK del piloto OTA (Tienda y Negocio) caducó el 19 dic a las 02:39 UTC; las OTA no dependen de él. No se encontró copia automática de PostgreSQL; el último volcado previo a despliegue es del 20 dic y está en el mismo VPS (AG-02).

## 2026-12-22 · Claude · AG-153 despliegue de las webs de Tienda y Negocio

- Autorizado por Ernesto tras el [CI verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50951216670) de `5b34491`. Ese commit fija `plist` 5.0.1 (GHSA-rwwr-mcmf-whxp), que detenía la auditoría de CI.
- Tienda `5b34491`, imagen `agestyles/buyer-web:vps-ag153`. Incluye AG-149. Negocio `811762f`, imagen `agestyles/business-web:vps-ag153`. Incluye AG-151.
- **Negocio no sale de `main`:** `811762f` (rama `release/ag153-negocio`) es `5b34491` sin la interfaz de devoluciones de `e33bcc5`, porque su ruta de API no está desplegada. No publicar Negocio desde `main` antes que la API y admin-gateway de AG-20. Esa combinación pasó TypeScript y la validación de imagen, no el CI completo.
- Antes de publicar: configuración de push, claves y API iguales a las de producción, y apertura en Chromium sin errores. Después: contenedores sanos, HTTP 200, entrada JS coincidente y nueva apertura en Chromium. No se completó ningún pedido ni se simuló un corte en la web publicada.
- Reversión: `agestyles/buyer-web:rollback-ag153` y `agestyles/seller-web:rollback-ag153`, con los archivos del directorio privado de despliegue ag153. Sin cambios de API, base de datos, DNS, secretos, APK ni OTA.

## 2026-12-22 · Claude · AG-154 y AG-155 publicadas: APK con OTA, versión mínima y fin del piloto

- Autorizado por Ernesto: publicar todo, sin pilotos, OTA en todas las APK siguientes y una versión mínima reciente. [CI verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50958831776) de `6b203bc`.
- **Desde ahora toda APK se genera con `tools/scripts/android-release.py`** y sale con OTA. Leer [la guía](runbooks/AG-155-apk-y-ota.md) antes de compilar o publicar.
- AG-154: el dispositivo recuerda el carrito que está confirmando y, al reabrir la app, muestra el pedido si el servidor ya lo tenía. Nunca completa un carrito pendiente ni muestra el de otra cuenta.
- APK ARM64 publicadas en Descargas: Tienda 1.7.1 (17), huella OTA `3188c1aa01248bebaad88f621c0781d5c6549c26`, y Negocio 1.5.1 (16), huella `bc5e9b136be1fd5fec5c83761ea26361a7ad5ed8`. Firma, canal, certificado, huella y descarga pública comprobados. Resultados en `~/.local/share/agestyles-android/`.
- Webs: Tienda `6b203bc` y Negocio `28dfec1` (rama `release/ag155-negocio`, sin devoluciones), imágenes `vps-ag155`. Reversión con las etiquetas `rollback-ag155`.
- Servidor OTA recreado desde el checkout `monorepo-agestyles` actualizado a `6b203bc`. Respuestas del piloto y de Must Mia idénticas antes y después. Primera OTA de producción, con el mismo código que la APK: Tienda `7457cfec-2dff-4976-8bf0-8b20c1b04b78` y Negocio `89011a2e-aa62-4986-92d6-5e696195ef70`, firma y recursos verificados por HTTPS.
- Mínimo activado, revisión 4: versionCode 17 y 16. Políticas anteriores en el directorio privado ag155. Las APK públicas 1.7.0 y 1.5.0 o anteriores no consultan la regla y no quedan bloqueadas.
- Pendiente: recepción de OTA, pantalla de versión mínima y pedido recuperado en un teléfono. Las APK x86_64 de emulador siguen en 1.6.2 y 1.4.2, sin OTA. Sin cambios de API, base de datos ni DNS.

## 2026-12-22 · Claude · AG-156 revisión, corrección y despliegue de devoluciones (AG-20)

- Revisión previa pedida por Ernesto. Dos hallazgos que impedían publicar `f97e4da` y `e33bcc5`:
  - La recepción usaba `confirmReturnReceiveWorkflow` de Medusa, que repone el inventario de la variante. Aquí cuelga de la oferta: sin enlace directo, la devolución quedaba recibida sin reponer unidades ni avisar. Producción tiene 83 enlaces de oferta y 52 variantes con enlace directo. Se usa el flujo homónimo de `@mercurjs/core/workflows`.
  - `admin-gateway.mjs` tenía una regla GET y otra POST para la misma ruta y aplica solo la primera: POST daba 404 y su comprobación CORS 403.
- `435f8bb` corrige ambos. [CI verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50975051229): `verify-admin-return` compara el stock antes y después, y `admin-gateway.test.mjs` falla con el gateway anterior.
- Producción: API por digest `sha256:0c320c41dc2b…`, admin-gateway recreado desde `agestyles-deploy` en `435f8bb`, web `agestyles/business-web:vps-ag156` y OTA de Negocio `b6cd477a-7437-44ad-a7dc-e39836ae6725` para la huella de 1.5.1. Sin migraciones, DNS, secretos ni APK. Catálogo y regiones correctos tras el cambio; la ruta exige sesión.
- **Negocio vuelve a publicarse desde `main`.** Las ramas `release/ag153-negocio`, `release/ag154-negocio` y `release/ag155-negocio` ya no hacen falta.
- Copia PostgreSQL `pre-ag156` legible, sin ensayo de restauración. Reversión: `agestyles/commerce-api:rollback-ag156`, `agestyles/seller-web:rollback-ag156` y referencia anterior en el directorio privado ag156. Revertir antes la web y retirar la OTA que la API.
- No se registró ninguna devolución en producción ni se abrió la pantalla con sesión de administrador.

## 2026-12-22 · Claude · AG-157 limpieza de imágenes de la API

- Autorizado por Ernesto. Borradas cinco imágenes antiguas de la API (`de8cbc00`, `167b25b3`, `4f5b5759`, `041269a9` y `514de184`), sin contenedores asociados, con sus etiquetas `rollback-ag146`, `rollback-ag136` y `rollback-49919295573`. Disco: de 8,3 a 20 GB libres.
- Cron diario a las 5:25 (hora del VPS) con `tools/scripts/prune-api-images.mjs`: conserva la actual y las dos anteriores. [Reglas y cómo proteger una versión](runbooks/AG-157-imagenes-api.md). Tres pruebas, simulación sobre las imágenes reales y ejecución con el entorno de cron; todavía no ha tenido nada que borrar.

## 2026-12-22 · Claude · AG-158 mensajes de error y unidades disponibles

- Hallazgo de Ernesto: al pedir 2 unidades de un producto con 1, la app mostraba un error genérico. `c102856` explica la causa (stock, conexión, sesión) en Tienda, Catálogo y Negocio y limita la cantidad a las unidades de la oferta. `f3fa567` lleva el aviso a la barra de compra, porque en móvil quedaba medio tapado.
- [CI de `c102856`](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50989537540) y [CI de `f3fa567`](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50991939244) en verde.
- Ensayo en Chromium a 412 px con carrito simulado, solo en Tienda: límite, falta de stock, corte de red y producto añadido. Sin escrituras en producción.
- Publicado con autorización de Ernesto: Tienda y Negocio desde `f3fa567` y Catálogo desde `c102856`, imágenes `vps-ag158`. Contenedores sanos, HTTP 200 y apertura en Chromium sin errores.
- OTA para las huellas de 1.7.1 y 1.5.1, servidas por HTTPS: Tienda `228b29be-d387-4a6c-8350-9eb882e6b718` y Negocio `3cd53df5-6329-428e-aab7-07ac61c5ee1c`. Anteriores: `7457cfec-2dff-4976-8bf0-8b20c1b04b78` y `b6cd477a-7437-44ad-a7dc-e39836ae6725`.
- Reversión: etiquetas `rollback-ag158` de `buyer-web`, `seller-web` y `storefront-web`, y `updates-channel.mjs rollback`. Sin cambios de API, base de datos, DNS, secretos ni APK.
- Pendiente: recepción de la OTA en un teléfono y revisión de Codex.

## 2026-12-25 · Claude · AG-159 rendimiento y Lighthouse de las webs

- Pedido de Ernesto. Código en `f02e039`, **sin desplegar**. Medido con Lighthouse 12 en el VPS, con carga de 8 a 14 sobre 6 núcleos: una página de control sin JavaScript saca ahí 82–93 en rendimiento móvil, así que esa nota no es fiable en el VPS.
- Catálogo, producción → local: portada móvil 49 → 67–72, novedades móvil 43 → 70, portada escritorio 92 → 95–98 (una medida de 82), novedades escritorio 65 → 99, tiendas escritorio 65 → 100. Novedades pasa de 4,6 MB a 0,4 MB. Accesibilidad y SEO, 100; buenas prácticas, 100 salvo el error CORS de `/store/agestyles/events`, propio de medir desde 127.0.0.1.
- Causas: la portada repetía todas las consultas a la API en cada visita (ahora `lib/timed-cache.ts`: listas hasta 10 min, producto hasta 1 min, búsquedas sin caché); fotos originales; fuentes de Google; productos completos enviados al navegador; `HoverCaptions` y `useWebTooltips` medían toda la página con cada cambio.
- Tienda y Negocio, producción → local: accesibilidad 90–91 → 100 (Tienda; Negocio ya tenía 100), SEO 83 y 91 → 100, salto visual de Tienda en escritorio 0,164 → 0,006. Rendimiento móvil 36 → 32–39 y 38 → 49: el paquete de React Native Web (2,8 y 3,4 MB) impide llegar a 100.
- Descartado tras probarlo: `asyncRoutes` de Expo Router (la portada seguiría cargando unos 2,6 MB), `Suspense` alrededor de la página (salto visual de 0,30) y `content-visibility` en las tarjetas (baja accesibilidad a 96).
- Comprobado en Chromium con carrito simulado: vista rápida, agregar, fotos, tema claro y oscuro. Sin probar: copia sin conexión en navegador, Android y sesión iniciada en Negocio.
- Pruebas: 19 de 20 tareas; `commerce-api:test` y el typecheck de `merchant-onboarding` fallan en este worktree porque a ese paquete le falta `node_modules`. [CI](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/51726690558) parada en la auditoría de dependencias (AG-160), antes de lint, pruebas y Lighthouse.
- `check-lighthouse-budgets.mjs` exige ahora 100 en accesibilidad y SEO y 95 en buenas prácticas. **Codex:** revisión cruzada.
- Las mediciones sobre producción abrieron una tienda, una ficha y la portada de Tienda dos veces cada una: pueden haber dejado algún evento de visita y carrito vacío.

## 2026-12-25 · Claude · AG-159 y AG-160 publicación de las webs

- Autorizado por Ernesto. [CI verde de `b7ce3f5`](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/51738970938). Imágenes `vps-ag159`: Tienda y Negocio desde `05d7b22`, Catálogo desde `b7ce3f5` (solo cambia un título de Novedades cuando la API no responde).
- Contenedores sanos, HTTP 200, sin errores en Chromium en portada y ficha del Catálogo. Lighthouse en producción, móvil/escritorio: portada 79/96, novedades 76/99, tiendas 85/99, Tienda 39/56, Negocio 49/78; las otras tres categorías, 100 en todas. PageSpeed no se pudo usar sin clave (cuota agotada).
- Reversión: etiquetas `rollback-ag159` de `buyer-web`, `seller-web` y `storefront-web`. Sin cambios de API, base de datos, DNS, secretos, OTA ni APK.
- Límites nuevos: la CI compila el Catálogo sin configuración y lo mide con una clave falsa, así que audita las páginas sin productos.

## 2026-12-25 · Claude · AG-161 fallos de Tienda hallados por clientes virtuales

- Dos agentes usan Tienda en Android 11 y 14 virtuales desde el repo público `agestyles-testers`, con un filtro que solo permite leer la API real. Nota media: 5,5 antes y 7 después de `eff671e`.
- Visto en Android: la hoja de compra y el menú ya terminan por encima de los tres botones del sistema. `BottomSheet` también lo usa Negocio (sin probar allí).
- Visto en Chromium a 412 px: buscador primero y resultados debajo, «Ver moda» con subcategorías (1 → 5 productos), acceso a Comparar con el precio y la tienda más baratos, y vuelta al producto, a la lista o a Tiendas.
- La ficha se abre ahora en la primera variante que alguna tienda puede vender. Antes, con la primera talla agotada, mostraba «Agotado» y ningún precio.
- Pruebas: 19 de 19 tareas sin `commerce-api` en la primera tanda; en la segunda, las 44 de `buyer-experience`, tipos y lint. Sin desplegar ni OTA. **Codex:** revisión cruzada.
- Sin tocar: Catálogo web, donde una categoría principal tampoco incluye sus subcategorías; tienda en Favoritos; orden de los candidatos en Comparar.

## 2026-12-26 · Claude · AG-161 y AG-162 publicación y retirada del Catálogo web

- Decisión de Ernesto: retirar la web Catálogo y el acceso a Comparar. [CI verde de `0db38e1`](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/51879851064) y tercera prueba de los clientes virtuales sin fallos graves (8/10 los dos).
- Tienda y Negocio desde `0db38e1`, imágenes `vps-ag162`. OTA para 1.7.1 y 1.5.1, verificadas por HTTPS: Tienda `39aa29a9-5b90-4137-94db-2e16ab2ca062` y Negocio `eaf3173a-9f24-4b34-afab-3b1aa712953f`. Anteriores: `228b29be-d387-4a6c-8350-9eb882e6b718` y `3cd53df5-6329-428e-aab7-07ac61c5ee1c`. Incluyen los cambios de AG-159.
- `catalogo.eav-labs.com` lo atiende `agestyles-catalog-links` (`apps/catalog-links`, mismo puerto 18084). Producto y tienda devuelven una página con título, precio y foto que lleva a Tienda; el resto redirige con 302. `/sw.js` borra las copias del sitio antiguo. Negocio sigue compartiendo esos enlaces.
- El primer intento falló porque Docker no tiene rangos libres para otra red; el Catálogo se restauró solo y el servicio usa ahora la red `bridge`. No se borró ninguna red.
- Reversión: `docker compose -f infra/compose/catalog-links.yaml down`, y `docker update --restart=unless-stopped` y `docker start` de `agestyles-storefront-web`, que se conserva parado. Webs con `rollback-ag162`; OTA con `updates-channel.mjs rollback`.
- Privacidad, términos y cookies son ahora archivos de Tienda. Conservan sus marcas [PENDIENTE] de identidad legal y devoluciones. La página pública de planes desaparece.
- Sin cambios de API, base de datos, DNS ni secretos. Sin probar: OTA en un teléfono y sesión iniciada en Negocio.

## 2026-12-26 · Claude · AG-163, AG-164 y AG-165

- **AG-163, datos en producción**, autorizados por Ernesto: `medusa exec ./src/scripts/organize-fashion.ts` con `APPLY=1`, 26 cambios. «Ropa, calzado y accesorios» se llama «Moda» y contiene Ropa (17 productos), Calzado (1) y Accesorios (1). `Género` rellenado en 16. Las tres categorías demo de moda quedan ocultas y el banner «Ver moda» apunta a la nueva.
- Antes se guardó `pre-ag163-20261226T071251Z.dump`, se restauró en una base desechable y se ensayó allí dos veces. Precios, existencias, variantes, ofertas, fotos y fichas dieron la misma huella antes y después, también en producción.
- Reversión de los datos: reactivar las tres categorías `demo-moda*` y restaurar categoría y metadatos de los 18 productos, la ficha «Ropa» y el banner desde ese volcado.
- **AG-164**: módulo `packages/restock-alerts`, trabajo cada cinco minutos, `/store/agestyles/restock-alerts` y `restock-status`, `/admin/agestyles/restock-alerts` y pantalla «Agotados y avisos». Ciclo completo comprobado con PostgreSQL y Redis desechables: agotar, pedir, reponer y recibir el aviso (171 s). Los agotados sin marcar siguen ocultos.
- **AG-165**: botón de orden sobre cada listado; el orden sale del panel de filtros y ya no cuenta como filtro.
- Límite conocido: las facetas salen de la ficha con más productos, así que en «Moda» no aparece el botón «Unisex» aunque el sombrero lo sea.
- Nada de este código está desplegado. **Codex:** revisión cruzada.

## 2026-12-26 · Claude · publicación de AG-160, AG-163, AG-164 y AG-165

- Autorizado por Ernesto. [CI verde de `e873fb2`](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/51914804081). API por digest `sha256:6259b63d0f28…`, con `domutils` corregido (AG-160).
- Copia `pre-ag164-20261226T074231Z.dump` con índice legible. Migración `Migration20261226120000`: crea `agestyles_restock_watch` y `agestyles_restock_request`, vacías.
- Recreados `buyer-gateway` y `admin-gateway`. Rutas nuevas sin sesión: 401. Webs `vps-ag164`. Compose de producción fijado al digest nuevo.
- OTA para 1.7.1 y 1.5.1: Tienda `4f32e73f-7c6e-4ff7-9841-6c3b09bbab54` y Negocio `a071e1d5-033a-417f-815a-350f50bdf162`. Anteriores: `39aa29a9-5b90-4137-94db-2e16ab2ca062` y `eaf3173a-9f24-4b34-afab-3b1aa712953f`.
- Recorrido en Chromium contra producción, solo lectura: Moda con 19 productos, partes, género, orden por precio y ficha, sin errores.
- Reversión: OTA con `updates-channel.mjs rollback`; webs `rollback-ag164`; API `agestyles/commerce-api:rollback-ag164` y digest anterior en el directorio privado ag164. Las tablas nuevas no estorban a la API anterior. Revertir antes la web y la OTA que la API.
- Sin probar: aviso real en un teléfono y la pantalla «Agotados y avisos» con una sesión de producción. Disco del VPS: 7,3 GB libres (97 %).

## 26 dic 2026 · AG-166

Ayuda guiada de Tienda en `dd259e4`. Sin avatar. El chat libre conserva su opción de activación. TypeScript de buyer-experience, ESLint, exportación web y prueba de pasarela correctos. [Recorrido de Chromium y capturas](design/AG-166/README.md) con respuestas simuladas a 390, 920 y 1280 px. Sin producción, APK ni OTA.

## 26 dic 2026 · AG-167 · Borradores de ropa

- Autorizado por Ernesto para la tienda oficial únicamente en borrador. Volcado PostgreSQL previo con índice comprobado. Alta mediante el flujo de productos de Mercur y proveedor de fotos de AgeStyles. Sin modificar productos previos. Importación de 89 fichas en Moda → Ropa y 206 variantes. Cantidades del documento solo en metadatos de revisión. No crear ofertas ni asignar precios o existencias sin recuento y autorización.
- Verificados el estado de borrador, vendedor, SKU, tallas y las 89 imágenes WebP por HTTP. Cero canales de venta, ofertas, precios y niveles de inventario asociados. Las fotos funcionan por URL directa en el servicio de medios habitual. Evidencias y CSV privados fuera de Git.
- Negocio solo consultaba las primeras 100 fichas de 120 visibles al vendedor. `efdb663` incluye la segunda página, tallas y fotos completas. TypeScript, lint, formato y [CI](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/51919503491) correctos. Imagen web de prueba ag167 verificada y recorrido con sesión simulada y fichas importadas a 390 y 1280 px. No se sustituyó el contenedor público. Pendiente autorización para publicar Negocio web.

## 26 dic 2026 · Codex · AG-168 · Revisión de fotos

- Galería privada de 89 referencias con filtros. Primera clasificación de 24 fondos por sustituir, 37 encuadres por normalizar, 23 bordes por revisar, 3 modelos y 2 tomas especiales.
- La muestra generativa 003 altera etiqueta y mangas. Se recomienda separar el fondo conservando la fotografía de la prenda. Pendiente elegir método. Sin cambios en producción.

## 26 dic 2026 · Codex · AG-168 · Fotos de estudio en borradores

- Con autorización de Ernesto se aplicó el recorte de AgeStyles con el modelo isnet-general-use en un contenedor temporal. Composición cuadrada de 1200 px, ajustes de encuadre en prendas blancas y revisión visual. Se descartó la muestra generativa.
- Volcado previo con pg_dump y comprobación con pg_restore -l. Se preservaron originales y correspondencias privadas. Tras probar una ficha se actualizaron otras 71 mediante updateProductsWorkflow, solo imagen y miniatura de borradores de la tienda oficial.
- API del vendedor y comprobación HTTP de 89 imágenes WebP. Permanecen las mismas 206 variantes y los 89 borradores sin ofertas ni canales de venta. Comparativa y lista de 17 originales pendientes fuera de Git. Revisión cruzada pendiente.

## 26 dic 2026 · Codex · AG-169 · Recuento físico por talla

- Por petición del titular se revisaron las carpetas privadas por talla. Volcado previo indexado con pg_restore. Alta de un modelo en borrador con createProductsWorkflow y nueve sustituciones de imagen con updateProductsWorkflow. Originales y comparativas fuera del repositorio.
- Se vincularon los artículos al vendedor y se crearon niveles antes inexistentes en su almacén mediante batchLinksWorkflow y createInventoryLevelsWorkflow. Lectura posterior con la API de vendedor paginada, validación de variantes, fotos WebP y ausencia de ofertas y canales. Sin publicación ni precios.
- Las cantidades sin cifra se tomaron provisionalmente como una por modelo y talla, sin sumar tomas repetidas. Pendiente aclarar colores y fotos dudosas. Reconciliar contra los niveles actuales antes de corregir. No repetir la carga. La vista de Inventario de Negocio consulta solo los primeros 50 artículos.

## 26 dic 2026 · Codex · AG-170 · Galería de Disappear

- Añadida la imagen con modelo facilitada por el titular al borrador de Disappear mediante updateProductsWorkflow tras copia previa. Se mantuvo la miniatura original.
- Verificados orden 0 y 1 en la API de vendedor, HTTP 200 para ambos WebP y estado, variantes y existencias idénticos al recuento previo. Sin publicación. Pendiente revisión cruzada.

### AG-171 · 26 de diciembre de 2026

Se añadieron 47 ilustraciones con modelo como segunda imagen mediante el flujo de Medusa. Con la imagen aportada para Disappear, las 48 referencias con existencias tienen dos fotos. Se verificaron las 47 galerías modificadas en la API de Negocio, el orden, la portada y la descarga de los WebP. La comparación de las 207 variantes antes y después no mostró cambios. Los 90 productos siguen en borrador sin oferta ni canal. Se conservó una comparativa privada para revisión.

Pendiente de revisión cruzada antes de publicar, especialmente la letra pequeña de AS-P24-034, 052 y 081. La foto original tiene prioridad para verificar color y diseño. Las combinaciones esperan fotos de los demás artículos.

## 27 dic 2026 · AG-172 · Negocio y ventas manuales

- `f48aa95` muestra cuatro variantes y el resto con +N. La vista rápida y el editor permiten seleccionar, descargar y compartir fotos. La flecha y Atrás de Android devuelven a la vista rápida. Expo 54 incorpora expo-sharing y expo-file-system como dependencias directas. Preparar otra compilación nativa para compartir el archivo. En navegadores sin Web Share se copia el enlace.
- Pedidos ofrece registro e historial de ventas manuales cobradas, separados de los pedidos de envío. Se reutilizan la ruta de vendedor agent-sales y recordAgentSaleWorkflow con updateInventoryLevelsStep de Medusa 2.22.3. Mercur 2.4.1 identifica borradores propios por PRODUCT_ADD. Se comprueba también inventory_item_seller y la pertenencia del almacén. Las prendas de AG-169 sin oferta necesitan precio manual en USD. Se vuelve a validar el disponible bajo bloqueo. No se crean ofertas ni se activa el POS piloto.
- Solo titular o administración pueden delegar en gestores activos de la tienda. El movimiento registra al operador. Para venta directa de administración sin gestor se utiliza la clave member:<id> en agent_id, sin asiento de comisión. Revisar esta convención y la atribución antes de desplegar.
- Pasaron `node --test apps/business-app/test/*.test.mjs apps/commerce-api/test/manual-orders.test.mjs` (29), ESLint de ficheros modificados, typecheck de Negocio, `node_modules/.bin/tsc --noEmit -p apps/commerce-api` con TS 5.9.3 de la raíz y export web de Expo. El typecheck local de commerce-api selecciona TS 6.0.3 y da 11 errores en returns y verify-admin-return, fuera del cambio.
- Chromium con servicios simulados a 390, 768 y 1280 px en temas claro y oscuro. Selección de segunda foto, descarga, copia de enlace, editor, vuelta y venta delegada. Pendientes revisión cruzada, pruebas de dispositivo y verificación con servicios reales de una talla en borrador, saldo de gestor y movimiento de almacén. Sin despliegue ni escrituras de negocio.

## 27 dic 2026 · AG-173 · Publicación autorizada de Negocio

- CI de main correcta en [0d68d01](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52037034410) y [c07ec28](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52037418992). Antes de publicar se ensayó la ruta de ventas con Medusa en una copia temporal en memoria sin red externa, con Redis propio. Se comprobaron descuento por talla y atribución directa y delegada, esta última con agente solo de prueba. Se eliminaron los dos contenedores y sus volúmenes de prueba.
- API de `0d68d01` por digest `sha256:40ac27771151b68db3528a7d8ab3e4ae1baac35b88500d6c5d9c6d0b49a0eb8f`. Compose actualizó solo commerce-api, con comprobación healthy, /health y catálogo público. Sin migraciones, altas de agentes ni ventas en producción. La cuenta titular de AgeStyles obtuvo 76 referencias disponibles, 61 de borradores y cero gestores activos.
- Web `agestyles/business-web:vps-ag173` desde `c07ec28`. Se añadió CORS de Negocio a las fotos públicas en Nginx (nginx -t y reload) y una consulta para evitar respuestas antiguas en caché. Chromium contra la imagen previa al cambio y el dominio real completó el inicio de sesión, descarga de segunda foto, copia de enlace, editor, vuelta y selección de un SKU de borrador en Pedidos sin confirmar. La consulta opcional de características devuelve 404 en el borrador sin oferta, según el criterio existente de AG-28. Imágenes anteriores con etiqueta rollback-ag173 y copia de compose.env en el directorio privado ag173.
- `android-release.py apk business` produjo Negocio 1.6.0 (17) para ARM64. Tras el límite de disco se retiraron intermediarios regenerables de Gradle y CMake de compilaciones previas de AgeStyles. Tras el límite de memoria se reanudó el script con el prebuild y bundle de la misma revisión y un núcleo para limitar Metro. Se conservaron las comprobaciones de firma, alineación, Firebase, huella y OTA de producción. Huella `d80e23d99e2cae2a101151b6b281e3eb223a55c4`. Sin cambio de versión mínima. El teléfono no está conectado a ADB.
- `publish-apk.sh` publicó [Negocio 1.6.0](https://descargas.eav-labs.com/releases/AgeStyles-Negocio-1.6.0-arm64-v8a.apk) y el alias agestyles-negocio-latest. SHA-256 verificado por HTTPS `3a024c3c0df206589cbe875b699b67ad2cff77a3c3a8c12e8b2fe9c3af89d83b`. La tarjeta se actualizó en utilitaria `4b76da7`. El controlador ya indicaba blocked_local_changes antes de esta sesión por una diferencia de Utilitaria respecto a su última revisión desplegada.

## 27 dic 2026 · Claude · AG-174 · Descargas e instalación de Negocio 1.6.0

- La sincronización de la página la hizo Codex (utilitaria `4b76da7`, avance rápido de la copia local) y quedó sin registrar. Comprobado: la página pública es idéntica a `download-site/public/index.html`, el controlador está en `current` y el alias, la APK y su SHA-256 coinciden.
- La 1.5.1 (16) y la 1.6.0 (17) comparten paquete y certificado, y llevan las mismas 22 bibliotecas ARM64. En un emulador Android 14 de GitHub Actions, `adb install -r` de la 1.6.0 sobre la 1.5.1 terminó bien y conservó la fecha de primera instalación ([ejecución](https://github.com/ErnestoArtime/agestyles-testers/actions/runs/52047878782)).
- No se comprobó el arranque. En ese emulador x86_64 las dos versiones se cierran con `SoLoaderDSONotFoundError: libreactnative.so`, porque SoLoader busca en `lib/x86_64` y la APK solo trae `arm64-v8a`. No indica un fallo en teléfonos ARM64, pero tampoco lo descarta.
- La 1.5.1 no recibe la 1.6.0 por OTA (otra huella): hay que instalar la APK. Pendiente en el teléfono: abrirla, sesión conservada, compartir foto y Pedidos sin confirmar una venta.

## 27 dic 2026 · Claude · AG-176, AG-177 y AG-178 · Ficha de producto, tiendas y ubicación

- `product-sheet.tsx` une consulta y edición con el mismo orden de bloques y un solo guardado. `POST /vendor/agestyles/products/:id/changes` valida todo y crea una única solicitud con `stageProductChangeWorkflow`: Mercur 2.4.1 admite una pendiente por producto y vendedor, y su ruta de producto ignora `variants`. `GET` indica si hay una pendiente. Regla nueva en `seller-lab-gateway.mjs`. En borradores Mercur aplica al momento y el aviso ahora lo dice.
- La dirección de la tienda usa el buscador de Ruta Habana que ya tenía Tienda (`api-client/places`), por la pasarela del comprador. `reverseGeocode` no lo llamaba ninguna pantalla y sigue sin uso.
- `location_public`: Mercur publica todo `seller.metadata` en `/store/sellers`. Si la tienda oculta su ubicación, punto, calle y referencia se guardan cifrados (AES-256-GCM, clave derivada de `JWT_SECRET`) en `agestyles_info.private_place`. Rotar `JWT_SECRET` obliga a marcarla de nuevo. El precio por distancia sigue leyendo el punto. Las tiendas actuales siguen públicas y una app antigua no cambia la elección.
- `StoreAvatar` (logo o iniciales) en Tiendas del marketplace, elección de tienda, Más y menú web.
- Probado en el laboratorio de `agestyles-testers` (`.github/workflows/laboratorio.yml`): API real, base propia y tiendas ficticias. Nombre y variante retirada en una solicitud, aprobada y aplicada. Con la ubicación oculta, `/store/sellers`, `store-info` y `store-directory` devuelven solo el municipio. Sin probar: características con familia, subir fotos y cálculo de entrega por distancia con ubicación oculta.
- Sin despliegue. Orden al publicar: API, pasarela de Negocio, web y OTA de Negocio 1.6.0. Tienda solo cambia por código compartido.

## 27 dic 2026 · Claude · AG-175 · Recorrido de las apps en emulador

Android 14 (API 34) con las APK x86_64 de este código y API de laboratorio. Compra de invitado, venta manual y descuento de stock terminaron bien. Sin corregir, a la espera de Ernesto:

- Negocio: Atrás cierra la app desde pantallas secundarias (Nuevo pedido manual y Perfil de la tienda). `predictiveBackGestureEnabled: true` y `ReactActivity` de RN 0.81.5 solo registra su callback con Android 16 (`isAtLeastTargetSdk36`). La APK 1.6.0 lleva `enableOnBackInvokedCallback`. Tienda lo tiene en `false`. Cambio nativo.
- Negocio: `inventory.tsx` pide `limit=50` sin paginar y busca solo en esos; el Resumen usa `limit=50` y deja de contar pedidos abiertos y stock bajo al superarlo. Visto en el código, no reproducido.
- Negocio: `order-details.tsx` muestra `order.subtotal`, que incluye el envío (43 + 3 = 43). Tienda usa `item_subtotal`.
- Tienda: sin anuncios activos, la portada de repuesto crece sin límite en Android (`heroImage` con `height: 100%`) y oculta el catálogo.
- Tienda: talla preseleccionada; un único método de pago que hay que tocar con el botón gris sin explicación; sugerencias de dirección bajo el municipio; envío «Por confirmar» tras elegirlo; confirmación con `og_…` mientras la tienda ve «Pedido #1».
- CI de `e81b7e3`: falló al iniciar contenedores, antes de ejecutar pruebas.

## 27 dic 2026 · Claude · AG-179 y AG-180 · Recorrido de procesos, compra, venta manual y puesta en venta

- AG-180. `createOffersWorkflow` no se usaba en ninguna ruta de Negocio: el alta decía «completa el precio y las existencias en Productos» y no había dónde. `POST /vendor/agestyles/products/:id/changes` admite `sale` (precio USD por variante y primera existencia) y `publish`; `GET` devuelve `sale` y `can_sell`. Cerrojo por tienda y producto. Al cambiar un precio se reenvían los demás de la oferta, porque Mercur borra los que no recibe. Si la variante ya tiene un artículo de inventario de la tienda (AG-169) se reutiliza y no se duplica; si no, se crea y la entrada queda en Movimientos. Publicar exige precio, añade el canal y limita el producto a su tienda en `product_seller`.
- `POST /vendor/agestyles/products` elige otra dirección pública si el nombre ya existe: dos productos con el mismo nombre daban 400, también entre tiendas. Un SKU de variante repetido se rechaza al enviarlo; antes quedaba en revisión y no se podía aprobar.
- Verificar un pago manual no cambia `payment_status`. No se captura, porque un pago puede cubrir varias tiendas. `GET /vendor/agestyles/order-payments` da a la tienda el estado de sus comprobantes, sin referencia ni imagen. Regla nueva en la pasarela.
- Inventario y Resumen leen todas las páginas. Subtotal sin envío. Moneda como «USD». Venta manual con fotos, pedido arriba y confirmación. Tienda: talla sin preseleccionar, envío en el resumen al elegirlo, método único marcado, sugerencias bajo la calle, campo visible con teclado, número de pedido en la confirmación y portada sin anuncios corregida.
- Android 14: Atrás vuelve de Nuevo pedido manual a Pedidos con el gesto predictivo desactivado.
- Batería `agestyles/lab/procesos.mjs` de `agestyles-testers`, por las pasarelas reales: compra en dos tiendas, pagos, entrega, devolución, última unidad, cupones, comisiones, avisos, inventario, revisión, suspensión, permisos y puesta en venta. Todos los procesos pasan en su última ejecución; la segunda pasada completa dio 7 avisos, de los que uno era un fallo real (SKU) y el resto datos repetidos o esperas cortas de la prueba.
- Sin resolver: ninguna app puede cancelar un pedido, así que su reserva de stock no se libera. La devolución no revierte la comisión del gestor (visto en el código). El titular publica productos nuevos sin revisión, pero sus ediciones sí pasan por ella.
- Sin despliegue ni migraciones. Orden: API y pasarela de Negocio, webs, OTA de Tienda y APK Negocio 1.6.1.

## 27 dic 2026 UTC · AG-181 · Codex

- `9256a5b` separa la venta y la comisión en pasos compensables de Medusa 2.22.3. Reproduje una venta huérfana al fallar la comisión. La prueba ejecuta el workflow real con servicios en memoria y comprueba que vuelven el stock y el historial y desaparece la venta.
- Negocio y la API validan límites de precio y existencias iniciales. La ficha y Pedidos calculan disponibilidad por almacén de la tienda descontando reservas. Se rechazan altas de stock obsoletas o variantes que desaparecieron al editar precios. La venta manual conserva tallas propias sin oferta al publicar otras y comprueba de nuevo que sigan sin oferta al cobrar. El precio sugerido excluye tarifas por cantidad o región. No cambia la tienda pública.
- `47e52ff` impide que la API interprete un precio vacío como cero. Se mantiene la admisión previa de un cero explícito.
- Pasaron `node --test --test-concurrency=3 apps/{business-app,commerce-api}/test/*.test.mjs` (157), `corepack pnpm --filter @agestyles/sales-commissions` con test, typecheck y build, las 10 pruebas de manual-orders y sale-workflow tras recompilar, typecheck de Negocio, `node_modules/.bin/tsc --noEmit -p apps/commerce-api` y ESLint de los archivos cambiados.
- Pendientes CI y revisión cruzada. Sin despliegue, migraciones, datos de producción ni prueba física. No se cambiaron cancelaciones ni comisiones por devoluciones.

## 27 dic 2026 — AG-182 a AG-185 (claude), sin publicar

- **Avisos propios (AG-182).** `DialogProvider`/`useDialog` en `@agestyles/ui-native`: `confirm()` pregunta y
  `notify()` informa, con cinco tipos (`info`, `success`, `warning`, `error`, `danger`). Se ha retirado
  `lib/confirm.ts`; ninguna app usa ya `Alert.alert` ni `window.confirm`. No hace falta librería nueva.
- **Codificadores (AG-183).** Filas sin iconos sueltos: tocar una abre sus opciones con texto. Categorías con
  ramas plegables y buscador, formularios en hoja, y pregunta antes de ocultar, borrar o dejar de ofrecer.
- **Agotados y avisos por tienda (AG-184).** Ahora es `/vendor/agestyles/restock-alerts` y solo alcanza productos
  con oferta de la tienda seleccionada (ver con `products: view`, cambiar con `edit`). La ruta y la pantalla de
  administración desaparecen. Migración aditiva `Migration20261227120000` (`seller_id` en
  `agestyles_restock_watch`); lo elegido antes por la administración cuenta para las tiendas que venden el
  producto hasta que una lo desactive. **Al publicar: API con migración y las dos pasarelas.**
- **Menú (AG-185).** Con tienda y administración, el menú enseña una de las dos y lo dice arriba; en el móvil la
  barra de administración es azul noche y la de tienda lleva el nombre de la tienda.

## 27 dic 2026 UTC · AG-187 · Codex

- Confirmada CI de AG-181 en [#641](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52065896384). Revisión cruzada pendiente.
- `fdef5e8` corrige el informe de Comisiones de Negocio. Cuenta solo ventas cobradas, incluye el primer día completo por defecto y separa el historial personal del de la tienda. Páginas de 20 en ambos, reintento de consultas y reinicio al cambiar de tienda. Informe, historial y CSV respetan filtros de gestor, tienda, origen y pago.
- El CSV conserva los estados y distingue «Venta directa». Rechaza exportaciones de más de 5.000 ventas para evitar entregar datos incompletos. El informe indica si supera 10.000 cobros. En móvil se comparte un archivo de ventas o movimientos mediante Expo Sharing, con texto como alternativa si no está disponible.
- Pasaron 163 pruebas con `node --test --test-concurrency=2 apps/{business-app,commerce-api}/test/*.test.mjs`, build, test y typecheck de sales-commissions, ESLint y git diff --check. Typecheck de Negocio tras regenerar rutas locales de Expo y `node_modules/.bin/tsc --noEmit -p apps/commerce-api` tras recompilar restock-alerts. Pruebas de rutas con servicios en memoria y del adjunto con módulos nativos simulados. Sin pruebas físicas ni cambios en producción. Pendientes CI y revisión.

## 27 dic 2026 UTC · AG-188 y AG-189 · Codex

- `875d821`. El titular con cuenta de gestor puede ver su saldo. Se separan las páginas de retiros personales de las pendientes de resolución, se confirma el pago o rechazo y se evita que la falta de permiso de catálogo de un gestor bloquee su saldo. Búsqueda de productos para comisiones por páginas con aviso al alcanzar el límite de 2.000.
- Movimientos descarta respuestas obsoletas, reinicia filtros al cambiar de tienda o artículo, ordena empates por ID y fija el intervalo para las páginas y el CSV. Si supera los 5.000 registros se pide acotar los filtros.
- Pasaron `node --test --test-concurrency=3 apps/{business-app,commerce-api}/test/*.test.mjs` (167), las pruebas de páginas y CSV, `corepack pnpm --filter @agestyles/business-app typecheck`, `node_modules/.bin/tsc --noEmit -p apps/commerce-api`, ESLint de AG-188, Prettier y git diff --check.
- AG-189. La CI #645 de AG-187 falló al buscar un producto que A2 vendiera y B2 no. Los datos del laboratorio solo daban a A2 una oferta compartida. `e5cbc52` prepara una oferta de otro producto a cero unidades y la busca por SKU en la sesión de A2. Se mantienen las denegaciones para B2. `91af70a` formatea el script. Pasaron tipos y node --check. El registro de contenedores rechazó la descarga por límite de datos en #650. Queda validar la prueba HTTP con la CI de main y revisar los cambios. Sin despliegues ni escrituras en producción.

## 27 dic 2026 UTC · AG-190 · Codex

- `78a5beb` corrige el tipo de la variante sin SKU en el laboratorio AG-189. La [CI #654](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52069653804) pasó completa para AG-187 a AG-189.
- `b312179`. Cada catálogo de tienda muestra sus propios precios, disponibilidad y agotados elegidos. El catálogo general sigue dando prioridad a las ofertas disponibles. Se conserva la selección heredada de administración. Negocio muestra también las opciones agotadas de productos con otras tallas disponibles.
- La ficha de Tienda distingue el fallo al consultar disponibilidad de un agotado. El cliente y la API comprueban que una tienda con avisos activos venda la variante solicitada. Se mantiene la posibilidad de cancelar solicitudes previas desde la ficha de una opción agotada. El trabajo de avisos usa el bloqueo por cliente de Medusa, comprueba cada solicitud antes de enviarla y continúa con las demás si alguna falla. La disponibilidad para notificar sigue siendo la de la variante en el mercado.
- Pruebas locales con `node --test --test-concurrency=3 apps/{commerce-api,business-app}/test/*.test.mjs` (170), buyer-experience (47), api-client y restock-alerts. Tras el último ajuste pasaron otra vez las 16 pruebas específicas de catálogo y reposición. Pasaron typecheck de commerce-api, business-app, buyer-experience, api-client y restock-alerts, Prettier, ESLint y git diff --check. En la CI #655 pasó la prueba HTTP con dos tiendas y dos clientes. Sin despliegue, escrituras en producción ni prueba de recepción en un teléfono.
- [CI #655 completa en verde](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52070103834). Pendiente revisión cruzada.

## 27 dic 2026 — AG-186 y AG-195 a AG-201 (claude), sin publicar

Recorrido de las dos apps con varios emuladores contra la API de laboratorio. Corregido y en `main`:

- **AG-198.** Pedidos con dos productos de una tienda: Mercur 2.4.1 emparejaba línea y oferta por posición. Parche
  `patches/@mercurjs__core@2.4.1.patch` ([motivo y vuelta atrás](design/AG-198-parche-mercur.md)). Consulta de solo
  lectura en producción: 7 pedidos, ninguno afectado.
- **AG-195.** `request_id` en `agent-sales` e `inventory-movements`: repetir un intento devuelve lo ya registrado.
- **AG-196.** Sin servidor la sesión se conserva y se recupera sola; con 401 se cierra y se dice.
- **AG-197.** `KeyboardArea` en `ui-native` (Android ya no encoge la ventana), errores visibles con el formulario
  desplazado y pregunta antes de recargar con cambios sin guardar.
- **AG-199.** Permisos de los roles de pedidos (`orders: edit`) y contabilidad (solo lectura). Contabilidad no se ha
  probado en la app.
- **AG-200.** `store/agestyles/order-status` para el historial; los avisos con `order_…` abren su compra.
- **AG-201.** `admin/agestyles/product-changes/:id` enseña qué cambia, guarda el motivo y avisa a la tienda;
  `admin/agestyles/order-payments`; confirmación al activar el mantenimiento (sin probar en pantalla).

- **AG-202.** Tiendas nuevas: `lib/store-warehouse.ts` crea almacén, zona y «Recogida en tienda» al poner el primer
  precio (la entrega a domicilio solo si la plataforma la calcula). Invitaciones de equipo en `/aceptar-equipo`, con dos
  reglas nuevas en la pasarela de Negocio. `/entrada` como dirección propia de la entrada. Cupones por día de La Habana,
  tarifa propia ignorada si no tiene importes para el modo activo, y diseños de una columna que dejaban la Tienda en
  blanco.

**Al publicar:** API con tres migraciones aditivas (`restock-alerts` 20261227120000, `inventory-movements`
20261227150000, `sales-commissions` 20261227151000), las tres pasarelas, webs, OTA de Tienda y APK de Negocio 1.6.1.
Las migraciones de módulos distintos no pueden llamarse igual: Medusa salta la segunda.

**Pendiente de Ernesto:** imagen obligatoria al pagar en efectivo, exigir contacto para vender, borrar la cuenta y precio
de la entrega a domicilio de las tiendas nuevas mientras la plataforma use precio fijo.

## 27 dic 2026 UTC — AG-203 (claude), sin publicar

Segunda batería con emuladores (Tienda, Negocio, Administración y aspecto). Corregido y en `main`, sin migraciones:

- **Administración.** `middlewares.ts` comprueba en cada `/admin/*` que el usuario sigue existiendo: la sesión de quien
  perdía la administración valía un día. Se puede volver a dar. Las altas `PRODUCT_ADD` pendientes se aprueban o rechazan
  desde `product-changes/:id`. Bloqueo en decisiones de categoría, producto y pago de plan. Cerrar una tienda abierta la
  suspende antes; el motivo lo ve su equipo al entrar. Eliminar una tienda cuenta también sus ventas registradas.
- **Equipo.** `vendor/agestyles/member-invites/:id` reenvía (POST) y retira (DELETE); regla nueva en la pasarela de
  Negocio. Solo acepta la invitación el correo invitado. Las pendientes cuentan para el límite de miembros.
- **Planes.** Las fechas son días de La Habana. Un producto oculto por el plan no se publica a mano.
- **Negocio.** Tallas de la lista del marketplace en productos ya creados, aviso que abre su pedido, confirmación antes de
  preparar, textos de recogida, nombres en ventas manuales y Análisis sin el importe descontado por cupones.
- **Tienda.** El cupón se revisa al cambiar el carrito y otra vez al comprar.

Comprobado en laboratorio con `procesos.mjs` (bloques 1 a 6 y 8 a 26) y en pantalla. No vistos en pantalla: domicilio sin
ubicación, error de imagen de banner y límite de miembros.

**Para Codex:** tras «Iniciar preparación» nadie puede cancelar (AG-191), y la tienda no puede registrar que cobró en mano
un pedido en línea, así que la comisión del gestor queda pendiente (AG-193).

## 27 dic 2026 UTC — Codex y subagentes Astra · AG-191 a AG-194

Ernesto pidió preparar y probar sin publicar. Toma en `791cd6d`. Se integró la segunda ronda de Claude hasta `3411e0c` y se conservó su validación de cupones en un único hook. Sin despliegues, migraciones, cambios en Descargas ni escrituras en datos reales.

- **AG-191** · `a04c710`, `3ed59fc` y pasarela en `8f5395c`. [Cancelación por tienda](design/AG-191-cancelaciones.md). Mercur 2.4.1 revierte la preparación pendiente de despacho, Medusa 2.22.3 libera las reservas. Probado el rechazo de preparaciones ajenas, despachadas y sin vínculo de inventario. La operación se puede reintentar tras una interrupción entre paquetes. La prueba HTTP del pedido mixto prepara B2 antes de cancelarlo dos veces y comprueba existencias, autorización y entrega de A2.
- **AG-192** · `f6ad4c9`, `a6a8b4a`. La recepción de Administración usa el workflow de devolución de Mercur y encadena la liquidación del gestor mediante pasos compensables de Medusa. Se verifica la oferta y el almacén original. Si las entregas de una misma línea fueron desde varios almacenes, no se elige uno por aproximación. Se prorratea en céntimos la comisión original de la línea, incluso la de umbral, según la cantidad recibida acumulada. Se conservan los retiros y el débito se compensa con ingresos futuros. No se recalculan otras ventas ni se modifican saldos históricos en lote. En ventas antiguas se exige correspondencia inequívoca de producto, variante, precio y cantidad. Historial, detalle y PDF suman pedidos vigentes y mantienen el envío que Medusa no haya devuelto. Este ajuste no ejecuta un reembolso bancario.
- **AG-193** · `cfb3592`, `0a5dc24`. Validación de cupón al cambiar el carrito y en `completeCartWithSplitOrdersWorkflow.hooks.validate` de Mercur 2.4.1. Se comprueban precios, dirección, proveedor y envío antes del pago. Las operaciones de un mismo carrito se serializan. Dos carritos diferentes que usan simultáneamente el último cupón de un mismo cliente no comparten bloqueo por cliente. El punto de entrega se conserva en memoria para el mismo carrito, municipio y calle cuando la API omite los metadatos. Efectivo admite referencia sin imagen y Administración mantiene la verificación según ADR-005. La declaración de efectivo por el vendedor queda abierta como decisión de producto.
- **AG-194** · `8f5395c`, `b1ebb80`, `b306952`. Solo el titular con permiso de gestión publica y edita directamente una ficha exclusiva. Se contrasta la membresía, autoría, restricción de catálogo y ofertas. El precio propio sigue siendo por tienda. Los cambios sobre fichas publicadas de otras modalidades se someten a revisión con `stageProductChangeWorkflow` de Mercur 2.4.1. La ficha compartida no admite escritura directa de características globales. También se corrigieron el cambio de cuenta y tienda en avisos, guardado de preferencias, errores de acceso y recuperación, borrado de teléfono y etiqueta de dirección y reintentos de lecturas. Una prueba de privacidad comparaba tres letras con un valor codificado aleatorio. Ahora comprueba la referencia completa y que el campo público sea nulo.

Comprobaciones locales con `node --test --test-concurrency=1 apps/{business-app,commerce-api}/test/*.test.mjs` (199 de 199), pruebas de los seis paquetes sales-commissions, manual-payments, domain, api-client, features-buyer y buyer-experience (56 de Tienda), ESLint y Prettier de cambios y cuatro comprobaciones de pasarela en bucle local. La prueba de compensación emplea el paso real de inventario de Medusa con servicios en memoria y simula la confirmación de Mercur. Pendiente de prueba de devolución con inventario de laboratorio y de revisión cruzada.

[CI #676](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52119623387) verde sobre `b306952`, incluidos compra de dos tiendas, comprobantes, publicación, variantes, pasarela, cancelaciones, pagos concurrentes, totales CUP y exportaciones web. En local se reconstruyeron los paquetes de servidor y se regeneraron las declaraciones de Expo Router que aún no incluían `/entrada`. Pasaron `pnpm typecheck` por filtro en los seis paquetes anteriores, features-notifications y business-app y `tsc --noEmit -p apps/commerce-api`. Seguimiento en AG-174 y AG-204 a AG-206.

`android-release.py apk business` en copia aislada de `b1ebb80` generó Negocio 1.6.1 (18) ARM64 en `~/.local/share/agestyles-android/AgeStyles-Negocio-1.6.1/AgeStyles-Negocio-1.6.1-arm64-v8a.apk`. SHA-256 `b9a79ed457c45494f0764f3fe426f4e3ff9aea15be23f205f832892b9a8b9620`. Pasaron verificación de firma, paquete, versión, recursos de Firebase, configuración de red y huella de actualizaciones. Binario privado configurado para los servicios de producción. No publicado ni instalado. El commit posterior `b306952` solo cambia una prueba de la API.

## 28 dic 2026 UTC — Codex · AG-207

Toma en `e95b7e1`, cambio en `47c3484`. Las APK de Negocio 1.6.0 y 1.6.1 carecían de icono pequeño de notificación en el manifiesto. El plugin de expo-notifications 0.32.17 usa ahora la pajarita blanca del SVG de Negocio sobre transparencia en un PNG de 96 px. Se mantienen los iconos de inicio y de Tienda. Es un cambio nativo que requiere instalar la APK nueva.

Pasaron Prettier, 38 pruebas y typecheck de business-app, [CI #677](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52198627819) y `android-release.py apk business` en copia aislada. Verificados bordes transparentes, figura blanca y tamaños 24, 36, 48, 72 y 96 px tras prebuild. En el APK firmado, `aapt dump xmltree` y `aapt dump --values resources` vinculan los dos metadatos de Expo y Firebase con `drawable/notification_icon` en las cinco densidades.

APK privada en `~/.local/share/agestyles-android/AgeStyles-Negocio-1.6.2/AgeStyles-Negocio-1.6.2-arm64-v8a.apk`, código 19, SHA-256 `4270aec6cffceb575ae49eff94264274f4d0068bf3c8193980e2ab067b4b4b4d`. Sin publicar ni enviar avisos reales. Falta la comprobación en el teléfono de Ernesto.

## 28 dic 2026 UTC — AG-208 a AG-211 (claude), publicado

Autorizado por Ernesto en la sesión: «Luego que hagas todo eso publica todo».

- **AG-208.** Decisión de AG-205: la tienda registra sola que cobró. `lib/store-collection.ts` y
  `POST vendor/agestyles/orders/:id/collect` (orders: edit o manage) crean un pago manual por el total, ya verificado, o
  verifican el del comprador si coincide. `reviewed_by` guarda `mem_…` y `order-payments` devuelve quién, cómo y cuándo.
  La comisión sale por `PAYMENT_VERIFIED`. ADR-005 enmendada. Un pedido cobrado ya no se cancela desde la tienda.
- **AG-209.** `use-leave-guard` pregunta al salir con cambios, también por el menú. `lib/sections.ts` es la única lista de
  secciones y oculta las que un rol solo podría mirar. En Android se elige CSV o Excel (`File.pickFileAsync`);
  `domain/inflate.ts` descomprime sin `DecompressionStream`, que Hermes no tiene.
- **AG-210.** Las 11 mejoras. `OperationList` recibe `save` y pone la barra de guardar; `BusinessHeader` recibe `back`.
  Tienda pregunta primero si se recoge (`lib/pickup.ts`): la dirección del pedido es entonces «Recogida en la tienda».
  El inventario por producto con «Deshacer» es de la vista móvil; la tabla del navegador sigue por talla.
- **Comprobado** en Android 14 virtual y con `procesos.mjs` 23, 24, 27 y 28 (25 de 25). Selector de archivos probado con
  el proveedor de Descargas de Android, no con Drive.

**AG-211, producción**, todo desde `64978fd` (CI verde):

- Copia `pre-ag211-20261228T030723Z.dump`. Las migraciones se ensayaron sobre ella en una base desechable: mismas filas.
  Aplicadas `20261227120000`, `20261227150000` y `20261227151000`.
- API `sha256:409a44a2c9cc…`, tres pasarelas recreadas desde `agestyles-deploy`, webs `vps-ag211`.
- OTA de Tienda 1.7.1 `a235c374-86e2-41f6-9506-212e7ddcba1a` (anterior `4f32e73f-7c6e-4ff7-9841-6c3b09bbab54`).
- Negocio 1.6.3 (20), huella `3578fc21…`, SHA-256 `33ac6253…`. Sustituye a las privadas 1.6.1 y 1.6.2. La 1.6.0 no la
  recibe por OTA. Versión mínima sin cambios.
- En producción solo se ha mirado: catálogo, rutas nuevas sin sesión (401) y Negocio web con una cuenta demo.
- **Vuelta atrás:** OTA con `updates-channel.mjs rollback`; webs `rollback-ag211`; API con
  `~/.local/share/agestyles-deploy/ag211/compose.before`; pasarelas en el commit de `ag211/old-head`. Las migraciones son
  aditivas y la API anterior las ignora. Revertir antes las webs y la OTA que la API.

## 28 dic 2026 UTC — AG-212 a AG-215 (claude), sin publicar

Las cuatro decisiones aceptadas por Ernesto el 28 dic. Código en `569f871`. Sin migraciones ni dependencias nuevas.

- **AG-212.** `lib/home-delivery.ts`: la tienda ofrece domicilio y, con precio fijo, escribe el suyo (0 es gratis). Al dejar
  de ofrecerlo la opción se oculta con `enabled_in_store=false`, no se borra. Mantiene igual `fulfillment.delivery` de la
  información. La ruta no se llama `delivery` porque ese módulo depende del plan.
- **AG-213.** `requireContactToOffer` exige WhatsApp o teléfono (vale el antiguo `whatsapp_phone`) para la primera oferta de
  una variante y para publicar. Cambiar precios sigue libre. Una tienda con ofertas no puede quitar su último contacto.
- **AG-214.** `onlineSaleLines` guarda `discount` por línea, sin tocar `unit_price`. El porcentaje, los totales, los informes
  y las devoluciones parciales usan lo pagado. La comisión fija por unidad no cambia.
- **AG-215.** `POST store/agestyles/account/delete` con la contraseña, en una sola transacción SQL. La fila de `customer`
  queda sin datos y con `agestyles_account_deleted_at`; la identidad se borra. Un pedido en curso conserva la entrega y
  `anonymize-deleted-accounts` (4:50 UTC) lo limpia al terminar, como mucho a los 60 días. Quien también gestiona una tienda
  o la administración no puede borrarse solo. También limpia `payment_session.context` (Medusa copia ahí al cliente entero)
  y las direcciones de carrito huérfanas, **de cualquier cliente**, en cuanto se borre la primera cuenta.
- **Se conservan** importe y referencia bancaria de los pagos. Las copias de seguridad no se tocan.
- **Comprobado:** SQL sobre una copia de producción; `procesos.mjs` 6, 12, 17, 19, 24 y 27 a 32 (84 de 84); pantallas en
  Android virtual, también en oscuro y con letra 1,3. La primera CI (52222512202) no llegó a ejecutar pruebas: falló la
  descarga de una imagen de Docker.
- **Al publicar:** primero API y pasarelas de Tienda y Negocio, después webs y OTA.

### AG-216 · Portadas de estudio de la tienda oficial (28 dic 2026 UTC)

- Reserva `d796363`, código `3410574`. Autorización explícita de Ernesto para sustituir únicamente las once portadas en producción. Fotos 10, 11, 12, 21, 22, 23, 24, 32, 34, 36 y 37 de la selección, respectivamente AS-P24-016, 017, 018, 027, 034, 035, 037, 060, 064, 065 y 066.
- Se usaron originales de Drive y tratamiento de AG-168 (ISNet, silueta principal, fondo gris claro, sombras y 1200 × 1200). En 037 se recalculó la máscara con saturación y desenfoque sobre una copia de análisis invertida horizontalmente para recuperar la camiseta completa. Los píxeles de la prenda proceden de la toma original.
- Antes de escribir se hizo `pg_dump -Fc` y se verificó el índice con `pg_restore -l`. Carga de 11 archivos, comprobación HTTP y visual de los WebP, `updateProductsWorkflow` primero en 016 y después en las diez restantes con validación de identidad, borrador y galería. Comprobación por API Negocio y comparación SQL de las 90 fichas del lote y 207 filas de inventario y reservas. Cambiaron 11 portadas, se conservaron los identificadores, URLs y posiciones de las secundarias. Sin publicar fichas ni modificar precios o stock. Retirado el script temporal del contenedor.
- Respaldo privado en `~/.local/share/agestyles-inventory/doc-2024/count/ag216`. Para revertir con autorización, comprobar que cada portada sigue siendo la de `after.json` y reponer la URL de `before.json` como miniatura y primera imagen conservando el resto de la galería. Comparativa local en `age-revision-169/portadas-11.{html,pdf}`. Chromium sin JS a 360 y 1280 px mostró 22 imágenes y sin desbordamiento.
- Negocio permite preparar la portada al crear y elegir otra desde la galería al editar, con vista previa y confirmación. Usa el permiso y cuota de AI Studio y la capacidad opcional `studio_photo`. Conserva el modo transparente. El filtro rechaza recortes pequeños como el original de 037. La corrección especial de esa máscara fue manual. No se desplegó la API ni la aplicación.
- ESLint y Prettier en los archivos, typecheck de Negocio, `pnpm --filter @agestyles/sales-commissions build` para regenerar tipos locales y `tsc --noEmit -p apps/commerce-api` correctos. `node --test --test-concurrency=2` sobre las suites de Negocio (39) y API (172), todas correctas. Composición local con las once máscaras revisadas y rechazo de la máscara incompleta. Pendiente revisión cruzada y prueba en teléfono tras despliegue autorizado.
- CI completa de main correcta en [52224859807](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52224859807) tras AG-217.

### AG-217 · Aislar el ensayo de notificaciones (28 dic 2026 UTC)

- Reserva `b608db4`, cambio `c04d444`. El ensayo de pedidos de [52223415537](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52223415537) encontró dos avisos pendientes en lugar de uno entre las 04:29 y las 04:31 UTC. Coincidió con el cron de stock bajo de las 04:30. El log no indica el tipo del aviso adicional.
- Solo el contenedor desechable de CI usa `AGESTYLES_LOW_STOCK_THRESHOLD=-1` para excluir ese emisor periódico. Se conservaron las aserciones, permisos y comportamiento de producción. Pasaron el ensayo de notificaciones y el resto de [Monorepo checks](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52224859807). Revisar el aislamiento del ensayo.

## 28 dic 2026 UTC — AG-218 (claude), publicado

Autorizado por Ernesto en la sesión: «Pues adelante con la publicación». Incluye AG-212 a AG-216. El código de AG-216 se
leyó antes de publicarlo, sin objeciones; no se ha probado en un teléfono.

- API `sha256:d1aa1a68994a…`, construida desde `c04d444`. La imagen de `b281e83` falló por el límite de descargas de Docker
  Hub; entre ambos solo cambia `docs/`. Tres pasarelas recreadas y webs `vps-ag218` desde `b281e83`. Sin migraciones.
- OTA de Tienda 1.7.1 `157d0ec0-b817-48f4-86cd-ca0382e2dc9f` (anterior `a235c374-…`) y primera de Negocio 1.6.3
  `f42055af-aee9-4e08-a4d5-ed3421c4f25a`. Huellas iguales a las de las APK publicadas. `ota verify` mira lo que sirve
  producción: solo pasa después de `promote`.
- Copia `pre-ag218-20261228T050033Z.dump`. Ofertas, pedidos, clientes y direcciones: mismas cantidades antes y después.
- En producción solo se ha mirado: catálogo, rutas nuevas sin sesión (401), Negocio web y lectura con tiendas demo.
- **Vuelta atrás:** en `~/.local/share/agestyles-deploy/ag218`: `compose.before` y `old-head`; imágenes `rollback-ag218`; OTA con
  `updates-channel.mjs`. Revertir antes las webs y la OTA que la API. Una cuenta borrada no se recupera al revertir.

### AG-219 · Mantener la sesión en AgeStyles Negocio (28 dic 2026 UTC)

- Reserva `50cb0c1`, API y pasarelas `f2336a8`, Negocio y pruebas `43ee304`. Se comprobó que la sesión JWT duraba un día y que la app descartaba el acceso tras el rechazo de la API. Sin escrituras en producción, despliegues ni publicación de la app.
- En Android e iOS, al entrar por la pantalla de equipo se puede optar por mantener la sesión y por desbloquearla con la biometría configurada en el dispositivo. Se pide al arrancar y tras un minuto en segundo plano. Por defecto el nuevo acceso de equipo y administración vive en memoria. Las sesiones preexistentes siguen hasta su caducidad. La web y la cuenta independiente de Tienda mantienen su política anterior.
- El acceso recordado usa SecureStore para separar un identificador secreto de dispositivo y una prueba rotatoria por actor. Al activar la biometría, la lectura del primero requiere autenticación del sistema. El servidor guarda solo las huellas de ambos en la caché Redis configurada, con vencimiento a los 30 días de inactividad. Comprueba identidad, proveedor, cambios de contraseña, MFA y pertenencia antes de renovar. La autorización ordinaria se sigue verificando en las rutas. No se guarda la contraseña. El cierre borra el acceso local e intenta revocarlo en el servidor. Si se pierde la respuesta después de rotar la prueba, se puede necesitar iniciar sesión de nuevo.
- Comprobaciones locales con ESLint, Prettier, `tsc --noEmit -p apps/commerce-api`, `pnpm --filter @agestyles/business-app typecheck`, 44 pruebas de Negocio y 4 del servidor en `business-session.test.mjs`. Simulación local de SecureStore, reinicio, desbloqueo cancelado, reintento y cierre para ambos actores. La prueba HTTP con una tienda desechable cubre renovación, separación de roles, rotación y revocación.
- Revisar antes de desplegar. Orden de publicación si se autoriza: API y ambas pasarelas antes del cliente. El permiso de Face ID requiere una compilación iOS que incluya el texto de uso. Falta validar en teléfono real el sensor, volver del segundo plano, la pérdida de conexión y cerrar la sesión.
- [Monorepo checks de Negocio y API](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52233530654) correcto, incluida la prueba HTTP de sesión recordada y la exportación web.

### AG-222 · Añadir variantes desde listas en productos históricos (28 dic 2026 UTC)

- Reserva `2795b75`, código `e4136c0`. La captura correspondía al formulario anterior a AG-203. En la versión nueva el nombre ya se deduce de los valores, pero el atributo exclusivo «Talla» de los 89 productos AS-P24 no coincide con los nombres de las listas globales. Inspección en producción solo de lectura. Para AS-P24-003 con L, la lista de camiseta devuelve XS, S, M, XL y XXL.
- Negocio permite escoger el tipo de talla compatible con las tallas existentes y omite combinaciones ocupadas o ya añadidas en la ficha. Las opciones de varios atributos se filtran en orden. El SKU sigue siendo opcional. En la API se valida la lista global activa y se amplía solo la opción propia del producto mediante el flujo de Mercur. No cambia la definición de los ejes existentes ni crea otros nuevos.
- ESLint, Prettier, tipos y 49 pruebas locales de Negocio y tallas correctas. [CI completa de la tarea](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52234851475) correcta tras repetir por límite de datos del registro de contenedores. En datos desechables, `verify-variant-removal.mjs` creó una camiseta con L, rechazó 42 y añadió M sin perder L. No se modificaron productos ni inventario de producción. Pendiente revisión cruzada y despliegue autorizado de API y Negocio.

## 28 dic 2026 UTC — AG-220 a AG-229 (claude), publicado

Autorizado por Ernesto en la sesión: «Si publica todo lo demas, aunque dejamos nvidia y gemini normal». Incluye AG-219 y AG-222
de Codex. Los proveedores de IA siguen como estaban, en su nivel gratuito.

**Qué hay nuevo**

- **AG-220 y AG-221.** Portada estática `apps/business-app/public/vender/`; `/` sin sesión lleva a ella y conserva `?ref=`.
  Los precios salen de `store/agestyles/plans`. No anuncia el punto de venta: sigue apagado (`AGESTYLES_POS_PILOT`).
- **AG-223.** Módulo `catalog-requests`: la tienda manda archivos y enlaces en `/catalog-request` y Administración los
  prepara en `/admin/catalogos`.
- **AG-224.** Módulo `review-details`: opinión solo con pedido entregado, respuesta de la tienda, denuncia y moderación.
- **AG-225.** Rebaja con fechas y oferta por cantidad (`lib/offer-discounts.ts`, `lib/cart-prices.ts`). **Codex:** revisa el
  precio fijo en CUP con rebaja en `order-settlement.ts`, es dinero.
- **AG-226.** Ventas de gestor sin conexión: cola en el teléfono, `/pending-sales` y `agent-sales` con `sold_at`, `sent_at` y
  `member_id`. Es la venta de gestores, no el punto de venta.
- **AG-227.** Foto con precio para compartir y módulo `store-customers`. El borrado de cuenta usa sus tablas: migrar antes
  de desplegar la API.
- **AG-228.** Borradores desde fotos, texto para anunciar y lectura de catálogos en PDF o foto (30 lecturas al día en
  Administración, `AGESTYLES_AI_ADMIN_DAILY_LIMIT`).

**Qué se publicó**

- API `sha256:c9aacab6169e…`, de `c2348c5` (CI 52252844706). Migraciones `20261228080223`, `20261228122400` y
  `20261228122700`, ensayadas antes sobre una copia de producción sin red. Tres pasarelas recreadas.
- Webs `vps-ag229` desde `5b6c255`, que solo añade la versión 1.6.4 de Negocio.
- OTA de Tienda 1.7.1 `8db8f85b-a8eb-4362-8a6d-9d226fb921d9` (anterior `157d0ec0-…`), misma huella.
- Negocio 1.6.4 (21) en APK nueva, huella `7a647750…`, SHA-256 `edbb6628…`: el texto de Face ID de AG-219 en `app.json` cambia la huella aunque sea de iOS, así que
  la 1.6.3 ya no recibe OTA de `main`.
- Planes en `store.metadata.agestyles_plans`: Emprendedor y Prueba pasan a 500 productos, 4 personas y `sales_agents`;
  descripciones de Emprendedor y Negocio. Precios y demás planes sin tocar.
- Copia `pre-ag229-20261228T083925Z.dump`. Productos, pedidos, ofertas, existencias, reservas, tiendas y clientes: mismas
  cantidades antes y después.

**Comprobado:** CI completa, laboratorio desechable (bloques 1 a 39) y Android virtual. En producción, catálogo, rutas nuevas
sin sesión (401), portada y lectura con una tienda demo. **Sin comprobar:** la IA nueva con proveedores reales, avisos push
reales, biometría y teléfono físico.

**Vuelta atrás:** en `~/.local/share/agestyles-deploy/ag229`: `compose.before`, `old-head` y `plans.before.json`; imágenes
`rollback-ag229`; OTA con `updates-channel.mjs`. Revertir antes las webs y la OTA que la API. Las tablas nuevas pueden quedarse.

## 28 dic 2026 UTC · AG-231 · Formularios de Administración

Tarea tomada en `3dc8c16`. Cambios en `8d9dea6` de Negocio. Tallas, marcas y familias reutilizan opciones conocidas y admiten valores propios. Planes permite elegir la fecha en calendario. Usuarios y Tiendas permiten buscar personas y exigen elegir el rol de tienda. Se limpian selecciones al cambiar de tienda o reabrir devoluciones y se ignoran detalles de solicitudes anteriores. Hay motivos editables en revisión, pagos y devoluciones, cantidades según lo disponible y atajos de teléfono y horario en la información pública.

Pasaron `node --test apps/business-app/test/*.test.mjs` (79), ESLint de los archivos afectados, `pnpm --filter @agestyles/business-app typecheck`, Expo export web y [CI 52315173253](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52315173253). Chromium a 390 × 844 con API simulada en modo oscuro sin desbordamiento horizontal en Tallas, Familias, Usuarios, Tiendas, Planes, Revisión y Pedidos. Se comprobó el envío simulado de M conservando los identificadores de S y L, el bloqueo sin rol y la limpieza de la devolución. Sin pruebas en dispositivo físico, invitaciones reales, escrituras de producción ni despliegue. Pendiente de revisión cruzada.

### AG-230 · Fecha visible de la rebaja y Emprendedor a 300 (28 dic 2026 UTC, claude)

- Pedido por Ernesto. Al rebajar, la tienda elige «Enseñar cuándo termina» (encendido de serie). Apagado, la lista de precios
  guarda `hide_end` en `metadata` y Tienda enseña solo el descuento. La fecha de fin sigue siendo obligatoria y la API la sigue
  enviando: las tarjetas la usan para volver al precio normal. Una Tienda sin actualizar seguirá enseñándola.
- Código `1587a4f`, sin migraciones. Probado con la imagen de la API sobre una copia desechable sin red (guardar, ocultar,
  volver a enseñar, terminar) y con las dos webs construidas, en claro y oscuro. **Sin desplegar.** Orden: API, webs y OTA.
- En producción solo cambió `store.metadata.agestyles_plans`: Emprendedor y Prueba pasan de 500 a 300 productos. Ninguna tienda
  tenía plan asignado. Valor anterior en `~/.local/share/agestyles-deploy/ag229/plans.300.txt`.

## 28 dic 2026 UTC · AG-232 · Marcas y preparación de jeans

Reserva `6724c15`, código `2a01e6a`. Negocio lee la lista global activa completa con búsqueda y paginación visual en alta y edición. Mercur 2.4.1 mediante query.graph, createProductAttributeValuesWorkflow y updateProductAttributesOnProductWorkflow. Alta inmediata de marcas con bloqueo, solo titular con gestión de productos. Requiere Marcas activadas en Codificadores. Edición solo para el titular con gestión en fichas exclusivas sin revisión pendiente. Revisar esta política antes de desplegar API, pasarela de vendedores y Negocio. Sin migración, despliegue ni escrituras en producción.

Pasaron Prettier, ESLint, 82 pruebas de Negocio y marcas, prueba de pasarela y export web. El TypeScript 6.0.3 local de la API señaló 13 errores en archivos ajenos de devoluciones y middleware. Pasaron ambas aplicaciones con el TypeScript 5.9.3 del repositorio y la [CI completa](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52324983048). Chromium a 390 px con datos simulados eligió la marca 41, añadió Lefties en alta y edición y envió solo brand_value_id al editar. Sin pruebas en dispositivo físico.

Drive Jeans, 37 JPG en `~/.local/share/agestyles-inventory/jeans-232`. Mismo ISNet y composición de AG-216 en contenedor aislado sin red, modelo montado en solo lectura. 23 vistas de 1200 px, 14 fotos de etiquetas y anotaciones. Entregables privados fuera de Git en `../age-revision-232/jeans.{html,pdf,csv,zip}`. Se comprobaron 37 fotos sin JS en 360 y 1280 px, PDF de cuatro páginas e integridad ZIP. Referencias provisionales, sin precios ni cantidades. La etiqueta 025106 es otra talla de un modelo repetido según Ernesto. Queda en variantes-pendientes.csv sin sumar inventario, pendiente de identificar el modelo (AG-233).

## 28 dic 2026 UTC · AG-233 · Jeans y shorts

Ernesto confirma que MX 31 (025106) y MX 32 (antes AS-J-011) pertenecen a AS-J-009. Se mantienen las demás referencias, 11 modelos y 13 variantes. La trasera se comparte entre tallas y se conserva la delantera de MX 32. No se ha interpretado el 2 anotado como cantidad. Archivos renovados en age-revision-232 y copias junto a los shorts en age-revision-233, fuera de Git.

Shorts de Drive en ~/.local/share/agestyles-inventory/shorts-233. Cuatro fichas con 8 vistas ISNet y 4 etiquetas, trasera 032532 con la delantera de rayas 032220. AS-S-002 tiene US L, sin conversión numérica. Se verificaron los HTML en Chromium a 360 sin JS y 1280 px, 31 JPG de 1200 × 1200, PDF, referencias CSV e integridad de ambos ZIP. Sin cambios de aplicación, Drive, producción, precios ni stock. Última CI de código verde 52324983048.

AG-233 · Ernesto confirmó dos unidades de AS-J-009 MX 32. Se actualizaron los dos lotes privados de jeans, HTML, PDF, CSV con Cantidad y ZIP. Recuento de 14 unidades, 13 variantes y 11 modelos, con una unidad en cada variante restante. Verificación a 360 y 1280 px, suma por talla e integridad y contenido del ZIP correctos. Sin escrituras en producción.

## 28 dic 2026 UTC · AG-234 · Completa el conjunto

Reserva `0d7b511`, código `bad55c8`, ajuste de cambio de vendedor `ce94d25`. La API del catálogo acepta outfit_for con seller_id. Busca coincidencias antes de paginar sobre las tarjetas de la tienda y región, en orden de galería. Solo se recomiendan productos con oferta vigente, precio y disponibilidad. La ficha de Tienda pone primero el conjunto y omite duplicados posteriores. La web del catálogo usa el primer vendedor con stock. Se mantiene la caché regional de hasta un minuto.

En la futura carga autorizada, usar `age-revision-233/modelos/conjuntos.json` fuera del repositorio. Para cada pareja subir la foto una sola vez y reutilizar la URL pública exacta en ambas galerías como secundaria. Añadir la URL al array `metadata.agestyles_outfit_photos` de cada producto, preservando el resto de la metadata y sin reemplazar portadas. Medusa Store expone imágenes y metadata del producto. Solo se consideran las primeras 12 imágenes, incluida la portada. Las fotos y los enlaces siguen en preparación local, sin desplegar ni escribir en producción.

Pasaron 75 pruebas con node --test del catálogo y buyer-experience, ESLint, tipos y [CI final](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52338497494) tras reintentar un fallo de descarga de Docker. En Chromium se probó ProductExtras con componentes y datos simulados a 390 y 1280 px, orden, agotamiento, cambio de tienda y respuesta tardía. Vista previa independiente sugerencias.html con las tres parejas y simulación de stock probada sin JS a 360 y 1280 px. ZIP verificado.

### AG-235 y AG-236 · Buscar y deslizar productos; límite por sesión (29 dic 2026 UTC, claude)

- **Buscar** (`lib/product-list.ts`): palabras en cualquier orden y sin acentos, en nombre, categoría, talla, color y SKU. Fila de
  categorías y, dentro de una, tipos por la primera palabra del nombre: en la tienda oficial casi todo es «Ropa». «Filtros» lleva
  talla o color y existencias. Todo con lo ya cargado, sin peticiones nuevas.
- **Deslizar** (`ProductSheet`): una página por producto del listado, con la anterior y la siguiente ya cargadas. Al editar no se
  mueve. `BottomSheet` admite `fill` con un `SheetBody` por página; sin `fill` no cambia.
- `GET products/:id/changes?full=1` añade fotos, rebajas y características: una petición por ficha en vez de cuatro. Con una API
  anterior la app las pide por separado, así que conviene publicar API y pasarelas antes que la app.
- **Límite:** las pasarelas cortaban a 120 peticiones por minuto y dirección (90 en Administración), y muchos móviles comparten
  dirección. Ahora son 300 por sesión y 3.000 por dirección; cada corte deja un `rate_limited` en el registro. Los límites de
  entrada y recuperación de contraseña siguen por dirección y sin cambios (10, 8 y 5 por minuto).
- `node-forge` fijado a 1.5.0 por avisos altos del 28 de diciembre. Solo lo usa `@expo/cli`. Las huellas nativas no cambian.
- Comprobado con las 88 fichas de la tienda oficial en una copia desechable sin red: cada una con sus precios, variantes y marca,
  87 peticiones; guardar conserva la posición. Gestos táctiles, escritorio y oscuro en Chromium. **Sin probar en Android.**

## 29 dic 2026 UTC — AG-237 (claude), publicado

Autorizado por Ernesto: «Pues adelante». Incluye AG-230 a AG-236. AG-231, AG-232 y AG-234 se leyeron antes, sin objeciones.

- API `sha256:15063ea5fdc3…`, tres pasarelas y webs `vps-ag235`, todo de `5fcf9e5`. Sin migraciones.
- OTA de Tienda 1.7.1 `2f8cd5c2-3141-473e-b929-cf8eea0ec902` (anterior `8db8f85b-…`) y primera de Negocio 1.6.4
  `d39bee0a-106a-4ceb-a0d4-ca04f98352b4`.
- Copia `pre-ag237-20261229T004047Z.dump`; mismas cantidades antes y después. 150 peticiones seguidas desde una dirección: 150 bien.
- Laboratorio: 421 de 422; «Avísame cuando vuelva» no llegó a tiempo y pasó al repetirlo. Carrusel visto en Android 14 virtual:
  a velocidad normal responde siempre; con gestos de 100 a 220 ms perdió algunos con el emulador cargado. Mirarlo en un teléfono.
- Borradas cuatro imágenes de API sin uso (de `1587a4f`, `64978fd`, `0d68d01` y `e873fb2`): el disco pasó del 96 % al 92 %.
- **Vuelta atrás:** `~/.local/share/agestyles-deploy/ag235` (`compose.before`, `old-head`) e imágenes `rollback-ag235`.

### AG-238 · Existencias desde la ficha y aviso solo al agotarse (29 dic 2026 UTC, claude)

- **Inventario:** el nombre salía de las ofertas y los borradores importados no tienen. Ahora sale de la variante, con foto, y la
  oferta queda de reserva. La búsqueda usa palabras sueltas y sin acentos.
- **Ficha:** cantidades por variante con «−», «+» o escribiendo el número. Se registran como altas o bajas por diferencia, no como
  total, para no deshacer una venta que entre mientras tanto. `readSale` añade `stock_at`; con varios almacenes va vacío.
  Las tallas importadas sin unidades no tienen artículo hasta poner su precio, y la ficha lo dice. **Codex:** revísalo, es stock.
- **Avisos:** el trabajo avisaba cada semana de todo lo que tuviera 3 unidades o menos: 919 de los avisos de producción. Ahora avisa
  una vez cuando algo pasa a cero, o a las unidades que elija la tienda (`stock-alert`, en «Preferencias de avisos»). La marca se
  guarda en `metadata` del artículo. La primera pasada solo toma nota, sin avisar. `AGESTYLES_STOCK_ALERTS=off` lo apaga.

### AG-239 · Versión mínima y OTA comprimidas (29 dic 2026 UTC, claude), publicado

- Ernesto seguía en Negocio 1.6.0 sin aviso: el mínimo era la 1.5.1 (16) y cada APK posterior tiene otra huella, así que tampoco
  recibía OTA. Mínimo subido a 1.6.4 (21), revisión 5. **Desde ahora, toda APK termina con `android-release.py require <app>`.**
  Para retirarlo: `updates-required.mjs business clear apk --apply`.
- El servidor de actualizaciones entrega el programa en brotli a quien lo admite (la app instalada ya lo hace): Negocio de 7,27 a
  2,35 MB y Tienda de 5,70 a 1,79 MB. La copia se crea al publicar; las cuatro OTA activas ya la tienen. La app comprueba la huella firmada
  del resultado. Must Mia, CashFlowQba y Utilitaria no cambian.
- `~/proyectos/monorepo-agestyles` se adelantó a `main` sin conflictos: el servidor monta sus archivos.
- Bajar solo diferencias (bsdiff) pide Expo 55 o superior y APK nueva; estamos en la 54.
- La 1.6.4 se instala encima de la 1.6.0 (misma firma, permisos y bibliotecas). Las APK ARM no arrancan en el emulador, ni la
  1.6.0: falta confirmarlo en el teléfono de Ernesto.

## 29 dic 2026 UTC — AG-240 y AG-241 (claude), publicado

Autorizado por Ernesto: «Si adelante». Incluye AG-238.

- **Fallo grave corregido, publicado desde AG-237:** en Android, la primera ficha abierta tras entrar podía quedarse en el primer
  producto con el título del elegido, y lo que se guardaba iba al primero. Android descarta el `scrollTo` que llega antes de medir las
  páginas. Ahora se repite hasta confirmar la posición y solo la página del título acepta toques. En Android 14 virtual: 7 de 11
  aperturas mal con el código anterior y 0 de 40 con el nuevo.
- **Existencias:** si se perdía la respuesta y se cambiaba el número, se contaban dos veces. Ahora solo se puede reintentar el mismo
  movimiento, y tras guardar se relee la cifra. Reproducido y comprobado sobre una copia de producción.
- API `sha256:03cbb56b61dd…` (de `392fcff`), tres pasarelas, web `vps-ag240` y OTA de Negocio `923d5838-426e-4979-ab93-2fd6155cbc90`
  (anterior `d39bee0a-…`, **no volver a ella**). Sin migraciones. Laboratorio: 472 de 472, con el bloque 40 nuevo.
- Datos: 715 avisos `seller_low_stock` marcados como leídos, sin borrar. Copia `pre-ag240-20261229T061151Z.dump`. La primera pasada
  del trabajo anotó 167 artículos y no envió avisos.
- **AG-241:** iconos en todas las opciones de «Más» y 17 iconos nuevos en `packages/icons`.
- Pendiente, menor: con un pedido abierto, Inventario cuenta la unidad reservada y el aviso no; y un reinicio justo al avisar puede
  repetir ese aviso.

### AG-242 y AG-243 · Reservas, codificadores, menú y tema (29 dic 2026 UTC, claude)

- **AG-242:** Inventario y Resumen enseñan lo que se puede vender y aparte lo reservado en pedidos, como la ficha y los avisos.
- **Codificadores:** cambiar nombre y eliminar tipos de talla, tallas, marcas y familias (`/admin/agestyles/codifiers/attributes/…` y
  `catalog-families/:id`). El servidor cuenta el uso y no borra lo que tiene algún producto; se ofrece desactivarlo. Una talla en uso no
  cambia de nombre: Medusa sustituye el valor de la opción. Los DELETE de Mercur siguen cerrados en la pasarela.
- **Tema:** Negocio nunca tuvo selector, solo Tienda. Ahora comparten la elección del dispositivo (`theme-preference`), con un botón en
  el menú y la pantalla `/settings`, donde también está «Actualizaciones», antes al final de «Preferencias de avisos».
- **Menú de Administración:** Tiendas, Usuarios y Pedidos arriba, «Catálogo y Tienda» abierto, y lo pendiente en «Por revisar».
- **Producción, solo datos:** logo y portada de AgeStyles en blanco y negro (Ernesto rechazó el azul) y su usuario como administración
  de «Demo · Moda Malecón», para probar con dos tiendas. Copia `pre-ag243-datos-…dump`.
- Laboratorio: 143 de 143 con el bloque 41 nuevo, y pantallas vistas en Android 14 virtual. **Código sin desplegar.**

## 29 dic 2026 UTC — AG-244 (claude), publicado

Autorizado por Ernesto: «Si publica todo». AG-242 y AG-243 desde `950ae3b`: API `sha256:fa348ae292dd…`, tres pasarelas, webs `vps-ag243`,
OTA de Tienda 1.7.1 `bf9f5493-19c9-4349-86d2-c45e040a9b98` (anterior `2f8cd5c2-…`) y de Negocio 1.6.4
`6fc83406-5c6a-4f1b-8678-39b5d98339f5` (anterior `923d5838-…`). Sin migraciones; mismas cantidades antes y después. Copia
`pre-ag244-20261229T154838Z.dump`. Vuelta atrás en `~/.local/share/agestyles-deploy/ag243` e imágenes `rollback-ag243`.

## 29 dic 2026 · Claude · AG-245, AG-246 y AG-247

- **AG-245** · Revisión como comprador, catálogo, ventas, administración y uso general en Android virtual. Cinco informes y una lista única entregada a Ernesto. Sin cambios de código.
- **AG-246** · Menú de Negocio: la cuenta arriba, con nombre y rol completos; sus opciones se abren por encima del menú; abajo, Ajustes, Comprar y tema. «Cambiar contraseña» usa el enlace por correo que ya existía. Recorrido en web a 360, 390 y 1280 px, con y sin administración, sin enviar correos.
- **AG-247** · `/store/offers` solo devuelve productos publicados, así que un borrador con precio salía «Sin precio». `GET /vendor/agestyles/discounts` añade `offers` (precio base, SKU y unidades libres de los almacenes propios) y el listado completa con ellas lo que falta. Las características de un producto exclusivo las edita también el rol Administración de la tienda; publicar y cambiar la marca siguen siendo del titular.
- Pruebas: Negocio 93/93, ventas y titularidad 5/5, CI 52568467240. Ensayo con la imagen `sha256:9139e862…` y copia de producción sin red: precio, existencias, características y guardado de un borrador con el rol Administración.
- Sin migraciones y sin desplegar.

## 29 dic 2026 · Codex · AG-258 y revisión de Inventario

AG-247 cubre borradores con oferta y AG-248 amplía la publicación directa a Administración. En producción aún faltan ambas correcciones. El borrador AS-J-002 tiene 25 USD y dos disponibles. 15bd72f completa el listado de borradores sin oferta con existencias por variante, limitado a productos, artículos y almacenes vinculados a la tienda. No modifica fichas, precios ni stock.

Pasaron 19 pruebas de commerce-api y 13 de business-app, ESLint, Prettier y pnpm exec tsc --noEmit -p apps/commerce-api desde la raíz con TypeScript 5.9.3 fijado. Desde la app se resolvía TS 6.0.3 con errores ajenos en devoluciones y middleware. Con datos de solo lectura y las funciones de agregación de servidor y app se recuperaron 31 unidades en 22 variantes de 15 borradores sin inventar precios. Pendientes CI 52583450448 y revisión cruzada. Sin despliegue ni prueba en móvil.

AG-259 registra la limitación en la primera entrada. En la tienda oficial hay 71 variantes de 32 productos sin nivel de almacén, incluida AS-P24-012-S. Inventario oculta los botones y el endpoint de movimientos exige un nivel previo. No asumir cantidades físicas ni crear niveles sin una entrada explícita.

## 30 dic 2026 · Claude · AG-248 a AG-257 y AG-259

- **Base (AG-248)** · La administración del marketplace actúa sobre cualquier producto; el rol Administración de una tienda, sobre los exclusivos de ella (cambia la regla de AG-194 por decisión de Ernesto). Cancelar un pedido vive en `lib/order-cancel.ts`. `lib/public-metadata.ts` deja de publicar los metadatos internos de tiendas y productos en `/store/*`. Quien administra el marketplace y tiene varias tiendas entra en Administración desde la elección de tienda.
- **Bloques** · 249 ficha, 250 alta y lote, 251 pedidos, 252 ventas y gestores, 253 tiendas, personas y planes, 254 pedidos, productos y registro en Administración, 255 compra, 256 búsqueda y ficha en Tienda, 257 ajustes y cuenta, 259 primera entrada de existencias (hallazgo de Codex).
- **Migraciones, todas aditivas** · `agestyles_product_cost`, `agestyles_store_payment`, `agestyles_order_note`, `agestyles_admin_log`, y columnas en cobros, comisiones, altas y avisos de reposición. Hay que aplicarlas antes de arrancar la API.
- **Pasarelas** · Muchas rutas nuevas en las tres; `/admin/product-changes/:id/(confirm|cancel)` se retira. `catalog-links` también cambia (direcciones antiguas de tienda).
- **Laboratorio** · 41 bloques anteriores y 10 nuevos. Fallos restantes explicados por reglas cambiadas a propósito: Administración publica sin revisión, días de La Habana, recogida con lugar. Unas 60 pantallas vistas en Android 14, en claro y oscuro, con compra en dos tiendas sin cuenta.
- **Ensayo con copia de producción sin red** · Migraciones en 37 s y mismas cantidades (142 productos, 216 ofertas, 480 unidades, 3 reservadas, 7 pedidos). 
- **Sin comprobar** · Avisos push y correos reales, huella, y vincular pedidos de invitado con un enlace auténtico.
- **Sin desplegar.** Orden: copia, migraciones, API, pasarelas, `catalog-links`, webs y OTA. Sin otra APK.

## 30 dic 2026 · Claude · AG-260 · Publicación de AG-246 a AG-259

- Autorizada por Ernesto. CI 52669995031 correcta sobre `784dd109`.
- **Copia** · `pre-ag260-20261230T034026Z.dump` (235 tablas con datos).
- **API** · `sha256:7438a8728bcc28bfd7b450b4f029e24268c4ed99303b9e73b7fd07152471a97e`, de `ed897ce9`: la imagen de `784dd109` no se pudo construir y entre ambos solo cambia una pantalla de Tienda. Ocho migraciones en 41 s.
- **Resto, de `784dd109`** · Pasarelas, `catalog-links`, webs `vps-ag260`, OTA Tienda `cdb7a190-c44b-4d0f-84f2-915a968384ca` y Negocio `db679935-d2ac-49bc-b87c-15f85d1bb2da`. Huellas sin cambios.
- **Comprobado** · Mismas cantidades antes y después (142 productos, 216 ofertas, 480 unidades, 3 reservadas, 7 pedidos, 27 personas, 9 tiendas, 2 cobros); rutas privadas niegan sin sesión; `/store/sellers` solo da el WhatsApp; webs en vivo sin errores; ningún aviso ni correo generado.
- **Vuelta atrás** · `~/.local/share/agestyles-deploy/ag260/compose.before` e imágenes `rollback-ag260`. OTA anteriores: `bf9f5493-19c9-4349-86d2-c45e040a9b98` y `6fc83406-5c6a-4f1b-8678-39b5d98339f5`. Con la API antigua, un producto con «Avísame» apagado saldría encendido (columna `mode`).
- **Pendiente** · Ver en el teléfono de Ernesto; avisos y correos reales; huella; vincular un pedido de invitado con un enlace auténtico.

## 30 dic 2026 · Codex · AG-261 Dirección de entrega

Tienda 8e84d8e8 adelanta el teléfono al mapa, ancla las sugerencias a la dirección, conserva la dirección seleccionada al ajustar el punto y amplía el agarre del pin compartido. Al desplazar el mapa, «Colocar pin aquí» confirma el centro. Ruta Habana 0cedad0 descarta tramos aproximados de servicio con calle residencial homónima en el mismo municipio. Las tres grafías probadas de 13 / M y N devolvieron solo 23.1449071, -82.385882 con el índice desplegado abierto en lectura. La búsqueda explícita del cementerio conserva su destino.

Pasaron 108 pruebas de Rutas con el entorno de CI, 80 de Tienda, TypeScript de ambos paquetes, ESLint y la pasarela en copia temporal con puerto 33108 (3108 ocupado). Con HABANA_DB real la prueba sintética de servidor sobre Plaza Vieja devuelve el rótulo real en vez del simulado. Las 11 pruebas de direcciones pasan también con esa variable. Chromium táctil 390 × 844 con sugerencias simuladas y Leaflet real verificó posición, selección, teléfono estable, arrastre y botón de centro. Pendientes CI 52678913059, revisión y teléfono físico. Sin publicación ni cambios de datos. Para activar ambas partes se necesitan actualizar Ruta Habana y los clientes.

## 30 dic 2026 · Codex · AG-262 Tema de mapa

a4ff44bb adopta Liberty y Dark de OpenFreeMap con MapLibre GL JS 5.24.2 y adaptador Leaflet 0.1.4. Ajuste de contraste en rótulos y calles. Si no carga el mapa vectorial, se conserva Leaflet con teselas de OpenStreetMap adaptadas al tema. Tienda y Negocio pasan su preferencia efectiva a la vista web y nativa. El cambio de tema conserva el punto y el zoom.

Pruebas locales correctas con Chromium táctil a 390 px, estilos reales, cambio claro a oscuro en el mismo iframe, arrastre de pin y selección del centro tanto con mapas vectoriales como con el servidor de MapLibre bloqueado. Capturas en ~/proyectos/agestyles-vistas/AG-262/. Pasaron ESLint, Prettier, 80 pruebas de Tienda y TypeScript de ui-native, buyer-experience y business-app tras regenerar las rutas locales de Expo. AG-261 ya tiene CI correcta. Para AG-262 pendientes CI, revisión y teléfono físico. Sin despliegue.

## 30 dic 2026 · Codex · AG-263 Salir de la selección compartida

f19acbd1 aclara «Toda la selección» y añade un enlace al catálogo del vendedor con su total por región, en lugar de consultar banners que no se muestran. Si falla el conteo conserva «Ver toda la tienda». La acción mantiene la tienda, elimina los identificadores del enlace y limpia búsqueda, talla y color.

Pasaron 80 pruebas de Tienda, TypeScript, ESLint, Prettier y exportación web Expo. Chromium táctil con API simulada a 390 px en oscuro y 1100 px en claro, selección de dos sobre siete y selección vacía con fallo de conteo. Se verificaron URL y listado de la tienda al salir. Captura de prueba en ~/proyectos/agestyles-vistas/AG-263/seleccion.png. Pendientes CI, revisión y dispositivo físico. Sin despliegue.

## 30 dic 2026 · Codex · AG-264 Tarjeta, ficha y tasa

7f23dd4c separa la vista rápida del enlace subrayado al pulsar el título, también en productos relacionados. En la ruta de producto se ocultan las pestañas y se reserva el margen seguro inferior. La información de la ficha y el carrito usa la tasa que produjo el equivalente, respetando los precios fijos en CUP.

Verificados ESLint, Prettier, TypeScript de buyer-experience y ui-native, 80 pruebas de Tienda, dos archivos de pruebas de moneda y exportación web Expo. Chromium táctil de 390 px con datos simulados comprobó vista rápida, subrayado durante la pulsación, ficha sin pestañas y regreso a la selección con menú. Pasaron los casos de tasa de plataforma, tasa propia decimal y precio fijo en CUP. Capturas locales en ~/proyectos/agestyles-vistas/AG-264/. Pendientes CI, revisión cruzada y Android físico. Sin despliegue.

## 30 dic 2026 · Codex · AG-265 Municipio o barrio

12b408ba cambia el selector de Entrega y recogida y de la dirección de tienda por un campo de texto con lista en BottomSheet. Se puede escribir un barrio directamente o elegir uno de los 15 municipios con búsqueda sin tildes. El panel evita recortes dentro de las tarjetas. La dirección respeta el permiso de edición.

TypeScript de Negocio, ESLint, Prettier y cinco pruebas de home-delivery correctas. Chromium táctil a 360 px con el formulario y selector reales, contenedor de prueba y solicitudes simuladas. Probados escritura y envío de Vedado, selección y envío de Plaza de la Revolución, búsqueda de Miramar como barrio y cierre sin perder el dato. Pendientes CI, revisión cruzada y Android físico. Sin cambios de producción.

## 30 dic 2026 · Codex · AG-266 Modalidades de recogida

c0dd34e5 incorpora ubicación exacta, aproximada con referencia pública independiente y coordinación por WhatsApp. Negocio completa el municipio desde el mapa respetando la calle escrita. El pin privado sigue disponible para tarifas por distancia. Se actualizan la información de tienda, la ficha y la recogida del comprador. Desplegar la API antes de las apps. Sin migración, despliegue ni escrituras en producción.

Pasaron ESLint, Prettier, git diff --check, node --test de home-delivery y store-info (15), pnpm test de buyer-experience (80), store-info de dominio y product-page del cliente. Chromium táctil a 360 px con geolocalización, navegación y API simuladas verificó las tres opciones, municipio automático, número manual y regreso tras añadir WhatsApp. TypeScript desde la raíz con pnpm exec tsc --noEmit -p pasó para Negocio, buyer-experience y commerce-api tras reconstruir módulos. pnpm --dir apps/commerce-api typecheck falla en returns/route.ts, middlewares.ts y verify-admin-return.ts, fuera del cambio. Pendientes CI, revisión cruzada y Android físico.

## 30 dic 2026 · Codex · AG-267 Análisis de inventario

3b9ede20 añade las pestañas Existencias y Análisis en Negocio web y móvil. Totales de físicas, reservas, disponibles, productos identificados y valor físico a precio base USD por variante, incluidos borradores. Excel de la selección con fflate y compartición nativa. El permiso de ofertas controla los precios. Se separan niveles sin cantidad y artículos sin almacén. Al tocar un tipo se filtra y se agrupa por talla. Tipo y color admiten inferencia desde el nombre si faltan atributos. Actividad manual a 30 días por almacén, sin pedidos web. No hay costes de compra para calcular margen.

Pasaron corepack pnpm exec tsc --noEmit -p apps/business-app, ESLint, Prettier, git diff --cached --check y corepack pnpm --dir apps/business-app test (137). Chromium con datos simulados y contenedor de prueba a 360 px oscuro y 1280 px claro verificó Jeans, talla 30, marca, actividad, vuelta a Existencias y limpieza. Se verificaron los dos Excel por lectura XML y la prueba de ida y vuelta con el lector del dominio. Pendientes CI, revisión y Android real. Sin acceso a inventario de producción ni despliegue. Los 71 registros de la captura no se han auditado individualmente.

## 30 dic 2026 · Codex · AG-268 Publicación de inventario autorizada por Ernesto

Solo AG-267. El checkout de despliegue agestyles-deploy queda separado en 7e3fd452, resultado de aplicar 3b9ede20 sobre 784dd109 para no incluir AG-261 a AG-266 ni requerir cambios de API. Al actualizar a main, usar el commit de main que ya incluye 3b9ede20. Sin cambios en Tienda, API, pasarelas ni inventario.

corepack pnpm install filtrado y congelado, tsc de Negocio sin errores y 137 pruebas correctas. Web agestyles/business-web:vps-ag268 en seller-web, healthy, entry-a90a9ab5b9aa9756d3a9d5614589cdc0.js verificado por HTTPS. Chromium con cuenta de demostración en la versión previa y pública abrió Análisis, Talla, descargó Excel y volvió a Existencias. Sin errores JS ni avisos de catálogo. Los sondeos de sesión de administrador y comprador devuelven 401 al entrar como vendedor. OTA Android production 17717518-8065-4225-8bbd-e549644f24f9 verificada por android-release.py, 30 recursos, misma huella 7a64775097382c92e14d1a7f77e5dd7fb400e381. Falta confirmar en Android físico.

Reversión con agestyles/seller-web:rollback-ag268 o seller.before.yaml en ~/.local/share/agestyles-deploy/ag268. OTA anterior db679935-d2ac-49bc-b87c-15f85d1bb2da verificada antes de promover. Sin nueva APK.

## 30 dic 2026 · Codex · AG-269 Productos y Resumen

f0049216 permite mantener pulsada la tarjeta para marcar el primer producto y solicitar respuesta háptica. Los editores entran en cambios por lote y pueden compartir si todos los productos cumplen los requisitos. Sin edición se permite seleccionar para compartir publicados con precio. En la web se evita el clic al soltar sobre la nueva barra. La tarjeta aplica el orden de la ficha antes del recorte de cuatro variantes. Resumen agrupa tres accesos con iconos y texto breve.

Pasaron 138 pruebas de Negocio, tsc de Negocio y ui-native, ESLint, Prettier y git diff --check. Chromium táctil con datos, iconos y navegación simulados comprobó la selección de una tarjeta al soltar, segunda marca, cancelar y abrir con toque corto, orden 31 y 34, acceso de solo lectura y los tres destinos en una fila a 360 px. Vibración simulada. Pendiente comprobarla en teléfono. Sin despliegue. Producción sigue en AG-268.

## 30 dic 2026 · Claude · AG-271 · Sugerencias con IA en borradores

- `POST /vendor/agestyles/ai-studio/specifications` buscaba el producto por su oferta, que nace con el primer precio: un borrador sin precio guardado respondía 404 y la app decía «Inténtalo más tarde». Ahora usa `worksWithProduct`, con la regla de titularidad de la ficha. Un producto de otra tienda sigue sin encontrarse.
- Pruebas: API completa y un caso nuevo en `product-ownership.test.mjs`. Sin desplegar.

## 30 dic 2026 · Claude · AG-272 y AG-273 · Tallas en productos creados sin ellas y flechas de las fotos

- **Causa (AG-272)** · Mercur da a un producto creado sin tallas la opción interna `__default__`; «Añadir variante» sacaba las tallas de las variantes existentes y, sin ninguna, pedía un nombre a mano.
- **Servidor** · `sizePlan` valida lista y tallas; `agestyles-give-sizes` pone la lista, da su talla a la variante única, quita `__default__` y aplica el resto del cambio en el mismo flujo. El paso de Medusa que actualiza variantes no restaura sus opciones si algo falla después, por eso hay uno propio. Un producto publicado exige edición directa; con más de una variante sin talla se rechaza.
- **Negocio** · Elige tipo de talla y talla; si ya había una variante, pregunta cuál es y conserva id, precio, existencias e historial. «Sin talla» sigue disponible en un producto vacío.
- **AG-273** · Flechas solo con `(hover: hover) and (pointer: fine)`; en el móvil quedan como acciones del lector de pantalla.
- **Pruebas** · API 382, Negocio 139, Tienda 80, tipos y ESLint. Copia aislada de producción por HTTP y con Chromium táctil, incluido un fallo provocado a mitad. Pendiente: Android físico.
- **Publicar** · API antes que la web y la OTA de Negocio; la app nueva con la API antigua recibiría «no está en la lista».

## 30 dic 2026 · Codex · AG-270 Publicación de Tienda y Negocio

Autorizada por Ernesto para AG-261 a AG-266 y AG-269. Conserva Inventario. CI 52695954708 correcta para f0049216. El checkout de despliegue ddb9a46e añade solo documentación. Quedan fuera AG-271 a AG-273, recibidas después.

- API de GitHub Actions 52697387232 con digest sha256:d883f02f56504ac00064f48019857197e4062f6dbcb1f4ec80340612d31737c5. Copia pre-ag270.dump restaurada en red aislada. Probados salud, acceso privado y fichas públicas antes de activar. Una comprobación previa incluyó por error las imágenes dependientes de Docker Compose, se restauró la configuración anterior y se corrigió la comprobación antes del cambio. Sin migraciones. Antes y después coinciden 142 productos, 232 ofertas, 483 unidades, 3 reservadas, 7 pedidos, 2 cobros y 9 tiendas en la plataforma.
- Webs vps-ag270 saludables. Los dos bundles públicos coinciden byte a byte con los exportados. Chromium en producción verificó catálogo, enlace del título y tasa, entrada de demostración en Negocio, Excel, pulsación larga y referencia y barrio sin guardar. La API devolvió para 13 / M y N una sola respuesta en 23.1449071, -82.385882. Sin cambios en Ruta Habana ni pasarelas.
- android-release.py ota stage y promote con verificación HTTPS de producción. Tienda 1.7.1 e31106db-c39b-421b-8de1-134b7b518cc7 y Negocio 1.6.4 d8d1eea3-b69e-4c60-b6f9-d3c9c9064646. Falta validar en Android físico.
- Reversión en ~/.local/share/agestyles-deploy/ag270 con compose.before y etiquetas rollback-ag270. Webs previas buyer vps-ag260 y business vps-ag268. OTA previas verificadas cdb7a190-c44b-4d0f-84f2-915a968384ca y 17717518-8065-4225-8bbd-e549644f24f9. Disco del VPS al 98 %, revisar espacio antes de otra compilación.

## 30 dic 2026 · Claude · AG-274 · Publicación de AG-271 a AG-273

- Autorizada por Ernesto. CI 52703583431 correcta sobre `e7a05fe7`; la de `e90ef35e` había fallado al preparar contenedores.
- **API** · `sha256:fe1673d97e9c32592503c94b4ca2eedef0693e54db1c85a57bb5d0b5157f700d`, ensayada con una copia de hoy sin red, incluido dar tallas a un producto. Sin migraciones; mismas cantidades antes y después.
- **Webs** `vps-ag274`. **OTA** Tienda `0f099030-7e8f-4bdb-bed8-9735416ac2ca` y Negocio `1ca34477-9dea-4223-8678-61b005558244`. Huellas sin cambios.
- **Vuelta atrás** · `~/.local/share/agestyles-deploy/ag274` (`compose.before`, `pre-ag274.dump`) e imágenes `rollback-ag274`. OTA anteriores: `e31106db-c39b-421b-8de1-134b7b518cc7` y `d8d1eea3-b69e-4c60-b6f9-d3c9c9064646`.
- **Pendiente** · Android físico. Disco del VPS al 99 %: hay que liberar imágenes antes de otra publicación.

## 30 dic 2026 · Claude · AG-275 · Filtros de Productos encadenados

- La hoja «Filtros y orden» contaba tallas, colores y existencias en toda la tienda. Ahora cada grupo se calcula con lo que pasa los demás filtros: categoría, tipo, búsqueda y estado. Con algo filtrado aparecen también las tallas de un solo producto.
- Al cambiar de categoría o tipo, la talla elegida se quita si ningún producto la tiene. Lo elegido siempre se puede quitar.
- Tienda ya lo hacía en el servidor. Prueba de listas 8/8, ESLint y tipos. `inventory-analysis` no corre en este worktree porque falta instalar `fflate`. Sin desplegar.

## 30 dic 2026 · Claude · AG-276 · Publicación de AG-275 en Negocio

- Autorizada por Ernesto. CI 52710407584 correcta sobre `5f9b6ae8`. Web `vps-ag276` y OTA de Negocio `e1fdd732-ec8a-476c-9ab0-53086610cb08`, misma huella. Tienda y API siguen en AG-274.
- Comprobado con la tienda de demostración, solo lectura: sin filtro, Ropa y Accesorios ofrecen tallas distintas.
- **Vuelta atrás** · web `vps-ag274` (`~/.local/share/agestyles-deploy/ag274/seller.yaml`) y OTA `1ca34477-9dea-4223-8678-61b005558244`. Pendiente Android físico.


## 31 dic 2026 · Dot · AG-277 · ECC selectivo

Autorizado por Ernesto, prioridad AgeStyles. d3b62894 incorpora tres skills ECC adaptadas (verificación, TDD y revisión de seguridad), con fuente ECC e6e43109 fijada, licencia MIT y entradas de proyecto Codex/Claude. Preserva tablero, AGENTS.md, flujos de Git, dependencias y permisos existentes. No se instalan hooks, memoria automática, plugins hospedados o paquetes ejecutables. Diff comprobado contra el commit de reclamación: nueve archivos de documentación/skills, sin cambios de runtime. Lectura de los nueve blobs exactos y validación de las seis cabeceras correctas. CI del commit pendiente. El acceso SSH de Dot por Cloudflare requiere reautenticación; no se ha sincronizado ni comprobado la detección en los clientes del VPS. No se ha desplegado ni generado APK/OTA, ni usado datos de producción. Próximo paso: sincronizar los worktrees de agentes sin pisar cambios y abrir nueva sesión para verificar las skills; después extender el mismo enfoque al resto de proyectos con sus reglas.

## 31 dic 2026 · Dot · AG-277 · Instalación VPS verificada

Tras reautenticación explícita de Ernesto en Cloudflare, SSH confirmó vmi3401272 y df mostró 20 GB libres (90 % ocupado). Fast-forward sin cambios tracked de los dos worktrees de AgeStyles a ec9666bb, conservando node_modules no rastreado de Claude. Codex CLI 0.180.0 y Claude Code 2.1.327. Codex app-server skills/list (sin invocar modelo) devolvió seis skills ECC/EAV en AgeStyles y tres generales en Taxi y Coliseo, 0 errores. Claude plugin validate pasó para .claude/skills del proyecto y para la carpeta de usuario (aviso de enlaces simbólicos ya existentes, no de las nuevas skills). Tres skills genéricas de texto en ambas herramientas, fuente revisada en docs/agent-tools/ecc-shared; no se reemplazan otras skills ni se activa hook, MCP o memoria automática. Las generales están disponibles en todos los proyectos del usuario del VPS; no se tocaron otros repos ni contenedores.

CI 52887101464 del commit d3b62894 falló en auditoría de dependencias antes de ejecutar tests/lint/build: 56 avisos, 16 altos (2 ignorados). Son dependencias previas ws y js-yaml, nuevos avisos GHSA-rx28-c24h-x234, GHSA-w7p6-25gg-jppr, GHSA-8862-65x6-997w, GHSA-25qv-j4h4-x525 y GHSA-2xrw-5p2q-h55j. No se cambió lockfile ni dependencias en AG-277. Mantener gate, revisar parches compatibles en tarea coordinada aparte. La instalación de skills está verificada; CI del producto no está verde. No se publicó web/API/APK/OTA.


## 31 dic 2026 · Dot · AG-278 · Parches transitivos

Autorizado por Ernesto. Worktree aislado en VPS, base 33eb12c7; 6b60dd2e integrado en main por fast-forward sin tocar otros worktrees. Las versiones de registro npm están disponibles: ws 6.2.9/7.5.16/8.23.4 y js-yaml 3.15.3/4.3.3, conservando majors originales. Solo cinco overrides acotados en pnpm-workspace y lockfile generado con pnpm 10.34.9/Node 24.18.0. Diff revisado: solamente estas versiones, integridades, referencias transitivas y overrides; sin cambios de manifest, scripts, Expo o React Native. pnpm install --lockfile-only --ignore-scripts, pnpm install --frozen-lockfile --lockfile-only --ignore-scripts y git diff --check OK. pnpm audit --audit-level=high pasó: 42 avisos (6 bajos, 34 moderados, 2 altos ya ignorados de domutils). No se añadieron excepciones. CI 52890344879 en curso para el commit 6b60dd2e; aplicación y pruebas nativas aún no verificadas. Sin despliegue, APK, OTA, migración ni cambio de datos.


## 31 dic 2026 · Dot · AG-278 · CI correcto

Run 52890344879, segundo intento, resultado success para 6b60dd2e. Primer intento no llegó a instalar por registro de contenedores «Data limit exceeded»; el segundo completó auditoría, lint/formato, unitarias, TypeScript, build API, pruebas HTTP multirol en datos desechables, storefront SEO y exportaciones web. En VPS aislado, instalación congelada, formato y lint (0 errores, 24 avisos preexistentes) correctos; la prueba local completa se cortó por tiempo de SSH, no se declara aprobada localmente. Se detuvieron únicamente los procesos de ese worktree de prueba y se eliminó; 20 GB libres. No se ha publicado API, web, APK/OTA. AG-277 ya no bloqueada por esta auditoría; quedan las dos excepciones previas de domutils, sin nuevas excepciones.


## Turno 2026-12-31 — codex: AG-279 movimiento coherente, fotos e importes

- Reserva `2ce3a9c5` antes de código. Tres commits: `375d75f5` (tokens TS/CSS, Reveal/PressScale, toast/overlay/drawer/photo-viewer; respeta preferencias nativas y web; no fuerza skeleton, pop ni confirmación de compra); `05db0be0` (pulsación larga, desplazamiento visual y portada a través de `movePhotoTo`/`apply`, mantiene pulsar/scroll y botones antes/después, bloqueado con `locked`; GestureHandlerRootView general y dentro de BottomSheet de Producto); `0d15ed5d` (AnimatedNumber, carrito y resumen; exactitud y accesibilidad, sin animación en pago). Sin cambios de dependencias ni `pnpm-lock.yaml`.
- Verificación con pnpm 10.34.9 y Node 24: instalación `corepack pnpm install --frozen-lockfile --prefer-offline`; `corepack pnpm exec prettier --check` sobre archivos cambiados; `corepack pnpm exec eslint` sobre afectados (0 errores, 2 avisos de archivos sin configuración); `corepack pnpm --filter @agestyles/{design-tokens,ui-native,buyer-experience,business-app,buyer-app} typecheck` en ejecuciones individuales; pruebas de tokens y 230 tests Node (ui-native 5, buyer-experience 80, Negocio 145); `git diff --check` y lockfile sin cambios.
- Exportaciones Expo web con mismo checkout base `2ce3a9c5`, configuración de prueba y comandos `expo export --platform web`, tamaño `du -sb`: Tienda 3.144.520→3.147.409 bytes (+2.889, +0,092 %), Negocio 4.482.746→4.493.333 bytes (+10.587, +0,236 %). No se publicaron.
- Chromium real con fixture temporal de ProductPhotoEditor y PurchaseTotal (API e imágenes sintéticas, sin tocar catálogo ni pedidos). Escritorio 1280 y táctil 360, movimiento normal/reducido, temas claro/oscuro: 4/4 pasan, sin errores JS. Verificó arrastrar la portada, orden de imágenes, tap para seleccionar, scroll táctil sin reordenar, `locked`, importe 100→236,37 CUP final exacto, valor visual oculto para lector y preferencia de movimiento. En el primer ensayo se detectó `Illegal invocation` del scheduler de requestAnimationFrame web; corregido e incorporado al tercer commit, ensayo repetido. Prueba de navegador aislada, no autenticación ni dispositivos físicos.
- Pendiente: CI remoto de `0d15ed5d`, revisión cruzada y Android físico (incluido modal y gestos). No se desplegó web, no OTA ni APK, ni se tocó Codificadores. Los borradores de AG-159/AG-160 quedan aparte; no fusionar sus cambios de movimiento obsoletos sobre AG-279 sin revisar.


## Turno 2026-12-31 — codex: AG-279 corrección antes de publicar

- Reserva de revisión `a8bc0953`; corrección `7d645022`. En `product-photo-editor.tsx`, cada miniatura usa origen fijo y slot absoluto por identidad. Al aceptar, las vecinas pasan a offsets relativos cero, la arrastrada conserva el centro del dedo y solo compensa la diferencia hasta su nuevo slot mediante resorte. El cambio de orden de React no reinicia el resorte; cancelación/no-op vuelve al slot original y no persiste una segunda operación. Conserva `locked`, scroll/tap, botones y portada, añade geometría de altura incluyendo el botón de añadir. En `drawer-content.tsx`, `CategoryList` recupera altura medida, `Animated.multiply`, clipping y opacidad con tokens 240/160 ms y curvas nuevas; con reducción usa layout natural inmediato.
- Verificación local: `pnpm exec prettier --check`, `pnpm exec eslint` sobre cuatro archivos; `node --test apps/business-app/test/product-photo-drag.test.mjs` (9/9 incluyendo swap de orden React durante 61 frames simulados, ambos sentidos, filas, cancelación y reducción); `pnpm --filter @agestyles/business-app typecheck/test` (150/150), `pnpm --filter @agestyles/buyer-experience typecheck/test` (80/80), `git diff --check`, lockfile intacto.
- Verificación Chromium real con fixture temporal y seis fotos, captura por cada `requestAnimationFrame` de centros por identidad de URL, estado del producto y altura del cajón. Escritorio 1280 y táctil 360, normal/reducido y claro/oscuro: 18 recorridos (contigua, varios puestos, nueva fila, mismo hueco y cancelación táctil; 66–83 muestras por recorrido), 4 ensayos de altura, todos pasan. En los 6 drops normales de cambio de orden, offset residual máximo 8,94 px, desplazamiento entre fotogramas máximo 4,31 px, vecinos en sus slots definitivos y sin rebote. Reducido: cambio de orden inmediato a offset 0. Cancelación normal: vuelve desde 72,11 px sin exceder el recorrido y sin cambiar orden. Altura intermedia presente en normal y ausente en reducido. Regresión 4/4 de tap/portada, scroll vertical táctil sin reordenar, locked y número final, sin errores JS. Fixture sintético, sin datos ni pedidos reales.
- Exportaciones web desde base 2ce3a9c5 con misma configuración: Tienda 3.144.520→3.147.713 B (+3.193, +0,102 %), Negocio 4.482.746→4.500.979 B (+18.233, +0,407 %). Se retiró la instrumentación temporal.
- CI inicial 52895436959 se ejecutó exacto sobre `0d15ed5d`, pero falló en Initialize containers (registro ECR `Data limit exceeded`), antes de instalación/tests. Nuevo commit sin [skip ci] y run 52896921526 exacto sobre `7d645022` en marcha.
- Android físico **pendiente**: no había dispositivo ADB conectado/disponible. Antes de publicación: abrir ficha con al menos 6 imágenes, arrastrar contigua y a otra fila, cancelar y soltar, hacer scroll vertical desde miniatura, deslizar entre productos fuera de edición, comprobar controles accesibles y versión con reducir movimiento. No se ha desplegado ni publicado OTA/APK.

### 31 dic 2026 UTC — CI final de AG-279

- [Monorepo checks 52896921526](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52896921526), commit exacto `7d645022a32d0ebb3f8ceff8fe7eca81744e7f9c`, **success**; job `typecheck` 163762184678 completo. Aprobados instalación congelada, auditoría, lint, Prettier, unitarias, TypeScript, gateways sintéticos, construcción de API sin publicar, migración/fixtures/smoke en PostgreSQL desechable, verificaciones de permisos/checkout/pagos/inventario/notificaciones, storefront SEO/Lighthouse y exportaciones web de Tienda y Negocio. El fallo previo ECR del run 52895436959 no se reprodujo. Sin despliegue ni OTA/APK; continúa hecha · revisión pendiente, con Android físico y revisión cruzada pendientes.

## Turno 2026-12-31 — codex: AG-279 primer fotograma de la ficha (aparte de AG-280)

- Revisión cruzada de Ernesto conforme con `7d645022`, salvo el ajuste de altura inicial. Reserva `84f27513`; commit aislado `1d381b1a` cambia exclusivamente `apps/business-app/components/product-photo-editor.tsx`. `columns` empieza en null; se reserva una fila (56 px) sin montar fotos ni añadir hasta recibir ancho positivo y finito. No se toca la lógica de arrastre, orden, portada ni AG-280; no cambian dependencias/lockfile.
- Verificación: `pnpm exec prettier --check` y `pnpm exec eslint` sobre ese archivo, `pnpm --filter @agestyles/business-app typecheck/test` (155/155), `git diff --check`. Chromium real: fixture temporal con ProductSheet y ProductPhotoEditor reales, seis fotos, API y sesión simuladas sin escrituras, medición de mutaciones DOM y todos los RAF al pulsar Abrir ficha y Editar producto. 8/8 (360 y 1280 px, normal y reducido, ocho flujos view/edit), primer RAF con 56 px y cero miniaturas/adición en todos. A 360 el ancho real 328 px acaba en 120 px, seis fotos y casilla añadir solo al editar (antes 440 px supuestos); a 1280 el ancho real 608/888 px acaba en una fila de 56 px. Sin fotograma de columna supuesta, sin errores JS. Se retiraron los proveedores de fixture y la ruta temporal.
- [Monorepo checks 52900127096](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52900127096) lanzado sobre `1d381b1a`, pendiente. Android físico antes de publicación: contigua y otra fila, cancelar, scroll vertical desde miniatura, deslizar entre productos y reducir movimiento. No hay ADB conectado; no se ha desplegado ni publicado APK/OTA.

### AG-280 · Negocio y Tienda · 31 dic 2026 UTC
- bb5e3576. Menú por lotes, marca, edición y copia por familia, completar lista de tallas en variantes de un solo eje. Vista previa y relectura antes de POST con la API existente. Las nuevas tallas quedan sin precio ni entrada de stock. Tienda tacha las opciones agotadas manteniendo el aviso si procede.
- pnpm test en business-app, buyer-experience y ui-native (155 + 80 + 5), typecheck, ESLint, git diff --check y CI 52899231012 correctos. Sin despliegue ni escrituras de producción. Pendiente revisión cruzada y prueba física con tallas agotadas, lista compatible y copia en selección mixta.

### AG-279 · CI del ajuste menor · 31 dic 2026 UTC
- [Monorepo checks 52900127096](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52900127096), commit exacto `1d381b1aeb9d383938a1f5783fa4c2190ab0f1fc`, **success** en el segundo intento (job `typecheck` 163776860381). El primer intento falló en Initialize containers por `Data limit exceeded` del registro ECR, antes de pruebas. Confirmados auditoría, lint, formato, unitarias, TypeScript, gateways, smoke de API desechable y permisos, checkout/pagos/inventario/notificaciones, Lighthouse y exportaciones web de Tienda y Negocio. Sin despliegue ni OTA/APK. Android físico y revisión del ajuste menor pendientes antes de publicación autorizada. No se modifica AG-280.

### 31 dic 2026 · AG-281 y AG-282 · Codex
- Despliegue autorizado de todo lo pendiente. f988bb00 CI 52901119153 success. Acción 52902787289 intento 2 correcta. API sha256:55d82aea10effe2b4c5dd8bdb9af91b9f89cdb63d7511e393345676a7029c39a ensayada en restauración aislada, activada sin migraciones y sin cambios en cantidades. Webs vps-ag281. Contenedores healthy, salud interna OK, JS público idéntico, Chromium con catálogo 200, acceso demo, Excel y cuatro opciones por lote a 390 px sin guardar.
- OTA production Tienda ce49f196-e992-44ec-b07b-fb40e7599c3b y Negocio 4d29e508-f26f-4a50-9ffa-0e092b735d10 promovidas y verificadas con android-release.py, sin cambio de huellas. Pendiente móvil físico. Rollback en ~/.local/share/agestyles-deploy/ag281, compose.before e imágenes rollback-ag281. OTA anteriores 0f099030-7e8f-4bdb-bed8-9735416ac2ca y e1fdd732-ec8a-476c-9ab0-53086610cb08.
- AG-282, autorización específica tras contraste con 67 fotos de tallas y portada. Copia pre-ag282.dump, ensayo aislado y ejecución en producción de deleteOffersWorkflow y deleteProductsWorkflow solo para AS-P24-075-L, borrador sin pedidos, movimientos ni stock. Verificados 142→141 productos, 262→261 variantes, 232→231 ofertas, 7 pedidos y 177 niveles idénticos (502 unidades, 3 reservadas). Portada conservada en ~/AgeStyles-fotos/AS-P24-075-L-portada-original.webp. Sin cambios en Drive. Laboratorio temporal retirado.

### 31 dic 2026 · AG-283
- Autorización para retirar AS-P24-089 y sustituir portada de AS-P24-006 si no se identificaba duplicado. Revisadas 115 imágenes. Medusa updateProductsWorkflow con versión de estudio preexistente de 20261225_232815.jpg y baja de la 089 con deleteOffersWorkflow y deleteProductsWorkflow. Copia privada en ~/.local/share/agestyles-deploy/ag283, originales en ~/AgeStyles-fotos. Verificados HTTPS y estado de ambas fichas, 502 unidades y 3 reservadas globales sin cambios.
- Recuento por variante y por oferta, 78 camisetas normales, 9 deportivas, polos y 006 pendientes de recuento. Hoja HTML verificada en Chromium.

### 31 dic 2026 · AG-284
- 0d6f265e fija Cancelar y Registrar entrada en lugar de Editar producto durante el alta desde la ficha. Inventario mantiene su formulario. TypeScript, ESLint y 155 pruebas correctas. Chromium con altura reducida a 420 px, cero, uno y dos almacenes, cancelación y reintento verificados. Pendientes Android físico y despliegue. [CI en curso al cierre](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/52910694304).

### 31 dic 2026 · AG-285
- Autorización explícita de Ernesto. Copia privada en ~/.local/share/agestyles-deploy/ag285 y ensayo aislado. Restauradas mediante Medusa la ficha AS-P24-057 en borrador, foto, opciones, variantes y relaciones. Tres altas con recordFirstEntry, actor system:ag285, una M por cada referencia 050, 057 y 081. Sin modificar precios.
- Producción verificada contra la copia. Los 179 niveles anteriores conservan cantidades y reservas. Tres niveles nuevos. Camisetas normales S 6, M 19, L 27, XL 24, XXL 5. Hoja actualizada verificada en Chromium. Laboratorio retirado.

### 31 dic 2026 · AG-286
- Autorizado por Ernesto. Tras pg_dump y ensayo aislado, medusa exec creó AS-P26-002 en borrador, Lefties, 10 USD, talla L, con la foto de estudio 45. Dos unidades por recordFirstEntry. Ajustes por recordInventoryMovementWorkflow de 009-L a una y 076-L a dos. Actor system:ag286.
- Consultas de lectura y compare.py contra la copia en ~/.local/share/agestyles-deploy/ag286 confirman 29 L y 83 camisetas normales, sin otros cambios de existencias ni reservas. Portada HTTPS 200 WebP 1200 px, original conservado en ~/AgeStyles-fotos/AS-P26-002-estudio.jpg. Hoja interactiva probada en Chromium a 360 px. Laboratorio retirado.
- CI 52910694304 de AG-284 terminó correctamente. Sin despliegue de código.

### 31 dic 2026 · AG-287
- Por solicitud de Ernesto, tres nuevas portadas de estudio a partir de sus fotos. Copia de originales, portadas anteriores y resultados en ~/AgeStyles-fotos/Polos-030-032. Respaldo de referencias y script en ~/.local/share/agestyles-deploy/ag287.
- Medusa exec con updateProductsWorkflow para los polos AS-P24-030, 031 y 032. Verificados titular, imagen única y estado draft. Consulta posterior confirma las tres URL. urllib recibió 403, curl obtuvo 200 WebP y Chromium cargó las tres a 1254 px. Sin cambios de stock, precios ni publicación.

### 31 dic 2026 · AG-288
- Solicitud de Ernesto ampliada a cuatro colores. Fotos originales y de estudio en ~/AgeStyles-fotos/Tirantes-JJ. Copia pg_dump en ~/.local/share/agestyles-deploy/ag288 y ensayo aislado previo.
- Medusa exec registró Jack & Jones y los borradores AS-T26-001 a 004 sin precio. Ocho altas recordFirstEntry, 3 S, 4 M, 3 L y 2 XL. Verificados movimientos, marca y existencias en producción. compare.py confirmó intactos los niveles anteriores. Chromium cargó las cuatro portadas. Laboratorio retirado.

### 31 dic 2026 · AG-289
- a535eb0f muestra cantidades disponibles por variante en las tarjetas de Productos de Negocio, conserva el total y permite desplegar más de cuatro variantes. Combina los datos existentes de ofertas públicas y privadas, incluidos borradores sin precio. El guion indica cantidad desconocida.
- pnpm --filter @agestyles/business-app test (158 correctas), typecheck, ESLint de los archivos afectados y git diff --check correctos. Verificado el formato de la grafito con sortVariants y variantSummary en Node. Quedan CI remoto, revisión, comprobación en móvil físico y despliegue autorizado.

### 31 dic 2026 · AG-290, AG-291 y AG-292
- AG-290. Selección de varias tallas por color, SKU opcional por talla, sin repetir combinaciones. Expo web y Playwright a 360 px con datos simulados, selección, desmarcado, SKU, exclusión de tallas pendientes y guardado único de M, L y XL verificados. Retirados archivos temporales del proyecto.
- AG-291. Dos llamadas terminaron en el servidor a los 61 y 31 s tras desconexión a los 30 s. La de 23 s sí llegó. Solo remove-background admite 135 s en el gateway. Aviso y errores junto a la portada y bloqueo de cambios durante el recorte. Compresión PNG local sin pérdida comprobada con imagen sintética. node --test tools/scripts/seller-gateway.test.mjs normal y con SLOW_GATEWAY_TEST=1 correctos. Negocio, 161 pruebas y typecheck correctos. Pendiente revisión, CI, despliegue y Android real para ambos cambios.
- AG-292. Ampliado a dos colores. Copia privada en ~/.local/share/agestyles-deploy/ag292, ensayo aislado y medusa exec. AS-T26-005 gris S3 M2 L1 y 006 azul grisácea L1 XL1 en borrador. compare.py verificó los niveles anteriores y Chromium las dos portadas. Hay 24 tirantes contando cuatro entradas previas adicionales. Fotos en ~/AgeStyles-fotos/Tirantes-JJ. Laboratorio retirado.

### 31 dic 2026 · AG-293 · Codex

- 72784106 comparte la asistencia de escritura entre alta y edición. Incluye tono, sugerencias de nombre y descripción, revisión, búsqueda con fuentes y texto básico. Las características leen el borrador cuando hay categoría, respetan campos completos y requieren permiso. Quitar fondo y Fondo de estudio sobre la foto seleccionada mantienen el orden y el color. No cambia contratos de API.
- Prueba roja y verde del reemplazo en product-media. 164 pruebas correctas con pnpm --filter @agestyles/business-app test. pnpm exec tsc --noEmit desde business-app, Prettier, ESLint y git diff --check correctos. Expo web y Chromium con datos simulados a 360 y 1280 px en oscuro y claro con movimiento reducido. La primera prueba de características usó can_edit falso. Repetida con permiso, conservó Hombre, añadió Material y guardó las seis fotos tras aceptar la propuesta. CI sin resultado visible al consultar GitHub. Android físico pendiente.
- Género solicitado en los lotes AS de la tienda oficial. Copia privada en ~/.local/share/agestyles-deploy/ag293 y prueba en PostgreSQL aislado. Se corrigió el ensayo para enviar solo metadata de catálogo, evitando limpiar valores vacíos de otros campos. Medusa exec gender.js en producción validó la familia y actualizó 95 fichas exclusivas. Tres ya tenían Hombre. SQL confirmó 92 publicadas y 6 borradores. La API pública filtrada por Hombre devolvió las 92 referencias publicadas. stock.py confirmó los 229 niveles intactos. Pendiente revisión cruzada.
- Portada 057 guardada en ~/AgeStyles-fotos/AS-P24-057-estudio.png junto a las fotos original y anterior. covers.js probado en copia aislada con updateProductsWorkflow. No se ha sustituido en producción ni se ha desplegado el editor.

### 1 ene 2027 · AG-294 · Codex
- `84d0297f` muestra las variantes que tienen una oferta con stock y precio regional confirmado en las tarjetas de Tienda; recalcula las etiquetas en el alcance de cada tienda, conserva los nombres reales y excluye agotadas, desconocidas y etiquetas por defecto. Favoritos aprovecha la consulta masiva existente. Se mantiene la moneda principal elegida y el equivalente en CUP de la ficha; no se modifican precios, inventario, compra, ni la ficha. La lista es compacta, con +N para catálogos largos y sin etiquetas inventadas para respuestas antiguas.
- `node --test apps/commerce-api/test/storefront-catalog.test.mjs` 16/16, `node --test packages/buyer-experience/test/*.test.ts` 83/83, typecheck comprador, ESLint y Prettier afectados, `git diff --check`, export Expo web correctos. Chromium móvil táctil 360 claro, 390 oscuro y escritorio 1280 claro (movimiento reducido, datos simulados) comprobó listados sin equivalente y apertura de ficha con equivalente; sin errores de página. Android físico y API real no comprobados. [CI exacto](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53083916325) en curso. Sin despliegue VPS ni OTA; requiere API + Tienda web/app coordinados tras autorización de Ernesto.

### 1 ene 2027 · AG-294 · CI final
- Monorepo checks [53083916325](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53083916325), SHA `84d0297f1fdcae07578446eb3304b0ae19f864f6`, completado con éxito. Job `typecheck` 164379790373: auditoría, lint, formato, unitarias, gateways sintéticos, tipado, build API Docker sin publicar, migración y pruebas HTTP/PostgreSQL aisladas (incluidos roles, checkout, inventario, publicación y variantes), Lighthouse, exportaciones Tienda/Negocio OK. Estado: hecha · revisión pendiente. Android físico y API real pendientes; sin despliegue ni OTA.

### 1 ene 2027 · AG-295 · Publicación de AG-294 autorizada por Ernesto

- git merge --ff-only origin/main. Publicado 84d0297f, CI 53083916325. node --test apps/commerce-api/test/storefront-catalog.test.mjs packages/buyer-experience/test/*.test.ts, 99 correctas. Copia privada en ~/.local/share/agestyles-deploy/ag295 restaurada con pg_restore sin red. API GHCR 53085008190, digest sha256:3a26c67482be67c9698cb1b3b52fbb0b5f5238d250c1f98530834b0ec41f43b8. Salud y controles de acceso correctos. Laboratorio retirado.
- docker compose up solo commerce-api y buyer-web (vps-ag295). Sin migraciones. Recuentos de productos, existencias, reservas, ofertas, tiendas, cobros y pedidos iguales. Catálogo con origen Tienda y Chromium en producción, 20 de 24 tarjetas con variantes como en laboratorio. Vista clara a 1440 y oscura táctil a 390 px sin errores. Ambos contenedores saludables.
- android-release.py ota stage, promote y verify buyer, producción 37861527-d4b4-423f-8441-b921211da47b, 30 recursos. Anterior ce49f196-e992-44ec-b07b-fb40e7599c3b. Pendientes revisión cruzada y teléfono físico. Sin cambios en Negocio.

### 1 ene 2027 · AG-298 · Portadas de modelo

- Autorizado por Ernesto. Revisadas las 184 fotos de las 98 referencias con source_hash. Se eligieron fotos de la galería para 48 camisetas y 11 vaqueros. Las otras 39 referencias no tienen foto de modelo en su galería. Las demás importaciones y altas tenían como máximo una imagen cada una.
- Copias privadas y correspondencias anteriores y nuevas en ~/.local/share/agestyles-deploy/ag298. pg_dump, restauración en PostgreSQL aislado sin red, medusa exec de models.js con comprobaciones antes y después, repetido en producción con updateProductsWorkflow. Solo se modificó thumbnail. Comprobados vendedor, referencias y conservación de todas las URL de la galería. Laboratorio retirado. check.py confirmó 59 imágenes por HTTPS y coincidencia de las 59 portadas en el catálogo público.

### 1 ene 2027 · AG-296 y AG-297 · Publicación autorizada por Ernesto

- AG-296, f55bfa3b, [CI 53165396380](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53165396380) correcto. 187 pruebas de Negocio, catálogo y selección con node --test. ESLint y TypeScript 5.9.3 del repositorio correctos en los archivos revisados y aplicaciones correspondientes. El ejecutable local de pnpm para la API seleccionaba TypeScript 6.0.3 y fallaba en rutas ajenas. Se verificó con el compilador fijado en el proyecto y CI limpio.
- Copia privada ag296, pg_dump y pg_restore aislado, imagen GHCR de 53166919064, digest sha256:bbaa0b3970b89e5f1d2f96e733ad7f52f712ed119891b559325c835948d3e7bd. API publicada sin migraciones con docker compose. Recuentos de ofertas, unidades, reservas, productos, cobros y pedidos iguales. Pullover L 30/30, selección con solo L 30/30, Chromium público a 390 px con ambas URL. Tienda no necesitó binario ni web nueva. Laboratorio retirado.
- Negocio APK 1.6.5 (22) ARM64. android-release.py apk business. Se interrumpió el proceso padre y Gradle terminó correctamente. Se reanudaron las fases de firma y comprobación del mismo script sobre el ensamblado. Firma, huella e84f4f1377bb1ebcb9c6d5245c19fc189d1ffbe2, módulo Kotlin, JS y producción verificados. publish-apk.sh y tarjeta de Descargas 6621990. android-release.py require business y HTTPS confirman mínimo 22. Incluye la edición de AG-293. Pendiente comprobar que WhatsApp retiene el texto en teléfono real. Los grupos de 30 conservan los productos y la opción al abrir el enlace. Si el destino omite el pie, enviar Enlace aparte.
- AG-297, [CI 53167100189](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53167100189) correcto. Publicador 615ae08, npm test 111 correctas y despliegue automático comprobado. Pasarela 76cf129a, pruebas node --test tools/scripts/admin-gateway.test.mjs, ESLint y tipado correctos. Configuración de una sola cuenta con ID estable y credenciales privadas de servidor. API externa y pasarela rechazan anónimos. GET de Publicador autenticado y desde pasarela aislada con identidad simulada, 78 grupos, 2 publicaciones. Sin programar turnos reales ni enviar mensajes.
- Negocio web 76cf129a, despliegue con compose y OTA production 1dad0526-f2c5-42a8-b284-a216560244f0, android-release.py ota stage/promote/verify, 30 recursos. Chromium con datos simulados a 390 y 1280 px verificó dos fotos, precio de L, exclusión de XL, enlace y formulario con simulación. Chromium con vendedor de prueba en producción comprobó el acceso a Compartir y la ausencia del botón de Publicador. Pendiente revisión cruzada y uso con la sesión personal del propietario. Documentación en docs/runbooks/AG-297-publicador.md.

### AG-300 · Borradores de AgeStyles · 1 ene 2027

Tras la reserva b051b36, se probó el flujo de alta en copia aislada y se ejecutó en producción para el burlete gris de 93 cm (AS-H27-001), GEYA GPS6-VA5 (AS-E27-001) y GPS6-VAK (AS-E27-002). Verificados vendedor, estado draft, cero precios, ofertas y niveles de inventario y 10 imágenes HTTPS 200. Se omitieron una foto duplicada y las cuatro del G2R-63, que corresponde a otro equipo. Antes de publicar, confirmar tensión y amperaje y revisar la imagen compartida de la serie en el VAK. Sin despliegue.

### AG-300 · Corrección del tercer artículo

El usuario confirmó que AS-E27-002 corresponde al ATS GEYA G2R-63, no al GPS6-VAK. Tras 75df2ac se probó en copia aislada y se ejecutó mediante medusa exec la corrección del mismo borrador con los datos de la caja, portada de estudio generada y cuatro imágenes originales. Se comprobó el estado draft y el orden de galería. Las cinco consultas HTTPS con curl devolvieron 200 image/webp. Sin publicación ni cambios de precio o inventario.

## 1 ene 2027 · Claude · AG-299 y AG-301 · Revisión de escritorio y fallos graves

- **Revisión** · Seis informes sobre una copia de producción sin red, con las webs publicadas ese día: `~/.local/share/agestyles-deploy/ag299/informes/1..6/INFORME.md`. Guiones reutilizables en la misma carpeta (`web.cjs`, `montar.sh`). Laboratorio retirado.
- **Panel lateral de Negocio** · `ManagementPanel` usaba `showModal()`, y las hojas y preguntas que abría se pintaban detrás, sin poder pulsarse. Ahora `PanelLayer` (solo web) lo pone al final de la página por debajo de los `Modal`, con la página inerte, el foco dentro y Escape. Afectaba a pedidos, inventario y casi toda Administración.
- **Enlaces externos en Negocio web** · `var open` en `public/index.html` pisaba `window.open`.
- **«Atrás» en la web de Tienda** · Pestañas con `backBehavior="fullHistory"`, y las categorías, banners y tiendas abren una página nueva en el navegador. Con los filtros abiertos se queda en la misma. En la app no cambia.
- **Mi cuenta** · Los campos se montan con la persona ya cargada; antes, tras recargar, guardar el nombre borraba los apellidos.
- **Administración** · «Mi tienda» aparece para quien entró por Administración y tiene tiendas; una tienda sin plan no preselecciona Gratis; deshacer una etapa no se lee como pedido cancelado.
- **Textos legales** · Fuera las notas internas de Términos y Privacidad. Faltan el responsable, su domicilio y la política de devoluciones: los da Ernesto.
- Sin desplegar. Pendiente Android físico y revisión cruzada.

### AG-302 · Productos, Inventario y zonas de Ruta Habana

Reserva 7572f1db, implementación af8385d2. La grabación muestra 132 productos. Negocio nativo usa FlatList, conserva la secuencia completa y monta como máximo tres páginas de detalle. Se evita medir cada foto con una segunda solicitud y se separa Ver más por 16 puntos. La búsqueda de barrios y localidades exige resultados de Ruta Habana con municipio y centro válido. El vendedor puede usar el centro como origen privado o conservar el pin. El mapa muestra el radio de la tarifa por distancia, en línea recta. No se modificaron las tarifas ni las tiendas.

Comprobaciones locales con salida 0: pnpm typecheck de Negocio, ESLint y Prettier en archivos cambiados, git diff --check, node --test de Negocio (169), api-client (12), ui-native (5), reglas de delivery y store-info y prueba de pasarela en copia temporal con el puerto de simulación 43108 para no interferir con Ruta Habana. Expo export --platform android correcto. Pasarela local con Ruta Habana para Vedado, Miramar y La Víbora. Chromium con componentes aislados y datos de prueba: 15 y 21 filas montadas al principio y al final de 132, selección de Vedado sin sobrescribir el pin hasta elegir el centro, mapa claro/oscuro con radio variable. El primer ensayo del mapa detectó el zoom asíncrono y se corrigió. Falta medir en Android físico. GitHub no devolvió ejecuciones para el SHA al consultar. Sin despliegue. Publicar primero la pasarela de compradores y luego Negocio web y Android cuando se autorice.

## 2 ene 2027 · Claude · AG-304 · Mejoras de escritorio y detalles de la revisión

- **Base** · `BottomSheet` es una ventana centrada en web de 900 px o más; `Button` mide como mucho 440 px; formularios de `OperationList` a 720 px (`full` para los que llevan algo al lado); aviso emergente arriba en escritorio; «Recargar datos» solo si falló la lectura; el doble clic no cierra `ConfirmDialog`.
- **Tienda** · Filtros, orden y posición en la dirección (`lib/list-filters.ts`, `lib/list-position.ts`); carrito en `/carrito` (la ruta `(cart)` ya no existe); `store_view` y `product_click`; «La Habana» no se completa con otro municipio; descuento y entrega en detalle, PDF y resumen (`orderAmounts`); cambio de contraseña; marca en la ficha.
- **Negocio** · Precio y existencias de variantes nuevas en el mismo guardado; SKU único desde la variante; Atrás cierra la ficha; venta manual en dos columnas; manuales en la búsqueda de Pedidos; enlace de invitación; selector de tienda en el menú; modo de venta con confirmación.
- **Administración** · Fichas en la dirección, tabla de productos con precio, existencias y SKU, reembolso por hacer, registro con el objeto de cada cambio.
- **API, todo aditivo y sin migraciones** · `store/agestyles/account/password`; `variants.add[].price/stock` en `products/:id/changes`; `brand` en `product-page`; filtros de `manual-sales`; `sale` y `contacts` en Administración; `cup-prices` rechaza a quien no ve precios; el registro exige un correo completo.
- **Enlaces** · `SHARE_ORIGIN` es `tienda.eav-labs.com`; nginx de Tienda entrega `/productos/` y `/tiendas/` a `catalog-links`, que pasa a la red `agestyles-buyer-web_default`. Los enlaces antiguos siguen valiendo.
- **Datos** · Marca Lefties puesta en 10 jeans (AS-J-001 a 009 y 012), autorizado por Ernesto.
- **Comprobado** · API 400, Negocio 186, Tienda 104, tipos y ESLint. Pendiente Android físico.

## 2 ene 2027 · Claude · AG-305 · Publicación de AG-301, AG-302 y AG-304

- Autorizada por Ernesto. CI 53227478707 correcta sobre `511dccff`; la anterior falló en la auditoría del Catálogo retirado y pasó al repetirla sin cambios.
- **API** `sha256:2ca65d3030d78c2e54f8ff7e6738c28d151731bbdba31b72955735346e40f873`, ensayada con copia del día. Sin migraciones; mismas cantidades antes y después.
- **Webs** `vps-ag305` de `f5c8bd7a` (después solo cambian una prueba y documentos). **OTA** Tienda `b95c6d2a-194d-4b93-9284-62883721304e`, Negocio `d9f4aa19-d1cd-4b66-87cc-228abbafee6d`.
- Pasarela de compra recreada y `catalog-links` en la red de Tienda.
- **Vuelta atrás** · `~/.local/share/agestyles-deploy/ag305` (`compose.before`, `pre-ag305.dump`, `*.before.*`), imágenes `rollback-ag305`. OTA anteriores `37861527-d4b4-423f-8441-b921211da47b` y `1dad0526-f2c5-42a8-b284-a216560244f0`.
- **Pendiente** · Android físico, avisos y correos reales. AG-302 (barrios y radio de entrega) sale también aquí: falta probarla en el teléfono.


## 2 ene 2027 UTC · AG-306 · «Más nuevos» por primera publicación (Codex)

- Reserva `101b8ad8`; código `f679f1b4`, `32d2c592` y `33f518d8` en `main`. API `GET /store/agestyles/catalog` ordena antes de paginar por fecha UTC primera publicación, evidencia confirmada de Mercur 2.4.1 o fecha de activación histórica conservada; respaldo de creación solo cuando no existe dato. No utiliza última edición, cambios de stock/precio, ni vuelve a promover al republicar. Metadatos de fechas protegidos frente a altas/ediciones de vendedor. No cambia filtros por tienda/región ni posición final de agotados. `Novedades` del storefront legado pide `sort=newest` al servidor.
- Sin migraciones, cambio de dependencias, lock, productos, precios/stock de producción, despliegue o OTA. Diseño y fuentes de extensión: [AG-306](design/AG-306-fecha-publicacion.md). El catálogo que usa la app recibe el cambio desde API; faltan autorización para publicar y prueba en teléfono.
- `node --test` de los dos archivos reales `product-publication.test.mjs` y `storefront-catalog.test.mjs` desde copia temporal con los módulos fuente: 24 iniciales, 25 con caída de auditoría, 26 tras la revisión cruzada. TypeScript 5.9.3 estricto del helper y Prettier 3.10.1 correctos. CI 53236104471 falló por resolución de importación `.ts` del fixture `product-stock`; corregida sin alterar reglas/test. CI exacto [53236585299](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53236585299) sobre `32d2c592` completo verde: lint, formatos, unitarias, tipado, API/PostgreSQL desechable, Lighthouse y exports web Tienda/Negocio. HTTP real: borrador, publicar, reintentar, editar, rechazar fecha manipulada, ocultar/republicar y catálogo. Moderación nativa real de propuesta antigua: consulta de auditoría sobre 203 identificadores (2 fichas reales desechables, 201 inexistentes para cubrir lotes) en 11 ms, aparece antes que la ficha creada después. No es medición de 203 registros reales ni latencia de producción.
- Si la auditoría no responde, solo se conserva evidencia de fecha ya comprobada (hasta 10.000 identidades), no precios/stock. Se avisa falta de evidencia al consumidor y «Más nuevos» devuelve 503 reintentable si no puede verificar algún resultado. Revisión cruzada reprodujo A lenta sin fecha, B posterior con fecha, A tardía borraba fecha; test falló en `32d2c592` y pasó en `33f518d8`. Evidencia positiva permanece y fecha más reciente no reemplaza primera; precio refrescado. CI exacto [53238345603](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53238345603) del ajuste en curso. Cerrar únicamente tras resultado verde, revisión pendiente y publicación con autorización independiente.

- **Cierre AG-306 (2 ene 2027 UTC):** CI exacto [53238345603](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53238345603) sobre `33f518d8` finalizó completo verde (incluyendo regresión de concurrencia, API/Postgres desechable, moderación, Lighthouse y ambas exportaciones). Estado hecha · revisión pendiente. Sin despliegue ni OTA.

## 2 ene 2027 UTC · AG-307 · Novedades por reingreso (Codex)

- Reserva `0cf32e77`. Se compara fecha inicial con último reingreso comprobado después de 0 físico conocido. El movimiento de alta guarda evidencia propia, por tienda y global si ningún vendedor tenía existencias; ver [diseño AG-307](design/AG-307-reingreso.md).
- Locks por producto para movimientos propios, ventas manuales/anulación y retiros, sin bloquear otros productos; no se inventan datos nativos o antiguos. Migración aditiva del módulo de inventario, sin producción. 33/33 pruebas locales (7 específicas). CI con flujo HTTP desechable pendiente, no desplegar ni OTA sin autorización.

- **Cierre AG-307 (2 ene 2027 UTC):** Código en `1e89aa9e`, `74dbb836` (resolver módulos TS del fixture) y `4a68a17b` (identidad de producto en reversiones de ventas históricas y tipo de líneas). CI 53240077749 falló por resolución del fixture; 53240484771 pasó las unitarias pero señaló dos contratos TypeScript, corregidos. CI exacta [53241035634](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53241035634) sobre `4a68a17b` COMPLETA verde: migración `Migration20270102030200` aplicada en PostgreSQL desechable; HTTP real agotamiento/alta/reintento, publicación intacta, ficha antigua vuelve al primer puesto y paginación, otra reposición positiva no cambia fecha. También pasó moderación AG-306, stock/ventas/comisiones, roles/aislamiento, Lighthouse y exports web. Global/multitienda cubierto en pruebas de reglas; no prueba física Android, devoluciones nativas, ni escritura en producción. Migración solo al desplegar con autorización, nunca se retrofechan datos. Estado hecha · revisión pendiente.

## 2 ene 2027 UTC · AG-308 · Reforma de rendimiento, fase 0 (Codex)

- Reserva `a9b9d075`, ampliada `93dd5668` solo para el paso CI. Medidor de GET loopback sin redirecciones ni credenciales, muestra primera observación, dos calentamientos y N muestras secuenciales, mediana y p95, TTFB, bytes de cuerpo, tamaño de directorios y huella Git/entorno. `0178e5ff`, pruebas `9a9318e0`, guía de flujos y metodología `8dc52e4a`, paso de CI `4737eb9c`. Sin Dependencias ni cambios de runtime. 
- Validación temporal Node v24.24.0 Linux: `node --test benchmark.test.mjs` 3/3 y CLI con 20 muestras en HTTP sintético, mediana 1,197 ms/p95 3,229 ms, 51 bytes gzip. **Solo prueba del instrumento, no rendimiento AgeStyles.** Formateado con Prettier 3.10.1. No Docker disponible en nube para una BD aislada; no VPS/producción, migración ni OTA.
- [CI exacta 53252574591](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53252574591) en progreso sobre `4737eb9c`; paso explícito `Verify performance measurement harness with synthetic loopback HTTP`. Faltan medidas reales de catálogo, PostgreSQL, Expo web/Android y capturas, sin confundir simulación con rendimiento real. La primera observación no garantiza caché fría; errores invalidan ejecución. Mantener el tablero en curso hasta CI verde.

## 2 ene 2027 UTC · AG-310 · Línea base Expo web (Codex)

- Reserva `714563cf`; harness de navegación local `4248029d`, pruebas `c1d496ab`, guía `18ac6eee`. SHA completa, seed ficticio identificado, rutas/criterio de contenido visible, 360/768/1440 claro/oscuro, secuencial, par de contextos limpio/reutilizado, métricas de navegación y heap JS, PNG/traza y percentiles JSON. Intercepción de red excluye caché HTTP caliente; esto consta en el informe. No declarar RSS ni INP a partir de estas cifras.
- Local: Node v24.24.0, `node --check web-browser.mjs`, `node --test web-browser.test.mjs` (2/2), Prettier 3.10.1 offline. Intento de navegador contra servidor HTML ficticio falló al lanzar Chromium: ejecutable de sistema enlazado a directorio sin binario. Sin checkout ni exports Expo/lab disponibles, no hay capturas ni mediciones AgeStyles. No se publican datos de la prueba ficticia como línea base.
- CI AG-308 ejecuta su propio test explícito; añadir `tools/performance/web-browser.test.mjs` al comando cuando AG-308 libere CI.yml, coordinado con root. Sin cambios de dependencias, CI.yml, servidor, producción, migración ni OTA. Pendiente matriz real y CI exacto.

## 2 ene 2027 · Codex · AG-312 · Negocio: filtro y orden sin trabajo repetido

Reserva `029c1a44`; código y prueba `c07d7207` (solo helper y test). AG-303 `77ac4123` no toca los dos archivos; AG-258 `15bd72f` solo Commerce API. En `filterProducts` se omite `kindKeys` si no hay filtro por tipo; `sortProducts` construye un `Intl.Collator("es",{numeric:true})` por ordenación, conserva comparación previa, empates, acentos, números y títulos ausentes. Node 24.24.0: 10/10 tests originales, 11/11 candidato (añadida regresión contra `localeCompare`). Fuente previa blob `ff70a3fb017d6529c3cca8a6476b905124862443`. Cloud read-only, ejecución fuente y suite concatenadas por stdin `node --input-type=module-typescript` (solo se suprime import relativo de tests). Sin compilación Expo/Android ni Chromium.

**CPU del helper**, x86_64 AMD EPYC 9V74, 9 CPU visibles, Node 24.24.0, mismo proceso; 300/1000/10000 productos sintéticos, 6 variantes/producto, títulos con acentos y números, 4 categorías, 10 clases nominales, mapas de stock/precio/rebaja con ausencias. Cada operación ejecutó `sortProducts(searchProducts(filterProducts(items, filters, facts), query), sort, facts).map(p=>p.id)` y `sheetChoices(items, filters, query, facts, inStatus)`; identidad completa de IDs y facetas en 18/18 casos. 4 calentamientos, 25 mediciones por versión/caso alternando orden, `performance.now()`, p50/p95 ms. No representa render, red, API ni FPS.

| n | escenario | p50 antes→después | p95 antes→después |
|---:|---|---:|---:|
| 300 | inicial/novedades | 8.48→3.47 | 28.96→9.90 |
| 300 | búsqueda pulóver talla L | 13.56→7.96 | 21.03→14.30 |
| 300 | nombre | 15.59→2.72 | 63.62→8.06 |
| 300 | precio | 5.37→1.15 | 15.43→4.30 |
| 300 | categoría + agotados | 0.24→0.10 | 1.07→0.79 |
| 300 | talla L + nombre | 14.63→4.10 | 32.81→9.77 |
| 1000 | inicial/novedades | 35.55→8.23 | 49.11→29.99 |
| 1000 | búsqueda pulóver talla L | 32.31→22.62 | 46.35→29.70 |
| 1000 | nombre | 64.11→8.70 | 99.05→17.00 |
| 1000 | precio | 38.91→10.31 | 81.72→32.02 |
| 1000 | categoría + agotados | 1.74→0.50 | 3.34→1.32 |
| 1000 | talla L + nombre | 57.97→18.66 | 72.62→22.43 |
| 10000 | inicial/novedades | 680.17→138.89 | 1183.31→318.50 |
| 10000 | búsqueda pulóver talla L | 472.43→245.37 | 712.00→411.31 |
| 10000 | nombre | 858.71→145.71 | 1170.70→195.12 |
| 10000 | precio | 560.98→135.85 | 766.49→187.66 |
| 10000 | categoría + agotados | 41.67→24.35 | 65.76→37.22 |
| 10000 | talla L + nombre | 731.04→225.79 | 943.46→338.11 |

CI exacta [53252904545](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53252904545) iniciada, pendiente en este momento. Evaluación interfaz íntegra mediante AG-308/310 y Android físico. Siguiente: virtualizar CardGrid escritorio y paginar catálogo Negocio conservando selección/exportación/facetas; coordinar AG-303/258 primero. Sin desplegar ni OTA.

## 2027-01-02 UTC · AG-309 / AG-311 — rendimiento del catálogo

- AG-309 `0e5d9067`: benchmark manual Node 24 en `apps/commerce-api/benchmarks/catalog.mjs`, guía `docs/PERFORMANCE_CATALOG.md`, salidas brutas 1k/10k en `docs/performance-evidence/ag309/`. Reserva `0ae8157a`. Prettier 3.10.1 con configuración del repositorio. 10 fuentes/tests de la copia mínima coinciden por Git blob con `main`; smoke `BENCHMARK_SOURCE_SHA=ea77bef0e909fb402af0305181964de4e17e0468 node apps/commerce-api/benchmarks/catalog.mjs 100 10` y 29/29 pruebas del catálogo/reingreso. Referencias cold 42→402 peticiones internas y 1.680.169→16.894.649 bytes al subir de 1k a 10k. [CI exacta 53253179606](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53253179606) en curso.
- AG-311 `2595954b`: reserva `52191bbf`; memoización de fecha únicamente durante una ordenación de queryCatalog, WeakMap local, conserva primera publicación/reingreso, fechas inválidas/fallback e ID de desempate. No cambios de caché entre consultas ni reglas AG306/307. Se comprobó SHA de los tres archivos base inmediatamente antes de commit. 30/30 tests en copia mínima exacta; nueva regresión modifica reingreso entre consultas, verifica fecha inválida y desempate. A/B sintético previo 10k, siete hashes iguales, featured p50 78,46→51,86 ms y newest 75,92→48,42 ms, 20 muestras alternadas; evidencia registrada `docs/performance-evidence/ag311/`. [CI exacta 53253279308](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53253279308) en curso. Ambos commits atómicos con Git Data CAS nonforce. Ninguna dependencia, lockfile, migración, endpoint, VPS, OTA o despliegue. No interpretar laboratorio mock como rendimiento HTTP/BD/prod; falta fase F0b.

AG-311: reproductor A/B `9a5fc927` en `apps/commerce-api/benchmarks/catalog-ab.mjs`, reserva adicional `aae5092b`. README actualizado con dos worktrees y SHA exactos; smoke 100 productos ×10 muestras, siete hashes idénticos, Node --check y Prettier 3.10.1 correctos. [CI exacta 53253432738](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53253432738) en curso; sin despliegue.

## 2 ene 2027 UTC · AG-310/313 · Gate unitario web y piloto runner (Codex)

- Tras liberar AG-308 CI.yml, reserva AG-310 ampliada `e495beae`, gate `e05e3631` añade test unitario web al comando de pruebas sintéticas HTTP. [CI exacta 53253076131](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53253076131) en progreso, sin navegador pesado.
- AG-313: reserva `e780c83f` y ampliación `75d08061`; generador autónomo `64f3d668` y protocolo `7ca6d1ac`. Seed contiene URLs externas jsDelivr/DiceBear/Picsum. El fixture usa RGB PNG determinista, 14 fotos producto + 6 logos/banners, 20 archivos y 1.707.191 bytes. Dos generaciones idénticas (`diff -r`), validación dimensiones PNG, tamaños, hashes SHA-256 y guardas SQL; manifiesto `01b66e99b11ed49e26a9f5f66fe9d49cdb134955bff1710768a05dd227134eed`. No cambia el seed, no necesita red ni conecta a BD. SQL producido restringe `current_database()='agestyles_mercur_lab'` y `current_user='agestyles_lab'`, modifica únicamente URLs exactas de fixture y aborta si no corresponden los recuentos. **SQL NO ejecutado**, esquema aún no validado; solo ejecutar sobre PostgreSQL efímero CI, nunca producción.
- Guía comandos manuales para un único runner: imágenes PG/Redis CI, build API una vez, migración y seed desechables, gateway buyer/seller/admin locales, exports Expo con key real del lab, Nginx runtime compatible, sesión de negocio ficticia por UI + storageState privado, configuración AG-310 y artefactos sin credenciales. Probar primera matriz de dos rutas antes de ampliar y no activar workflow pesado hasta gates actuales. Sin capturas ni tiempos reales de AgeStyles, despliegues, migración productiva, modificaciones de dependencias ni publicación.

- **Cierre AG-308:** CI exacta [53252574591](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53252574591) sobre `4737eb9c` completada íntegramente con `success` (auditoría, lint, unitarias, paso explícito harness, TypeScript, migración PostgreSQL aislada, permisos y flujos comerciales HTTP, Lighthouse y exports). Los dos scripts exactos del commit coinciden con los ejecutados localmente; 3/3 pruebas sintéticas. Tablero `3d56e295`, hecha · revisión pendiente. Pendientes mediciones del producto con fixtures y dispositivos reales, capturas y siguientes tareas de reforma. Ningún despliegue, OTA ni escritura de producción.

## 2 ene 2027 · Codex · AG-312 · Evidencia reproducible

Ampliación reservada `29e37d14`, integrada `eee10da8`. Script manual `apps/business-app/benchmarks/product-list.mjs` y README + JSON con 900 tiempos crudos `docs/performance-evidence/ag312/`. Segunda ejecución 05:20:19–05:22:33 UTC, base `ea77bef0`, candidato `c07d7207`, blobs validados, mismo proceso; 18/18 paridad. Orden nombre 1.000 p50 51,96→7,63 ms y 10.000 998,77→164,86; p50 mejora 18/18, p95 empeora dos casos de 300 (búsqueda talla y categoría/agotados), preservados en JSON. SHA-256 script `0d325fe7fe43c7b30b410a11b9c16b12ac020a7ee6539d0cb0cd90b79c57c11b`, JSON `8b6d336834d80270e8d6ba27cc5c83e99bc8ced4b535c8de2a8aa50d8941ac88`; lectura de los tres archivos tras commit idéntica. Smoke final 6/6, 2 muestras por versión; Node check y Prettier 3.10.1 correctos. CI exacta ampliación [53253740440](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53253740440) pendiente, también CI 53252904545 de código. Ningún gate temporal ni nueva dependencia; no render/Android/producción/OTA.

## 2 ene 2027 UTC · Reforma de rendimiento — cierre CI AG-308 a AG-312

Se verificaron por GitHub Actions las siete ejecuciones exactas, todas `completed/success`: AG-308 53252574591; AG-309 53253179606; AG-310 gate explícito 53253076131; AG-311 código 53253279308 y reproductor 53253432738; AG-312 código 53252904545 y evidencia 53253740440. Incluyen auditoría, lint, formato, unitarias, TypeScript, API/PG/HTTP aislado, Lighthouse y exportaciones. Tablero actualizado en `1066c32f`. Los benchmarks de helpers y catálogo con fixtures son medidas de código aislado, no de la pantalla ni producción; quedan F0b API real, matriz web Expo y Android físico. AG-313 fixture de 20 PNG reproducible, SQL aún no ejecutado; siguiente piloto aislado. No migración real, despliegue, OTA ni producción.

## 2 ene 2027 · Codex · AG-314 · Inventario: búsqueda junto a registros

Reserva `1bf4b6ea`; código `4e39f34f`. La captura del usuario muestra, después de desplazarse, la tarjeta azul Registros por estado y directamente Registros, porque el buscador anterior estaba por encima del análisis. Ahora hay un único SearchField y montaje JSX debajo de OperationSummary, inmediatamente antes de Registros (en ambas pestañas, sin overlay ni sticky). Búsqueda normalizada por nombre/SKU actual y antiguo disponible, variante/talla, almacén, categoría, tipo, marca y color; prefijos `SKU`/código y `talla`, distinción de L/XL y talla numérica exacta con prefijo, alias pulóver/camiseta. Filtros compactos desplegables por categoría/talla/almacén/tipo/marca/color, facetas cuentan registros según texto, stock y restantes filtros, conservan opción seleccionada aunque sea 0; chips removibles con conteo, limpiar y resultado vacío. El selector de stock y los cambios de filtros reinician la paginación; se conservan análisis, filas `visible` que alimentan totales y Excel, etiqueta «Totales de la selección», cantidades desconocidas ≠ 0, permisos y acciones de stock sin modificar. No se tocaron AG303/258 ni módulos de producción.

Pruebas locales cloud aisladas: TypeScript 5.9.3 y fflate 0.8.2 instalados únicamente en directorio temporal, sin dependencias de proyecto. Los cuatro archivos parse/transpile con TypeScript sin diagnósticos; helper strict con tipo StoreOffer literal de su fuente. Suite íntegra 7/7 mediante carga de fuentes transpiladas en memoria, incluso Excel real con fflate y código xlsx/inflate del repositorio; dos nuevas pruebas búsqueda y facetas. Prettier 3.10.1 aplicado. Lectura back de los cuatro blobs exacta. No se ejecutó typecheck Expo completo ni navegador real/Android físico (sin checkout con dependencias). CI exacta [53255939423](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53255939423) pendiente; revisión visual 360/1280 claro/oscuro y prueba física aún pendientes. Sin despliegue ni OTA.

## 2 ene 2027 · Codex · AG-314 · Complemento de paginación de facetas (NO integrado)

Candidato Git `619c15f17ab804066af416ad1bec6de40f88cb56`, padre `c51c68a6a86059d1bb98008d59dfe255786950c8`: tres archivos reservados (inventory.tsx, inventory-analysis.ts y test). Máximo 12 controles por página (11 valores + Todos, opción seleccionada fijada y excluida del resto), anterior/siguiente accesibles y reset al cambiar query, filtros, stock o dimensión; prueba recorre 84 valores, con y sin selección, verifica que todos son accesibles, no se duplica, mantiene selección y ajusta página fuera de rango. Suite 8/8 incluida Excel, TypeScript 5.9.3 parse/transpile sin diagnósticos y helper strict probado, Prettier 3.10.1. La revisión automática denegó la actualización de main por sospecha de expected SHA desactualizado. Relectura directa de git refs y único padre del candidato coincidieron con `c51c68a6`; sin discrepancia comprobada que reparar, no reintento ni cambio alternativo. No se ha creado CI del candidato ni desplegado; no confundirlo con la mejora principal `4e39f34f` ya integrada, cuyo CI 53255939423 alcanzó typecheck con auditoría, lint, formato, unitarias, harness y gateways correctos; seguimiento hasta completar. La paginación adicional queda pendiente de revisión coordinada.

## 2 ene 2027 UTC · AG-315 · Piloto Expo web real, runner efímero (Codex)

- Reserva `c36f11a0`, preparación de sesión UI sintética `c51c68a6` y workflow dedicado `9e9ff7b3`. Verificado localmente Node --check, Prettier 3.10.1 offline, YAML parse y bash -n de 8/8 pasos. No cambios a CI.yml normal ni dependencias del workspace. Workflow solo autoarranca al cambiar su propio YAML y ofrece dispatch manual 1/5 repeticiones, timeout 40min y un runner concurrente. SQL de AG-313 se valida/ejecuta exclusivamente contra PostgreSQL desechable antes del arranque API; cualquier diferencia de esquema/recientos aborta. Imagen API local sin push, exports Expo reales contra gateways loopback, fixture local y navegador bajo usuario específico sin salida IPv4/IPv6 no-loopback. Sesión Negocio por su login real con contraseña aleatoria ficticia; exige título exacto del seed en /products, no acepta login redirigido; Tienda exige título del seed en /. Solo JSON/capturas/trazas de datos ficticios y versiones/manifest, se excluye storageState y credenciales.
- [Piloto exacto 53256150495](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53256150495) iniciando build API; setup, contenedores, checkout, pnpm install completos. [CI normal 53256150493](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53256150493) también en progreso. Hasta que se confirme navegación y artefactos, no hay capturas ni cifras reales. Sin VPS, producción, APK ni OTA.

## 2 ene 2027 · Claude · Revisión cruzada de AG-277 y AG-278

- **AG-277, conforme** · Seis instrucciones de texto (tres del proyecto y tres generales, iguales en Codex y Claude). Sin ganchos, MCP, permisos ni plugins nuevos en la configuración. Ante un choque mandan las instrucciones de Ernesto sobre pruebas.
- **AG-278, conforme** · El lockfile solo cambia `ws` 6.2.9, 7.5.16 y 8.23.4 y `js-yaml` 3.15.3 y 4.3.3; ya está en producción con AG-305.

## 2 ene 2027 · Claude · Revisión cruzada de AG-303, AG-306 y AG-307

57/57 pruebas locales de los siete archivos afectados. Producción consultada solo en lectura. Sin cambios de código.

- **AG-306, conforme** · Ocultar y retirar dejan `STATUS_CHANGE` con `previous_status: published`, así que volver a publicar un producto antiguo no lo sube. Los 155 productos publicados no tienen fecha ni auditoría de publicación: se ordenarán por `created_at`, como ahora.
- **AG-307, conforme con un límite** · `knownZero` exige nivel de existencias en todas las ofertas. En producción, 29 de 155 productos publicados tienen alguna talla sin nivel: si se agotan y vuelven, no subirán en «Más nuevos». Ninguno de los 19 agotados de hoy está en ese caso. La migración `Migration20270102030200` va antes que la API: sin ella «Más nuevos» responde 503.
- **AG-303, dos puntos antes de publicar** (tarea de Codex, no la toco):
  1. Con tarifa por carretera, si Ruta Habana no responde, `calculatePrice` queda sin importe y `refreshCartShippingMethodsWorkflow` borra del carrito el envío ya elegido, también al cambiar una cantidad. Ruta Habana se despliega sola desde su `main`, así que puede pasar durante un reinicio. Propuesta: reintento corto y conservar más tiempo la última distancia válida del mismo par de puntos (ahora 60 s).
  2. `store-address-fields.tsx`: en modo no exacto, marcar el pin sustituye la zona escrita a mano si no acaba en el municipio («Vedado» pasa a «Plaza de la Revolución»). Antes se conservaba y se ofrecía la sugerencia.
  - Comprobado: la API llega a `127.0.0.1:3108` (red del host) y la ruta responde; la ficha conserva el producto al deslizar y se cierra al borrar.

## 2 ene 2027 UTC · AG-314 cierre de CI

GitHub Actions exacta [53255939423](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53255939423) sobre `4e39f34f` concluida success completa: audit, lint, formato, unitarias, tipos, API/PG/HTTP aislado, Lighthouse y exports. Complemento paginación candidato `619c15f1` no integrado, no reintento. Tablero `7286321c`; usuario informado. Pendientes navegador real/Android físico y autorización de publicación. Sin despliegue/OTA ni cambios de datos.

## 2 ene 2027 UTC · AG-315 · Resultados de los tres pilotos, diagnóstico pendiente

- Piloto [53256150495](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53256150495), SHA `9e9ff7b3`: build API, migración PostgreSQL, seed, ejecución y validación SQL fixture AG313, arranque API/gateways y exports Expo reales Tienda/Negocio todos aprobados. Fallo únicamente preparación de browser: Ubuntu-latest era 26.04; Playwright 1.56.1 explícitamente no soporta Chromium en ese runner. No hubo navegación.
- Única corrección inicial `779ee1cf`, YAML/Prettier/bash correctos, pin Ubuntu24.04 y preflight de instalación navegador antes de build. Piloto [53256959838](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53256959838) aprobó preflight, API/PG/fixture/gateways/exports y preparación. Fallo al ejecutar como ag315: `MODULE_NOT_FOUND /home/runner/work/_temp/ag315/browser/web-pilot-session.mjs`.
- Tercer piloto autorizado por root por causa concreta. `ee700a2b`: diagnóstico namei/test UID y traslado acotado a mktemp /tmp, chown solo session; preflight Node --check y lanzamiento browser about:blank bajo UID/firewall IPv4+IPv6 previo a build. [53257649076](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53257649076) confirma en log «Original RUNNER_TEMP is not readable by the browser UID» y Chromium aislado 141.0.7390.37; API/PG/SQL/gateways/exports y copia de fixture todos success. El script superó readiness de Tienda (título exacto del seed visible en portada real), y llegó a seller-login. Falló en `seller-login` con `TimeoutError` (artefacto sintético 18449536602, setup-failure.json comprobado). No se alcanzó la matriz ni se generaron capturas/métricas; el ZIP contiene solamente fixture-manifest, setup-failure, nginx-image y tool-versions. No preservó exports ni imagen API, runner efímero terminado. Cleanup correcto, sin producción/VPS/OTA. [CI normal última SHA 53257649091](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53257649091) en progreso al último check. No lanzar más builds completos de diagnóstico.
- Revisión fuente: `apps/business-app/app/entrada.tsx` documenta razón AG-202 de ruta explícita /entrada: / también es Resumen y desde pestañas puede resolverse allí. Es una hipótesis del timeout del guion, **no un bug probado de la app**. Labels de index: Correo del equipo, Contraseña y Continuar concuerdan; PasswordInput propaga accessibilityLabel al TextInput. Seed autentica seller@mercur.dev de Sole Society con contraseña ficticia aleatoria. Contexto login: miembro y admin en paralelo, GET /vendor/sellers?limit=50, selección automática si única tienda, POST /vendor/sellers/select y GET /vendor/members/me con x-seller-id; cuenta buyer se empareja en segundo plano. TimeoutError puede ser page.goto, fill, click o waitFor tienda oculta; el plazo manual waitForSeller arroja Error, no TimeoutError. El stage era demasiado amplio para atribuir causa exacta.
- Próximo diagnóstico en lab local o nueva ejecución específicamente autorizada: verificar con HTTP loopback el POST /negocio/auth/member/emailpass y GET /negocio/vendor/sellers del seed; token solo memoria, no logs; comprobar miembro/tienda. Después navegar /entrada explícita, separar etapas ruta final, labels visibles, submit, cuenta/selección, dashboard y /products poblado; registrar statuses y paths sin cabeceras, tokens ni queries, captura segura antes de introducir credenciales o tras redacción. Confirmar restauración con storageState sintético sin inyectar tokens. Mantener egress bloqueado. Si no existen exports e imagen reutilizables, no afirmar que se puede repetir liviano hoy: requiere lab conectado o futura corrida que conserve artefactos seguros/reutilizables. AG315 bloqueada por diagnóstico; AG313 SQL ya validado en tres labs efímeros sin afectar base productiva.

## 2 ene 2027 UTC · AG-315 CI normales verificadas

Runs 53256150493, 53256959816 y 53257649091, todas completed/success. El piloto independiente sigue bloqueado por `seller-login` TimeoutError, no confundir con CI normal. Hipótesis `/entrada` y diagnóstico en registro precedente; no repetir build completo sin diagnóstico. Tablero 542fb5b1. Sin métricas/capturas web válidas, sin producción.

## 2 ene 2027 · AG-303 · Punto privado, kilometraje y recorrido de Productos

Reserva cdc3dd1e. Integrados 77ac4123 y 1e4e12fb. La tienda puede elegir la ruta en auto o la línea recta al configurar precios por distancia. Se preservan las tarifas existentes. Se usa el pin de la tienda, con opción privada también para entrega sin recogida. La ficha pública omite calle y pin privados. Verificado el cálculo Vedado–Miramar con Ruta Habana local, 6,6 km facturables y 4,30 con base 1 y 0,50/km. El límite de 6 km descarta el envío. El cambio entre fichas ya no actualiza la lista subyacente. El navegador móvil usa también la lista virtualizada.

Atendidas las dos observaciones de la revisión. El barrio manual se conserva hasta aceptar otra dirección. Chromium aislado con la pasarela local confirmó las dos opciones. Se comparte la consulta del mismo par ordenado, con 15 minutos de vigencia y respaldo hasta una hora en caso de fallo temporal. Se reintenta una vez ante fallo de transporte o del servidor. Sin trayecto válido no se inventa una tarifa. La caché es local al proceso y no se conserva tras reiniciar la API.

Verificados ESLint, Prettier, git diff --check, node --test (186 Negocio en la integración inicial, 20 pruebas dirigidas de API tras la revisión), reglas del dominio, TypeScript local 5.9.3 tras regenerar inventory-movements y Expo export Android con 1e4e12fb. Chromium aislado, 132 filas sintéticas y cuatro idas y vueltas, 15 montadas arriba y 21 abajo en cada ciclo. [CI completa de 1e4e12fb](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53258142217) concluida success, incluidas tarifas HTTP, auditoría y exports web. AG-302 publicada por AG-305. AG-303 sin despliegue ni escrituras productivas. Pendientes autorización expresa y medición en Android físico.

## 2 ene 2027 UTC · AG-319 · Diagnóstico ligero de autenticación Negocio

- Reserva `1a708427`, probe `50b673a2`, tests `4afecc74`. CLI restringe API 127.0.0.1:19081 y gateway /negocio temporal 19183, exige CI_DISPOSABLE, key/password de seed, comprueba owner Sole Society, memberships, POST selección de sesión ficticia, rol, products y denegación ajena; CORS OPTIONS/headers y conteos iguales API/gateway. Log solo stages, HTTP status, tiempos y conteos; token/payload no salen, ningún pedido/stock/pago/rol real. Node --check, 3/3 mocks y Prettier 3.10.1 offline OK. Coordinado con AG317 para añadir ejecución real al CI normal ya levantado; no modificar CI.yml en paralelo ni workflow piloto.
- `1db7eb6c`: guion web usa /entrada explícita (hipótesis AG202), etapas separadas navegación/labels/fill/submit/selector-dashboard/productos/storageState; captura limpia **antes** de introducir credenciales, status whitelist de respuestas sin query/headers/body, JSON con tiempos por etapa. No traces de login, ni inyección de tokens, no cambia auth de producto. Node --check y Prettier OK. Guía `361f8907`. No se ejecutó navegador ni nuevo piloto. Esperar HTTP real del CI combinado antes de considerar una ejecución instrumentada única; la ruta todavía no se confirmó en browser.

## 2 ene 2027 · Claude · Revisión cruzada de AG-308 a AG-315

- **AG-308, 309, 310 y 313, conformes** · Solo herramientas, guías y datos ficticios; no entran en las apps. Pruebas de `tools/performance` 5/5.
- **AG-311 y AG-312, conformes** · El orden no cambia. 34/34 pruebas de catálogo y novedades; las de `product-list` pasan. La mejora se midió con 10.000 productos ficticios: con los 134 actuales no se espera que se note.
- **AG-314, conforme** · Recorrida en navegador con una copia de producción (246 registros): 360 claro, 360 oscuro y 1280. Búsqueda por nombre, talla exacta, SKU y alias, filtros, quitar y limpiar correctos; sin desborde ni errores. Falta el teléfono físico.
- **Paginación de opciones `619c15f1`: mejor no integrarla.** AgeStyles tiene 15 tallas, 15 tipos, 12 colores y 8 marcas como máximo; caben en dos filas a 1280 y se deslizan en el móvil.
- **AG-315** · Comprobado en navegador que `/` sin sesión lleva a `/vender/`, donde no existe «Correo del equipo»; en `/entrada` sí están el correo, la contraseña y «Continuar». El cambio de `1db7eb6c` a `/entrada` ataca la causa. Sigue sin haber cifras.
- **AG-306 y AG-307, sin revisar a fondo** · `Migration20270102030200` se aplicó sin errores en la copia de producción, y los 12 primeros de «Más nuevos» salen igual que hoy.

## AG-317 — 2 ene 2027 UTC · Proyección de ofertas F0a/F0b

- Reserva `624e3fcf`. Integración `e40e8cd3` (fast-forward Git Data, main preservado con revisión Claude) de script manual, prueba HTTP GET aislada, docs/evidencia y gate CI normal compartido AG319. Prettier 3.10.1 --offline correcto, Node --check, reproductor local 1k 21 hashes idénticos a original, mock sonda positiva y negativa (falta computed price rechazada). Base real `deb523f9`; fixture enriquecida sintética, 10 muestras cold alternadas. 10k mock 402 fetch 54.735.303→33.315.585 B, p50 1095,30→802,76ms, p95 1555,19→973,88ms; 1k p95 peor. No representa HTTP ni SQL real. Upstream Mercur v2.4.1/Medusa v2.22.3 exactos citados en `docs/PERFORMANCE_CATALOG_PROJECTION.md`. Cache READY acotada hipótesis separada, no aplicada.
- CI exacta [53259858808](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53259858808) en curso. GET público wide/narrow en seed A2/B2, stock 0/positivo, precio EUR 49/51, campos computados, filtros y bytes sin secretos. No afirmar cobertura ladder/unknown/otras monedas si seed no las contiene. Cualquier omisión debe bloquear cambio API. No código de producción, no nuevas dependencias, no VPS/OTA/despliegue/migración.

## 2 ene 2027 · Codex · AG-316 · Diseño de paginación Inventario/Productos

Reserva `bd9b0879`, documento, script y raw `eeb328c1`: `docs/PERFORMANCE_SELLER_PAGINATION.md`, `apps/business-app/benchmarks/paging-requests.mjs`, `docs/performance-evidence/ag316/paging-requests.json`. Fuente exacta `deb523f9` (blobs verificados), Node 24.24.0/TS5.9.3. 300/1000/10000 productos con 6 artículos/ofertas sintéticos cada uno, permisos completos y sin fallback: Productos 23/62/152 peticiones, Inventario 23/32/42, tope de 2000 registros de inventario y 5000 ofertas públicas; 1000 y 10000 casos parciales. Conteo real de las funciones fetchAll/loadOfferIndex y bucle Products extraído, no latencia ni navegador, API, producción o concurrencia HTTP. Script SHA256 `be4f63754cec726048cdb714426f4d0b618f4a42fe3b10f16c16f59b222503f2`, JSON `6ecd3a002f11ed6d12878e20c3ca1961599a3a32bdbb35900e43ea7299099ca6`; smoke segunda ejecución, Prettier y 3/3 readback exacto. [CI 53259466953](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53259466953) pendiente. Propone filtros antes de limit, totales y exportación globales, roles/unknown/partial, bandera off y rollback. No endpoint, UI, migración, producción ni OTA.

## 2 ene 2027 · Codex · AG-318 · Proyección pura previa al endpoint de Inventario

Reserva `4d2072db`, commit `fb4a0b6c` con módulo `apps/commerce-api/src/lib/inventory-page-rules.ts`, test `apps/commerce-api/test/inventory-page-rules.test.mjs` y adenda AG316. No ruta registrada ni gateway, dependencias nuevas, CI.yml ni modificación del cliente. Módulo recibe scope verificado por futuro lector; excluye vendedor/ítem/almacén ajenos, máscara de identidad y precio por permisos independientes antes de búsqueda, filtros, conteos y facetas; precio de otra tienda oculto, SKU anterior permitido del ítem propio, sin almacén desconocido no cero. Totales/stockCounts completos antes de limit, facetas respetan las otras selecciones, agrupación previa a offset, partial explícito enumerado; fuente completa no inferida. Las reglas actuales de AG314 se conectan mediante callbacks en las pruebas, sin importar app desde código de API ni duplicar fórmulas. 7/7 pruebas Node/TS5.9.3 con dos tiendas y niveles ajenos, actor/roles, máscaras, unknown/partial, búsqueda tras primera página, grupo de 84 filas entero, inválidos y paridad de totales; strict TypeScript módulo y asignabilidad del adaptador exacto AG314, Prettier y 3/3 bytes de readback. [CI 53259999821](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53259999821) pendiente. Es prueba de proyección pura, **no seguridad HTTP ni mejora de pantalla**: siguiente lector scoped y extracción de reglas compartidas, HTTP real con dos tiendas/roles, flag apagada y exportación solamente tras paridad. No desplegar.

## AG-317 cierre / AG-320 complemento F0b · 2 ene 2027 UTC

- [CI 53259858808](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53259858808), job 164936163058, exacta sobre `e40e8cd3`: verde completa. AG317 cinco comparaciones GET wide/narrow en API real desechable, hashes de contrato idénticos, 234 filas observadas (100+100 global, A2/B2 dos, común 30), EUR únicamente, computed/price_set 234, available 233/soldOut1/unknown0/ladder0. JSON bytes 532.184→380.675 (−28,5 %), tiempos mixtos 541/329, 296/301, 34/27, 32/26, 111/171 ms; cinco muestras no autorizan p95 ni mejora global. Raw log `docs/performance-evidence/ag317/http.json`. AG317 cerrada con cobertura limitada, no aplicar narrow aún.
- AG320 reserva `6d98dce3`, commit atómico `90dc5c90` (parent AG322 `f19d720d`, ref fast-forward no force). Añadida sonda isolated medusa exec `verify-offer-projection-context.ts`, guardas flag CI/loopback exacto/DB host+port+path, identidad A2 fixture, region USD/tax oficial, USD40/ladder36 min3 y sale35 original40, EUR49/B2 y stock0 intactos, ausencia de precio USD ajeno. Solo BD desechable; workflow finally restaura original price IDs/rules y elimina sale/region/tax creadas; pruebas mock control positivo y pérdida computed negativa con cleanup exacto, Prettier 3.10.1 y Node strip syntax correctos, no afirmar typecheck real previo a CI. No fabricamos missing links: workflow upstream require inventory item; helper oficial devuelve false/0 sin links. Gate normal reutiliza API/DB ya levantados tras AG306, no workflow dedicado. [CI exacta 53261481779](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53261481779) en curso. Si falla, no estrechar source. Sin producción, migración, VPS, OTA ni APK.

## 2 ene 2027 UTC · AG-319/322 · Cierre HTTP y piloto instrumentado

- CI compartido AG317/319 `e40e8cd3b138c2610a4acd7c78a923479f67e000`, [53259858808](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53259858808) **verde completa**. Gate unitario y step #25 auth real en PostgreSQL/Medusa efímero: log JSON synthetic=true, ok=true, 2 memberships, 12 productos; 200 directa/gateway para member-login, memberships, select, owner-role y products; 403 foreign-store-denial ambas; 4 preflights CORS 204. Salida contiene exclusivamente synthetic/ok/summary/stages (stage/status/duration), no token, cuerpos, credencial ni IDs. Duración puntual no constituye benchmark de rendimiento. HTTP de seed y pasarela acreditado; aún no ruta browser. AG319 hecha · revisión pendiente.
- AG322 reserva `95063870`. Verificado HEAD exacto contiene diagnóstico /entrada `1db7eb6c` y probe `50b673a2`; activación única workflow separado `f19d720d` (run-name, sin cambios de app/API ni CI.yml). [Piloto 53261376114](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53261376114) preflight navegador Chromium con UID dedicado y firewall success; build en progreso. [CI normal 53261376108](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53261376108) en progreso. Único intento autorizado tras HTTP verde, no relanzar por cambios ajenos ni solapar AG321 publicación. Aún sin captura/medición válida. Si falla, conservar etapa exacta y captura previa a credenciales y parar. Sin producción/VPS/OTA.

### 2 ene 2027 UTC · Codex AG-323 · Reglas compartidas e Inventario lector inerte

- AG316 CI 53259466953 y AG318 CI 53259999821 **verdes completas**, estado actualizado a revisión pendiente; no endpoint ni publicación asociados. Reserva AG323 0efac130; commit código a847d8ee, readback 6/6, CI exacta [53262000481](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53262000481) queued.
- `packages/domain/src/inventory-analysis.ts`: fuente original AG314 byte-idéntica tras quitar import y sustituir tipo StoreOffer por InventoryOffer estructural idéntico; no imports, deps, ciclos ni lock nuevo. Wrapper conserva exports; tests AG314 y AG318 usan la misma fuente. Negocio UI intacta, no se toca complemento denegado.
- `inventory-page-reader.ts` solo módulo inerte con ports Graph y membership, sin registrar ruta/gateway; verifica contexto member, membership exacta, inventario y seller, links de items y stock locations antes de consultas de catálogo. Precios base USD oferta propia con enlace exacto; no inferir SKU ni visibilidad published; identidad neutra si no hay fuente pública verificada; unknown no es 0; metadata faltante/cambiante, inconsistencias y topes se etiquetan partial. Actividad Sin consultar. Lotes 200 y cap 20k; aún O(n), no promesa de velocidad real.
- Node24.24 + TypeScript5.9.3: 20/20 pruebas reales fuentes exactas, 6 lector puertos mock +7 AG318 +7 AG314 con Excel/fflate real; TS strict compilador virtual, Prettier y export path check. Se simula MedusaError/framework en harness local, no DB/HTTP real. Necesaria CI exacta antes de otra integración. Gate siguiente: validar comportamiento Graph real (fields, count, orden y partial), dos cuentas/tiendas, roles inventario/soporte/contabilidad, links cruzados, HTTP permisos y queries, export/facetas/stock sin mutación en lab. Sin producción, despliegue, OTA ni cambio CI.yml. Release AG321 de Claude sigue fijada al SHA anterior, no se amplía.

## 2 ene 2027 UTC · AG-322 · Login web confirmado; matriz detenida en Productos

- Piloto único [53261376114](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53261376114), `f19d720dc0b9823c91d256898e2f1867b8b8f806): preflight UID aislado/firewall, build API, PostgreSQL/migración/seed/SQL fixture, gateway y exports reales success. Artefacto 18451610011 (`sha256:163ecf4fade8d67bc32f100c58b13a1b2d4421dce552f5f2b2b9f92473313153`) descargado/inspeccionado: setup-diagnostic.json registra portada Tienda lista, /entrada exacta, labels/llenado/submit UI y seller automático, dashboard listo; POST admin/user y member/emailpass 200, GET sellers 200, POST select 200 y GET members/me 200. Recarga /products restaura membresía/selección/rol con 200 y GET vendor/products 200. No se inyectó token ni se eludió firewall. La antigua hipótesis de /entrada queda verificada para este login ficticio real; no demuestra fallo de producción anterior.
- Bloqueo siguiente: stage `seller-products`, AssertionError tras 777 ms, no TimeoutError. Código exacto del bloque: response de page.goto ok, luego título existente en UI (si falta, arrojaría Error tras 45 s), pathname === /products, blocked.length === 0. Respuestas nuevas de membresía y productos 200 aportan evidencia de aplicación cargada/restauración, pero el artefacto no distingue cuál assertion falló, no almacena pathname final de productos ni lista/cantidad de orígenes bloqueados. No concluir que es trailing slash de Nginx, redirección de ruta, contenido ni request externo (hipótesis). Las solicitudes anteriores de products/customer canceladas al recargar figuran status null; no tratarlas como fallo auth pues la nueva solicitud products fue 200. Seed media URLs exactas locales validadas en SQL, sin otros dominios en el seed; logs no tienen registro de deny de firewall por URL.
- Artefacto incluye captura previa a las credenciales segura, **solo loader «Conectando con AgeStyles…»**, no imagen representativa del formulario. No report.json/mediciones ni matriz. Los tiempos de setup son diagnóstico individual, no benchmark ni UX antes/después. No reintentos de build. Próxima prueba en lab disponible: separar goto/status, titleVisible, origen/path canonical y blocked origins (solo origen sin path/query/credenciales), registrar reason code explícito, captura previa tras labels visibles antes de fill, preservar captura segura de Productos únicamente tras confirmar título y ruta. Si es canonical /products/ permitir únicamente equivalencia de barra final tras verificar que realmente muestra mismo módulo; no ocultar redirect a otro sitio. No relajar firewall ni autorizar dominios remotos sin diagnóstico. Runner efímero no conserva exports/imagen API. CI normal exacta [53261376108](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53261376108) aún en progreso al último check. AG322 bloqueada por diagnóstico; login AG319/322 confirmado de extremo a extremo en lab. No VPS, producción ni OTA.

### AG-322 · Cierre diagnóstico adicional sin otro piloto (2 ene 2027 UTC)

- CI normal exacta del candidato `f19d720dc0b9823c91d256898e2f1867b8b8f806` [53261376108](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53261376108): verde completa. El piloto [53261376114](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53261376114) sigue bloqueado en la etapa compuesta `seller-products`, no en login. No se alteraron los resultados del piloto.
- Inspección de job 164940979412 y artefacto 18451610011: el envoltorio sustituye el error original y no conserva su stack; solo consta AssertionError. El código de `seller-products` combina `response?.ok()`, título del seed visible (si no aparece, Error tras 45 s), ruta exacta /products y ausencia de orígenes bloqueados. Falló en 777 ms y hay nuevas respuestas sellers/select/me/products 200 tras navegación, por lo que el login y la lectura de API están demostrados, pero no el predicado exacto fallido ni la captura final. `app.json` de Negocio no fija `web.output`; Nginx usa `try_files $uri $uri/ /index.html`; una barra final /products/ es hipótesis, no evidencia. No hay lista de orígenes rechazados ni exports reutilizables en artefactos. No se infiere defecto de la app.
- Próximo parche de diagnóstico únicamente cuando se autorice otra reserva: mover screenshot limpia entre esperas labels/submit y el primer fill. Separar etapas `seller-products-navigation` (guardar status HTTP o null), `seller-products-seed-visible` (booleano título fixture), `seller-products-path` (guardar únicamente clase exacta /products, /products/, otro, con origen esperado booleano), `seller-products-egress` (conteos de bloqueos separados por HTTP/WS y fase; si útil solo orígenes normalizados, nunca path/query/headers/body), `seller-products-capture` tras todos los checks. Mantener los criterios originales, sin permitir ruta alternativa hasta observarla y comprobar canonicalización y sin relajar egress. No registrar excepción original como texto crudo ni trazas durante login. Cada paso escribe su resultado seguro antes de abortar. No capturar storageState ni credenciales como artefacto. Usar un ensayo de lógica pura/fake-page previo a cualquier runner pesado; no otro build completo sin causa demostrada o decisión nueva. Ningún cambio de código, VPS, producción, deploy u OTA en este cierre.


## 2027-01-02 · Codex · AG-320/324 proyección de ofertas

AG-320 `90dc5c90` [CI exacta 53261481779](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53261481779) verde completa: nueve hashes HTTP wide/narrow iguales, EUR base, USD 40 + tier 36/3, stock EUR0, EUR otro vendedor, ausencia USD ajeno, promoción USD35 (original40), EUR ambos sin efecto y EUR restaurado. 19.857→14.217 bytes sin compresión (-28,4%); datos sintéticos y restauración en BD efímera vía workflows oficiales. Evidencia raw `docs/performance-evidence/ag320/http.json`, documentación `docs/PERFORMANCE_CATALOG_PROJECTION.md`. No se afirma p95 ni beneficio global. Missing inventory links no se fabricó (workflow fijado no lo permite).

AG-324 reservado `1ee0cd19` antes de modificar código; `669d55b4` aplica exclusivamente la proyección narrow probada a buildIndex en `storefront-catalog.ts` (13 campos con IDs de precio/variante/tienda, moneda, min_quantity, computed stock/price). No cambia sellableVariants, publicOffers, checkout, permisos, cache ni paginación. Pruebas aisladas Node24 `node --experimental-strip-types --test apps/commerce-api/test/storefront-catalog.test.mjs`: 23/23 con dependencia product-publication actual; Prettier3.10.1 exacto. [CI 53263644976](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53263644976) en curso. Queda revisión cruzada y CI final antes de dar hecha. Sin VPS, despliegue, OTA, migración, dependencias ni CI.yml. AG321 mantiene su publicación autorizada separada y fija en eeb328c1. Los siguientes cambios de catálogo (caché LRU, número de páginas, proyección incremental) permanecen sin aplicar hasta medir scopes/hit ratio, contrato upstream y concurrencia.

### 2 ene 2027 UTC · AG-323 corrección de CI

CI exacta 53262000481 falló job 164942926964 Type-check: TS1479 `inventory-page-reader.ts(12,8)`, API CommonJS Node16 intentando importar domain ESM estáticamente. Cambio exclusivo `d5937d3a`: tipos con resolution-mode import y await import después de verificación de pertenencia, patrón ya usado por sales-mode/store-closure. Reproducido con las fuentes y package.json/tsconfig reales en host virtual TS 5.9.3: previo TS1479, corregido 0 diagnósticos. 20/20 regresiones local y 6/6 test nativo en fixture temporal con package link/export y loader relative-ts.mjs reales (MedusaError simulado, sin DB). Prettier, readback exacto. [CI corregida 53263710141](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53263710141) en curso. Sin alterar reglas, permisos, otros archivos, CI.yml ni producción/OTA. Gate Graph/HTTP aplazado hasta verde.

## 2 ene 2027 · Claude · AG-321 · Publicación de AG-303, 306, 307, 311, 312 y 314

- Autorizada por Ernesto. Commit `eeb328c1`, CI 53259466953 correcta. Ensayada con copia del día.
- **Revisión previa** · AG-303, 306 y 307 conformes: las dos observaciones de AG-303 están corregidas en `1e4e12fb`; los bloqueos por producto de AG-307 se toman siempre después de los de artículo, y sin evidencia la entrada se registra igual, sin fecha.
- **API** `sha256:3dc2370fcb472b2cf19579c17a58f1e3d38d05f6e248a8d99498eff11ab6069e`. `Migration20270102030200` aplicada antes de cambiar la API. Mismas cantidades antes y después; 0 errores en el registro.
- **Webs** `vps-ag321`. **OTA** Tienda `b870bab2-8c2e-4839-bfbd-4c07de125411`, Negocio `b1a0172d-161a-4d93-9eae-0e53105ea917`.
- **Vuelta atrás** · `~/.local/share/agestyles-deploy/ag321` (`compose.before`, `pre-ag321.dump`), imágenes `rollback-ag321`. OTA anteriores `b95c6d2a-194d-4b93-9284-62883721304e` y `d9f4aa19-d1cd-4b66-87cc-228abbafee6d`. Las columnas nuevas pueden quedarse: la API anterior respondió con ellas.
- **Pendiente** · Android físico.


### Cierre de CI AG-324

La CI original [53263644976](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53263644976), job 164948051714, falló por TS1479 de `inventory-page-reader.ts` (AG323 heredado) y no es una validación verde del SHA original. El descendiente `d5937d3a571bb248a62e3d24cd2a90ba76a364c6` corrige solo el lector AG323 y contiene los mismos archivos de catálogo de AG324; comparación Git: ahead 2, behind 0, cambios únicamente lector y tablero. [CI 53263710141](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53263710141), job 164948252712, estado completo success, log confirma PASS de proyección HTTP real wide/narrow, AG306 publicación/orden y moderación, AG307 reingreso real/idempotencia/paginación y USD/ladder/sale/stock cero/ownership. Sin rerun adicional, sin cambios productivos ni OTA. AG324 queda hecha · revisión pendiente; medir beneficio en entorno real controlado antes de afirmar reducción global.

### 2 ene 2027 UTC · AG-323 CI verde

Verificada [53263710141](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53263710141), attempt 1, head `d5937d3a571bb248a62e3d24cd2a90ba76a364c6`: completed/success. Unit tests, Type-check corregido, lint/format, API efímera, migración y checks HTTP existentes, exports y job completo verdes. AG323 queda hecha · revisión pendiente; lector sigue inerte, no representa seguridad HTTP nueva ni medición de rendimiento de pantalla. El gate de lector Graph real / ruta / UI / export paginado aún no se ejecutó y requerirá tarea separada. Sin producción ni OTA.

## 2027-01-02 UTC · AG-328 — CPU de tarjetas de Tienda

Reserva `aad21750`, commit atómico CAS nonforce `117c2870e37f1283a13b849ca0e959928c8d965a`: reutilización perezosa de Intl.Collator(es, numeric) para etiquetas, y construcción de primeras 12 URLs distintas en una pasada (misma portada, orden, resolución 400, externas y deduplicación). Reproductor `packages/buyer-experience/benchmarks/card-cpu.mjs`, evidencia/guía `docs/performance-evidence/ag328/`. 7/7 tests de etiquetas/tallas/stock confirmado/URLs; 1.036 casos de etiquetas y 1.000 tarjetas con resultados exactos. Node24, 15 muestras alternadas, 3 calentamientos; segunda ejecución 1k etiquetas p50 26,50→4,56 ms, 10k 289,14→37,07 ms, 10k preparaciones de URLs 76,77→52,55 ms. Prettier 3.10.1, hashes base de los tres archivos actualizados y media.ts exactos contra main en el momento de CAS. [CI exacta 53267460788](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267460788) en progreso. CPU aislada con datos sintéticos, no mejora medida de render o transferencia; sin cambios de precio, identidad, stock, lazy loading, scroll, checkout, galería de ficha, API, dependencias, lockfile, VPS ni OTA. La galería FlatList de ficha requiere pruebas reales antes de tocar su ventana de imágenes.

## 2 ene 2027 UTC · AG-329 · Carrito/checkout y referencias de tema (Codex)

- Reserva `3d76abd3`; implementación atómica `52ec1b14` en archivos exclusivos. `formatPrice` mantiene locale/opciones con caché FIFO de 16 monedas, reutiliza Intl en cada número animado. Microbenchmark Node24 n=9, 4.000 formatos/muestra: mediana 188,676→4,180 ms (-97,8%), p95 207,456→17,386 ms, resultados idénticos. Solo CPU del formateador, no una mejora de toda la aplicación. Comando y muestras crudas en `docs/PERFORMANCE_CART_CHECKOUT.md`.
- Carrito conserva agrupación, orden, problemas y filas por cambio de inputs; orden visible registrado tras commit. Checkout memoria de claves/recepción/ofertas/plan visual; handlers vuelven a verificar revisión y datos frescos, sin cambios de writes, tarifas, descuentos, pago, cart queue o motion. Tema Negocio referencias estables; AG25 index no se tocó, queda pendiente coordinación. 27/27 pruebas locales (2 nuevas +25 existentes de cola, cart stock, envío, pickup, revisión, total/cupón); Prettier 3.10.1 width100. No navegador/Android, memoria ni latencia UI verificadas.
- CI exacta [53267693439](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267693439) sobre `52ec1b14` se detuvo en lint por `no-control-regex` ajeno a AG329 en `seller-product-page.ts` AG326. Corregido por dueño AG326 en `5917f2e3`; [CI descendiente 53267863407](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267863407) en progreso. No desplegar ni OTA; mantener en curso hasta gate completo verde. No migraciones ni VPS.

### 2 ene 2027 UTC · AG-325 gate lector real de Inventario

Reserva b0defe0e, commit 3069cc12, readback 4/4. Nuevo script Medusa ExecArgs `verify-inventory-reader.ts`, test nativo `inventory-reader-probe.test.mjs`, paso de CI normal tras semilla A2/B2 y adenda AG316. Guard CI/DB localhost:15472/lab y HTTP localhost:19081; compara stock propio con endpoints anteriores, exige Graph metadata completos, SKU/filtros/grupos/offset, deniega pertenencia ajena antes de Graph, roles temporales inventory/support/accounting reales vía HTTP y cleanup exacto aun ante fallo de /me. Evidencia sólo cantidades/tiempos/bytes y conteo Graph, no IDs/cuerpos/credenciales. Local 2/2 tests nativos con mock framework/API, limpieza éxito y fallo, rechazo no lab; TS virtual con tsconfig Node16 0 diagnósticos, Prettier y YAML parse. [CI exacta 53267558959](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267558959) unit/lint/format/typecheck real verdes, build API desechable en curso, gate Graph pendiente. El lector aún no es ruta HTTP, no cambios UI/export/stock/producción/OTA.


## 2027-01-02 · Codex · AG-326 Productos paginados: contrato inerte

Reservada `200fb78d`, integrada `f9b4464a` mediante CAS no force. Extrae reglas AG312 a @agestyles/domain/product-list (wrapper compatible, sin UI); parser y proyección pura con roles products/offers/inventory, ámbito visible comprobado por caller, SKU de propia tienda y maestro solo verificado, variantes completas, facetas y conteos globales antes de offset/límite; partial no devuelve conteo global/nextOffset, stock desconocido no es cero. No ruta/Graph/gateway ni selección/exportación/detalle; deben completarse antes de activar UI. No tocar AG325 Inventario. 19/19 pruebas Node24 (11 legacy, 8 nuevas); TS5.9.3 strict API Node16 y Expo bundler; Prettier3.10.1. Benchmark sintético de 10 muestras 300/1k/10k, 40 grupos+agregados ~38KB, p50 7,9/20,4/346,1ms, p95 13,5/42,8/461,0. Referencia solo JSON productos completos, no tráfico antiguo; no medir DB/HTTP/memoria ni dispositivo. Script `apps/commerce-api/benchmarks/seller-product-page.mjs`, raw `docs/performance-evidence/ag326/projection.json`, diseño `docs/PERFORMANCE_PRODUCT_PAGINATION.md`. [CI 53267606828](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267606828) fallo lint no-control-regex, corregido `5917f2e3` con chequeo equivalente por charCodeAt y 19/19 repetidas, TS strict; [CI 53267863407](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267863407) pendiente. Próxima sonda AG331 de Graph real v2.4.1 visibility y comparación HTTP de dos sellers: no ejecutar hasta AG325 validado/diagnóstico. Sin VPS, producción, migración, despliegue, OTA, dependencias ni CI.yml en AG326.

### AG-327 · Diagnóstico granular del piloto web y fixture exacto de release JSON (2 ene 2027 UTC)

- Reserva `566d3f14` (AG325 liberado para móvil). `7cf317f877640f57b1d892784cdd142d81801c2b`: separa checks de navegación, título del seed, ruta y egress; seis tests fake verdes. Piloto aislado [53267362936](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267362936) completado con fallo explícito de egress; preflight Chromium/UID, API, migraciones, seed, fixture SQL, gateways y exports reales OK. HTTP de navegación a /products 200, título sintético visible, origen/path exactos, login vía /entrada y membresía seleccionada, API de productos 200. Artefacto 18453403079 (sha256 ac8f9420033f29cb7ed5a94c34b411bf328f02d017c29af962d174f8ea29915d) conserva 2 intentos HTTP bloqueados a descargas.eav-labs.com en login/dashboard. No se efectuó conexión a ese origen: la política funcionó. Sin report de rendimiento. CI normal 53267362848 falló por formato, corregido después.
- Captura de acceso real limpia `seller-entry-before-credentials.png` 360×800, 47.173 bytes SHA256 f2d65333623aeab532c1ac400a296e2871b8021c5d5e570f3fabf228a8be481e, muestra formulario completo con campos vacíos y descarga APK. Es estado actual, prueba visual de acceso únicamente, **no comparación antes/después**. Copia privada conservada por separado; no se incluyen credenciales ni capturas de sesiones reales en repositorio.
- Causa de código: `apps/business-app/app/index.tsx` monta AndroidAppLink con URL fija de descarga APK; `packages/buyer-experience/src/components/android-app-link.tsx` usa `useAndroidRelease`; `hooks/use-android-release.ts` hace fetch de `androidReleaseInfoUrl(url)`, que concatena .json. Solo consume versión de tres segmentos. No es la OTA ni una API comercial. `555e7937f20a5554333d9939876a04073d41e0bc`: mock sintético opt-in con `route.fulfill` **solo GET exacto** https://descargas.eav-labs.com/releases/agestyles-negocio-latest.apk.json, versión 0.0.0, CORS origen loopback Negocio. No route.continue, no permitir dominio, APK, query, POST, otras rutas; firewall IPv4/IPv6 intacto. Se registra número de mocks. Ocho tests setup + dos arnés y Prettier3.10.1 (printWidth100) verdes localmente; CI 53268355059 normal en curso. El cambio no toca workflow y no dispara piloto. Pendiente validar exactitud en Chromium real tras ventana Android. No cambios en runtime, VPS, producción ni OTA.

### 2 ene 2027 UTC · AG-330 · Android KVM aislado (preflight verde, piloto Buyer en curso)

- Dot cloud x86_64 y Java sin KVM/SDK/ADB; Windows sin conexión. Se descartó el piloto viejo de agestyles-testers por SHA antiguo, uso de fotos/API real y ramas de salida con force. Base de comparación prevista 4737eb9c; app.json buyer/business, lockfile y adaptador QA tar8 idénticos al snapshot de preflight. No se presenta una medida de esa base.
- Reserva 6773b2ee. Código exclusivo de preflight `50016fa3`, [53267650913](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267650913): SDK y AVD creados correctamente, fallo de ejecución binario SDK (UID, permiso 126) antes de arrancar/instalar. Corrección delimitada `dacbfc19`: permisos lectura/ejecución solo SDK público del runner, HOME privado y tests -x dedicados. [53267858302](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267858302) verde completa, job164961369815: KVM utilizable, AVD Android36 x86_64 y servicios listos, firewall UID IPv4/IPv6, modo avión, sin ruta externa, reverse ADB con sentinel HTTP real; artefacto18453566338 no-app. CI normal 53267858262 falló lint heredado AG326 (no CI verde de ese SHA).
- Un piloto Buyer autorizado y coordinado con AG327 ya finalizado. `cd5dfad8` exacto 9/9 blobs: mismo gate antes y después de compilación, detener AVD conservando deny, SDK público/Gradle de 2 workers/guardia disco 4GiB, SHA/apksigner certificado efímero distinto del público, ABI x86_64, bundle solo requiere URL de fixture. Se mide arranque limpio y cold posterior, PSS, gfxinfo/scroll y escala normal/reducida, captura oscura 1.3, fixture 48 tarjetas/12 PNG generadas HTTP loopback y checkout AG116 sintético en otra sesión desechable. Validación local Python 7/7 (cinco parsers con unidades/invalidación/p95 <20 vacío; dos del fixture con páginas disjuntas/medios y POST ajeno 405 real), Bash -n/YAML/AST correctos. [Piloto exacto 53268582683](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53268582683) y CI normal [53268582774](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53268582774) en curso. Sin APK de distribución, OTA, datos reales ni VPS. Negocio, medición A/B, rendimiento ARM64 y Android físico todavía pendientes; no inventar métricas. No nuevo build hasta diagnóstico si falla este.

- **Cierre AG-329:** [CI descendiente 53267863407](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267863407) sobre `5917f2e3` COMPLETA `success` tras fix ajeno AG326. Seis blobs de AG329 comparadas idénticas a `52ec1b14`; audit/lint/formato/unitarias, TypeScript, API/PG/HTTP con permisos y checkout/pagos/stock, Lighthouse y exports aprobados. Revisión cruzada favorable en código: moneda/locale/excepción, memo inputs, orden postcommit, submit fresco. Riesgo preexistente separado de respuestas antiguas del hook useCartOffers asignado a otro agente; no se tocará checkout en ese fix. Tablero `f6165ecf`, hecha · revisión pendiente; navegador/Android pendientes, sin despliegue.


### Cierre AG326 y apertura AG331

AG326 `5917f2e3` [CI 53267863407](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267863407), job 164961384533, completa verde. Incluye lint, tests workspace, TypeScript, exports y AG325/306/307/320 reales. Queda hecha · revisión pendiente, sin ruta ni despliegue. AG331 reservado `ffaa4c3b`, integrado `bc3cde18` por CAS, sonda Graph/HTTP read-only descrita en `docs/PERFORMANCE_PRODUCT_PAGINATION.md`, con 3/3 tests sintéticos del paginado, wrapper mock positivo/guardia negativa, TS5.9.3 strict con framework simulado y Prettier. AG325 exacta 53267558959 verde completa y logs count/skip, dos tiendas y roles, cleanup0. Se reutiliza CI normal tras AG320, [53268885045](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53268885045) en curso. El probe no introduce API/route/UI, no mutaciones/datos productivos. No despliegue/OTA.

### 2 ene 2027 UTC · AG325 real verde y corrección AG333

CI AG325 53267558959 head 3069cc12 attempt1 SUCCESS; step24 real Medusa, job164960418519. Raw preservado en `docs/performance-evidence/ag325/http.json`. A2/B2, 2 artículos/1 almacén c/u, físico25/50,reserva0, sku/pagina2, 67 Graph calls en 10 lecturas, meta count/skip completos, roles inventory sin precio/valor, soporte autorizado, contabilidad denegada, cleanup0. Stock-only HTTP antiguo 2 requests/680 bytes (22,74–28,15 ms); página lector exec 1286 bytes/7 Graph (25,72–83,61 ms), no equivalencia de payload/latencia end-to-end, no claim mejora. Hallazgo real products=0 aunque ofertas existen (Mercur no crea relación nativa inventory_item.variants, product_seller/product_change_action count0); se corrige antes de endpoint.

Reserva AG333 1e2bb099, commit c73eb080 8/8 readback. Enlace seller→own item→own offer→variant exacta→product_id, contraste con variante nativa si presente, ausencia/duplicado/contradicción marca partial, sin buscar por SKU. Product-only lee links mínimos, no prices/sku; inventory-only no consulta oferta/producto ni muestra name privado. Name id/product/variant/thumbnail whitelist del scope, group counts reales. 18/18 Node nativo local (8 lector+8 proyección+2 gate; mocks Medusa/HTTP), TS5.9.3 Node16 tsconfig real y declaraciones de framework 0 diagnósticos; Prettier. Extendido gate real AG325 para contrastar metadata con /vendor/products/:id autenticado y verificar soporte/máscara, stock y cleanup. CI [53269223378](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53269223378) en curso. Sin ruta/UI/CI.yml/producción/OTA. Falta: actividad, nombre público verificado si se desea en roles limitados, export global exacto, UI opt-in y medición 300/1k/10k antes de hablar de escalabilidad.

AG-328: [CI exacta 53267460788](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53267460788) sobre `117c2870` terminó completa/success (55 pasos, incluidos unitarias, types, API aislada/HTTP, Lighthouse y exports). Tablero pasa a hecha · revisión pendiente; no despliegue/OTA. Próximo candidato de ficha, aún sin código: ProductImageSlider usa FlatList sin initialNumToRender/maxToRenderPerBatch/windowSize explícitos; antes de cambiarlo, fixture sintética 4/12/30 fotos en 800/1600, misma revisión y dispositivo con ≥20 repeticiones cold/warm. Medir solicitudes/bytes primeros 2s, DOM/heap web, native/graphics meminfo Android y frames, P50/P95; preservar portada, deep-link/foco color índice >0, swipe rápido hasta final, rotación/resize/scroll, fullscreen y volver, claro/oscuro, accesibilidad. Capturas 360/768/1440. Solo comparar ajustes 2–3 páginas iniciales y ventana pequeña tras línea base real, sin blanks, pérdida de foco ni regresión de frames. No claims globales sobre la CPU aislada. Plan compartido con AG327/330.

## 2027-01-02 UTC · AG-336 — selección de región y lecturas fuera de orden

Reserva `791f90b7` y commit CAS nonforce `84b13c13f032535e236ca3fea522581fc0c838b5`, acuerdo con AG334/335 para region-context.tsx exclusivamente. Reprodujo con React Test Renderer real y storage mock sobre 066ba54b/f27dd3d6: lista tardía repone r1/cu tras elegir/persistir r2/us. Candidato conserva r2/us tanto UI como storage, misma reproducción. Orden de tickets para hidratación/reload, preferencia explícita revisada, descarta lista anterior incompatible sin cachearla y conserva fallback de recarga posterior; cola pares región/país y caché lista independientes, fallos no bloquean. 6/6 pruebas Node (4 nuevas y 2 region-choice existentes), 7/7 escenarios reales React 19.1.0 con mocks (startup sin saved, cache offline inválida, loading de lectura vigente, elección tardía, fallback posterior, reload invertido, escrituras sucesivas y caché final), Prettier 3.10.1. Reproductor y README docs/performance-evidence/ag336/. [CI exacta 53270423936](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53270423936) en curso. Sin cambios Favorites/CustomerProvider, checkout/cart, API, dependencias/lockfile, VPS u OTA; pendiente browser/Android, no se afirma atomicidad de dos claves ante cierre forzado ni múltiples instancias simultáneas.

## 2 ene 2027 UTC · AG-334 · Propagación Region/Favoritos (Codex)

- Reserva `3ca4e647`; código atómico `f27dd3d6`. Antes/candidato fuente exacta en React Test Renderer19.1 (SDK/storage ficticios): 100 consumidores memo por contexto ×40 updates ajenos, 9 muestras: Region y Favoritos 4.000→0 cada uno; cambios reales 100→100 y 13 writes simuladas idénticas incluyendo owner A/guest/B. Lookup callback 5.000 ids, 10.000 consultas n9: mediana 112,696→0,612 ms, 5.000 hits/paridad completa. No es latencia de pantalla ni memoria/FPS. Chromium local no tenía binario y descarga 403, no se insistió. Instrumento manual y comandos/raw en `docs/PERFORMANCE_PROVIDER_RENDER.md`, dependencias sólo temporales. [CI 53269747198](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53269747198) en progreso. Revisión cruzada favorable detectó carreras preexistentes de dueño favoritos y reload Región, coordinadas AG335/336. Sin producción/OTA.

## 2 ene 2027 UTC · AG-335 · Aislamiento de dueño favoritos (Codex)

- Reserva `1c3dc5eb`, ampliación UI `9f8be3a1` autorizadas; código atómico main `58a56b94`. Contexto visible y handler ligados a generación/owner; cola explícita por namespace, escrituras capturan dueño, distinguir `restored` inicial y `ready` del actual, no cambiar auth/cart. Lectura fallida no equivale a vacía, bloquea writes y ofrece retry; ownerScope limita productos y quickview de ruta. No tocar servicio externo. Repro independiente del fallo original y del read-as-empty favorable tras corrección.
- Fixture React19 actual de fuente provider+FavoriteProducts exactas con RN/storage/SDK simulados y observer fiel: 5 escenarios, 44 ops. A→B delayed→C (no stale click, late handler ni B write, lista/modal ocultos), C write delayed→D, dos cambios mismo dueño y rollback, signout/guest transfer B→C, read failure no write/disco D intacto/reintentar UI recupera, absent owner vacío editable. AG334 fixture regresión 0 renders ajenos x9, 13 writes previas y lookup iguales. Prettier3.10.1 width100. Límite multi-clave durable ante crash/fallo cleanup guest documentado; no afirmar atomicidad durable ni UI/device verificado. [CI 53270881565](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53270881565) pendiente. Sin build/despliegue/OTA ni datos reales.

### 2 ene 2027 UTC · AG333 gate identidad real y endurecimiento revisión cruzada

CI exacta previa 53269223378, head c73eb080, step24 SUCCESS; global falla después step41 AG331 ajeno (corregido por su agente, incluido ancestro nueva CI). Raw `docs/performance-evidence/ag333/http.json` job164965714111: A2 2 productos/2 registros/25 físico, B2 1 producto/2 registros/50 físico, HTTP nombre/variant/thumbnail exactos, support autorizado, inventory sin nombre/precio, accounting denegado, 76 Graph llamadas/9 lecturas, cleanup0. Página A2 1487B/9 Graph, B2 2368B/9 Graph; stock-only antiguo680B/2 HTTP, no comparar latencia/payload como mejora.

Cross-review reprodujo 3 fallos adversariales exactos (duplicate item-link complete true, precio ajeno 987, product-only SKU private). Reserva extensión 65db829a; hardening commit 0eb56550 readback5/5: duplicate links partial, no elegir fila item/product/warehouse/offer duplicada, regla offer_id value exacta a offer.id; rechazar ajena, permitir base propia verificable, ambiguas múltiples -> null/partial, decimal text válido sin vacíos/NaN; SKU/price máscara explícita incluso Graph sobredevuelve. 23/23 Node nativo local (mocks Medusa/HTTP), TS5.9.3 Node16 virtual 0 diagnósticos incl probes, Prettier. AG320 fixture USD40/ladder36 ya existente: nueva aserción sólo lectura antes de sale/restore y sin nuevas mutaciones, owner exacto, producto/item y valor stock×40, no foreign SKU, role mask; cleanup original intacto. [CI exacta 53271098833](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53271098833) en curso. No nueva ruta/UI/CI.yml/producción/OTA; seguir sólo tras CI verde y revisión. Roadmap escala fixture 300/1k/10k y lazy enrichment seguro, actividad/Excel y UI opt-in.

### 2 ene 2027 UTC · AG-338 benchmark escalado Inventario: resultado negativo, no activar

Reserva 25708f5a; commit fe744495 docs/manual script, 16/16 readback. `[skip ci]` autorizado raíz por evidencia/manual probado, runtime intacto, siguiente CI normal lo cubrirá. Ejecutado script formateado `inventory-reader.mjs` con 11 blobs fuente exactos de 0eb56550 (loader React extraído, fetchAll/domain/reader/rules/Excel reales, mock Graph indexado y transporte JSON), Node24.24/TS5.9.3/fflate0.8.2/AMD EPYC9V74. 12 workers aislados, 1 warmup +5 muestras, owner e inventory, 300/1k/10k productos×6. Script SHA218099c1, raw SHA0f40add8 (269455 B) preservado sin pérdida por summary+12 workers; reconstrucción comparada byte a byte 11 chunks. README/tabla en docs/performance-evidence/ag338/ y puntero AG316.

Propietario: old HTTP initial 23/32/42 reads/0,703/1,638/8,536 MB B, Graph interno43/124/416/1,196/3,986/13,935 MB lógico, página proyectada ~133kB. Old loaded1800/2000/2000, Graph1800/6000/20000 (10k fixture60k, ambos partial). Initial p50 mock 49,98→67,33 /126,03→237,31 /231,13→808,39 ms; refiltro local4,92→54,57 /8,21→162,99 /4,45→602,12 ms (nuevo lector repite todas lecturas). RSS high-water worker incl fixture/warmup 182,91→194,35 /180,93→298,26 /338,95→466,43 MiB. SKU final 1k legado0 parcial Graph1 completo;10k ambos0 partial. Paridad completa 300 owner page/facet/totals/breakdown, mixed24 registros y tabla Excel real del SKU con precio; inventory-only stock coincide 300, nombres/facet/Excel no por máscara deliberada vs fallback público legado (no claim paridad). No comparación end-to-end HTTP/DB/browser, no claim mejora. Discount legacy lleva 60k resúmenes/7,017MB en 10k pese cap2k ítems; evaluar scoped query. **No activar O(n) en UI.** Próximo prototipo SQL read-only con esquema/EXPLAIN PostgreSQL desechable y filtro+agregación completos/lazy hydrate, antes de endpoint opt-in/actividad/export/UX. No producción/OTA/migración.

### AG-327 · Piloto web real completado, estado actual medido (2 ene 2027 UTC)

- `555e7937f20a5554333d9939876a04073d41e0bc` CI normal [53268355059](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53268355059) **verde completa**. Validación previa real en Chromium headless 141.0.7390.37/Playwright 1.56.1 en nube aislada: página loopback, metadata exacta `0.0.0` mock **1**, APK, query y POST denegados **3**; instalación temporal eliminada. `d5e99d7c2d5e2c5cdcda4bfbebb10b19cd81a93b` añade ese preflight previo a build con firewall UID y diagnóstico por perfil seguro, 11/11 tests locales.
- [Piloto completo 53270142305](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53270142305): **success todas etapas**. Ubuntu24.04 Linux azure CPU AMD EPYC 9V74, 4 cores, 16.76 GB, Chromium141/Node24.18.0, fixture `01b66e99b11ed49e26a9f5f66fe9d49cdb134955bff1710768a05dd227134eed`. La sesión de Negocio entró con seed, selección de tienda, GET productos 200, título visible, ruta /products exacta, cero peticiones bloqueadas; 2 metadata GET satisfechos con mock local. La matriz real tuvo 24 muestras (Tienda/Negocio × 360/768/1440 × light/dark × contexto nuevo/reutilizado, N=1 por perfil), 0 errores y 0 px overflow horizontal. Todos observaron LCP, sin considerar ese valor final de CWV.

| App / contexto | Ready ms (rango entre 6 perfiles) | Transferencia bytes hasta ready | Heap JS bytes |
| --- | ---: | ---: | ---: |
| Tienda nuevo | 799,5–1006,2 | 4.409.325–4.519.352 | 19.467.604–22.095.320 |
| Tienda reutilizado | 578,1–751,3 | 4.409.330–4.519.542 | 30.526.660–38.970.384 |
| Negocio nuevo | 1179,9–1290,4 | 5.686.684–6.329.448 | 16.597.964–19.371.640 |
| Negocio reutilizado | 1029,9–1093,3 | 5.686.684–6.439.339 | 17.036.604–21.934.160 |

Estos rangos mezclan perfiles para descripción, no comparación. N=1 por perfil no da p95; warm es contexto reutilizado, el routing desactiva cache HTTP. Heap JS no es memoria de proceso, incremento tras recarga no demuestra fuga. Datos/stock/fotos del seed ficticios; no webview/teléfono real, red de Cuba, rendimiento producción ni reducción porcentual atribuible. El informe seguro se verificó SHA256 `f08ba33ba20048a749fff4245ecc0601915b5149c91978feba4c0dec20c9ca86`; seis PNG actuales representativos (360 light, 768 dark, 1440 light para ambas apps) conservados por separado, **no antes/después**. Capturas Tienda muestran banner de consentimiento encima de tarjetas/navegación a 360; AG337 lo investiga. Ninguna captura tiene credenciales reales. Artefacto original 18454712538 SHA256 `6921ef2db8619eddf238d9fc04e152af3079a804bb431dc9a8aa4964c49abf6c` inspeccionado solo para verificar datos ficticios. Traces de Negocio incluían 128 headers Authorization y 140 apariciones patrón JWT de la BD efímera ya destruida (conteo sin valores); no se comparten ni conservan los traces, copia local ZIP eliminada, artefacto temporal GitHub expira sin borrado anticipado. No se infiere exposición de producción.

- Seguridad futura: `483bbd5e059820e12d16a03aa9f2b8e60b65e4a3` elimina raw tracing en **todos** perfiles, solo métricas/PNGs y sin storageState en informe. Fake de 24 muestras con getter centinela verifica cero accesos al trace (12/12 tests locales). CI normal del piloto 53270142282 falló gate AG331 ajeno a web; CI normal 53271283376 del trace falló lint getter-return, corregido `2b47d9a4411eddda7074b72fb7ca98356196f42f` (4/4 test + Prettier3.10.1), CI 53271702190 en curso tras lint/typecheck/migración. No reactivar el piloto por ese lint. No producción/VPS/OTA.

### AG-339 · Arnés A/B frontend listo manual, pendiente ejecución (2 ene 2027 UTC)

- `4c6749af436b3a446c91088c27c78a6a386b1879`, siete archivos de herramientas/docs, [CI normal 53272414763](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53272414763) en curso; **única ejecución por push**. Nuevo workflow `.github/workflows/web-performance-ab.yml` solo manual workflow_dispatch; no activado ni heavy hasta coordinación Android y candidato exacto con CI verde. Protocolo `docs/PERFORMANCE_WEB_AB.md`: baseline histórico `a9b9d075319aa8fb5251357263d9751a256ecdf7`; candidato full SHA input ancestro main; mismo API candidato, seed/fixture/Nginx, dos exports exactos y un solo runner. Seed, nginx configs y hash fixture obligatorios; registrar lock/node y bytes de bundle. No atribuir rendimiento backend integral, memoria total ni FPS. Secuencia baseline→candidate en mismo API puede calentar caché, explicitar ruido.
- 16 grupos por revisión: Tienda/Negocio × 360/1440 × motion normal/reducido × contexto frío/reutilizado, tema claro, N=10/20 (160/320 muestras por revisión). Título/route/seed objetivo y excluido fijos, rechazo explícito consentimiento sin analítica y retención en warm, búsqueda UX estable (incluye debounce+100ms), ausencia overflow y preferencia motion comprobada. Pausa 3s entre contextos autenticados fuera mediciones para respetar límite gateway 300/min sin cambiarlo. Comparador estricto rechaza matrices incompletas, identidad/fixture/browser/runner/API/consentimiento/ruta/overflow distinto; mediana y delta por grupo, p95 omitido N<20, no mezclar perfiles. Capturas equivalentes inicial, post-consent, búsqueda, **sin raw traces** y allowlist artefactos PNG/JSON; state privado no subido. 15/15 tests locales (comparador, gate, mock y UX fake), Prettier 3.10.1 width100 JS/YAML/MD, YAML solo manual, bash y Python heredoc sintaxis correctos. No runner A/B real todavía. Si connector no dispatch, activación futura una sola push-path exacta con guard de parent y commit message/candidato/base congelados, luego quitar trigger sin relanzar; requiere CI y coordinación. Galería 4/12/30 imágenes fase aparte con fixture propio. Sin código runtime, CI.yml, producción, deploy u OTA.

## 2027-01-02 · AG-334 / AG-335 · CI final y AG-340 diagnóstico de favoritos (Codex)

- AG334 main `f27dd3d6`, React19 fixture real con API/RN/AsyncStorage simulados (no navegador, no FPS): 100 consumidores memo/contexto × 40 updates ajenos, 9/9 muestras 4.000→0 por contexto; cambio real 100→100; 13 escrituras idénticas; callback `isFavorite` 5k IDs/10k consultas, mediana CPU 112,696→0,612 ms. Cross-review descubrió carreras preexistentes de storage y región, corregidas AG335 y AG336. `06238021` [skip ci] solo compatibilidad fixture con helper región; ejecutada línea base `066ba54b` y versión combinada `58a56b94`, mismo patrón de renders y escrituras.
- AG335 main `58a56b94`: propietario y generación de favoritos, `restored` separado del `ready` real del dueño, serialización almacenamiento, callback viejo bloqueado, read error ≠ vacío, Reintentar, scope de productos/quickview y mínimo gate inicial del CustomerProvider. Fixture React real (provider y ruta exactos) 5 escenarios/44 operaciones; cross-review independiente reprodujo contaminación y pérdida de datos antes y verificó corrección. No se afirma atomicidad de múltiples claves si el proceso muere a mitad de un merge guest. Sin auth/checkout/carrito/pago modificado.
- CI original AG334 [53269747198](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53269747198) y AG335 [53270881565](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53270881565) fallaron en gate Graph AG331 heredado, tras lint/unit/typecheck. CI descendiente `2b47d9a` [53271702190](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53271702190) y `e0f883a6` [53271881677](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53271881677) SUCCESS completos, incluido Graph y exportaciones. Comparación GitHub: e0 está 26 commits sobre f27dd3d6, 15 sobre 58a56b94, 3 sobre 06238021; 8/8 blobs de AG334 fixture/docs, AG335 cinco archivos y AG336 context coinciden con versiones finales. `node tools/performance/provider-render-fixture.mjs ...` y `node tools/performance/favorites-owner-fixture.mjs ...` requieren dependencias temporales indicadas en docs; no añadido lockfile/deps repo. Android físico y publicación pendientes.
- AG340 main `5e95028c` + `5eed617f`, reservada: ejecución alta fidelidad de ruta/proveedor reales con 10k productos mock: único favorito al final 100 solicitudes, 10.000 filas, 431.690 bytes JSON mock; cambio A→B con A ausente 101 solicitudes/10.100 filas, 435.808 bytes mock, 99 solicitudes A desperdiciadas, sólo B visible. Medusa SDK 2.22.3 usa qs indexado, Mercur2.4.1 validador admite id escalar/array; sonda manual limitada a loopback y seed dos sellers: filtros indexed/brackets, región, draft/no duplicados, datos y orden exactos. Formato y transpilación local aprobados; sin HTTP real aún, sin cambiar runtime.
- Pendiente AG340: única sonda opt-in CI coordinada con AG341/342. Debe indicar UNSUPPORTED explícito (no activar) ante rechazo 400/422 de filtro o diferencia de orden; fallo duro ante fuga/breach o datos inconsistentes. No publicar ni activar lector previo a capacidad real y revisión. AG340 no es una medición de latencia de producción.


- AG330 Android cerrado como piloto Tienda (candidato únicamente). `82887630` [native 53271333507](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53271333507) SUCCESS 23/23 etapas, 12/12 pruebas, KVM/ADB aislado, APK x86_64 lab efímera sin publicar. Artifact18455845953 SHA2567148eabe6791f91f2f30f85c424546df51ea3b555e650076c22c33b7a8ec97fb (sólo PNG/JSON/text, sin APK). N3 repeat cold median2905ms TotalTime, 7804ms UI polling upper, 162643KiB PSS. Normal scroll 159/165 janky, p95 218.075ms; reduced 163/175 p95 166.816ms, NO comparables (orden/caché). Checkout synthetic address +2 shipment only, 212USD, selected payment, never submit, backend denies payment/complete. Exact normal CI rerun inherited AG327 lint, descendant53271702190 success. No checkout footer overlap reproduced: vertical portrait screenshot/full selected radio, flex scroll and flow footer safe-area; short/keyboard pending. `dc6f6227`, `fca738a8` record evidence and plan in PERFORMANCE_ANDROID.md and TABLERO. Next approved isolated matched A/B builds same runner/fixture/native config, sufficient repeats; Negocio independent disposable API/auth fixture. No additional runner, production, APK/OTA or physical-device claim.

## 2027-01-02 UTC · AG-336 y AG-337 — verificación y revisión de imágenes del piloto AG330

- AG336 `84b13c13`, CI exacta 53270423936 llegó a TypeScript/unidades correctos y falló paso 41 por gate heredado AG331; los blobs de `region-context.tsx`, `region-read-order.ts` y `region-read-order.test.ts` son idénticos en `e0f883a6`, cuyo Monorepo checks [53271881677](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53271881677) completó 57 pasos verde. Marcada hecha/revisión pendiente, sin producción.
- AG337 `e0f883a6`, CI exacta 53271881677 verde. Banner Tienda web en flujo, sin tapar navegación: 24 comprobaciones A/B en fixture real del componente RNW 0.21.4/React19.1/Chromium141, 3 casos aceptar tras elección explícita, rechazo por teclado, foco contrastado, botones iguales 44px; antes 52px de solape, después cero. 360x800 alto171→149px; 320x240 panel desplazable. Persistencia/cargador de Google Analytics reales con almacenamiento y llamada simulados, ningún envío externo. Evidencia y reproducción en [AG337](./performance-evidence/ag337/README.md). Capturas sintéticas aisladas disponibles aparte, no son app completa. Pendiente piloto exportado real/Android Chrome/Safari. No despliegue/OTA.
- Auditoría de solo lectura imágenes AG330 (fixture exacto `82887630`: `tools/performance/android-pilot/buyer_fixture.py`): 48 tarjetas, 12 PNG únicos de 400×400, 2 referencias por tarjeta; 12 swipes430ms, x86_64 API36 renderer software. Frío normal 4→13 GET de imagen (1.176.428→3.822.710 B, delta9/2.646.282 B); reducido caché ya caliente sin GET nuevo, no comparable. Global159/165 cuadros janky, ventana119 válidos p50 134,73ms; no inferencia dispositivo físico. `png(i)` exacta i0..11 total3.528.570 B, cada293.964–294.140; Pillow13, `Image.open(BytesIO(png(i))).save(BytesIO(), format="WEBP", lossless=True, method=6)` total19.918 B y todos RGB decodificados bit a bit idénticos; Q85 lossy86.396 B. Ahorro -99,44% particular de textura sintética repetitiva, NO de productos ni mejora app. 12 RGBA de 400×400 serían 7.680.000 B si todos estuviesen decodificados simultáneamente, NO RSS medido.
- `mediaVariant` exacta comprobada estáticamente: HTTPS del patrón propio /agestyles-product-media/<timestamp>-<nombre>.jpg/webp elige 400 en cards, 800/1600 detail, original WebP a1600; externo/HTTP/query string/URL pre-derivada se mantiene. El fixture HTTP anterior no ejercita ese redimensionado; no envía Cache-Control/ETag, mientras proxy Nginx en repo configura immutable público 1 año (`always` podría incluir 404; no hay Nginx/Docker en nube para comprobar, no afirmar cache negativo en producción/CDN). En nativo CoverPhoto usa RN Image, web img lazy/async; galería card solo monta imagen activa y vecina(s), no las 12; FlatList principal initial/batch6 son filas (12 tarjetas en 2 columnas), window5. Detalle FlatList usa valores por defecto y miniaturas400 todas montadas; 800/1600 principal y 1600 fullscreen. No cambiar windowing antes de medir A/B real.
- Prueba local Sharp exacta0.35.5 `optimizeImage` (fuente82887630) con JPEG sintético, patrón geométrico RGB, sin fotos reales. 400×6000 genera w400 400×6000/453.952 B, w800 igual dimensión/495.032 B (9,6MB RGBA teórico cada una), main107×1600/43.114 B; cap candidato1600 w400107×1600/33.786 B pero centro cuadrado mostrado a400px pierde PSNR30,57→22,30dB y MAE5,47→16,10. 1200×4800 w800800×3200/469.320→400×1600/142.822 B, PSNR34,58→29,89dB. 1080×1920 y1200×800 bit-idénticas en ambas variantes. **Se rechaza cap genérico por degradación de calidad**, ninguna modificación de optimizador/fotos. No estimar RAM/vendedor real ni prevalencia de tall images. Seguimiento: calibración Android aparte PNG stress vs WebP representativo (propia URL y cache), mismo APK/estado frío, mismo fixture/gestos, per-URL GET/bytes/dimensiones y frames/memoria; luego ficha 4/12/30 imágenes, deep-link índice>0, swipe, rotación, fullscreen y vuelta; preservar identidad, precios/stock, calidad y scroll. Solo tras baseline emparejado. Sin nuevo runner ni código/runtime para auditoría.

### 2 ene 2027 UTC · AG333 cierre CI / AG341 probe SQL combinado

AG333 cerrado revisión pendiente: [CI descendiente 53271881677](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53271881677), attempt1, head e0f883a674005b7b9aa7ab8ef988aaeae7d50e8d, FULL SUCCESS, 3 archivos hardening exactos byte-idénticos, steps24 AG325/40 AG320/41 AG331 verdes. Gate exacto original 53271098833 identity/roles y USD real 22×40=880 pasó pero workflow AG331 ajeno; raw guardada cc796894 en `docs/performance-evidence/ag333/hardening-http.json`. Cross-review 11/11 confirma tres over-return corregidos. No activar lector Graph O(n), AG338 evidencia negativa.

AG341 reserva 9c7ac691, candidato sin ref 35ccb419; combined main a94b21b5dd7139808a20df761c32689def6a21f3, 5/5 blobs exactos. `inventory-sql-stock.ts` inert stock-only: membership/permissions, transaction repeatable/read-only, schema/column/type comprobados (sólo identificadores allowlist, candidate desconocidos diagnóstico sin SQL datos), seller bound, soft deletes, duplicate/dangling/qty inválida fail partial sin totales arbitrarios, left join own warehouse preserves unknown, stock/warehouse facet/global counts before page40, sanitized index/EXPLAIN metadata. Sin producto/price/nombre/actividad/Excel/ruta UI. 7/7 tests native mocks (5 helper, 2 probe normal/optional con guard false, unsupported schema fracaso explícito y cleanup), TS5.9.3 Node16 virtual 0 diagnostics, Prettier. Probe incluido sólo marker [probe AG340/341/342] mediante baseline AG340 único writer; env AGESTYLES_INVENTORY_SQL_PROBE=true, rerun existing Medusa AG325 fixture, outcomes aggregation; normal gate AG325 default false. [CI 53273604516](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53273604516) pendiente. No DB real local, no escalabilidad demostrada; doc PERFORMANCE_INVENTORY_SQL.md. No producción/OTA ni migración/temp writes. Next sólo tras evidence real y decisión, escala SQL aislada y composición de identidad/filtros/export exactos.

## Turno 2027-01-02 — codex: AG-345 · resumen scoped de ofertas (investigación)

- Reserva `235cc067`; evidencia docs-only `4e24e26f` (9/9 blobs exactos). No código de aplicación, ruta, UI ni gate nuevo. `docs/performance-evidence/ag345/run.sh` recrea los fixtures con Node24 y las dependencias reales fijadas en AG333 `0eb56550`; fake Graph local, sin BD/red. 6/6 pruebas, Prettier, bash -n y 15 muestras crudas SHA256 en README.
- Consulta legado discounts sin límite de ofertas aunque inventario cargue ≤2000. Candidato verifica miembro/tienda/roles, scope exacto a IDs con límite, no sales ni niveles, errores de metadata, duplicados y foreign rule; no-offer distinto de unknown y máscara products. No prueba Graph/HTTP real. A 300/1k/10k×6 variantes, legado 208283/700943/7189143 B; nuevo ingenuo con cuerpo 281515/312747/312747; compacto keyed con cuerpo 183114/203418/203418. Fake Graph 36/40/40 lecturas; precios coinciden 1620/1796/1796 pero faltan 180/204/204 identidades borrador, no equivalencia de UI/Excel, antiguo y nuevo no miden misma cobertura al pasar de 2k.
- Pendiente prueba real de nested item filter/metadata, identidad variante/producto y draft exacta con alcance/roles en fixture desechable; no endpoint o activación hasta paridad, medición y revisión. Candidato inerte bajo docs solamente. CI normal no disparado por convención manual/docs `[skip ci]`. Sin despliegue/OTA.

- AG343 native Negocio preparatory harness: board reserve `aca719f4`, manual-only implementation `18c7a7be` (10 new files exact), primary-store proof fix `c76df777` (3 files, full 10/10 readback), board `3d72a1c4`. 5/5 local policy+role mock tests, actual loopback write rejection no forwarding, Python AST/Bash/YAML manual-only syntax. Uses AG330 KVM/UID gate, AG319 real auth patterns, common CI marked A2/B2 fixtures and AG327 synthetic media. Private PostgreSQL/Redis/Medusa containers share internal network namespace (no default route/IPv6/published port), single loopback relay and strict read-only guard; only auth/store selection POST allowed during measurement. Fixture seed+role setup separate, before/after hash A2/B2/primary Sole Society, role product403 and six foreign403 required. Candidate x86_64 ephemeral `businesslab` APK verification; login once, dashboard/Productos/Inventario search+scroll, reduced/dark/font 1.3; only sanitized screenshot/JSON/metadata uploaded. No actual native Negocio execution or benchmark results yet. Exact normal CI [53274747220](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53274747220) in progress. [Plan](./PERFORMANCE_ANDROID_BUSINESS.md) caps 95min, 12GiB pre API/4GiB Gradle, 1 candidate run after web AB slot and explicit parent approval, no native A/B yet. Connector has no workflow_dispatch; if needed exact reviewed parent/unique marker one-shot with immediate restoration to manual-only. No production/APK publication/OTA/physical ARM64. Agent goes idle until parent wakes with approved exact source and heavy slot.

## Turno 2027-01-02 — codex: AG-341 prueba SQL real de stock

- CI combinado exacto marker corregido `4575e47e` run `53274210771`, job `164981711420`, step25 y agregador AG341=success. Todos los gates normales completados; overall failure por AG340/342 opcionales (no atribuir a AG341). Primer marcador a94b21b5 omitió pruebas SQL por TS ajeno.
- A2/B2 owner 2 records c/u, físico 25/50, reservado0, disponible25/50, empty1/0, available1/2; page2 1 row con totales completos, stock vacío 1/0 y warehouse ausente 0, paridad Graph y HTTP. Inventario/support verified (stock-only, sin product/price), accounting denied, cleanup0. SQL schema allowlist real `inventory_inventory_item_seller_seller` y `stock_location_stock_location_seller_seller`, indexes existentes seller/item/warehouse. Raw exacto `docs/performance-evidence/ag341/stock-sql.json`; planes tiny .609/.630ms, adapter 20.63–42.77ms vs dos HTTP 19.01/17.57ms (alcance y medición distintos). Plan usa repetidos nested loops/CTE scan: 248 filas de items/levels aunque 2 propias, 595 hits A2 en cache warm; medir a escala antes de optimizar. No claim de mejora; stock-only, sin búsqueda producto/precio/Excel ni ruta. Sin prod/OTA.

## 2027-01-02 · AG-344 cancelación cooperativa (CI normal verde) y AG340/342/347/348 diagnóstico final

- AG344 reserva `638e277f`, main `ab4f48011b71556b144485fe5a911243a64c8cdf`, readback 3/3 exactos. Scope del loader incluye favoriteIds/ready/región/ownerScope, layout cleanup invalida antes de passive reload/unmount; callback Reintentar viejo bloqueado; verificar vigencia antes/después cada await de catálogo y labels. No cambia consulta, orden, fallback ni error activo. No aborta HTTP en vuelo ni pausa pantalla aún montada con scope igual. Test React19 con ruta/proveedor fuente (base blob38ce711e, provider bada751a) y mock HTTP/RN/storage, 8/8 antes y 8/8 después: dueño101→2 solicitudes catálogo,10.100→200 filas,567.108→10.836 bytes mock (NO red real); regiones7→5, tabs9→5 y offers3→1; offers paginadas4→2; callback retry antiguo3→2 y ya no deja lista vacía; tail100/100 y orden [p0,p9999], active retry y labels fallback iguales. AG335 regresión 5/5/44 ops. Cross-review favorable, encontró defecto previo de scope visible región/IDs, tarea AG346 separada. Prettier3.10.1, renderer fixture real. **CI normal [53275495258](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53275495258) SUCCESS completo**, sin marcador ni sonda experimental. No producción/OTA.
- AG340/341/342 primer marcador `a94b21b5` CI53273604516 falló sólo TS AG342 inferencia never[] antes de toda sonda. Corrección explícita tipos dos archivos `4575e47e` CI53274210771: todas obligatorias verdes, agregador AG340=failure (seed una moneda después de AG320, antes de filtro/draft; NO prueba capacidad), AG341=success real PostgreSQL, AG342=failure SQL42P18 por Knex regex '?' confundida con binds. AG342 local pinned Knex/PGlite 300/1k/10k paridad SQL/JS, corrección 15/15 params; AG347 escala SQL temp-cloned, local PGlite300 y 3/3 native. Ver sus propios handoffs.
- Raíz autorizó último marcador `e96d7e6b506f5fad9a038447aa299e3d139bcab8` CI [53277185833](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53277185833) en progreso. 15/15 archivos readback. AG340 hook guard opt-in en AG320 reutiliza USD temporal y precios base EUR49/USD40 de exacta variante comprobada anteriormente por HTTP. Public GET region por ID y precio/moneda públicos comprobados, baseline <1000, ID escalar/indexado/corchetes/duplicado/ausente/draft/role/orden. Draft se elimina, AG320 restaura venta/precios/región/tax y verifica relectura antes de propagar fallo de sonda. Local `node tools/performance/favorite-filter-probe-fixture.mjs CHECKOUT TEMP_DEPS`: 8/8 fuentes reales con mock ports (guard off=0 probe requests, pass, unsupported order/400, leak/change/wrong region/wrong price fallan; 8/8 restore), TypeScript5.9.3 Node16 ES2021 strictNullChecks declaraciones virtuales 0, Prettier. No afirmamos filtro soportado sin resultado real.
- CI.yml 49 pasos obligatorios estructuralmente iguales a pre-sonda; sólo marcador push main `[probe AG340/342/347]` activa AG340, AG342, AG347 y barato AG348 (q storefront antes de mutar fixture base); Python YAML + bash -n 5 + Prettier. Agregador final estricto de outcomes; AG340 "unsupported" significa diagnóstico completado, no activación. AG341 histórico verde no repetido. No despliegues, DB real, OTA ni throughput/FPS producción. Otra causa experimental negativa deberá documentarse, no rerun indiscriminado.

## 2027-01-02 UTC · AG-346 — alcance confirmado de Favoritos y ficha rápida

- `41227931519ab97e0b7bbfe656658b00bc1cbeec` normal, cuatro archivos, sin cambios de dependencias, lock, CI, proveedor de favoritos ni API. [CI exacta 53277286457](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53277286457) COMPLETED SUCCESS, 62 pasos, sin fallos. AG344 base `ab4f4801` exacto también verde (53275495258). Revisión cruzada baseline conforme.
- React19 real, ruta y FavoritesProvider reales con red/storage/componentes visuales simulados: 11 escenarios base y 11 candidato. Antes r1 USD10/11 y etiquetas r1-M pintadas como CUP mientras r2 carga/falla, p1 removido permanecía y abría ficha, misma clave fallida no mostraba retry, región no resuelta se marcaba sin productos, ficha podía reusar instancia/retener apertura/cierre viejo. Después snapshot/error/carga por generación dueño+región+moneda+lista de IDs (oculta tarjetas antiguas; misma clave conserva confirmado y aviso/retry), sin falso vacío, fallo viejo no afecta región actual, navegación/owner/empty preservados. QuickView solo monta por apertura explícita, scope nuevo desmonta sin reemplazar oculto; cerrar conserva instancia dentro del scope y próximo abrir monta nueva, cierre retenido no afecta otra instancia, cierre de misma clave permitido tras refresh equivalente. Confirmada ausencia del montaje antes de abrir, no claim de foco/animación visual.
- AG344 fixture intacto 8/8, AG335 5/5 y 44 ops (primer candidato exacto, final variante temporal del accessor trata ausencia como cerrada, sin modificar fixture original). [README y raw](./performance-evidence/ag346/README.md). La nueva instancia por apertura explícita reinicia la deduplicación local por montaje de la ficha; la deduplicación de sesión servidor sigue intacta, puede emitir un nuevo evento normal de vista, no hubo proveedores reales. Pendiente comprobar foco/cierre en web/Android y aislar lecturas tardías del ProductDetail compartido en otras entradas fuera de Favoritos. Sin despliegue, OTA, datos reales ni modificaciones adicionales de runtime.

## Turno 2027-01-02 — codex: AG-347 escala SQL real

- Reserva `4019e552`, candidato `98074f1c`, cuatro blobs exactos verificados en final `3bb0b3cf`, CI `53277810862` job `164993324574`, step26 success y agregador AG347=success. Normal gates verdes; overall failure por AG340 opcional. 3/3 Node, virtual TS0, Prettier, PGlite300 semantic. En runner real temp clone exact schema/index-count y 300/1k/10k×6 por seller×2, 6 escenarios por escala, 3 parejas cada uno, SQL5→1 y paridad JS. Setup sólo pg_temp, ON COMMIT DROP; sin datos públicos copiados/escritos.
- Raw log marker truncado 65505 caracteres, salvado exacto `docs/performance-evidence/ag347/raw-truncated.txt`; README recupera medianas 300 all-A 27.96→10.15ms, all-B page2 27.50→10.10ms, empty26.81→9.35, unknown26.76→9.78, SKU17.13→6.26, foreign15.96→6.07 (-62.0% a -65.1%); 1k all-A70.34→26.87 (-61.8%). 10k paridad según éxito de step, sin timing observable. Futuras sondas emitir por escenario/artifact; no rerun sólo por logging. EXPLAIN old página no equiparable a combinado con agregados. Resultado limitado a la misma proyección stock-only, no latencia completa de Inventory ni identidad/precio/Excel/product search. Sin ruta, prod ni OTA.


## 2027-01-02 · Codex · AG342 resultado real: diagnóstico cerrado, paginación no activada

[CI exacta 53277810862](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53277810862), SHA `3bb0b3cff95587f224f3fba91e5e467c5fc4ed75`, job 164993324574, gates normales verdes y AG342 optional success, agregado failure AG340 ajeno. Verificado log actual: A2/B2 visibilidad SQL/Graph/HTTP15/12, own draft1/0, SKU propio1/ajeno0, 8 consultas exactas cada tienda, dos SQL ~6,5–8,0ms tiny fixture, cleanup confirmado. Temp PostgreSQL 24/24 hash/count/bytes iguales con WASM, segundo seller y ambigüedad pasan; broad 300/1k/10k p50 72,1/1270,1/1432,5ms, selectiva75,3/1303,2/1562,8ms. ID-only first40+count ≤351B, no comparable con tráfico completo antiguo. 10k 1713 local-read blocks, no diagnóstico JIT probado. Evidencia sanitizada `docs/performance-evidence/ag342/postgres.json`, documentación `docs/PERFORMANCE_PRODUCT_PAGINATION.md`, Prettier exacto. AG342 investigación hecha · revisión pendiente, **no se implementó endpoint/UI**: 1,3–1,6s a 1k/10k excesivo para typeahead; faltan precio/stock reales, facetas y orden, hidratación y export/selección. Próximo paso únicamente diagnóstico EXPLAIN/JIT/recorte seguro de filtros con paridad y sin afirmar mejora total. No nuevo piloto, migración, producción o OTA.

## 2027-01-02 · cierre AG340 · filtro público no confirmado, sin activación

- CI final `e96d7e6b` [53277185833](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53277185833) falló antes de toda sonda sólo Prettier `docs/performance-evidence/ag342/pglite.json`. Raíz autorizó normalizar exclusivamente ese JSON; sin claves duplicadas, igualdad estructural y SHA256 canónica antes/después `d4301eabf4d4d9f6c35f4fd79fe71baebc3255e297b7dd426764e9cb75303c70`, Prettier3.10.1 exacta config/ignore repo en los 15 paths; TS AG340/342/347 exactos con flags repo y declaraciones virtuales locales sin errores. `3bb0b3cff95587f224f3fba91e5e467c5fc4ed75` único JSON, blob ea2de54b. No cambios de producto, código o evidencia semántica.
- CI real [53277810862](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53277810862) todas las obligatorias verdes; agregador AG340=failure, AG342=success, AG347=success, AG348=success. Job global failure por AG340 únicamente. AG342/347/348 agentes archivan sus resultados independientemente. AG340 dentro de AG320 fixture temporal: GET público región por los dos IDs/monedas pasó, EUR49 variante pública comprobada, borrador sólo vendedor propio y no en baseline. Falló **primer escalar** en línea254 `assert.deepEqual(projection(single.rows),projection([pricedProduct]))`: mismo producto/variante/importe/moneda, diff sólo `variant.offer_id`, IDs sintéticos exactos en doc. Empate probable A2/B2 EUR49: Mercur2.4.1 `api/utils/offers.js` usa unión IDs de oferta al calculatePrices y recupera ganador; wrapper no fija desempate. No causa verificada, no afirmar orden distinto. Arrays indexados/corchetes, duplicados, ausentes, segundo precio USD y orden NO alcanzados. Borrador limpiado (error escalar original conservado); `AG340_AG320_RESTORATION_VERIFIED` confirma precio/región/tax restaurados.
- Decisión raíz: **AG340 cerrada · contrato bloqueado, no activar filtro ID, no más marcadores**. Futuro sólo con desempate determinista o equivalencia oferta/vendedor/stock/moneda explícitamente probada y consumer contract; después matrices arrays/orden/200+ y >1k real laboratorio. No rebajar aserción ni fallback escaneo indiscriminado. AG344 exact CI53275495258 success (mock dueño101→2 páginas, previos in-flight no abort) y AG346 exact CI53277286457 success (scope visible región/IDs/precio correcto) independientes, sin filtro. Documentación `d76ef453`, tablero `a4f2c5b9`. Ninguna producción, OTA, datos reales o despliegue.

### AG-348/349 · cierre de diagnóstico Tienda y comparación frontend Negocio (2 ene 2027 UTC)

- AG348 probe HTTP real [53277810862](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53277810862): etapa AG348 success, agregado opcional failure sólo AG340. Directo y gateway de laboratorio mismo resultado seed 12: `Wire Buckle` y título completo HTTP200 count1, objetivo presente/excluido ausente, hash común; sin coincidencia HTTP200 count0. Confirma servidor y gateway, **no** explicación del timeout UI baseline Tienda; no se relaja el criterio, AG339 Tienda sigue bloqueada.
- AG349 herramientas `2cf0cc49b1d0ea69ecddc12964de0a4b8d49c6d9` manual scope negocio/tienda/ambos, fail-fast y diagnóstico sanitizado; 18/18 pruebas, [CI normal 53277945939](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53277945939) verde. One-shot guard `c2a07a7c` [53279528470](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53279528470) 22/22 etapas éxito; restaurado workflow manual-only `34651589`.
- A/B **frontend Negocio**, baseline `a9b9d075319aa8fb5251357263d9751a256ecdf7`, candidato/API `41227931519ab97e0b7bbfe656658b00bc1cbeec` (CI53277286457 verde). Mismo runner AMD EPYC7763 4 cores Ubuntu24, Node24.18/Chromium141, N10 por grupo, 80 antes/80 después, 360/1440 light normal/reducido, frío/reutilizado, 160/160 muestras válidas, 0 error/overflow. Reutilizado no equivale a browser HTTP cache (routing lo deshabilita). Misma API y 12 productos sintéticos, medición ready al fixture visible, heap JS no RSS y latencia búsqueda incluye comprobación estabilidad. Orden secuencial puede calentar API. No p95 (N10), no extrapolar a backend/native, no 70/90/200%.
- Rango de deltas medianas: ready −0.46%..+0.79%; búsqueda −0.52%..+1.57%; heap JS −2.11%..+0.42%; bytes −4.99%..+3.82%; requests −7.50%..+5.41%. 360 normal cold ready1201.74→1202.22ms y búsqueda127.87→128.96ms; 1440 reduce reused ready994.69→990.08ms, búsqueda128.92→130.94ms. Bundle total4598172→4608990 bytes (+0.235%), JS4337915→4348733 (+0.249%). Sin mejora sustancial de página demostrada, resultados mixtos modestos. Próximo diagnóstico medible: volumen representativo y chunks JS; no refactor por hipótesis sin prueba.
- Artefacto 18458362499 SHA256 `69e54130b7999a804d15da25d9645e42b85a21397dd65ddaaf35ec489c8c6264`, sin traces ni storageState. Informes before/after, comparison, bundle y pares PNG 360/1440 normal/reducido+search verificados y conservados para Ernesto. 360 normal/reducido ready y búsqueda antes/después tienen hashes idénticos; desktop conserva layout equivalente. Sólo fixtures ficticios; ninguna publicación/producción/OTA, no más pilotos pesados. AG348/349 hechas · revisión pendiente.

## 2027-01-02 UTC · AG-350 — cierre documental de la reforma

Informe consolidado [PERFORMANCE_REFORM_REPORT.md](./PERFORMANCE_REFORM_REPORT.md) `c7d3b16a`, readback exacto, copia repositorio sin enlaces privados, tokens, traces ni rutas internas. Métricas comparables CPU/HTTP/SQL y A/B real Negocio AG349 [53279528470](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53279528470) (160/160, 8 perfiles N10 por revisión, ready −0,46%…+0,79%, búsqueda −0,52%…+1,57%, heap JS −2,11%…+0,42%, bundle total +0,235%; no mejora general demostrada). Las parejas móviles son visualmente idénticas; no inferir memoria/FPS físicos. Separados pilotos de Tienda/Android, bloqueos de paginación Productos/Inventario, AG340 desempate, AG343 autorización lab y datos reales pendientes. AG321 registra publicación anterior; ninguna publicación posterior de esta reforma. Reserva/estado AG350 y documento solo documental, [skip ci] autorizado; sin dependencias, cambios runtime, activaciones, deploy ni OTA.

- AG343 actual first authorized native run 53299050445, trigger `68c0603f` frozen app/API `c76df777`, owner authorized. Source guard, SDK/AVD/KVM/UID firewall and loopback preflight success. ECR immutable PostgreSQL pull failed `toomanyrequests: Rate exceeded` at 12:45:59Z; no API container/seed/build, APK or role/UI test. Cleanup success. Artifact18466875344 verified 409914 bytes SHA fab2e86be6b7313ab518e687c74abff6dfcbbd043e24743825f15c96bbb415b4, only control.png/preflight.txt/revisions.json. Manual workflow restored unchanged `1cbeac8b`. Registry remedy `b905f194` (4/4 files readback): official Docker Hub Registry v2 raw index and linux/amd64 child manifest SHA256/header verified identical pins PostgreSQL/Redis/Node (details PERFORMANCE_ANDROID_BUSINESS.md), explicit RepoDigest/config/platform checks, ECR rate-limit-only same digest fallback, 5/5 mocked registry tests and Bash syntax. DB runtime --pull never, temporary Node FROM exact digest only; no tracked Dockerfile change. Normal CI53299921357 active. Board `973d7d37`. One corrected retry only after coordinated slot, frozen exact app/API c76df777 + three exact harness files b905f194 with git blob guards and separate trigger/source/harness provenance. No production, release APK, OTA or physical Android.

### AG-351 · JIT confirmado en SQL Productos (2 ene 2027 UTC)

- Commit `d33422fa68386ee4bd43420abd26aa5418735e23`, 8/8 readback conjunto AG351/352. Exacta [CI53299721526](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53299721526) job165062614057 SUCCESS completo; AG351/352+aggregate success, normal 54 pasos intactos. 5/5 Node, TypeScript5.9.3 flags Node16 exactos y strict/noImplicitReturns, Prettier3.10.1; PGlite0.6.4 sin JIT y rama emparejada simulada semánticas exactas (no timings JIT).
- PostgreSQL17.12 llvmjit disponible/on; umbrales100k/500k, coste171.808,25→1.874.246,80. Mismo SQL, sesión/semilla, 10 pares AB/BA por tamaño/consulta, cambio únicamente transacción. 300 amplia p50/p95 61,71/63,32→6,28/6,36 ms; selectiva65,17/76,13→9,06/9,94. 1k amplia1093,26/1156,57→15,14/21,46 (−98,6% p50); selectiva1116,13/1365,40→23,60/27,16 (−97,9%). JIT1k broad1035,283ms de1050,679 exec; selectiva1118,280 de1143,785; off15,600/24,780. Misma planificación estimada/70 nodos; 4 IDs/count hashes AG342, segundo vendedor, ambigüedad y cleanup intactos. El JIT confirma el cliff en este diagnóstico, no en todo el sistema.
- [Evidencia](./performance-evidence/ag351/README.md) y [raw lossless comprimido](./performance-evidence/ag351/postgres.json), 8 planes/40 pares, SHA256 f52433e8ac288f0f37311cc4315d223bde5611db4414e673b2287bd6de57e050, sin expresiones/relaciones/secretos. Siguiente validar contrato completo (precios regionales/privados/ladder/ventas; stock desconocido vs cero; facetas/recuentos/orden/acceso/selección/Excel) y 10k/HTTP, sólo entonces considerar ruta. Sin ajuste JIT global, migración, endpoint, producción ni OTA. No declarar completa la paginación por esta prueba.

## Turno 2027-01-02 — codex: AG-352 identidad exacta Inventario

- `d33422fa` CI53299721526 job165062614057 FULL SUCCESS step26/58, 4/4 exact candidato. Node4/4, TS0, PGlite synthetic exact own native/offer + foreign + hidden second link. Real A2/B2 dos items cada uno offered2/native0, inventory masked2, support offered2; foreign membership/accounting denied assertions, cleanup0. Draft real no ejercitado, precio sólo schema.
- Confirmados `offer_inventory_item` `offer_id,inventory_item_id,required_quantity,deleted_at`, `product_variant_inventory_item.variant_id`, `offer_offer_pricing_price.offer_id,price_id`→`price`→`price_rule`, `product_attribute_value_link.product_id,product_attribute_value_id`→`product_attribute_value.attribute_id`→`product_attribute`, movimiento `agestyles_inventory_movement`. Raw per-table sanitized `docs/performance-evidence/ag352/raw.txt`; sin datos privados. Próxima prueba explícita draft/price/attribute/activity real antes de combinar CTE; jamás inferir SKU/public bypass. Sin endpoint, UI, prod u OTA.

## 2 ene 2027 · Claude · Revisión del informe de la reforma (AG-316 a AG-349)

Revisado `d33422fa` en laboratorio con copia de producción. Pruebas: Tienda 117, Negocio 189, API 472, dominio 8, sin fallos. Las cifras y las CI citadas en el informe cuadran. Sin cambios de código.

- **Conformes** · AG-324 (en producción, solo lectura: 292 ofertas iguales, 600.825 → 436.802 B), AG-328, AG-329, AG-334, AG-335, AG-336, AG-337 (vista en la web real a 360 y 1440), AG-344, AG-346.
- **AG-332, corregir antes de publicar** · `useCartOffers` devuelve `null` en cuanto cambia una cantidad. El carrito pierde el nombre de la tienda y el aviso de existencias hasta que responde la API: unos 750 ms en el laboratorio, con un salto de 44 px y vuelta. Antes se conservaban. Propuesta: descartar la respuesta antigua, como ahora, pero seguir mostrando la última del mismo carrito mientras llega la nueva.
- **Lo que de verdad espera el comprador no se ha tocado** · `cachedIndex` caduca a los 60 s y quien llega después espera la reconstrucción entera: 2,1–4,3 s en producción (seis medidas, con el VPS ocupado), frente a 0,03–0,24 s con caché. Propuesta: servir el índice anterior mientras se renueva por detrás, con un límite de antigüedad, sin pasar el inicio o fin de una rebaja ni `clearCatalogCache`, y prepararlo al arrancar.
- **Favoritos** · Sigue bajando todo el catálogo: 722 KB para dos productos. `/store/agestyles/catalog` ya acepta `product_ids` (30 como máximo) y usa el precio y la tienda de la tarjeta del catálogo. Evita el desempate que bloqueó AG-340.
- **CI** · 23 ejecuciones de `Monorepo checks` fallidas hoy en `main`; 9 por la comprobación de AG-331, que cubre código sin conectar. Propuesta: sacar las sondas de `ci.yml` a un workflow manual.
- **Código sin conectar** · Diez archivos de `apps/commerce-api/src/lib` (`inventory-page-*`, `inventory-sql-*`, `inventory-stock-scale`, `seller-product-*`) solo los usan pruebas y sondas, y viajan en la imagen de producción. Mejor en una rama hasta que se usen.

- AG343 final Android lab: registry-corrected run53300578329 built API/migrate/seed but empty relay because exact source Medusa start binds namespace loopback while relay targets private IPv4. Pinned Medusa v2.22.3 `--host` directly reaches `http_.listen(port, host)`, local real socket reproduced different-address refusal. Lab-only `55583b43` exact private IPv4 (never wildcard), direct/host/loopback health and process/network status sanitized, 5/5 local tests, full normal CI53302765249 SUCCESS. Final approved 53305000591 (trigger0b777b7a, source c76df777, harness55583b43, parent9c5c8a8b) verifies exact scope, SDK/AVD/KVM/firewall/ADB reverse, registry immutable identities, backend build/migrate/seed, actual namespace private HTTP200/loopback0/container running (4 attempts), relay HTTP200 (1). Then role_fixture AssertionError not localized, no role-before/hash/403 proof, APK build/install, Negocio UI/metrics or physical-device tests. Artifact18468622437 verified SHA256 1bc4e23fd9b762f24b54ef2f935ea57b84b2361a56415c13a6b52a4085405a15, 6 sanitized files control/preflight/registry/revisions/2 health JSON; no APK/credential traces. Manual workflow restored7566f9c9. Report `08644ca0`; board `77ac76b0` bloqueada. Next decision: diagnose role setup with existing normal CI isolated AG319 seed/live API, exact step/status/count/identity labels but no auth/IDs/raw responses, prove contract before any further Android. No fourth heavy run, production, OTA, release or ARM64 inference.

## Turno 2027-01-02 — codex: AG-354 hechos comerciales Inventario reales

- `9c5c8a8b` initial CI falló sólo export plural; corregido `2614b92d` con singular Medusa real `deleteInventoryItemWorkflow` input [id], cleanup mock7/7. CI53305167287 job165079660258 FULL SUCCESS steps49/50/61, 5 AG354 paths exact (draft helper corrected). AG320 USD40 base ante ladder36/sale35: 3 price rows exact Graph, 8 attrs, una categoría, una ubicación actividad, shared fact + mask, restauración EUR. Draft positivo real AG331 Marca AG354Lab (1 attr), native price null, stock3 disponible3, actividad una ubicación, legacy summary/shared Graph, foreign deny, receipt idempotent. Zero cleanup/product/item absent verified, retainedOrphanRemoved=false. Raw `docs/performance-evidence/ag354/raw.txt`. Sin runtime, endpoint, UI, prod ni OTA. Próximo AG356 compact full projection y benchmark, aún no habilitar.

### AG-353 · Proyección compacta Productos verificada (2 ene 2027 UTC)

- `9c5c8a8b4debceaf0e351d15303d0cd88e586b45` conjunto 13/13. CI inicial53303203667 falló exclusivamente TS2724 AG354 antes sondas; `2614b92d60026dbb6767157d83fc180967f021d3` corrige singular oficial. [CI53305167287](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53305167287) job165079660258 **SUCCESS completo**, compact AG353, USD/stock borrador AG354 y agregado success; 57 pasos previos intactos y cuatro nuevos opt-in. 9/9 Node compact/SQL, TS Node16 exact+strict, Prettier, PGlite0.6.4/Knex3.2.10.
- Real EUR A2/B2 15/12 productos, 54 proyecciones exactas, 27 precios legado exactos, stock total conocido2/0, desconocido vs parcial2/1, variantes desconocidas71/70 (no false zero); SQL8,27/8,12ms y8.284/7.348B vs Graph11.747/10.795B; JIT on→off local→on misma conexión. Comercio 2 HTTP adicionales cada vendedor49,37/42,13ms y7.078/3.548B (Graph/visibilidad previa no incluida), proyección ambas12,67/9,07ms. Borrador/cleanup exactos. 
- PostgreSQL escala 300/1k×2 sellers 72/72 hashes exactos vs PGlite, 1k A/B SQL28,94/27,06ms,269.759/269.654B,18×2 proyecciones160,96/173,59ms; precio exacto 577 cada, stock conocido130/131 y desconocido vs parcial447/446 sintético. Comercio escala sintético, no latency actual Medusa; 1kA fuentes públicas/privadas426.820/382.111B. Readme [AG353](./performance-evidence/ag353/README.md) y raw [postgres](./performance-evidence/ag353/postgres.json) SHA256 d1a12757616aa05a6526b76bc7bcff9f0b6559103b9e8ff6eb8bf54025a6377c. No ruta/UI, no caché persistente/global JIT, no producción ni OTA.
- AG357 reservado: usar helpers fijados Mercur2.4.1 (ofertas visibles, cálculo regional por sets+offer_id, stock canal validado) y contexto Medusa2.22.3 exacto; comparar EUR/USD de API real (amount/currency/offer ID/stock), escala 10k y sesión versionada/identidad, evitar lecturas repetidas por pulsación, hidratación/select/export/roles y mutaciones. AG355/356 coordinados, único CI normal después de pruebas locales.

### AG-357 · Lectura comercial directa y sesión versionada Productos (2 ene 2027 UTC)

- Código `b0ad434cbc902e1f3c5fc28c05641ce260329ec5`, [CI53309839686](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53309839686) job165094275638: **global failure exclusivamente AG355 role**, agregado AG356 inventory=success, AG356/357 USD=success, AG356/357 product=success. Pasos normales verdes, 24/24 local, TypeScript y Prettier. No confundir continue-on-error con éxito de rol. 
- Real A2/B2 EUR 4/2 ofertas ID, precio calculado y original, moneda, qty y disponibilidad exactos a HTTP; 48,46/31,21ms lector directo (contexto12,86/6,21ms). Nueve contextos USD40+ladder36/sale35/EUR/region/stock/otro seller/restauración exactos; draft nativo qty3 sin oferta/precio, share null. 36 queries, 27 precios y export15/12 productos 75/72 variantes exactos HTTP/Graph. 
- PostgreSQL escala sintética 300/1k/10k×2,108 hashes exactos PGlite, 10k SQL236,51/237,21ms; cold hasta preparar ~464/468ms **sin pricing real de escala**, fuente11,66MB por seller, RSS acumulado no aislado. JIT restaurado on en misma conexión. Versión/scope y máscaras, hidratación exacta página, selección/export catálogo con archivados; no cache persistente. 
- [Informe](./performance-evidence/ag357/README.md) y [raw PostgreSQL](./performance-evidence/ag357/postgres.json) SHA256 160b494696a0d590468093ff260c5740cfe557f19899f9d874c655ea7c368b00. Falta ruta HTTP versionada y paridad real de roles/region/edición concurrente, coste de pricing a escala y decisión de invalidación; **no endpoint ni interfaz activados**, no producción ni OTA.

## 2 ene 2027 · Claude · AG-360 · Carrito, catálogo preparado y Favoritos

- **Carrito** · `useCartOffers` conserva la última lectura del mismo carrito mientras llega la nueva (`stillDescribes`). Sigue descartando respuestas antiguas (AG-332). Si hay un producto por el que no se preguntó, no se dice nada de él.
- **Catálogo (API)** · `cachedIndex` sirve el índice anterior, 10 minutos como máximo, mientras una sola lectura lo renueva. No se sirve pasado `clearCatalogCache` ni el inicio o fin de una rebaja. `jobs/warm-catalog.ts` lo renueva cada 5 minutos.
- **Favoritos** · `favorite-cards.ts` pide `product_ids` de 30 en 30 a `/store/agestyles/catalog`. Parámetro nuevo `sold_out=1`: con `product_ids` y sin tienda, incluye los agotados, marcados. Quitar un corazón ya no vacía la lista (AG-346).
- **Medido en laboratorio con copia de producción** · Primera visita tras el reinicio y más de 10 minutos sin visitas: 7,0 → 0,8 s. Favoritos: 730 → 3 KB. Carrito: sin salto a 360 y 1440.
- **Pruebas** · Tienda 120, Negocio 189, API 479, dominio 8; tipos, ESLint y Prettier.
- **Para el laboratorio** · `lab.sh` vacía Redis después de arrancar la API y borra las tareas programadas: reiniciar `lab240-api` para probarlas.
- **Anticuado** · `tools/performance/favorite-{scan,cancel,snapshot}-fixture.mjs` simulan la lectura antigua de Favoritos; solo valen para commits anteriores.
- Publicar primero la API y después la Tienda. Sin migraciones.

## Turno 2027-01-02 — codex: AG-356 compact Inventory real

- `b0ad434c` CI53309839686 job165094275638 AG356 inventory, shared USD and native success; normal gates including workbook row parity pass, aggregate failure solely AG355 role diagnostic. A/B two items each, 10 owner/role page/filter/sku scenarios compare exact Graph, global export and activity through existing HTTP, inventory mask/no thumbnail; tiny 1–2 SQL, all A2 9.38+2.96ms, B2 7.09+.93. USD40 both base/ladder and sale, native draft3/unpriced/brand/activity, global export5, cleanup AG354 verified.
- Actual temp scale 300/1k×6×2: tuple757076/2525203 B vs objects1364349/4549756 (-44.5%); all page136969/136988 B, exact1104, foreign337. Global 1800/6000 export rows, whole group/lazy40. Medians SQL+projection+hydration separately all 52.73+31.17+2.38 /165.96+87.49+5.64ms, exact54.33+24.31+2.53 /164.70+83.78+5.05, export31.25/88.00ms. Not apples-to-apples full HTTP at scale and still full compact O(n) every query. Raw complete per scenario `docs/performance-evidence/ag356/raw.txt`. Next AG359 lab-only versioned endpoint and price provenance, no production/user UI activation.

### AG-358 · Contrato HTTP Productos laboratorio (2 ene 2027 UTC)

- `67c29d92f21beb4cb46e2cf937ea3e98924d09e7`, [CI53315805190](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53315805190) job165112995079: agregado **failure exclusivamente AG355 role y AG359 inventory** (fixture previa al stock), AG358 product=success, AG358/359 native=success. Mandatory lint/format/tests/typecheck y resto de gates verdes; ningún piloto habilitado.
- 49 HTTP reales, 14/12 productos exactos en páginas4, SKU propio/extranjero, EUR49 oferta exacta, selección/filtrado/catálogo completo y 4/2 private offer rows exactos, foreign403 y cross-version409. Crear/borrar borrador marcado cambia versión, stale409 y recuperación, cleanup exacto. Native stock3, sin precio/share. HTTP A48,96–76,71ms mediana50,32; B36,85–39,10ms mediana38,59; cuerpos A3.914–6.385B B6.170–6.316B; fuente24.951/23.248B reconstruida cada request. Export whole19.322/18.336B; RSS acumulado 515–562MB no per request. [README](./performance-evidence/ag358/README.md) y [raw](./performance-evidence/ag358/http.json) SHA256 1d4510f60741ff9dbcc10c5f4b0d1bae0dff5a1440985c9b5aebce47724bc9a5.
- 6/6 guard/parser local, scope full commercial role only; mixed-role 403 pre-read unit, actual hook no alcanzado por fallo AG359. Sin fallback por 403/red, default404 fuera lab, sin caché persistente; O(N), 1k cap, falta lector privado con máscaras y costo escala. No producción ni OTA.
- AG364 reservado: 168/168 paridad sintética page,150 filtered y126 selected export exactos, 10k A2 proxy comercial11,686,696→2,928,214B pullover y2,368B SKU, broad unchanged. Candidate predicate shared categoría+kind+text, omite status/option/stock para facets y conteos. Verificar actual consultas privadas acotadas, roles/price tier/sale, no atribuir latencia real inexistente. No activar ruta/cliente.

## 2 ene 2027 · AG-362 · Publicación autorizada por Ernesto

Versión 0a9d3029, CI 53313307074 e imagen 53314985763. Incluye AG-360. Sin migraciones ni activación de rutas experimentales. API 3bae3b6f ensayada con pg_dump y pg_restore en red aislada. Recuentos antes y después idénticos. Tres contenedores saludables, cero errores de API al cierre. Chromium comprobó catálogo, planes y entrada sin iniciar sesión. Tienda vps-ag362, Negocio vps-ag362-full. Esperar al final de build-business-web.mjs antes de empaquetar la portada. Crear contexto sólo con dist, nginx.conf y Dockerfile.web-runtime porque .dockerignore excluye 18 imágenes bajo dist/assets/__node_modules. Comparados todos los archivos por sha256sum y comprobado un icono por HTTPS.

android-release.py ota stage, verify y promote en production. Tienda b97f147a-731d-45fa-b566-71e3a1dba406, Negocio 5ab4cfdb-76a3-4253-8d03-45fad4e46169. Falta Android físico. Respaldo privado en ~/.local/share/agestyles-deploy/ag362. Para revertir recuperar la referencia API de compose.before, recrear con compose y usar overrides web ag321 y OTA anteriores de AG-321.


## Turno 2027-01-02 — codex: AG-355 / AG-363 roles Negocio y propiedad semilla demo



CI [53319389822](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53319389822), SHA `8346da1640267be7e135a12d389420c70705b71a`: PostgreSQL desechable verificó 244 de 244 ofertas de 3 vendedores, vínculo único de inventario, propiedad y ubicación correctas, stock exacto. El gate AG363 concluyó success. AG355 concluyó success con 12/12 pruebas y artefacto 18475171810 SHA256 adcc72712daadb9f6a7e3a6964eb8817b01dfa632b2f123419c0808769d94000 (3 JSON sanitizados). Sole Society12 productos y70 inventarios, A2/B2 cada12 productos y2 inventarios; 17 paridades directo/guardado sin contradicción de count. 129 HTTP: 97×200,1×201,29×403,2×405, todos esperados; rol inventario ve 2 ítems y Productos403, seis denegaciones ajenas por canal antes/después, dos POST comerciales405. Tres hashes de datos intactos, rol temporal revocado y403 final. El agregado global falló sólo por AG364 USD/native, otros gates normales y AG359 verdes. No es prueba Android (sin Gradle, APK, emulador, OTA); siguiente prueba nativa requiere autorización separada y revisión SHA. No inferir seguridad completa ni fuga/corrección histórica de producción.

## 2027-01-02 · AG-359 / AG-361 — Inventario HTTP laboratorio y procedencia real

- AG359 primer `67c29d92`: [CI53315805190](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53315805190) native success, stock3 unpriced + atributo/actividad, aislamiento/idempotencia, stale409/export rechazado, refresh0 y cleanup exacto. Rerun Inventory tardío falló precondición AG325 count≥2/physical≥25 antes de ruta; AG325 inicial misma prueba A2 2/25 B2 2/50. Corregido sólo orden opcional (antes mutaciones), diagnóstico de cantidades sin IDs, ningún umbral debilitado.
- `8346da1640267be7e135a12d389420c70705b71a`: [CI53319389822](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53319389822) agregador AG359=success, AG355/363=success, normales verdes, job global falla únicamente AG364 USD/native. Real dos tiendas y 2/25,2/50: página propietaria exacta vs Graph, A2 page2, B2 grupo completo 2 variantes, export global2 c/u + source verified, revisión cruzada409, body seller400; inventario full403/stock-only200 sin precio/export2/min403, support full, accounting403, cleanup 0. Product mixed-role Inventory/Accounting403. HTTP export prueba cuenta/modo; paridad de campos Excel de proyección AG356 y workbook legado AG361; fallo de fuente/zero/default404 sólo mock local6/6, no fallo real inyectado. O(N) por request, ruta lab guard/default disabled, no UI/producción. [Raw AG359](./performance-evidence/ag359/ci-retry.txt), [doc](./performance-evidence/ag359/README.md).
- AG361 `181c7f82` separado, fast-forward atómico a marcador `8346da16`, 6/6 blobs exactos. Precio fuente ausente/fallida vs verificada null/0: sin valor falso, stock visible, filtro precio suspendido explícito bloquea export hasta quitar/retry, stock-only nombre/título y columnas14 vs16. Roles/scope aislados, sin API/mutaciones/dependencias. Local Node3/3, TypeScript helper strict0, TSX transpile0, Prettier. Cuarto test real workbook comprobado por target uncached `@agestyles/business-app:test` (script `node --test test/*.test.mjs`, Nx 22/22 cache0, stdout exitoso oculto); typecheck/lint/Prettier/export Negocio web normales green. [AG361 evidence](./performance-evidence/ag361/README.md). No navegador/Android físico ni publicación/OTA.
- Metadata `33a88095` preserva ambos estados, 4/4 readback. Siguiente: sólo si beneficio justificado, medir pushdown subconjunto stock-only con roles sin catálogo, facetas autoexclusión/unknown/export global; no prometer alcance general a dueños con catálogo. Mantener camino completo compacto apagado hasta prueba de rendimiento y contrato de UI. No nuevas ejecuciones ni publicación en esta entrega.

### AG-364 · Candidato comercial selectivo real y límites (2 ene 2027 UTC)

- `8346da1640267be7e135a12d389420c70705b71a`, [CI53319389822](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53319389822) job165124385024: normals verdes, agregado **failure exclusivamente AG364 USD/native**, seed/role/inventory/candidate success. Local 168/168 page,150 filtered,126 selected exactos fixtures 300/1k/10k. 10k A broad11.686.696B, pullover2.928.214B, SKU2.368B; no claim Medusa real escala.
- Referencia real A2/B2 ambos12 visibles,12/12 consultas exactas full projection/HTTP discounts/offers. A own SKU1 producto Graph+link3.688→1.897B (−48,6%), tiny fixture broad38,35→43,62ms sin ganancia de tiempo; B mismo producto2 ofertas, bytes iguales. Ausente0 Graph/link,2,61–4,23ms scoped + estructura A19,66/B12,42ms. Masks owner price-only1 Graph/0 links, stock-only2 Graph+2 links. [README](./performance-evidence/ag364/README.md), [actual](./performance-evidence/ag364/actual.json) SHA256 cb3f3601c2627e6763e08736a2e5f0daa9ca0381e9857b0d49b96053f2a1960e.
- USD40 base/ladder36/public40 correctos, public sale35 verificado, badge scoped=legacy ausente, fallo final activeExpected porque AG320 no añadió AgeStyles normal_price. Native assert compuesto "Foreign native draft variant" falló con cleanup stock0/item/borrador verificado. Diagnóstico local exacto missing SKU compact undefined vs Graph null reproduce ambos asserts antiguo native/offer; normalizar ambos operandos conserva rechazo SKU distinto, sin quitar identidad. Metadata normal_price:40 sólo en fixture AG364 opt-in siguiendo changeDiscounts, restauración existing finally; 12/12 local tests, strict TS, Prettier. Una única nueva sonda dirigida USD/native autorizada tras CI Android, sin activar rutas/cliente ni prod/OTA.
- AG358 seguimiento AG359 real Inventory/Accounting 403 sin filas en CI53319389822; no paridad universal de roles. Broad O(N), fact source query-bound y export completo separado, no caché persistente. No usar errores 403/red como fallback.
