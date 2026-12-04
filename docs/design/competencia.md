# Competencia de AgeStyles en Cuba

**Para qué sirve:** registro vivo de las plataformas con las que competimos por los negocios y compradores cubanos. Para cada una se anota qué ofrece, cuánto cobra y qué le falta, para primero **igualarla** en lo que importa y después **superarla**.
**Última revisión:** 4 dic 2026 (Claude), a partir de las webs públicas. **No se entró en ningún panel** ni se creó ninguna cuenta.
**Relacionado:** [AG-79 hoja de ruta competitiva](./AG-79-hoja-de-ruta-competitiva.md) (qué construir), [AG-78 doble moneda](./AG-78-doble-moneda.md).

## Cómo mantener este documento

- Cada competidor tiene una ficha (sección 4) con fecha de lectura y URL de cada dato.
- **Afirmado** = lo dice su web. **Sin confirmar** = no aparece o la página no cargó. Las cifras de tracción son siempre las que ellos publican.
- Para añadir uno: ficha nueva, fila en las tablas 2 y 3 y, si cambia algo de lo que debemos construir, actualizar la sección 5 y la tarea en el tablero.
- Revisar precios cada 3 meses o cuando alguien avise de un cambio.

## 1. Mapa del mercado

Hay cuatro tipos de competidor. Nosotros somos los únicos que reunimos los cuatro en un solo producto.

| Tipo | Qué vende | Quiénes |
|---|---|---|
| **Tienda propia (SaaS)** | Una web/catálogo para un negocio, con pedidos por WhatsApp y una cuota mensual | Tu Senda 84, BizneCubano, Bodeggo*, Mi Catálogo* |
| **Gestión del negocio** | POS, inventario, IPV, facturas, caja | TuMiPymeOnline, Tu Merkadito |
| **Marketplace** | Muchas tiendas, un carrito, entrega | PlazaCubana, BizneCubano (marketplace), El Yerro Menú (Bazar) |
| **Directorio o buscador** | Encontrar negocios o productos; la compra se cierra fuera | Cuba Negocios App, Tu Bulevar, El Yerro Menú |

\* Bodeggo y Mi Catálogo son latinoamericanos sin señales de Cuba (cobran en USD por tarjeta); sirven como referencia de producto y precio, no como rivales directos.

## 2. Precios de un vistazo

| Plataforma | Prueba | Entrada | Medio | Alto | Moneda y pago |
|---|---|---|---|---|---|
| **Tu Senda 84** | 30 días, 100 productos | 3 USD/mes · 700 productos | — | 6 USD/mes · 1.600 productos | USD o CUP al cambio de elTOQUE; se contrata por WhatsApp |
| **PlazaCubana** | sin confirmar | 5 $/mes · productos ilimitados | 10 $/mes (WhatsApp, cupones, estadísticas, factura PDF) | 15 $/mes (visibilidad, badge) | «$» sin aclarar USD o CUP |
| **BizneCubano** | 7 días | 400 CUP/mes · 25 productos (dato de búsqueda, sin confirmar en su web) | — | 700 CUP/mes · sin límite (ídem) | Precios en USD, cobro en CUP al cambio del día |
| **Cuba Negocios App** | sin confirmar | 2 USD/mes | — | 5 USD/mes (importar Excel, varios negocios) | USD, se paga en CUP al cambio de su app |
| **TuMiPymeOnline** | 7 días (según AG-79) | plan único en CUP por transferencia | — | — | CUP; su web ya no muestra contenido sin JavaScript |
| **Tu Merkadito** | sin confirmar | sin confirmar | — | — | `/planes` no cargó |
| **El Yerro Menú** | sin confirmar | «varios planes» | — | — | Planes en `app.elyerromenu.com`, no leído |
| **Tu Bulevar** | 15 días | 0 € (sin WhatsApp) | 19 €/30 días | 45 € y 99 €/30 días | EUR |
| Bodeggo (ref.) | 14 días sin tarjeta | Gratis · 25 productos | 3 US$/mes o 29,99/año | 5,99 US$/mes o 59,99/año | Tarjeta (Stripe/Square); 0 % comisión |
| Mi Catálogo (ref.) | 7 días | Gratis · 8 productos | 7,50 USD/30 días · 70 | 10,50 USD/30 días · 200 | USD; pago «próximamente» |

**Lectura:** el precio de referencia en Cuba está entre **2 y 6 USD al mes** cobrados en CUP al cambio. Nadie cobra comisión por venta al negocio. La prueba gratis va de 7 a 30 días; Tu Senda 84 marca el listón con 30 días sin cobro automático.

## 3. Funciones frente a nosotros

✅ tiene · ◐ parcial · — no tiene o no lo muestra · ? sin confirmar. «Nosotros» = rama local de AG-80 a 4 dic 2026, aún sin publicar.

| Función | Nosotros | Tu Senda 84 | PlazaCubana | BizneCubano | TuMiPyme | Tu Merkadito | El Yerro | Cuba Negocios |
|---|---|---|---|---|---|---|---|---|
| Marketplace con carrito de varias tiendas | ✅ | — | ✅ | ◐ | — | ◐ | ◐ | — |
| App comprador | ✅ | ◐ extra de pago | ? | — | — | ? | ? | ✅ |
| App de gestión del negocio | ✅ | ✅ Android | ? | ? | ? | ✅ | ? | ✅ |
| Pedidos por WhatsApp | ✅ | ✅ | ✅ (Pro) | ✅ | ? | ? | ? | ◐ contacto |
| Pago con comprobante / Transfermóvil / EnZona | ◐ comprobante | — coordinado | ? | ✅ EnZona, Transfermóvil | ✅ transferencia | ✅ QR | ? | — |
| Precios en CUP con tasa | ◐ informativa | ✅ | ✅ | ✅ multimoneda | ✅ | ? | ? | — |
| Entrega por zona | ✅ municipio/distancia | ◐ tarifas | ✅ zonas | ✅ por región | ? | ? | ◐ | — |
| Cupones | ✅ | ✅ | ✅ (Pro) | ? | ✅ | ? | ? | — |
| Referidos / afiliados | ◐ sin recompensa | — | — | ✅ 25 % afiliados + gestores de venta | ✅ | ? | ? | ✅ vendedores |
| Plantillas / personalización | ✅ 108 combinaciones | ◐ | ◐ logo, banner | ◐ color, logo | ✅ | ? | ? | — |
| Subdominio propio | ◐ solo reserva | — `/t/nombre` | — URL | ✅ `tienda.biznecubano.com` | ✅ | ? | ? | — |
| Importar desde Excel | ✅ | — | ? | ? | ? | ? | ? | ✅ (Empresas) |
| Catálogo sin conexión | ✅ web | — | — | — | — | ✅ | — | — |
| Estadísticas para el negocio | ◐ vistas y clics | ✅ visitas, top, ganancia | ✅ (Pro) | ✅ por gestor | ✅ | ✅ | ? | — |
| Reseñas de compradores | — | ✅ compra verificada | — | ✅ | ? | ? | ✅ valoraciones | — |
| POS / venta presencial | ◐ piloto aparcado | ✅ extra 1.000 CUP | — | — | ✅ | ✅ | — | — |
| Inventario y alertas de stock | ◐ movimientos | ◐ existencias | — | — | ✅ | ✅ | — | — |
| IPV, compras, gastos, caja | — | — | — | — | ✅ | ✅ | — | — |
| Factura / recibo PDF | — | — | ✅ (Pro) | — | ✅ | ✅ B2B | — | — |
| Campañas push / notificaciones a seguidores | ◐ avisos de pedido | ✅ extra 500 CUP | ✅ (Pro) | ✅ WhatsApp y correo | ? | ? | ? | ✅ seguidores |
| Página de servicios sin venta | — | ✅ Promocional | — | ✅ servicios y citas | ? | ? | ✅ | ✅ cartelera |
| Agenda de citas (barbería, belleza) | — | — | ✅ módulo 8 $ | ✅ reservas | ? | ? | — | — |
| Rifas | — | ✅ Premium | — | — | — | — | — | — |
| Precios mayoristas / B2B | — | — | ✅ (Pro) | — | ? | ✅ | — | — |
| Planes y cobro de la plataforma | — **sin definir** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

## 4. Fichas

### Tu Senda 84 — https://tusenda84.com
**Leída:** 4 dic 2026 (inicio, preguntas, herramientas, extras, empezar, demo, tiendas, crear-tienda, aplicaciones, reauto, términos).
- **Qué es:** SaaS de tienda propia con dos modalidades: **Tienda** (catálogo, carrito, pedidos por WhatsApp) y **Promocional** (presentar servicios sin vender). Enfocada en Cuba (provincias cubanas, CUP con elTOQUE, Cuba primero en el registro), aunque no lo dice explícitamente.
- **Planes:** prueba 30 días (100 productos, 2 fotos, 1 usuario, 5 dispositivos), Básico 3 USD/mes (700 productos, 2 fotos, 2 usuarios, 10 dispositivos), Premium 6 USD/mes (1.600 productos, 4 fotos, 4 usuarios, 20 dispositivos, rifas, Landing QR, herramientas de vencimiento). Pago en USD o CUP al cambio de elTOQUE. Periodos de 6 y 12 meses mencionados sin precio. Se activa por WhatsApp con un administrador; la prueba no genera cobro automático.
- **Extras** (sobre Básico o Premium): Mini POS 1.000 CUP/mes, app propia para clientes 1.000 CUP/mes, campañas push 500 CUP/mes. **ReAuto Plus** (publicar en Revolico a diario): 2.000–3.000 CUP/mes, independiente de la tienda.
- **Funciones:** categorías, subcategorías y variantes; estadísticas de visitas y más vistos; ventas por periodo; ganancia bruta estimada con costos; cupones, regalos y promociones; monedas, tasas y tarifas de envío; reseñas con «compra verificada»; app Android de administración. El comprador elige USD, CUP o EUR.
- **Débil:** sin pago en línea ni envíos automáticos, URL `/t/nombre` (sin dominio propio), sin importación, solo Android, solo 4 tiendas destacadas y ningún dato de tracción real; prueba «única por tienda» frente a «por correo y teléfono» en los términos.
- **Qué copiar:** prueba de 30 días sin cobro automático, límites claros por plan (productos, fotos, usuarios, dispositivos), modalidad Promocional, ganancia estimada, extras modulares, ReAuto (publicar en Revolico).

### PlazaCubana — https://plazacubana.com
**Leída:** 4 dic 2026 (inicio, `/vendedor`).
- **Qué es:** marketplace «exclusivo para Cuba» con tiendas por barrio y precios en CUP. Alta en `app.plazacubana.com`.
- **Planes:** Base 5 $/mes (productos ilimitados, pedidos por formulario, panel básico, aviso por correo); Pro 10 $/mes, «más popular» (WhatsApp en el checkout, categorías propias, estadísticas avanzadas, avisos WhatsApp y push, cupones, variantes, combos, precios mayoristas, factura PDF); Premium 15 $/mes (más visibilidad, badge, soporte prioritario). Módulo Barbería 8 $/mes (citas, portafolio, trabajadores). No dice si «$» es USD o CUP; prueba y comisiones sin confirmar.
- **Tracción que publica:** 8–10 tiendas, ~380 productos, 68 pedidos; «16 provincias con entrega», aunque todas las tiendas visibles son de La Habana. Las cifras no coinciden entre páginas.
- **Qué copiar:** cobrar por **visibilidad en el marketplace** (plan Premium), módulos verticales (barbería), factura PDF y precios mayoristas en el plan medio.

### BizneCubano — https://biznecubano.com
**Leída:** 4 dic 2026 (inicio, `/pricing`, demo parcial). Marketplace en `marketplace.biznecubano.com`.
- **Qué es:** plataforma de tiendas propias + marketplace, desde 2023. Tres perfiles: **tienda**, **gestor de ventas** (vende productos de otros a comisión) y **afiliado** (25 % de lo que pague cada tienda que traiga).
- **Funciones:** tienda multimoneda (CUP, USD, MLC, EUR) con tasa automática; formulario de producto con talla y color; precios de mensajería por región; productos físicos, digitales, servicios y reservas de citas; pedidos al instante por WhatsApp y correo; pagos manual, EnZona y Transfermóvil; subdominio `tutienda.biznecubano.com`; estadísticas por gestor y producto.
- **Planes:** 7 días gratis; precios en USD cobrados en CUP al cambio del día; la tabla de planes no cargó. Una búsqueda externa cita 400 CUP/mes (25 productos) y 700 CUP/mes (sin límite) — **sin confirmar en su web**.
- **Tracción que publica:** +250 tiendas, +20.000 productos, +86.000 ventas, +6.500 gestores de venta. Es el rival con más volumen declarado.
- **Qué copiar:** la red de **gestores de venta** (nuestros agentes y comisiones ya se parecen; falta abrirlo como programa), afiliados con porcentaje recurrente, MLC y EUR, EnZona/Transfermóvil, servicios y citas.

### TuMiPymeOnline — https://tumipymeonline.com
**Leída:** 2 dic 2026 (inicio, entrada, registro; ver [AG-79](./AG-79-hoja-de-ruta-competitiva.md)). El 4 dic la página solo devolvió el título.
- **Qué es:** SaaS de gestión para un negocio: web, caja, inventario, IPV en Excel, recibos, compras y gastos, referidos, plantillas y subdominio.
- **Planes:** plan único en CUP por transferencia, 7 días de prueba (según la lectura del 2 dic).
- **Qué copiar:** lo que hace que el negocio abra el panel cada día: IPV, caja, gastos, compras con costo.

### Tu Merkadito — https://tumerkadito.com
**Leída:** 4 dic 2026 (inicio; `/planes` no cargó).
- **Qué es:** «marketplace digital» y gestión para negocios y mipymes de Cuba: POS en ordenador, tableta o móvil; pagos con QR; inventario con alertas de stock y rotación; reportes de ventas, ganancias y productos top; trabajadores y varios puntos de venta; facturación mayorista (B2B) y almacenes. Una búsqueda externa dice que funciona sin conexión (sin confirmar en su web).
- **Planes:** sin confirmar.
- **Qué copiar:** POS con varios puntos de venta y trabajadores, alertas de stock, B2B.

### El Yerro Menú — https://elyerromenu.com
**Leída:** 4 dic 2026 (inicio, `signup.md`, `llms.txt`).
- **Qué es:** catálogo digital cubano (nació en Santa Clara como menú para restaurantes) y «Bazar» con negocios por ubicación (Habana Vieja, Regla, Diez de Octubre, Santa Clara, Ciego de Ávila), con etiquetas «Domicilio · Recogida» y valoraciones.
- **Planes:** «varios planes de suscripción» en `app.elyerromenu.com/#planes`, no leído.
- **Qué copiar:** presencia fuera de La Habana, valoraciones visibles, orientación a restaurantes (menú).

### Cuba Negocios App — https://cubanegocios.net
**Leída:** 4 dic 2026.
- **Qué es:** directorio con geolocalización y «cartelera digital» diaria; app Android `cu.cubanegocios.net`. Los seguidores reciben avisos de novedades; contacto por WhatsApp. No hay pedidos ni pagos.
- **Planes:** Emprendedor 2 USD/mes; Empresas 5 USD/mes (importación por Excel, varios negocios). Se paga en CUP al cambio de la app. Programa de vendedores con comisión fija en CUP (100–1.000 CUP según plan y periodo).
- **Tracción:** sus contadores muestran 0. Afirma que en Cuba hay «+900.000 negocios entre mipymes y TCP».
- **Qué copiar:** seguir a un negocio y recibir sus novedades (ya tenemos seguir tiendas; falta la «cartelera»), vendedores de planes con comisión.

### Tu Bulevar — https://tubulevar.camani.es
**Leída:** 4 dic 2026.
- **Qué es:** buscador de productos de mipymes cubanas (web y Android): por nombre, provincia, precio y moneda. Lee las ofertas de los **grupos de WhatsApp** que elige el negocio y analiza las fotos de los anuncios. La compra se cierra por contacto directo.
- **Planes (EUR):** prueba 15 días; Básico 0 €; Mipyme 19 €/30 días; Pro 45 €; Ultra 99 € (almacén, lectura inmediata de fotos).
- **Qué copiar:** **captar el catálogo desde los grupos de WhatsApp** donde ya publican los negocios, y búsqueda por moneda.

### MenúQR — https://menuqr.cu
**Leída:** 4 dic 2026. En mantenimiento; no hay producto visible. Una búsqueda externa describía menú QR gratis con 30 productos, pedidos por WhatsApp y POS. Volver a revisar.

### Referencias de fuera de Cuba
- **Bodeggo** (https://bodeggo.com): catálogo con pedidos por WhatsApp, **campañas programadas a grupos de WhatsApp**, cupones, combos, QR, importación Excel, subdominio, descripciones con IA, pago con Stripe/Square. Gratis (25 productos), 3 US$/mes, 5,99 US$/mes; 14 días de prueba sin tarjeta; 0 % comisión; sin renovación automática.
- **Mi Catálogo** (https://midtienda.com): catálogo con carrito que envía el pedido por WhatsApp, cupones, pago mixto, estadísticas, CSV. Gratis (8 productos), 7,50 y 10,50 USD/30 días. En mantenimiento; testimonios con fotos de relleno.

### Pendientes de analizar
- **Tiendly**: citado en AG-79 (dato de ChatGPT, no verificado); falta la URL.
- **Revolico**: clasificados; no es tienda, pero es donde están los vendedores (ver ReAuto de Tu Senda 84).
- **Fagales Market**, **EnviosCuba**, **MercoCaribe**, **Azulmercado**, **Katapulk**, **Supermarket23**: tiendas y marketplaces para comprar desde el exterior con entrega en Cuba. Compiten por el comprador de la diáspora, no por el negocio local.
- **Mandao** y otros servicios de comida a domicilio.

## 5. Plan para igualar y superar

### Igualar (lo que todos esperan y nos falta)
1. **Planes y prueba gratis** — bloqueado por decisión de Ernesto. Propuesta: prueba de 30 días sin cobro automático; precio entre 3 y 6 USD/mes cobrado en CUP al cambio de elTOQUE; límites por productos, fotos y usuarios.
2. **Precios en CUP y otras monedas** para el comprador — [AG-78](./AG-78-doble-moneda.md).
3. **Pagos EnZona / Transfermóvil** con comprobante o QR (hoy: comprobante manual, AG-73).
4. **Estadísticas útiles** para el negocio: visitas, más vistos, ventas por periodo, ganancia estimada.
5. **Reseñas de compra verificada** (AG-79 n.º 14).
6. **Factura o recibo PDF** (AG-79 n.º 4).
7. **Publicar el subdominio** (dominio base, DNS comodín y resolución por `Host`).

### Superar (donde podemos ser mejores que todos)
- **Una sola plataforma** que reúne tienda propia, marketplace con carrito multitienda, app de compradores incluida (Tu Senda 84 la cobra a 1.000 CUP/mes por tienda) y gestión.
- **Entrega por municipio o distancia** y descubrimiento «cerca de mí» con mapa.
- **Catálogo sin conexión** y alta rápida desde Excel.
- **Diseño**: 108 combinaciones con animaciones y modo oscuro.
- **Red de vendedores**: convertir agentes y comisiones en un programa abierto como los gestores de BizneCubano, con recompensa para referidos.
- **Captar el catálogo desde WhatsApp o Revolico** (ideas de Tu Bulevar y ReAuto): reduce el alta a minutos.
- **Transparencia**: precios claros en la web, contratación sin escribir a un administrador, cifras reales.

### Diferenciadores por decidir
- Módulo de **citas** (barbería, belleza) y **página de servicios sin venta**.
- **Visibilidad pagada** en el marketplace (plan alto o destacados).
- **POS** con varios puntos de venta (retomar AG-74).
- **Campañas** a seguidores y grupos de WhatsApp.

## 6. Decisiones que necesita Ernesto
1. Precios, límites y duración de la prueba de nuestros planes.
2. Moneda de cobro: USD, CUP al cambio, o ambas.
3. Orden de la sección 5 («Igualar» primero, o algún diferenciador antes).
4. Si añadimos más competidores a analizar (los de la lista de pendientes o los que conozcas tú).
