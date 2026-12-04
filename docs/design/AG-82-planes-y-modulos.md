# AG-82 · Planes y módulos

**Estado:** implementado en la rama local `claude/ag77-revision-movil` (4 dic 2026), sin publicar. Planes reales aprobados: [propuesta de planes](./AG-82-propuesta-planes.md).

## Qué resuelve
Poder **activar o quitar funciones** por plan y por tienda sin tocar código, para luego armar los planes comerciales con lo que ofrecemos.

## Piezas
| Pieza | Dónde | Qué hace |
|---|---|---|
| Catálogo de módulos y reglas | `packages/domain/src/plans.ts` (+ `test/plans.test.ts`; también en `@agestyles/api-client/plans`) | Lista fija de módulos ligada a rutas, límites, validación de planes y asignaciones, cálculo de lo que tiene una tienda (`resolveAccess`), mensajes en español |
| Guardado | metadatos (sin migración) | Lista de planes en `store.metadata.agestyles_plans`; plan de cada tienda en `seller.metadata.agestyles_plan` |
| API | `apps/commerce-api/src/lib/plans.ts`, `GET/POST /admin/agestyles/plans`, `GET /vendor/agestyles/plan` | Administración edita planes y asigna; la tienda lee su plan |
| Control en el servidor | `src/api/middlewares.ts` | `/vendor/agestyles/*`: un módulo fuera del plan responde 403 con mensaje en español. Límite de productos y fotos en `POST /vendor/products` y `/vendor/products/:id`; límite de usuarios en `POST /vendor/sellers/:id/members` |
| Efectos públicos | `lib/store-template.ts`, `lib/coupons.ts`, `lib/delivery.ts` | Sin «Diseño» la página pública usa el aspecto por defecto; sin «Cupones» los códigos dejan de aplicarse (se conservan); sin «Tarifas de entrega propias» el carrito cobra la tarifa de AgeStyles aunque la tienda tenga las suyas guardadas |
| Negocio | `app/my-plan.tsx`, `app/admin/planes.tsx` (tabla en navegador ancho y tarjetas en el móvil: ver abajo), `hooks/use-plan.ts`, menú «Más», menú lateral, Importar catálogo, Compartir | «Mi plan» (qué incluye, límites); «Planes» en Administración (crear/editar/archivar planes, asignar a cada tienda con funciones extra o quitadas, límites propios, fecha y nota). Lo no incluido aparece marcado o se oculta |
| Gateways | `seller-lab-gateway.mjs`, `admin-gateway.mjs` | Reglas nuevas para `/vendor/agestyles/plan` y `/admin/agestyles/plans` |

## Módulos (activables)
Tarifas de entrega propias (sin ella se entrega con las tarifas de AgeStyles) · Solo catálogo y WhatsApp (leer es libre; cambiarlo requiere el módulo) · Cupones · Invitar negocios · Diseño de la tienda · Dirección web propia · Análisis · Punto de venta · Agentes de venta y comisiones · Estudio con IA · Importar desde Excel.

**Siempre incluidos (base):** catálogo, pedidos, inventario y sus movimientos (los ajustes de existencias pasan por ellos), información y perfil de la tienda, portada y secciones, equipo, avisos y compartir la tienda.

**Límites:** productos, fotos por producto, usuarios del equipo (vacío = sin límite).

## Reglas
- Una tienda **sin plan** conserva todo (plan virtual «Completo»): introducir planes no quita nada por sí solo. Si su plan se borra o se corrompe, también vuelve a «Completo».
- Plan de una tienda = módulos del plan + añadidos − quitados; límites del plan sustituidos por los propios.
- Un plan archivado no se puede asignar; las tiendas que lo tienen lo conservan.
- Bajar de plan **no borra datos**: cupones, diseño, dirección pedida quedan guardados y vuelven si el módulo vuelve.
- La fecha «vigente hasta» **solo se muestra**: al vencer no se quita nada. El cobro y el vencimiento son una tarea aparte.

## Orden de middlewares (comprobado)
Medusa ordena los middlewares por forma de ruta, no por origen. Una ruta fija como `"/vendor/products"` se ejecuta **antes** que `"/vendor/*"` de Mercur, que es el que autentica al miembro y elige la tienda; por eso el alta de productos usa la expresión regular `/^\/vendor\/products$/`. Comprobado con el `RoutesSorter` de Medusa 2.22.3 frente a las 380 reglas de Mercur 2.4.1: los cuatro controles quedan detrás. Si aun así faltara la tienda, los controles **rechazan** (no dejan pasar).

## Comprobado con Medusa real (4 dic 2026)
API de esta rama (`medusa develop`, puerto 19281) sobre una **copia desechable** de la base del laboratorio (`agestyles_ag82_test`, Redis base 7), borrada al terminar; el laboratorio y la beta no se tocaron.
- `apps/commerce-api/scripts/verify-plans.mjs`: **23/23** — tienda nueva sin plan = «Completo»; con plan, 403 en español para punto de venta, comisiones, dirección web y cambiar el modo de venta; 200 para lo incluido, lo añadido a la tienda, la base y leer el modo de venta; límite de fotos, de productos y de miembros; 401 sin sesión y 403 con tienda ajena; al quitar el plan vuelve todo.
- Negocio web en Chromium (Expo en 18081 contra esa API): **19/19** — «Mi plan» (nombre, precio, vigencia, límites, incluido/no incluido), menú lateral oculta lo no incluido, «Más» lo marca, una pantalla fuera del plan muestra el aviso del plan, Administración › Planes lista planes y tiendas y abre el formulario; sin errores de página en claro y oscuro.

**Fallos que solo salieron con la API real, ya corregidos:**
1. `MedusaError.NOT_ALLOWED` responde **400**; ahora se usa `FORBIDDEN` (403).
2. El recuento de productos miraba el enlace `product_seller`, que en Mercur 2.4.1 está vacío para los productos propios: el límite no se aplicaba. Ahora cuenta las acciones `PRODUCT_ADD` del `product_change` creado por la tienda (el mismo criterio que la lista de productos de Mercur).
3. Negocio traducía cualquier 403 como «Tu cuenta no tiene permiso»; ahora muestra el aviso del plan cuando lo es (`lib/admin.ts`).

## Sin comprobar
Android, gateways desplegados, el efecto público del diseño y los cupones con la API real (cubierto por pruebas con contenedor simulado).

## Pendiente
- Definir los planes reales y su precio (Ernesto).
- Cobro y vencimiento (qué pasa al vencer).
- Ocultar en la app Tienda/Catálogo lo que dependa del plan de otra tienda (hoy solo diseño y cupones tienen efecto público).
- El modo «solo catálogo y WhatsApp» ya elegido se mantiene aunque el plan pierda el módulo (decidir si debe volver a la venta en la plataforma).

## Administración › Planes con muchas tiendas (4 dic 2026)
Cuatro vistas con selector: **Tiendas**, **Pagos por revisar**, **Planes**, **Cómo pagan**. Abre en «Pagos por revisar» si hay alguno.
- Usa el mismo patrón que Administración › Tiendas: `ResponsiveManagementList` (tabla HTML desde 750 px en web; tarjetas en `CardGrid` en el móvil y la app) y `ManagementPanel` (panel lateral en web ancha, hoja a pantalla completa en el móvil y la app).
- **Tiendas:** búsqueda por nombre o identificador, filtros con contador (Al día, Vencen pronto, Vencidas, En prueba, Sin plan), orden por urgencia (vencidas, por vencer, en prueba, al día, sin plan; luego por fecha de fin) y páginas de 25. Columnas: tienda, plan (con «→ Gratis» si venció y funciones añadidas o quitadas), estado y vence.
- **Pagos por revisar:** tienda, importe (con tasa si es CUP), plan y periodo, referencia y fecha; la fila abre el panel para aprobar o rechazar.
- **Planes:** precio, funciones, límites y cuántas tiendas lo usan; la fila abre el editor.
- Comprobado en Chromium con 37 tiendas en todos los estados sobre la copia desechable: 1366 px (tabla) y 390 px (tarjetas), 19/19, sin desbordamiento horizontal ni errores de página.
