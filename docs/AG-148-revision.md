# AG-148 · Operación, pagos y Android · 20 de diciembre de 2026

## Publicación Android

| Aplicación | Código | SHA-256 del archivo firmado |
|---|---|---|
| [Tienda 1.7.0](https://descargas.eav-labs.com/releases/AgeStyles-1.7.0-arm64-v8a.apk) | 16 | `1d01181c3cf1ebe4b6d4df45794714faa3bacb969e1dcb153e38a0f5bc2d2dfc` |
| [Negocio 1.5.0](https://descargas.eav-labs.com/releases/AgeStyles-Negocio-1.5.0-arm64-v8a.apk) | 15 | `c29ae09bffd2c2919d7eff26832822a8e29f43615d76577bab2ada79d757c14c` |

Android 7 o posterior, ARM64. Se verificaron la identidad de firma frente a las versiones públicas, la alineación, los identificadores de Firebase y Expo, la API y su clave pública. Los archivos versionados y sus alias públicos descargados coinciden con los originales. [Tarjetas actualizadas](https://github.com/ErnestoArtime/utilitaria/commit/c05fe4f07f2e53ed2007ed0fecd86bb5c79a1141). El controlador publicó el cambio desde Git tras restaurar la copia local al contenido anterior. Para próximas publicaciones usar un clon separado de Utilitaria desde el inicio. Las APK públicas no incluyen el acceso privado al piloto OTA. Instalar sobre el piloto sustituye esa configuración. Se conservaron las versiones de emulador anteriores.

## Negocio y compra

- En Chromium, con respuestas simuladas y escrituras interceptadas, se guardó una solicitud de tienda, se recargó la página y se envió a revisión. Sin crear un negocio real. El servidor comprueba la identidad y el borrador guardado bajo bloqueo por cliente.
- El primer producto podía perderse si el borrador empezaba por marca, SKU, talla o variante. Ahora se conserva y se descartan formatos corruptos antes de restaurar. Se probaron ambos casos y pasaron los 23 tests de Negocio. Falta crear y publicar un producto desde un negocio nuevo en dispositivo.
- En Tienda web pasaron registro, recuperación, cambio de dirección principal, favoritos y cupones con escrituras simuladas. El [CI de pagos](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50587585844) probó en una base desechable compra de dos vendedores, permisos, seguimiento y entregas parcial y final.
- Los comprobantes sin foto podían volver a enviarse tras verificar el pago. El módulo ahora comprueba bajo bloqueo del pedido que siga vigente y que no tenga otro comprobante pendiente o verificado. La prueba concurrente exige un solo comprobante. Se comprobaron cancelación antes del envío, cancelación antes de la revisión, lectura de una verificación anterior, importes USD y CUP congelados. Verificar el comprobante es una decisión administrativa. No prueba la recepción bancaria.
- AG-20 sigue abierto. Falta una acción administrativa de devolución por línea que registre cantidad, motivo, estado del reintegro y destino del inventario, sin duplicar movimientos al reintentar. No se habilitaron devoluciones de comprador ni se movió dinero.
- Los cambios de API y Negocio web de AG-148 están en main, pendientes de revisión y despliegue. La publicación de APK es independiente.

## Capacidad del VPS

Al inicio había 17 GiB libres y unos 3,8 de 4 GiB de swap ocupados. En las cinco muestras de dos segundos hubo 2–16 KiB/s de lectura de swap, sin escritura y con 62–86 % de CPU libre. Durante las compilaciones secuenciales la swap llegó al límite. Tras retirar unos 1,5 GiB de artefactos temporales propios quedaron 14 GiB libres y 4,6 GiB de RAM disponible, sin esperas de memoria en los últimos 60 segundos.

En una muestra, coliseo-mister-transport utilizó 1,2 GiB de memoria y 67 % de un núcleo sin límites de contenedor. Omniroute tenía 351 MiB en swap. Priorizar limitar pestañas simultáneas de Coliseo y revisar cachés de compilación con sus responsables. Mantener una compilación pesada a la vez. No se vació la swap ni se reiniciaron servicios ajenos. No se eliminaron datos ni copias de seguridad.

## Recorrido Android

[Ensayo en Android 16 x86_64](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50592737438) con APK de laboratorio, modo avión y un servidor sintético accesible solo por ADB. Una cesta precargada, dirección de prueba, tres unidades a 49 USD, una a 51 USD y dos envíos de 7 USD suman 212 USD. El simulador validó la secuencia completa y la interfaz mostró la confirmación. No se conectó el AVD a Medusa, no hubo cobro ni se enviaron correos. La validación de la API real se hizo por separado en CI.

| Carrito | Entrega | Envío | Pago | Confirmación |
|---|---|---|---|---|
| ![Carrito](design/AG-148/checkout-03-carrito.png) | ![Entrega](design/AG-148/checkout-04-entrega.png) | ![Dos envíos](design/AG-148/checkout-05-dos-envios.png) | ![Pago manual](design/AG-148/checkout-06-pago-manual.png) | ![Confirmación](design/AG-148/checkout-07-confirmacion.png) |

La ejecución conjunta quedó en rojo por el caso independiente de edición de dirección con cambio de escala. Con dirección en blanco se escribió la calle, se desplazó el formulario y se intentó pulsar el municipio. [La captura muestra el foco en Correo](design/AG-148/control-ultimo-estado.png). Comprobar el foco táctil en teléfono físico y repetir el cambio de tamaño de fuente de AG-116. El recorrido con dirección precargada no demuestra que la selección manual funcione.

[Repetición con Tab](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/50594151335). La compra simulada pasó nuevamente. Tras tocar el campo municipal y volver a intentarlo con Tab desde la calle, el ensayo no encontró el selector abierto. El foco quedó en el primer campo de texto en las dos configuraciones de prueba antes del cambio de escala. No está determinada la causa. Revisar el foco de ComboBox, el teclado y el desplazamiento del formulario con TalkBack y toque directo antes de cerrar AG-116.
