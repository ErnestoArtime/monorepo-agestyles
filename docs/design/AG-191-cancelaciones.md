# AG-191 · Cancelación de pedidos de tienda

En Negocio, el detalle de un pedido pendiente permite cancelarlo tras confirmar que la tienda aún no ha cobrado. La operación afecta al pedido de esa tienda, incluso si comparte carrito con otras. Tienda muestra la cancelación en el seguimiento de todas sus líneas. Un envío anulado por sí solo no cancela el pedido.

## Reglas y límites

- `POST /vendor/agestyles/orders/:id/cancel` exige una sesión de miembro, tienda seleccionada, permisos activos y `orders:manage`. La tienda se obtiene de la sesión y se contrasta con el vínculo único `order_seller`. La ruta nativa de cancelación del vendedor queda bloqueada en el servidor.
- La API admite pedidos pendientes sin despachar ni entregar. Excluye el punto de venta, comprobantes pendientes o verificados, capturas, reembolsos y pagos de proveedores externos. La tienda debe comprobar por su cuenta los cobros en efectivo o por transferencia que nadie haya registrado.
- La cancelación, la preparación y el alta de comprobantes de AgeStyles usan el mismo bloqueo de Medusa por pedido con Redis. Repetir la cancelación devuelve `changed: false` sin ejecutar otro flujo.
- El botón permanece oculto si falla la lectura de comprobantes. Se puede volver a consultar el detalle.

## Integración

La extensión HTTP de Commerce API usa Medusa y su framework 2.22.3. El SDK de Medusa en Negocio es 2.22.3 y la pantalla usa el cliente de negocio existente. Mercur Core y Types están fijados en 2.4.1. El código instalado de estas versiones define los siguientes comportamientos.

- Si hay preparaciones, se comprueba la oferta, el inventario y el almacén de cada línea. `cancelOrderFulfillmentWorkflow` de Mercur repone unidades y reconstruye reservas. Si el proceso se interrumpe, el pedido conserva las reservas y al reintentar se omiten las preparaciones ya anuladas.
- `cancelOrderWorkflow` ejecuta `deleteReservationsByLineItemsStep` con las líneas del pedido. Libera reservas con compensación, conserva las existencias físicas y emite eventos de liberación y `order.canceled`. Los suscriptores existentes gestionan avisos y la reversión de ventas atribuidas.
- Mercur conserva la autorización previa a la captura en `cart.payment_collection`. Su suscriptor `mercur-split-order-canceled` ejecuta `voidCanceledCartPaymentWorkflow` y solo anula la autorización cuando todos los pedidos del carrito están cancelados. La API revisa tanto el carrito como las colecciones directas del pedido y rechaza enlaces directos compartidos.

## Comprobaciones

Las pruebas locales están en `cancel-order.test.mjs`, `order-delivery.test.mjs` y `tracking.test.ts`. En CI, `verify-fulfillment-permissions.mjs` prueba el rechazo por rol y `verify-mixed-checkout-buyer-ownership.mjs` envía dos cancelaciones simultáneas. Este último compara reservas y existencias del segundo pedido, verifica el seguimiento y el rechazo de un comprobante posterior, y comprueba la entrega y autorización del primero. Estos scripts HTTP solo se ejecutan en el entorno desechable.
