# AG-74 · Punto de venta piloto

En Negocio, el acceso **Más → Punto de venta** aparece al seleccionar la tienda habilitada, para miembros con permiso de editar o gestionar pedidos. El operador selecciona el almacén, busca por nombre o SKU, indica las cantidades y solicita el importe. Cuando recibe el efectivo o confirma una transferencia, registra la venta y ve el recibo.

## Configuración

La API solo habilita el piloto para la tienda indicada en `AGESTYLES_POS_PILOT`. El valor es JSON con `seller_id`, `region_id` y `pickup_options`, un mapa de ID de almacén a ID de opción de recogida. Cada opción debe ser de esa tienda, estar vinculada a ese almacén y resultar gratuita en la región. El almacén necesita una dirección válida. La API y el gateway de vendedores deben reconocer `/vendor/agestyles/pos` antes de publicar Negocio. AG-74 reutiliza los modelos actuales y carece de migración propia.

Para el piloto, cada oferta requiere un artículo de inventario gestionado, sin venta sin stock, con una unidad por variante y un único nivel de inventario en el almacén elegido. El buscador local carga hasta cien ofertas de la tienda. Efectivo y transferencia son cobros registrados por el operador en la moneda de la región. El recibo es un resumen comercial de la venta.

## Pedido e inventario

El servidor usa el carrito y el cálculo de precios de Medusa, la opción de recogida del vendedor y el flujo de checkout de Mercur. El presupuesto dura quince minutos y usa una referencia cifrada ligada al operador y a la tienda. Negocio conserva esa referencia hasta que recibe el resultado. Si se pierde la conexión, puede retomar la misma venta.

La confirmación aplica la misma reserva de inventario que la compra web. Después registra el cobro con el proveedor manual y usa los flujos de preparación y entrega para descontar las unidades físicas. El pedido queda asociado a la tienda con `metadata.channel = "pos"`, forma de pago y almacén. Si falla un paso posterior a la creación del pedido, confirmar la misma referencia retoma el estado persistido del carrito, cobro y entrega.
