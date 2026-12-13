# AG-115 · Recuperar espacio sin afectar datos del VPS

## Estado del incidente
La primera sesión remota quedó bloqueada por Cloudflare Access. Durante AG-120 se pudo leer el disco desde el propio VPS con `df -h /`. Quedaban 4,6 GiB libres y un 98 % ocupado. Falta completar el inventario antes de limpiar. No se eliminó ningún dato ni respaldo.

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
