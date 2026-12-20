# Revisión de flujos de AgeStyles · 20 de diciembre de 2026

Código revisado en `main` hasta `b2c1c9c`. Las tres webs respondieron HTTP 200. La API ejecuta `de8cbc0`, Tienda `9e0c343`, Negocio y Catálogo `de8cbc0`. Los contenedores de estas cuatro aplicaciones estaban sanos. Quedaban 19 GB libres en el VPS (91 % ocupado).

## AG-143 · P1 · El pedido se confirma y luego aparece un error de compra

En [checkout](../packages/buyer-experience/src/routes/checkout.tsx#L308), el mismo bloque captura errores de compra y de limpieza. Se ejecutó el manejador con dependencias simuladas. Tras recibir un grupo de pedidos válido, registró la confirmación y navegó al recibo. Al rechazar `clearCart` con 503, mostró «No se pudo completar el pedido» e invitó a reintentar. También omitió la limpieza del código del gestor. No se verificó un pedido duplicado.

Separar la confirmación de las tareas posteriores. Probar que una caída al crear el siguiente carrito mantiene el recibo, no ofrece repetir la compra y no reutiliza un carrito completado ni el código anterior.

## AG-144 · P1 · Se pierde el acceso al carrito tras un fallo temporal

En Chromium, con los recursos web publicados y almacenamiento desechable, se precargó una referencia ficticia y se interceptó en el navegador toda petición a carritos. Ante un GET 503, Tienda intentó crear un carrito nuevo y guardó su identificador simulado. Catálogo borró la clave. No se borraron carritos del servidor.

Revisar [carga compartida](../packages/features-buyer/src/cart.ts#L24) y [restauración del Catálogo](../apps/storefront-web/src/components/cart-provider.tsx#L107). Conservar la referencia ante desconexión, 429 o 5xx y ofrecer reintento. Separar ausencia confirmada y carrito completado. Probar recuperación sin crear otro carrito y sin perder cantidades. Sustituir en las pruebas el error genérico de carrito caducado por un estado inequívoco.

## AG-145 · P1 · Envíos obsoletos y paso al pago

Se ejecutó la condición de [checkout](../packages/buyer-experience/src/routes/checkout.tsx#L278) con selecciones previas. Aceptó una opción ahora no disponible, otra sin existencias y una respuesta que omitía una tienda. Una recarga fallida conserva las opciones previas. Esto demuestra un fallo de la interfaz, no que el servidor acepte la compra.

La rama `origin/dot/ag138-cotizacion-vigente` en `71b44f3` se combina sin conflictos según `git merge-tree`. Pasaron sus cinco pruebas aisladas. Requiere publicar primero la API que añade `required_seller_ids`. La interfaz nueva rechaza las respuestas antiguas. Antes de integrar, probar también el fallo de [refreshCart](../packages/buyer-experience/src/context/cart-context.tsx#L231), que captura el error sin propagarlo y permite avanzar con datos antiguos. Cubrir dos tiendas, cambio de dirección, respuesta tardía y recogida gratuita.

## AG-146 · P1 · Cambio rápido de tienda en Negocio

En [Más](../apps/business-app/app/(tabs)/more.tsx#L102) se pueden lanzar selecciones consecutivas. Se ejecutó [selectSeller](../apps/business-app/context/business-context.tsx#L208) con dos tiendas simuladas. Se eligió A y después B. B respondió en 2 ms y A en 100 ms. La sesión visual, el miembro activo y la preferencia guardada terminaron en A. No se probó acceso no autorizado.

Serializar el cambio y desactivar los controles mientras se procesa, o hacer que prevalezca la última elección en servidor y cliente. Probar también un fallo tardío y cierre de sesión durante el cambio.

## Despliegues y alcance

- La búsqueda pública devolvió 1 resultado para «mochila» y 0 para «mochilla» y «mochlia». No incluyó el campo `search` en ninguna consulta. La API de producción aún no incluye AG-137 y AG-139. AG-141 tampoco está en la web publicada.
- Pasaron 11 pruebas de funciones de comprador, 22 de la experiencia de compra, 18 de Negocio y 7 del catálogo de la API. Las 5 de Dot se ejecutaron aparte.
- No se hicieron pedidos, pagos, escrituras comerciales, cambios de sesión reales ni despliegues. Quedan fuera de esta revisión las pruebas nativas, el recorrido autenticado con dos negocios y la entrega real.
