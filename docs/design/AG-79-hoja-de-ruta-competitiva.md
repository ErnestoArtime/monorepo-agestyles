# AG-79 · Qué falta para competir

**Estado:** propuesta para priorizar con Ernesto (2 dic 2026). Nada implementado.
**Base:** lectura de la web pública de TuMiPymeOnline (inicio, entrada, registro; **no su panel**) y lo que ChatGPT recogió de Tu Merkadito, Tiendly y PlazaCubana (**no verificado por nosotros**). El estado propio sale del código de `main` del 2 dic 2026.

## 1. Dónde estamos frente a ellos

Los competidores venden **herramientas de gestión para un negocio** (su web, su caja, su inventario) por una cuota mensual. Nosotros tenemos además un **marketplace**: compra multitienda, entrega por municipio o distancia, comprobantes de pago y avisos. Ese es el diferencial, pero hoy el negocio no tiene un motivo para abrir nuestro panel cada día si no le llegan pedidos.

| Capacidad | Nosotros | Observación |
| --- | --- | --- |
| Marketplace y checkout multitienda | Sí | Diferencial |
| Pago manual con comprobante por tienda | Sí (AG-73) | |
| Entrega por municipio o distancia | Sí (AG-77) | |
| Avisos push y correo, apps Android | Sí | |
| Alta autoservicio y asistente de tienda | Sí (AG-75/76), sin publicar | |
| Catálogo con variantes, familias y características | Sí | |
| Movimientos de inventario y exportación CSV | Sí | |
| Estadísticas de vistas y clics | Sí (AG-59) | |
| Agentes de venta y comisiones | Sí | Se parece a sus «referidos» |
| Tasa CUP informativa (elTOQUE) | Sí (AG-54) | Falta la doble moneda real: [AG-78](./AG-78-doble-moneda.md) |
| Pedido por WhatsApp desde el checkout | Parcial | Mensaje listo; sin modo «solo WhatsApp» |
| POS | Piloto aparcado (AG-74) | |
| Planes, cuota mensual y prueba gratis | **No** | Bloqueado: precios por definir |
| IPV diario en Excel | **No** | |
| Factura o recibo en PDF | **No** | |
| Compras, proveedores, costo y margen | **No** | |
| Gastos y caja del día | **No** | |
| Tienda propia con subdominio y plantillas | **No** | |
| Cupones y descuentos | **No** | |
| Descubrir por municipio o cercanía | **No** | Los datos ya existen (AG-77) |

## 2. Propuesta priorizada

Esfuerzo: **S** pocos días · **M** una o dos semanas · **L** más.

### A. Para cobrar y fidelizar
1. **Planes y prueba gratis de 7 días** (M). Un plan único con precio en CUP y pago por transferencia, como el del competidor, con límites que decidas (tiendas, empleados, funciones). Estado del tablero: depende de ti.
2. **Doble moneda** (M) → [AG-78](./AG-78-doble-moneda.md).

### B. Para que el negocio lo use cada día
3. **IPV diario en Excel** (S). Parte de las exportaciones de movimientos que ya existen: ventas por producto, existencias de apertura y cierre y entradas del día.
4. **Recibo o factura en PDF** (S). Desde el pedido, con datos y logotipo de la tienda.
5. **Compras y proveedores con costo** (M). Una compra confirmada entra al inventario y fija el costo; con eso aparece el margen bruto real.
6. **Gastos y caja del día** (M). Gastos operativos, apertura y cierre de caja, y conciliación con los pagos verificados.
7. **Retomar el POS** (M), conectado a 5 y 6.

### C. Para atraer más negocios y compradores
8. **Importar el catálogo desde Excel o CSV** (M). Reduce el tiempo de alta, que es donde se pierde al emprendedor.
9. **Descubrir por municipio o cercanía** (S). «Tiendas en Playa», «cerca de mí», con los municipios y el mapa de AG-77.
10. **Enlace y QR de la tienda, y modo «solo catálogo + WhatsApp»** (S). Para quien aún no quiere pago ni entrega en la plataforma.
11. **Cupones y descuentos por tienda** (M).
12. **Plantillas por sector y subdominio propio** (L). Ya hay banners y secciones; falta convertirlo en un sistema de personalización.

### D. Para diferenciarnos
13. **Mensajería comprador–tienda dentro de la app** (M). Evita depender de que ambos tengan WhatsApp a mano.
14. **Reseñas de compradores verificados** (M). Solo tras una compra entregada.
15. **Destacar una tienda o producto** (M). Es una vía de ingreso que no tiene un SaaS puro.
16. **Catálogo y pedidos sin conexión** (L). Es la que más importa en Cuba, pero exige reglas de sincronización de inventario; no activar ventas sin conexión sin ellas.
17. **Referidos entre negocios** (S). Extender las comisiones de agentes ya existentes.

## 3. Orden sugerido
1. **Antes que nada:** publicar lo ya integrado (AG-75, 76, 73, 77) y probarlo con datos reales.
2. **Bloque 1 — 3, 4, 9, 10:** poco esfuerzo y mucho valor visible.
3. **Bloque 2 — 2 (doble moneda) y 1 (planes):** son decisiones de producto; conviene cerrarlas juntas porque el precio del plan se fija en CUP.
4. **Bloque 3 — 5, 6, 7:** compras, caja y POS en ese orden, porque cada uno alimenta el siguiente.
5. **Bloque 4 — 8, 11, 13, 14:** crecimiento.
6. **Después:** 12, 15, 16, 17.

## 4. Lo que no recomiendo ahora
- **Contabilidad completa o facturación fiscal:** su normativa no está evaluada; bloquea con B1.
- **Pagos con tarjeta:** depende de elegir pasarela y de credenciales tuyas.
- **Copiar su producto tal cual:** ellos son un SaaS de un solo negocio; nuestro valor es la red de tiendas.

## 5. Decisiones que necesito de Ernesto
1. Qué bloque quieres primero y si 3, 4, 9 y 10 pueden ir ya.
2. Precio y límites del plan, y si habrá prueba gratis.
3. Si el «modo solo catálogo + WhatsApp» debe existir.
4. Si el POS se retoma tras el bloque 1.
