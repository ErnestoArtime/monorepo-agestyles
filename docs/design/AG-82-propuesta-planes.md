# AG-82 · Propuesta de planes

**Estado:** **aprobada por Ernesto el 4 dic 2026** con los cambios de la §0. Los planes están definidos en código (`INITIAL_PLANS` de `packages/domain/src/plans.ts`) y se crean al desplegar con `apps/commerce-api/scripts/create-initial-plans.mjs --apply` (necesita autorización para escribir en producción). El sistema está descrito en [AG-82 planes y módulos](./AG-82-planes-y-modulos.md).

## 0. Decisiones (4 dic 2026)
1. **Precios aprobados:** Gratis 0, Emprendedor 3 USD, Negocio 6 USD, Empresa desde 12 USD.
2. **Prueba:** 30 días con **Emprendedor + Estudio con IA** (no todo Negocio), con los límites de Emprendedor.
3. **Bajar de plan o dejar de pagar:** los productos que pasan del límite **se ocultan poco a poco, mes a mes sin pago** (regla de la §5, confirmada). Nada se borra.
4. **Cobro en USD y en CUP** (al cambio de elTOQUE), las dos formas.
5. **Referidos:** 1 mes gratis por cada negocio invitado que pague su primer mes.
6. **Tienda oficial y de demostración:** sin plan, con todo incluido.
**Base:** [análisis de competencia](./competencia.md). En Cuba el mercado cobra **2–6 USD al mes** al cambio en CUP, **sin comisión por venta**, con pruebas de **7 a 30 días**. Tu Senda 84 (3 y 6 USD) es la referencia directa.

## 1. Idea
- **Mismo precio que el rival directo, mucho más dentro.** Por 3 y 6 USD damos lo que otros cobran aparte: app de compradores, marketplace, punto de venta, diseño, importación desde Excel.
- **Un plan gratis de verdad** para traer negocios al marketplace (el que más tiendas tenga gana a los compradores). Sus límites empujan a pagar cuando el negocio crece, no antes.
- **Prueba de 30 días con todo lo del plan Negocio**, sin cobro automático, como el mejor rival.

## 2. Planes

| | **Gratis** | **Emprendedor** | **Negocio** | **Empresa** |
|---|---|---|---|---|
| Precio | 0 | **3 USD/mes** | **6 USD/mes** | desde 12 USD/mes, a medida |
| Pago anual | — | 30 USD (2 meses gratis) | 60 USD (2 meses gratis) | a medida |
| Productos | 20 | 300 | 1.500 | sin límite |
| Fotos por producto | 2 | 4 | 8 | sin límite |
| Usuarios del equipo | 1 | 2 | 5 | sin límite |
| **Base** (catálogo, pedidos, inventario, información, portada y secciones, compartir con enlace y QR, app de compradores, marketplace) | ✅ | ✅ | ✅ | ✅ |
| Solo catálogo y WhatsApp | ✅ | ✅ | ✅ | ✅ |
| Tarifas de entrega propias¹ | — | ✅ | ✅ | ✅ |
| Cupones | — | ✅ | ✅ | ✅ |
| Diseño de la tienda (108 combinaciones) | — | ✅ | ✅ | ✅ |
| Importar desde Excel | — | ✅ | ✅ | ✅ |
| Análisis | — | ✅ | ✅ | ✅ |
| Invitar negocios | ✅ | ✅ | ✅ | ✅ |
| Dirección web propia | — | — | ✅ | ✅ |
| Punto de venta | — | — | ✅ | ✅ |
| Agentes de venta y comisiones | — | — | ✅ | ✅ |
| Estudio con IA | — | — | ✅ | ✅ |
| Soporte | por la app | por WhatsApp | por WhatsApp, prioritario | persona asignada |

¹ **Tarifas de entrega propias:** la tienda fija cuánto cobra por llevar el pedido según el municipio o la distancia (AG-77). Sin este módulo **también se entrega a domicilio**, pero con las tarifas generales de AgeStyles; si la tienda tenía tarifas propias guardadas y pierde el módulo, vuelven a aplicarse las generales.

**Prueba (decidido):** 30 días con **Emprendedor + Estudio con IA**, límites de Emprendedor; una vez por negocio (teléfono y correo). Al terminar sin pago pasa a **Gratis** y se aplica la regla de ocultar de la §5.

### Por qué estos números
- **Gratis 20 productos:** alcanza para probar en serio y salir en el marketplace; un negocio real lo supera pronto. Bodeggo da 25 y Mi Catálogo 8.
- **Emprendedor 300 / Negocio 1.500:** Tu Senda da 700 y 1.600 por 3 y 6 USD. Damos menos productos en el primero pero muchas más funciones; en el segundo, parecido. *Alternativa:* igualar 700 en Emprendedor si preferimos no perder en esa cifra.
- **WhatsApp en Gratis:** es como vende el negocio cubano; quitárselo lo manda a la competencia.
- **Punto de venta en Negocio:** Tu Senda lo cobra a 1.000 CUP/mes aparte; aquí va dentro.

## 3. Cómo se cobra
- Precio fijado en **USD**, pagado en **CUP al cambio de elTOQUE del día** (ya leemos esa tasa, AG-54), por **Transfermóvil o EnZona** con comprobante, como los pagos de pedidos (AG-73).
- Mensual o anual. **Sin comisión por venta** y **sin renovación automática**.
- Hasta tener cobro automático, la administración activa el plan a mano en «Planes» con fecha de fin y nota del pago.

## 4. Extras y crecimiento
- **Referidos:** 1 mes gratis por cada negocio invitado que pague su primer mes (completa AG-80 referidos, hoy sin recompensa).
- **Destacar en el marketplace** (más adelante): un pago aparte por aparecer arriba, como el Premium de PlazaCubana.
- **Módulos sueltos** (más adelante): por ejemplo POS en Emprendedor por 2 USD/mes. El sistema ya permite dar módulos a una tienda concreta.

## 5. Ocultar productos al dejar de pagar (confirmada por Ernesto el 4 dic 2026)
Cuando un plan vence sin pago, la tienda pasa al plan Gratis y cuenta **«productos de más»** = los que tiene por encima del límite de Gratis (20). Entonces:
- **Mes 1 sin pagar:** aviso a la tienda; no se oculta nada todavía.
- **Mes 2:** se oculta **la mitad** de los productos de más.
- **Mes 3:** se ocultan **todos** los de más; quedan visibles 20.
- Se ocultan primero los **menos vistos** (usamos las estadísticas de vistas, AG-59); la tienda puede elegir cuáles mantener.
- Ocultar = dejar de mostrarse a los compradores (no se borra nada: productos, fotos y existencias quedan guardados).
- **Al pagar**, todo vuelve a mostrarse al momento.
- Las funciones que el plan Gratis no incluye se apagan desde el primer día sin pago (sus datos se conservan, como ya hace el sistema).

## 6. Construido (4 dic 2026, rama local)
- **Cobro:** «Mi plan» › «Pagar mi plan»: plan (Emprendedor o Negocio; Empresa la da la administración), mensual o anual (2 meses gratis), USD o CUP al cambio de elTOQUE del momento, instrucciones de pago de la administración, referencia y nota → «Ya pagué». Un solo pago pendiente a la vez. La administración lo aprueba o rechaza (con motivo) en «Planes» › «Pagos por revisar» y edita «Cómo pagan las tiendas».
- **Aprobación:** pagar el mismo plan antes de que venza suma al final; si venció o cambia de plan, empieza hoy. Los meses ganados por invitar se suman.
- **Vencimiento:** al vencer, la tienda tiene el plan Gratis desde ese día (módulos y límites) y, una vez al día (`jobs/plan-lifecycle.ts`), se ocultan productos según la §5 (pasan a borrador con la marca `agestyles_hidden_by_plan`; solo los suyos y que no venda otra tienda). Al aprobar un pago vuelven a publicarse al momento. En «Mi plan» la tienda elige cuáles mantener.
- **Avisos:** «vence pronto» (7 días antes), «venció», «productos ocultos» (meses 2 y 3), pago aprobado o rechazado, mes ganado por invitar; y a la administración, «pago de plan por revisar». Cada uno una vez por vencimiento.
- **Prueba:** cada negocio que se da de alta (alta de negocio, AG-75) empieza con «Prueba» 30 días, si ese plan existe.
- **Referidos:** el primer pago aprobado de un negocio invitado da 1 mes a quien lo invitó: se suma a su plan pagado si está vigente; si no, queda como crédito para su próximo pago.
- **Comprobado con Medusa real** (copia desechable del laboratorio, borrada): `scripts/verify-plan-billing.mjs` 27/27, ciclo por fechas con `medusa exec` 9/9 (aviso previo sin repetir, mes 1 nada, mes 2 la mitad, mes 3 todo, se respetan los elegidos, vuelven al pagar, prueba de 30 días sin repetirse), avisos guardados en la base, y en Chromium «Mi plan» vencido → «Ya pagué» → Administración aprueba: 11/11.

- **Página pública de precios** en el Catálogo: `/planes` (enlaces «Vender» en el menú, «Vende en AgeStyles» en el pie y en el mapa del sitio). Lee `GET /store/agestyles/plans` (planes vigentes ordenados por precio, CUP a la tasa del día, prueba y meses por referido; regla en el gateway de compradores); si el API no tiene planes o no responde muestra los aprobados (`INITIAL_PLANS`). Tarjetas por plan, «Todos los planes incluyen», tabla comparativa (se desliza en el móvil), preguntas frecuentes y botón a `/alta-negocio` de Negocio (`NEXT_PUBLIC_BUSINESS_WEB_URL`, por defecto negocio.eav-labs.com); Empresa lleva a «Hablemos». Comprobada en Chromium a 1280 y 390 px, claro y oscuro, sin desbordamiento ni errores (con los planes de respaldo; la ruta del API no se probó contra Medusa real).

## 6 bis. Pendiente
- Comprobante con imagen (hoy solo referencia y nota).
- Elegir plan en el alta de negocio (hoy todos empiezan con la prueba).
- Aviso al llegar a un límite (hoy se avisa al intentar crear: el API lo rechaza con el mensaje del plan).

## 7. Qué falta construir para lanzarlos
- Cobro de la suscripción (comprobante y activación) y qué pasa al vencer.
- Página pública de precios y el paso de elegir plan en el alta de negocio.
- Aviso a la tienda antes de que venza y cuando llega a un límite.
