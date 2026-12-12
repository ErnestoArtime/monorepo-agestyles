# AG-95 · Cambiar las apps sin compilar una APK nueva

Estado al 12 dic 2026: **entrega A en curso**. La propuesta original del 11 dic describe la situación inicial. Consulta el [piloto privado y las pruebas](./AG-95-piloto.md) para el estado operativo.

## Qué queremos

Hoy cualquier cambio en Tienda o Negocio (un color, un texto, una pantalla, un botón como el de
AG-38) obliga a compilar la APK (entre 15 y 60 minutos en el VPS), publicarla y que cada persona
la descargue e instale. Queremos que los cambios de pantallas, estilos y lógica lleguen solos a
las apps ya instaladas. La APK nueva queda solo para lo que de verdad es nativo.

## Situación actual (comprobada en el código)

- Expo SDK 54, React Native 0.81.5, Expo Router, en las dos apps.
- **No está instalado `expo-updates`.** `app.json` no tiene `updates` ni `runtimeVersion`, así que
  la APK lleva el JavaScript dentro y no puede recibir otro.
- El tema es estático: `@agestyles/design-tokens` exporta constantes y unos 50 componentes leen
  `Colors[esquema]` directamente.
- La web de Tienda ya se actualiza sola al desplegar. Es la misma base de código, así que todo lo
  que se mueva al servidor sirve también para la web.

## Estrategia en tres capas

### Capa 1 · Actualizaciones del JavaScript por internet (OTA) — la que más resuelve

Con `expo-updates`, la app pregunta a un servidor al arrancar si hay un paquete JavaScript nuevo
para su versión nativa. Si lo hay, lo descarga y lo usa en el siguiente arranque. Cubre la mayor
parte de los cambios: pantallas, estilos, textos, flujos, llamadas a la API y arreglos de errores.

- **Servidor propio en el VPS, no EAS Update.** Expo publica el protocolo y un servidor de ejemplo
  (`custom-expo-updates-server`). Lo serviríamos bajo `eav-labs.com`, igual que la API.
  Motivos:
  - los servicios de Expo pueden no estar disponibles desde Cuba;
  - no dependemos de un plan de pago ni de límites de usuarios;
  - controlamos la caché y el tamaño, porque la conexión en Cuba es cara y lenta.
- **`runtimeVersion` con la política `fingerprint`.** Expo calcula una huella de todo lo nativo.
  Una actualización solo llega a las APK con la misma huella, así que nunca se carga un JavaScript
  que necesite un módulo nativo que esa APK no tiene. Cuando la huella cambia, hace falta APK
  nueva, y el sistema lo detecta solo.
- **Firma de código** (`expo-updates codesigning`). La app solo acepta paquetes firmados con
  nuestra clave, que vive fuera del repo como las de las APK. Sin firma, quien controlase el
  servidor podría meter código en todos los teléfonos.
- **Canales** `piloto` y `produccion`:
  - se publica primero en `piloto` (nuestras cuentas y el emulador) y después se promueve el mismo
    paquete a `produccion`;
  - la vuelta atrás es republicar el paquete anterior.
- **Comportamiento en el teléfono:**
  - buscar al arrancar con un tiempo de espera corto, para no bloquear la app si no hay red;
  - aplicar en el siguiente arranque;
  - en Ajustes, «Buscar actualizaciones» y la versión del paquete en uso, que sirve para soporte.
- **Publicar** sería un script en `tools/scripts`:
  1. `expo export` de la plataforma Android con la configuración de producción;
  2. firma;
  3. subida al servidor;
  4. registro en el handoff.

  Unos minutos, sin Gradle.
- **Coste:** una última APK de cada app con `expo-updates` (una vez), el servidor (un servicio
  pequeño más estático en disco) y el script.

### Capa 2 · Configuración remota: tema, textos y módulos desde la API

Para lo que conviene cambiar sin publicar código, la API serviría una configuración versionada:

- **Tema:**
  - colores de acción, fondos y radios, dentro de lo que permiten los tokens;
  - la app los usaría con valores por defecto embebidos, así que funciona sin red o con una
    respuesta mala.
- **Textos y avisos:** banners de portada, avisos de la fase piloto y textos legales cortos.
- **Interruptores de funciones** por plataforma o por tienda: por ejemplo, encender «Buscar datos
  en internet» solo para unas tiendas, o apagar una función que falla sin esperar a un arreglo.
- **Versión nativa mínima:**
  - si la APK instalada es más antigua de lo necesario, la app muestra «Actualiza la app» con el
    enlace al alias `agestyles-latest.apk`, el mismo que ya usa la web desde el 11 dic;
  - así los cambios nativos se distribuyen con un aviso dentro de la app.

Requisitos:
- **Tema dinámico en todos los componentes:** pasar de `Colors[esquema]` a un `useTheme()` con
  proveedor. Son unos 50 archivos, que se pueden migrar por partes.
- **Contraste:** validar el contraste AA en el servidor antes de aceptar un tema, para que un
  cambio remoto no rompa la legibilidad.
- **Quién la cambia:** solo la administración, desde el panel, con historial y vuelta atrás.

### Capa 3 · Pantallas armadas desde el servidor (solo donde compense)

La portada de Tienda y los bloques de promoción podrían describirse como una lista de bloques
(«carrusel de tiendas», «categorías», «banner») que la app ya sabe pintar. Así se cambia el orden
y el contenido de la portada sin tocar código. No lo recomiendo para formularios ni para flujos
como el pago o el alta de productos: ahí la OTA es más segura y más fácil de probar.

## Lo que seguirá necesitando APK nueva

- Añadir o actualizar módulos nativos: cámara, notificaciones, ubicación, pagos, cualquier
  librería con código Android.
- Subir de versión Expo SDK o React Native.
- Permisos nuevos de Android, icono, pantalla de inicio, nombre de la app y `app.json` de plugins.
- Firebase (`google-services.json`), paquete, firma y `versionCode`.
- Cambios de la propia configuración de `expo-updates` (URL, certificado, canal por defecto).

La huella de `fingerprint` detecta todo esto: el script de publicación OTA avisará de que hace
falta APK nueva.

## Orden propuesto

| Fase | Qué | Resultado | Esfuerzo aproximado |
|---|---|---|---|
| 1 | Servidor OTA en el VPS, `expo-updates` en las dos apps, firma, canales, script de publicación y una APK de cada app | A partir de aquí, cambios de JS y estilos sin APK | 2–3 días + 2 compilaciones |
| 2 | Configuración remota mínima: versión nativa mínima con aviso «Actualiza la app» e interruptores de funciones | Control desde el servidor y salida ordenada de cambios nativos | 1–2 días |
| 3 | `useTheme()` y tema remoto validado | Estilos cambiables desde administración | 2–4 días, por partes |
| 4 | Portada de Tienda por bloques (opcional) | Portada editable sin código | según alcance |

## Riesgos y cómo se cubren

- **Un paquete roto deja la app en blanco.** `expo-updates` vuelve solo al paquete embebido si el
  nuevo falla al arrancar. Además, primero se publica en `piloto`.
- **Datos móviles en Cuba.** El paquete actual pesa unos 4 MB; solo se descargan los recursos que
  cambian, y se puede limitar a wifi o a una búsqueda por día.
- **Código malicioso.** Firma de código obligatoria y clave fuera del repo y del servidor de
  actualizaciones.
- **Versiones mezcladas entre teléfonos.** La app muestra la versión del paquete en uso, la API
  sigue siendo compatible con la anterior y el handoff registra cada publicación.
- **Google Play, si algún día se publica ahí.** Sus normas permiten actualizar JavaScript por OTA
  mientras no cambie el propósito de la app. Hoy distribuimos APK directamente, así que no aplica.

## Decisiones que necesito de Ernesto

1. ¿Servidor OTA propio en el VPS (recomendado) o EAS Update de Expo?
2. ¿Empezamos por la fase 1 sola y medimos, o fases 1 y 2 juntas?
3. ¿Las actualizaciones se aplican en el siguiente arranque (recomendado) o al momento con aviso?
