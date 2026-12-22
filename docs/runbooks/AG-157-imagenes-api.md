# AG-157 · Limpieza de imágenes de la API en el VPS

Cada despliegue de la API deja una imagen de unos 2,6 GB. Un cron diario conserva la que está en producción y las dos anteriores, para poder volver atrás.

- Script: `tools/scripts/prune-api-images.mjs`. Sin `--apply` solo simula.
- Copia instalada: `~/.local/bin/agestyles-prune-api-images.mjs`, para no depender del commit de ningún checkout. Tras cambiar el script, volver a copiarlo.
- Registro: `journalctl -t agestyles-prune-api`.
- No actúa si la API no lleva una hora sana o si no es la configurada en producción. No borra imágenes más nuevas, usadas por un contenedor, aunque esté parado, ni con etiquetas ajenas a la API. Nunca fuerza.
- Para conservar una versión concreta, ponerle otra etiqueta: `docker tag <imagen> agestyles/conservar:<motivo>`.
- Para desactivarlo, quitar de `crontab -e` la línea `agestyles-prune-api`.

No toca volúmenes, copias, caché de compilación ni imágenes de otros proyectos.
