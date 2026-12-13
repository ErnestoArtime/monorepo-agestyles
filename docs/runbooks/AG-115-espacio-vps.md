# AG-115 · Recuperar espacio sin afectar datos del VPS

## Estado del incidente
El 13 dic 2026 Ernesto informó 4,7 GB libres (98 % ocupado). Aún no se ha repetido la medición: el SSH de operaciones pide reautenticación de Cloudflare Access. Tienda, Negocio, Descargas y la salud del servicio OTA devolvieron HTTP 200 desde fuera. Esto no comprueba el disco ni las bases. No se borró nada ni se lanzó una compilación en el VPS.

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
