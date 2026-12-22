# AG-95 · Actualizaciones de Android

> Piloto cerrado el 22 de diciembre de 2026. Para Tienda y Negocio usar la [guía de APK y OTA](../runbooks/AG-155-apk-y-ota.md). Este documento queda como referencia técnica.

## Piloto con acceso por aplicación

El túnel de Cloudflare dirige `updates.eav-labs.com` a `127.0.0.1:19296`. La interfaz de lectura de `compose.pilot.yaml` utiliza otro volumen y certificados distintos de los del ensayo local. Comprobar el servicio con `curl -fsS https://updates.eav-labs.com/healthz`. El piloto usa la misma API comercial y datos de producción que las APK de distribución.

Cada aplicación lleva su propio acceso de lectura. Quien tenga la APK puede extraerlo. No identifica a una persona ni concede capacidad de escritura. Cada enlace de descarga se revoca por separado al caducar o al sustituir su hash. Tratar las URL como privadas. No registrar rutas completas en logs públicos.

Para operar el piloto definir `UPDATES_ROOT`, `UPDATES_UID` y `UPDATES_GID` y ejecutar `docker compose -f apps/update-server/compose.pilot.yaml up -d`. En el directorio de cada app se monta `access.json` con `readHash` y `downloadHash` (SHA-256 hexadecimal de los identificadores aleatorios de lectura y descarga) y `expiresAt` (milisegundos UTC de vencimiento de la descarga). El binario local es `pilot.apk`. La configuración de prueba se publica por reemplazo atómico de `config.json` con `revision`, `notice` y `otaEnabled`. Su intervalo de actualización es de 60 segundos. Este origen aislado permite ensayar cambios de aviso sin activar la ruta comercial.

Usar `AG95_CHANNEL=pilot`, `AG95_UPDATES_ORIGIN=https://updates.eav-labs.com`, `AG95_PILOT_ACCESS` (32 bytes aleatorios en hexadecimal), certificado, clave y entorno Android correspondientes. Definir `EXPO_PUBLIC_MOBILE_CONFIG_URL` con la ruta privada de configuración. Extraer `AG95_APK_RUNTIME` de `assets/fingerprint` de la APK verificada. La exportación a preview con el entorno del piloto conserva la huella y registra un candidato que el túnel aún no sirve. Revisar el ID y los hashes, promover ese ID a pilot y ejecutar `updates-verify.mjs` en el mismo entorno. Ante fallo de arranque, retirar el puntero pilot.json para detener nuevas descargas y republicar una revisión compatible probada. Los clientes afectados pueden necesitar una APK de rescate.

## Ensayo local independiente

El servidor en el VPS escucha exclusivamente en 127.0.0.1:19295. El volumen contiene certificados públicos, manifiestos y recursos. Las claves de prueba están fuera del volumen. La separación de canales no autentica a un dispositivo. Mantener el servicio en loopback hasta contar con acceso privado autenticado y TLS para el piloto. La vista previa local usa el origen reservado https://updates.invalid para ensayar el protocolo por HTTP local. Las URL de ese ensayo son deliberadamente inaccesibles desde el teléfono.

## Preparación

Usar Node 24, Corepack y el lockfile del repositorio. Generar un certificado RSA de firma de código por aplicación en el equipo de firma. Mantener la clave privada fuera de Git y del contenedor. Colocar los certificados públicos en `$UPDATES_ROOT/buyer/certificate.pem` y `$UPDATES_ROOT/business/certificate.pem`. Las claves de prueba del VPS se emitieron por 90 días. Antes del vencimiento hay que instalar un binario con el certificado nuevo. Ante compromiso, suspender la distribución y emitir una APK de rescate con un certificado nuevo y versionCode superior.

```sh
corepack pnpm install --frozen-lockfile
export UPDATES_UID="$(id -u)"
export UPDATES_GID="$(id -g)"
docker compose -f apps/update-server/compose.yaml up -d
curl -f http://127.0.0.1:19295/healthz
node --test apps/update-server/*.test.mjs
```

Definir `UPDATES_ROOT` como ruta absoluta antes de arrancar Compose. Docker usa la red del host y el proceso fija loopback. El usuario del contenedor debe poder leer el directorio. Tras cambios de código recrear el contenedor. Para parar usar `docker compose -f apps/update-server/compose.yaml down`. Respaldar el árbol de datos con acceso restringido y probar su restauración en una carpeta independiente. El ensayo local de restauración no cubre pérdida del VPS.

## Exportación y control de integridad

Configurar `AG95_CHANNEL=preview`, `AG95_UPDATES_ORIGIN` con un origen HTTPS sin barra final, `AG95_BUYER_CERTIFICATE` o `AG95_BUSINESS_CERTIFICATE` con la ruta del certificado público y `AG95_PRIVATE_KEY` con la ruta de la clave de firma de esa app. Usar el mismo entorno público, Firebase y proyecto de Expo que la compilación. Para un origen operativo, `AG95_APK_RUNTIME` debe proceder de la APK instalada. La excepción de ensayo solo acepta el dominio reservado. El exportador calcula la huella gestionada antes y después de Metro. Ante discrepancias detener la entrega y revisar el binario.

```sh
node tools/scripts/updates-preview.mjs buyer
node tools/scripts/updates-verify.mjs buyer "$RUNTIME" "$ID"
```

Usar el runtime y el ID devueltos por la exportación. Repetir con business cambiando la clave y el certificado. El verificador consulta el servidor local, valida la firma con el certificado de la aplicación, comprueba los hashes de todos los archivos y exige 204 para el cliente actualizado.

Tras aprobar manualmente la versión, `node tools/scripts/updates-channel.mjs promote buyer "$RUNTIME" "$ID"` copia los mismos bytes firmados a pilot. Verificar primero que el runtime extraído de la APK piloto coincida con el de preview. Si son distintos, detenerse. Para recuperar contenido anterior fijar AG95_CHANNEL al canal afectado y ejecutar `node tools/scripts/updates-channel.mjs rollback buyer "$RUNTIME" "$ID_ANTERIOR"` con la clave correcta. Repetir el verificador con el ID nuevo. Estas herramientas son locales y carecen de canal de producción.

## Avisos

En la API comercial, montar `AG95_CONFIG_DIR` en solo lectura. El operador escribe por reemplazo atómico un archivo por aplicación y plataforma, por ejemplo `buyer-android.json`, `business-android.json` o `buyer-web.json`. Incrementar la revisión también al revertir. Ejemplo de contenido público

```json
{"revision":1,"ttlSeconds":60,"notice":"Aviso de prueba","otaEnabled":false}
```

Configurar `EXPO_PUBLIC_MOBILE_CONFIG_URL` con la URL completa de `/store/agestyles/mobile-config` del gateway comprador y `EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY` para ese entorno. El cliente conserva el último aviso válido, admite notice nulo y revisa cambios con ETag. La bandera habilita la búsqueda OTA de Android según la red permitida, con un intervalo de una hora durante la misma ejecución, además de la política nativa de recuperación de errores. Se aplica al siguiente arranque. La web utiliza su despliegue habitual. El contrato solo permite información global por app y plataforma. La personalización privada por tienda requiere autorización independiente.

## Medición de transferencia del 12 de diciembre de 2026

Con los pares ARM64 firmados presentes en Descargas se ejecutó `node tools/scripts/measure-apk-patch.mjs anterior.apk destino.apk`. Requiere aapt, zstd y apksigner (o APK_SIGNER con la ruta del ejecutable). Rechaza cambios de paquete, ABI, certificado o códigos que no aumentan. Genera un delta temporal Zstandard a nivel 3, reconstruye, compara todos los bytes y verifica la firma.

| Par | APK destino en bytes | Parche en bytes | Ahorro | Reconstrucción en VPS | SHA-256 destino |
|---|---:|---:|---:|---:|---|
| Tienda 1.6.0 → 1.6.1 (11 → 12) | 34999180 | 4171865 | 88,1 % | 236 ms | `439d89f5b8c84e6000f01aef2df0fff8fc89c117b38b02cb1803bf3a5fc712d8` |
| Negocio 1.4.0 → 1.4.1 (10 → 11) | 35773324 | 4828619 | 86,5 % | 130 ms | `60a3848daea15b2386337e2da1387e391b6d50b0914cd2e8c54b769e57858281` |

Los certificados de distribución SHA-256 son `a58cfbf45b1ab1eac67ebef02c3cfba31830870681f8bf0f81f81c04cd119cba` para Tienda y `96ae756d4d3effe61d2c63109c3eceb7db7d7866d56b512711ffebd3bca33ccb` para Negocio. Los archivos app.json ya indican 1.6.2 (13) y 1.4.2 (12) para las versiones de emulador. Reservar códigos superiores para la transición. Un par por aplicación es insuficiente para activar el instalador. Comparar más versiones, HDiffPatch, espacio temporal, memoria y batería en Android antes de decidir.

## Red de descarga en Android

Las APK 1.6.3 y 1.4.3 incorporan el cliente inicial limitado a Wi-Fi. Para recibir la primera actualización que permite datos móviles deben ejecutarse con Wi-Fi y descargas activas. Al reiniciar, Preferencias de avisos ofrece Wi-Fi y datos móviles (predeterminado sin elección previa), Solo Wi-Fi (también si se guardó explícitamente la opción anterior) y Desactivadas. Cada app conserva su propia elección. Desactivar las descargas automáticas mantiene las consultas de configuración y la política nativa de recuperación.

Se vuelve a comprobar red y preferencia antes de descargar. Una transferencia ya iniciada puede continuar si cambia la conexión. Verificar los tres modos con una segunda publicación y comprobar el consumo en el teléfono.

## Comprobación en Android pendiente

Con una APK de transición instrumentada, abrir Preferencias de avisos y localizar Actualizaciones. La opción de Android solo aparece con Expo Updates habilitado y una URL de configuración definida. Desactivar la descarga, publicar un aviso nuevo y comprobar que el texto se actualiza sin interrumpir una edición. Activar la descarga por Wi-Fi, esperar el siguiente ciclo, registrar el identificador de actualización y cerrar la aplicación tras guardar el trabajo. Abrir sin red y comprobar que cambió la pantalla sin variar versionCode. Repetir con ambas apps y con la experiencia compradora dentro de Negocio. Comprobar sesión, carrito y borradores antes y después. Restaurar el contenido anterior con una revisión firmada nueva y repetir el arranque en frío.

Probar también una instalación con red intermitente, firma alterada y cierre antes y después del primer render. Ninguna de las validaciones HTTP locales acredita el arranque de la APK, la recuperación automática ni la conservación de datos del teléfono.
