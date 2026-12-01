# Alta autoservicio de negocios

Negocio abre el alta desde «Crear mi tienda o consultar mi solicitud». La persona puede entrar con su cuenta AgeStyles o crearla con el registro que comparten Negocio y Tienda. La aplicación guarda un borrador por cuenta en `@agestyles/merchant-onboarding`. La tienda se crea solo al enviar la solicitud.

## Integración

- Medusa 2.22.3 autentica el actor de cliente en las rutas propias del comprador y guarda el borrador mediante un módulo registrado en Commerce API. El servidor obtiene la identidad y el correo de la sesión. La aplicación Expo usa el cliente del actor comprador.
- Mercur 2.4.1 crea la tienda en `pending_approval` con `createSellerAccountWorkflow`, vincula al titular a su identidad y emite `seller.created`. Administración revisa la descripción y el titular en «Tiendas → Pendientes» y puede aprobar con el flujo existente.
- El bloqueo por cuenta de Medusa y el índice único protegen el borrador. Enviar valida que el texto coincida con el borrador guardado. Un reintento devuelve la solicitud existente. Si el flujo de Mercur termina antes de guardar su vínculo, se recupera mediante un identificador de tienda determinista y la titularidad.
- El formulario inicial pide nombre, descripción y un correo comercial que el titular elige publicar si la tienda se aprueba. El correo de inicio de sesión identifica al titular. La tienda usa USD conforme a la configuración comercial del piloto. La ficha de contacto y entrega se prepara con el asistente de AG-75.

## Publicación

1. Aplicar `Migration20261201130000` junto con las migraciones anteriores pendientes y arrancar la API.
2. Actualizar el gateway de compradores y exportar Negocio web con la URL del gateway de compradores. La web y la APK usan la misma ruta de alta.
3. Comprobar registro, guardado privado, envío, aviso en Administración, aprobación y acceso del titular desde el panel de Negocio. La validación en Android requiere compilar una APK con los cambios.

Referencias de extensión: [API autenticada de Medusa](https://docs.medusajs.com/learn/fundamentals/api-routes/protected-routes) · [Flujos y estados de vendedor de Mercur](https://github.com/mercurjs/mercur/blob/main/docs/PRODUCT.md).
