# AG-332 — respuestas antiguas de stock del carrito

Hallazgo previo e independiente de AG-329: useCartOffers solo verificaba cart.id al recibir respuesta. Reproducción sobre fuente de `4cd6bcd597e07e312d708905670245b78cbc7b2b` (blob 2677344f): mismo carrito, cantidad 1→2, la segunda consulta entrega una unidad y la primera diez al llegar tarde. La UI guardaba 10, ocultando falta de stock. Datos inventados, sin venta/pago.

Se añade una clave de lectura derivada de carrito, región, cliente, canal, id/cantidad/offer_id de cada línea, y un ticket creciente incluso en consultas de la misma clave. Solo actualiza estado una lectura de clave y ticket vigentes; otra clave no presenta las ofertas anteriores y se limpia al cambiar. El fallo de red no habilita ninguna respuesta antigua y preserva la última confirmación de la misma clave. No se modificó la semántica de retorno de check(): cada caller recibe su propia respuesta para las comprobaciones del envío; no hay writes, ni cambios de CartScreen/checkout ni servidor. El hook no tiene indicador loading: el checking de submit sigue intacto en CartScreen.

## Reproducción

```bash
node docs/performance-evidence/ag332/repro.mjs
node --test packages/buyer-experience/test/cart-offer-read.test.ts
```

El reproductor lee el hook real y simula únicamente sus hooks React y el cliente de lectura; no es un test de navegador ni de dispositivo. Antes: `{"requests":2,"newerAvailability":1,"oldAvailability":10,"observed":10,"staleOverwrite":true}`. Después: `{"cases":5,"requests":10,"staleOverwrite":false,"submitReturnPreserved":true,"emptyReopenClears":true,"errorRetainsLastConfirmed":true}`. Cubre respuestas invertidas, dos lecturas misma clave, error, región/cliente/offer y vacío/reapertura. Ocho pruebas Node locales (4 guard nuevas, 4 cart-stock existentes exactas) pasaron con imports workspace resueltos a fuente; Prettier 3.10.1. Pendiente CI completa, navegador y Android. No despliegue.
