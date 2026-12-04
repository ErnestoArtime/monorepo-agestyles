# AG-82 · Planes y módulos

**Estado:** implementado en la rama local `claude/ag77-revision-movil` (4 dic 2026), sin publicar. **Falta decidir** los planes reales (nombres, precios, qué incluye cada uno): ver [competencia](./competencia.md).

## Qué resuelve
Poder **activar o quitar funciones** por plan y por tienda sin tocar código, para luego armar los planes comerciales con lo que ofrecemos.

## Piezas
| Pieza | Dónde | Qué hace |
|---|---|---|
| Catálogo de módulos y reglas | `packages/domain/src/plans.ts` (+ `test/plans.test.ts`; también en `@agestyles/api-client/plans`) | Lista fija de módulos ligada a rutas, límites, validación de planes y asignaciones, cálculo de lo que tiene una tienda (`resolveAccess`), mensajes en español |
| Guardado | metadatos (sin migración) | Lista de planes en `store.metadata.agestyles_plans`; plan de cada tienda en `seller.metadata.agestyles_plan` |
| API | `apps/commerce-api/src/lib/plans.ts`, `GET/POST /admin/agestyles/plans`, `GET /vendor/agestyles/plan` | Administración edita planes y asigna; la tienda lee su plan |
| Control en el servidor | `src/api/middlewares.ts` | `/vendor/agestyles/*`: un módulo fuera del plan responde 403 con mensaje en español. Límite de productos y fotos en `POST /vendor/products` y `/vendor/products/:id`; límite de usuarios en `POST /vendor/sellers/:id/members` |
| Efectos públicos | `lib/store-template.ts`, `lib/coupons.ts` | Sin «Diseño» la página pública usa el aspecto por defecto; sin «Cupones» los códigos dejan de aplicarse (se conservan) |
| Negocio | `app/my-plan.tsx`, `app/admin/planes.tsx`, `hooks/use-plan.ts`, menú «Más», menú lateral, Importar catálogo, Compartir | «Mi plan» (qué incluye, límites); «Planes» en Administración (crear/editar/archivar planes, asignar a cada tienda con funciones extra o quitadas, límites propios, fecha y nota). Lo no incluido aparece marcado o se oculta |
| Gateways | `seller-lab-gateway.mjs`, `admin-gateway.mjs` | Reglas nuevas para `/vendor/agestyles/plan` y `/admin/agestyles/plans` |

## Módulos (activables)
Entrega a domicilio · Solo catálogo y WhatsApp (leer es libre; cambiarlo requiere el módulo) · Cupones · Invitar negocios · Diseño de la tienda · Dirección web propia · Análisis · Punto de venta · Agentes de venta y comisiones · Estudio con IA · Importar desde Excel.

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

## Sin comprobar
API real (Medusa con base de datos), pantallas en Chromium o Android, gateways desplegados.

## Pendiente
- Definir los planes reales y su precio (Ernesto).
- Cobro y vencimiento (qué pasa al vencer).
- Ocultar en la app Tienda/Catálogo lo que dependa del plan de otra tienda (hoy solo diseño y cupones tienen efecto público).
- El modo «solo catálogo y WhatsApp» ya elegido se mantiene aunque el plan pierda el módulo (decidir si debe volver a la venta en la plataforma).
