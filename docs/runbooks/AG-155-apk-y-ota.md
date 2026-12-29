# AG-155 · APK y OTA de Tienda y Negocio

Desde el 22 de diciembre de 2026 no hay piloto: **toda APK pública sale con OTA** en el canal `production` de `updates.eav-labs.com`. Vale para Claude, Codex y dot. Solo se usa `tools/scripts/android-release.py`, que rechaza una APK sin OTA, con otra firma o con una huella distinta de la del código.

## Qué publicar

| Cambio                                                                              | Vía                    |
| ----------------------------------------------------------------------------------- | ---------------------- |
| Pantallas, textos, lógica de JavaScript, imágenes                                   | OTA                    |
| Dependencias nativas, permisos, icono, splash, `app.json` con efecto nativo, Expo   | APK nueva              |

Si `ota stage` responde «Se requiere la huella exacta de la APK instalada», el cambio es nativo y necesita APK.

## APK

1. Subir `version` y `versionCode` en `apps/<app>-app/app.json`, con CI de `main` en verde.
2. Desde un checkout limpio en el VPS, una app cada vez y con tope de memoria:

   ```bash
   systemd-run --user --scope -q -p MemoryMax=4G -p MemorySwapMax=256M \
     vps-build python3 tools/scripts/android-release.py apk buyer
   ```

3. El resultado y su huella (`runtime`) quedan en `~/.local/share/agestyles-android/<nombre>/`. Conservar la huella: hace falta para cada OTA de esa APK.
4. Publicar el archivo y la tarjeta como indica `download-site/PUBLICAR-APK.md` del repositorio utilitaria.

5. Exigirla: `python3 tools/scripts/android-release.py require business`. Comprueba que Descargas sirve esa misma APK y sube el mínimo a su `versionCode`. Sin este paso, quien tenga la anterior ni se entera ni recibe más OTA: su huella ya no es la de `main` (le pasó a Negocio 1.6.0, AG-239).

## OTA

```bash
python3 tools/scripts/android-release.py ota stage buyer          # exporta y firma, aún sin servir
python3 tools/scripts/android-release.py ota promote buyer <ID>   # la publica y la verifica por HTTPS
```

El checkout debe tener la misma versión de `app.json` que la APK de destino. El programa se sirve comprimido (unos 2,4 MB en vez de 7,3) y las imágenes solo si cambian. La app la descarga en segundo plano y la aplica en el siguiente arranque. Para volver atrás, `updates-channel.mjs rollback` con `AG95_CHANNEL=production`.

## Versión mínima

`updates-required.mjs` simula por defecto y aplica con `--apply`. La regla vive en `config.json` de cada app y llega al abrir la app o volver a ella.

```bash
UPDATES_ROOT=… node tools/scripts/updates-required.mjs buyer apk <versionCode> <URL de la APK>
```

- Publicar y comprobar la APK **antes** de exigirla.
- Tienda 1.7.0 y Negocio 1.5.0, y las públicas anteriores, no consultan esta regla: no se las puede bloquear desde aquí. Las del piloto (1.6.3 y 1.4.3) sí la cumplen y pasan a la APK pública.

## Direcciones

- `https://updates.eav-labs.com/{buyer,business}/{manifest,config,assets/…}`: producción, sin acceso privado.
- `/pilot/<acceso>/…`: se mantiene para Must Mia, CashFlowQba y Utilitaria, y para que los teléfonos del antiguo piloto reciban el aviso de actualizar.
- Certificados públicos en `apps/<app>-app/ota-certificate.pem` (vencen el 11 de diciembre de 2028). Cambiarlos exige otra APK. Las claves privadas están fuera del repositorio.
