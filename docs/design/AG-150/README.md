# AG-150 · Compra Android y devoluciones

## Compra con dos tiendas

El emulador Android se conectó por ADB a Medusa y Mercur con PostgreSQL y Redis desechables. El ensayo parte de un carrito preparado con cuatro artículos y una cuenta de prueba. En la app se eligieron los dos envíos y el pago manual. La confirmación devolvió dos pedidos y el ensayo comprobó el incremento en PostgreSQL. No hubo cobro ni pedidos en producción.

| Carrito | Envío | Pago | Confirmación |
| --- | --- | --- | --- |
| ![Carrito](backend-03-carrito.png) | ![Envíos](backend-05-dos-envios.png) | ![Pago](backend-06-pago-manual.png) | ![Dos pedidos](backend-07-confirmacion.png) |

[Primera ejecución](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50596349498). La compra conectada pasó. La ejecución completa falló después en el ensayo independiente del selector con dirección nueva. El teclado cubría la lista de municipios.

## Devoluciones

Administración → Pedidos → Detalle → Devoluciones. Seleccionar una línea entregada, indicar cantidad y motivo, comprobar físicamente la mercancía y confirmar. Solo se admite mercancía apta para reposición en un único almacén de origen de la tienda. Si se interrumpe la conexión, consultar el historial antes de reintentar.

La recepción en Medusa y el pago son operaciones separadas. Revisar y conciliar manualmente cualquier reembolso. No se envía dinero ni se habilitan devoluciones para compradores o vendedores.
