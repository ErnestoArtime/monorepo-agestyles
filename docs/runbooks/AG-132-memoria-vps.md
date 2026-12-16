# AG-132 · Memoria del VPS

## Compilaciones

En el usuario del VPS, `~/.local/bin/vps-build` es una copia de [infra/vps/vps-build](../../infra/vps/vps-build). Los enlaces locales `node` y `java` resuelven el siguiente ejecutable real del PATH. Las llamadas reconocidas a Nx build, Expo export y Gradle comparten un bloqueo en `~/.local/state/vps-build/slot`. Los procesos anidados heredan el turno. El bloqueo se libera al terminar el comando. No eliminar el archivo durante una compilación.

Cuando el entorno anteponga otros binarios, use JAVA_HOME, ejecute scripts por ruta absoluta o use otro lanzador, envolver la operación completa desde el directorio correspondiente. Para las automatizaciones del VPS es preferible hacerlo siempre.

```bash
rtk proxy ~/.local/bin/vps-build pnpm exec nx build nombre-del-proyecto
rtk proxy ~/.local/bin/vps-build pnpm exec expo export --platform web --max-workers 1
rtk proxy ~/.local/bin/vps-build ./gradlew assembleRelease --max-workers=2
```

El lanzador fija NX_PARALLEL=1, NX_DAEMON=false y NG_BUILD_MAX_WORKERS=2. Expo usa un trabajador salvo opción explícita. En ~/.gradle/gradle.properties se establecieron org.gradle.workers.max=2, org.gradle.parallel=false y org.gradle.daemon=false. El turno se aplica por usuario y no abarca contenedores, otros usuarios ni procesos que omitan el lanzador. Para revertir, comprobar primero los destinos con readlink, retirar solo los dos enlaces y el lanzador instalados y quitar las tres propiedades marcadas AG-132.

## Memoria de intercambio

El archivo original sigue activo. /swapfile-extra aporta 2 GiB adicionales con modo 0600 y entrada propia en /etc/fstab. Verificar con `rtk proxy swapon --show` y `rtk proxy systemctl list-units --type=swap`. Vigilar la presión en /proc/pressure/memory y la actividad de intercambio en vmstat. Evitar vaciar la swap durante compilaciones.

## Eliminación de fondos

El proceso HTTP atiende una foto cada vez en loopback. Solo el hijo carga rembg y ONNX. Termina tras entregar la imagen o al llegar al límite de 105 s, dentro de los 120 s de la API. Se conservan 8 MiB de entrada y 2048 px de lado máximo. El volumen background-models se monta en /root/.rembg/models, la ruta usada por la imagen fijada. En un host nuevo hay que precargar isnet-general-use o permitir su descarga inicial. La comprobación de salud no carga el modelo.

Con el servicio sin otras solicitudes, comprobar la ruta completa con una imagen sintética.

```bash
rtk proxy docker exec -i agestyles-commerce-production-background-remover-1 python - < infra/vps/check-remover.py
```

Para revertir la optimización, recuperar el script y la definición de background-remover anteriores, conservar el montaje del modelo en la ruta efectiva y recrear únicamente ese servicio con el Compose de producción y las variables privadas del VPS.
