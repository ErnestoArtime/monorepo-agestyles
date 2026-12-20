# AG-147 · Comprobaciones del 20 de diciembre de 2026

## Compra

- AG-143. Con una respuesta simulada de pedido confirmado, doble pulsación y fallo 503 en la limpieza, se abrió un único recibo y se eliminó el código del gestor. No se invitó a repetir la compra.
- AG-144. Chromium cargó las webs publicadas con una referencia ficticia. Al simular un 503, tanto Tienda como Catálogo conservaron el identificador original. Tienda recuperó el carrito al reintentar. Se comprobaron también la restauración de favoritos, la aplicación y retirada del cupón, el alta, la recuperación y el cambio de dirección principal. Las escrituras se interceptaron en el navegador.
- AG-145. Integrada la rama de Dot hasta `71b44f3`. En simulación con dos vendedores, una opción sin stock impidió iniciar los envíos y una lectura fallida después de guardarlos impidió avanzar al pago. La nueva Tienda requiere `required_seller_ids` en la respuesta de la API. Si se revierte la API a una versión anterior, hay que revertir antes Tienda.
- AG-141. En la web pública, el desplazamiento de 1150 px volvió a cero a 1440 y 390 px de ancho. A 1200 px con movimiento reducido fue inmediato.

## Búsqueda pública

«mochlia» y «mochilla» devolvieron la mochila. Una consulta sin coincidencias devolvió cinco categorías y seis destacados, con cero aciertos. La captura muestra la interfaz publicada.

![Alternativas y productos destacados](resultados.jpg)

## Negocio

AG-146. En simulación, dos selecciones seguidas terminaron en la última tienda, incluido el caso de error al leer los permisos de la primera. Coincidieron la tienda del servidor, el miembro activo y la preferencia del dispositivo.

En [CI con datos desechables](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50584631636) pasaron los controles de permisos entre tiendas, propiedad de pedidos multivendedor, preparación, movimientos de inventario y comprobantes manuales. Las pruebas locales incluyeron cantidades parciales, envíos cancelados y entregas sucesivas.

No se ejecutaron cobros, pedidos ni envíos de correo reales. No se actualizaron APK ni OTA.
