# Asistente de compras de AgeStyles

La ayuda guiada está disponible desde la cabecera web, el menú móvil y las búsquedas sin coincidencias. Utiliza el catálogo normal y enlaces de navegación. La opción EXPO_PUBLIC_BUYER_CHAT_ENABLED controla únicamente «Escribir al asistente» dentro de la guía.

El chat se abre en la experiencia compartida de Tienda. No es una cuenta de soporte ni ejecuta compras, cobros, cancelaciones o cambios de pedidos.

- **Catálogo:** consulta productos públicos. Recomienda consultar la ficha para verificar precio, variante y disponibilidad; no usa existencias de un vendedor como si fueran las de otro.
- **Pedidos:** solo muestra estados de la cuenta de cliente autenticada. No solicita número de tarjeta, credenciales ni comprobantes. No envía pedidos, datos de cuenta ni el texto de la consulta a un proveedor de IA.
- **IA de catálogo:** `AGESTYLES_BUYER_CHAT_AI_ENABLED=true` solo en el entorno privado de la API, una vez revisado el proveedor configurado para AgeStyles. Envía al proveedor una proyección acotada de catálogo público y una intención predefinida. Si el proveedor está deshabilitado o no devuelve una selección válida, sigue funcionando con respuestas basadas en el catálogo.
- **Límites:** pasarela de Tienda con máximo de 4096 bytes por solicitud y 30 consultas por minuto y origen de red; nunca se guarda la respuesta en caché de la pasarela.

## Validar y desplegar

1. Validar en un entorno desechable: consulta anónima de un producto, consulta sin coincidencias, intento de consultar pedidos sin sesión, consulta autenticada con dos clientes y cambio de sesión con una consulta pendiente. Usar solo datos de ensayo.
2. Publicar primero API y pasarela de comprador; confirmar que la consulta de catálogo y su preflight funcionan en el origen autorizado. Verificar también el comportamiento sin proveedor. No abrir el panel a usuarios si la API todavía no responde.
3. Publicar después la web de Tienda con `EXPO_PUBLIC_BUYER_CHAT_ENABLED=true` en el archivo privado `.env.buyer-web` o `AGESTYLES_BUYER_CHAT_ENABLED=true` como variable de GitHub Actions. Está apagado si no se configura. Probar el panel a tamaño móvil. La compilación web no prueba Android ni publica una nueva APK u OTA.
4. Solo entonces habilitar la IA de catálogo en el entorno de destino y comprobar con una pregunta de prueba que los datos siguen viniendo del catálogo. Para volver a la respuesta sin proveedor, deshabilitar la variable de entorno y seguir el procedimiento normal de reinicio de la API. No cambiar claves desde el repositorio.

`node --test tools/scripts/buyer-chat-gateway.test.mjs` valida la pasarela con un servidor local de ensayo; no verifica la configuración ni la versión desplegada en el VPS.
