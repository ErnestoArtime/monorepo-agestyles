# Publicador desde Negocio

En Administración → Resumen → Publicador se puede crear un texto o reutilizar una publicación guardada con sus fotos. Desde Productos → Compartir → Enlace → Programar esta selección se precargan el texto y el enlace. El botón de adjuntar añade hasta diez fotos con el precio de la variante seleccionada. Revisa el grupo, la hora local del Publicador y los días. La simulación no envía nada. La opción asistida requiere completar el envío manualmente. El envío automático requiere el perfil vinculado, un grupo habilitado y una confirmación específica. Se pueden consultar los próximos turnos desde la misma pantalla.

## Conceder y revocar

La pasarela usa el mismo JWT de administrador de Negocio y consulta GET /admin/users/me de Medusa 2.22.3 antes de cada operación. La sesión de vendedor o comprador no concede acceso. Los únicos recursos nuevos son GET /admin/agestyles/publisher/access y GET o POST /admin/agestyles/publisher bajo el prefijo /admin-app. La aplicación no conoce el secreto de servicio ni puede elegir el titular de Publicador.

1. Verificar la identidad de ambas cuentas y obtener sus identificadores estables. Generar en privado 32 bytes aleatorios independientes por concesión, expresados en hexadecimal.
2. En la configuración privada del Publicador, añadir a AGESTYLES_GRANTS el identificador de usuario de Publicador y la huella SHA-256 del texto del secreto, separados por dos puntos.
3. En el archivo privado de la pasarela indicado por AGESTYLES_PUBLISHER_ENV_FILE, añadir a PUBLISHER_GRANTS el identificador de usuario administrador de AgeStyles y el secreto, separados por dos puntos. Ambas listas usan comas entre concesiones. Proteger los archivos con modo 600. No registrar valores en el repositorio ni en la aplicación.
4. Recrear los servicios afectados. La pasarela se comunica por loopback con /api/v1/agestyles/schedule. Para revocar, retirar ambas entradas y recrear los servicios. Las órdenes existentes se administran desde Publicador.
5. Verificar que la API externa rechaza una petición anónima, que cada usuario solo ve sus grupos y que el identificador de solicitud impide duplicar un turno tras un reintento. Probar los envíos únicamente con datos aislados.
