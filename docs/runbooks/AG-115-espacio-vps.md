# AG-115 · Recuperar espacio sin afectar datos del VPS

## Estado del incidente
El 13 dic 2026 UTC se pasó de 99 % a 94 % en la raíz. El espacio disponible aumentó en 9 187 471 360 bytes (8,56 GiB), hasta 11,83 GiB. Por debajo de 15 GiB, mantener las compilaciones pesadas fuera del VPS. Para conservar al menos 20 GiB de margen se recomienda ampliar la partición o mover compilaciones a otro equipo. No se modificaron volúmenes, imágenes de ejecución o reversión, bases, copias, descargas, proyectos ni dependencias de Gradle.

| Inicio y fin UTC | Acción local con las compilaciones inactivas | Bytes disponibles antes | Después | Ocupación final |
| --- | --- | ---: | ---: | ---: |
| 23:10:53–23:11:32 | `docker buildx prune -f --filter until=48h` en el constructor local predeterminado | 3516010496 | 8281378816 | 96 % |
| 23:11:41–23:12:17 | `nice -n 19 rm -rf -- "$HOME"/.gradle/caches/{8.13,8.14.3,9.4.1}/transforms` solo resultados transformados | 8280711168 | 12027473920 | 95 % |
| 23:12:23–23:12:29 | `npm cache clean --force` y `python3 -m pip cache purge` | 12027101184 | 12703481856 | 94 % |

Medido con `df -B1 /` en un VPS activo. Tras cada grupo respondieron HTTP 200 Tienda, Negocio, Descargas y OTA (`/healthz` público y local). Los 11 contenedores AgeStyles con comprobación de salud seguían sanos. Quedaba un 82 % de inodos libre. El siguiente build regenerará las transformaciones y puede volver a consumir espacio.

### Candidatos conservados, requieren otra decisión

Cuentas y fechas de modificación del directorio en UTC, tamaños asignados con `du -xB1`. No equivalen a bytes recuperables si hay enlaces físicos.

| Directorio | Dueño | Fecha | Bytes | Motivo para conservar |
| --- | --- | --- | ---: | --- |
| ci-sim | ernesto | 26 nov 2026 | 1707409408 | Checkout con cambios locales en el manifiesto de la API |
| ag68-npm.zXF699gj | ernesto | 26 nov 2026 | 461668352 | Incluye herramientas npx y registros del alta de Firebase |
| ag70-android | ernesto | 26 nov 2026 | 172896256 | Artefactos Android sin clasificar |

Incluso sumados son insuficientes para alcanzar 15 GiB. BuildKit declaró 9,759 GB compartidos y solo 478,4 MB privados después de la limpieza. No sumar el total marcado como recuperable al espacio libre previsto.

## Inventario antes de actuar
Con una sesión autorizada, ejecutar como el operador apropiado. Los comandos de esta sección son de lectura. Ejecutar `du` con prioridad baja, uno a la vez; saltarlo si la carga o los errores ya son altos. No enviar salidas con rutas privadas, credenciales ni datos de clientes por chat.

```bash
df -hP /
df -iP /
findmnt -no TARGET,SOURCE,FSTYPE /
docker system df
docker ps --format '{{.Names}} {{.Status}} {{.Image}}'
for path in "$HOME/.npm/_cacache" "$HOME/.npm/_npx" "$HOME/.local/share/pnpm/store" /var/cache/apt/archives; do
  [ ! -d "$path" ] || nice -n 19 du -xsh -- "$path"
done
```

Si `df` y `du` no cuadran, evaluar descriptores de archivos borrados y particularidades del sistema de archivos. No reiniciar servicios solo para recuperar espacio sin confirmar cuál lo retiene y qué interrupción causaría.

## Primera recuperación
- Si no hay compilaciones, despliegues ni operaciones de paquetes en curso, empezar por **cachés de descarga regenerables**, comprobadas en la partición saturada y para la cuenta correcta. No limpiar cachés necesarias para un build en ejecución u offline. Medir `df -hP /` tras cada paso y anotar bytes antes/después, hora, comando y resultado.
- No borrar volúmenes, bases, backups/restauraciones, archivos de Descargas, sesiones, claves, código, directorios de proyecto, ni imágenes de ejecución o vuelta atrás. No usar `docker system prune`, `docker image prune -a`, ni una purga general de `/tmp`. Una imagen sin contenedor no demuestra que sea descartable.
- Si no se logra margen con estos pasos, listar por nombre, dueño, antigüedad y bytes reales los posibles candidatos a una segunda decisión; no hacer esa segunda limpieza por inferencia.
- Verificar horas, estado de servicios y HTTP de Tienda, Negocio, Descargas y OTA después de cada intervención. MVP: margen de 15–20 GiB sin afectar servicios. Si no se alcanza, no compilar APK ni generar artefactos pesados en ese VPS.
- Esta tarea no reactiva los backups externos automáticos. Sus datos y copias existentes se conservan.
