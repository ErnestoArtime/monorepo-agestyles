# AG-99 · Actualizaciones obligatorias en Android

Las mejoras ordinarias siguen la preferencia del usuario. Activar una restricción requiere autorización de despliegue. Tienda (`buyer`) y Negocio (`business`) se administran por separado.

## Antes de exigir una actualización

1. Publicar primero el servidor piloto y distribuir el cliente con AG-99 como actualización opcional, incluida en las siguientes APK. Los clientes anteriores desconocen estas reglas. Para un cambio incompatible de API, mantener compatibilidad durante la transición o añadir controles en la API para las operaciones afectadas. El bloqueo visual solo cubre clientes que lo incorporan.
2. Probar en un Android con el mismo canal. Confirmar que el teléfono puede obtener la actualización, incluso con datos móviles. Comprobar la firma, el paquete, la arquitectura y el versionCode de la APK si corresponde. Una APK de otro canal podría interrumpir el acceso al piloto.
3. Revisar el texto de `notice` y la política actual. Guardar una copia privada antes de aplicar cambios. Comprobar que la actualización ya está publicada y que no se interrumpe una operación crítica.

## Operación en el VPS

Con Node 24 y UPDATES_ROOT del servidor piloto, ejecutar en la raíz del repositorio. Estos ejemplos solo simulan. Usar los valores de la publicación comprobada. Sustituir buyer por business para Negocio.

```bash
rtk proxy node tools/scripts/updates-required.mjs buyer ota "$RUNTIME" "$ID_PUBLICADO"
rtk proxy node tools/scripts/updates-required.mjs buyer apk "$VERSION_CODE" "$URL_APK"
rtk proxy node tools/scripts/updates-required.mjs buyer clear ota
rtk proxy node tools/scripts/updates-required.mjs buyer clear apk
```

Para ejecutar el cambio autorizado repetir el comando con `--apply`. La herramienta incrementa la revisión y reemplaza el JSON de forma atómica. No copiar una revisión antigua para revertir. Usar clear y confirmar que el móvil desbloquea tras volver a comprobar. Verificar el cambio en la respuesta HTTPS y en un móvil actualizado y otro anterior.

- APK exige el versionCode mínimo y tiene prioridad. El enlace debe ser HTTPS de descargas.eav-labs.com/releases/ y acabar en .apk. El operador verifica el archivo antes de activar la regla.
- OTA exige la fecha del manifiesto firmado del piloto en ese runtime. La herramienta verifica firma, recursos e ID publicado. No introducir una fecha futura. Solo hay una regla OTA por app. Retirarla antes de desactivar OTA o cambiar de runtime. Una reversión firmada con fecha posterior también satisface el mínimo.
- El móvil consulta al arrancar, al volver a primer plano y según el intervalo del servidor. Conserva la última política válida si falla la red. Una instalación sin política conocida permite entrar si falla la consulta. Volver a comprobar solicita la política y nunca omite el bloqueo.
- El servidor piloto usa el config.json por app. La ruta mobile-config de Medusa admite los mismos campos opcionales required.apk y required.ota en sus archivos independientes. El comando solo cambia el piloto.
