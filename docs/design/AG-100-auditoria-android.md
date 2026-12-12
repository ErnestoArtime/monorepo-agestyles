# AG-100 · Auditoría Android en PC

El paquete privado del VPS se encuentra en `~/proyectos/agestyles-auditoria-android-20261213.zip`. Corresponde a main 22e556d, Tienda 1.6.3 (14) y Negocio 1.4.3 (13) con AG-98 y AG-99 integradas. Solo para emuladores x86_64. Mantener el ZIP fuera del repositorio. La firma de instalación es la habitual. Las claves de actualizaciones y el certificado para localhost son exclusivos de la prueba.

## Preparación en Windows

Con un perfil SSH autorizado del VPS, sustituir el nombre de ejemplo por el perfil local. Si el ZIP ya se descargó, omitir la copia. Ejecutar en una carpeta nueva.

```powershell
$Vps = 'perfil-ssh-del-vps'
$Serial = 'emulator-5554'
$Adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
scp "${Vps}:proyectos/agestyles-auditoria-android-20261213.zip" .
Expand-Archive .\agestyles-auditoria-android-20261213.zip -DestinationPath .\AG100
& $Adb devices
.\AG100\Instalar.ps1 -Serial $Serial
```

El instalador valida las sumas SHA-256, comprueba la arquitectura y usa adb install -r. Detenerse ante incompatibilidad de firma o versión. Mantener los datos del emulador y comprobar las sesiones. Las versiones públicas x86_64 de diciembre anteriores a AG-99 no cubren la prueba.

## Conexión para AG-95 y AG-99

La configuración y los manifiestos del emulador usan https://localhost:19297 y canal preview. Para abrir las apps con su contenido integrado no hace falta el servicio. Para probar actualizaciones usar una segunda terminal de PowerShell con el mismo perfil SSH y dejarla abierta mientras dure la prueba.

```powershell
ssh -o ExitOnForwardFailure=yes -L 127.0.0.1:19297:127.0.0.1:19297 $Vps 'cd ~/.local/share/agestyles-qa-20261213 && ~/.local/bin/rtk proxy node serve.mjs'
```

En la primera terminal ejecutar `& $Adb -s $Serial reverse tcp:19297 tcp:19297`. Si el perfil SSH no carga Node, usar el binario de Node 24 del VPS. Comprobar la configuración antes de ensayar mínimos y restaurar la política opcional con una revisión superior al terminar. Mantener la consola SSH en primer plano y cerrarla al terminar. Retirar solo este reenvío con `& $Adb -s $Serial reverse --remove tcp:19297`.

El directorio privado `~/.local/share/agestyles-qa-20261213` contiene serve.mjs, los certificados, las huellas extraídas de las APK y el directorio data de prueba. La configuración inicial de cada app en data/<app>/config.json tiene revision 1, otaEnabled false y carece de mínimos. Para generar una OTA de prueba usar el exportador del monorepo con la huella de esta APK y las claves de prueba. Verificar que la descarga esté disponible antes de exigirla. El comando de mínimos del piloto utiliza otro canal. No usarlo para activar una OTA en esta auditoría. El certificado local es temporal y debe comprobarse si se repite la auditoría en otra fecha.

## Casos y evidencias

- AG-85 y AG-91. Probar Resumen, Administración, Productos, filtros, navegación atrás, vacíos y el formulario de alta en claro y oscuro con texto al 100 % y al 130 %. Anotar los valores de partida y restaurarlos.
- AG-98. Comprobar menú, categoría activa, filtros a la derecha, ficha, popover de CUP, carrito, avisos y direcciones. Usar cuentas de prueba autorizadas para cambios.
- AG-95. Comprobar preferencia Wi-Fi, datos y descarga desactivada, arranque posterior, pérdida de red y reversión con manifiestos de prueba firmados.
- AG-99. Ensayar mínimo APK y mínimo OTA por separado, Atrás, nuevo arranque sin red, reintento y retirada. Verificar que la otra app sigue disponible.
- El canal de actualizaciones está aislado. La API comercial sigue en producción. No crear pedidos ni cambiar stock real. Conservar capturas privadas y registrar resultados por aplicación y versión en el tablero.
