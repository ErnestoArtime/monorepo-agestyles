# AG-313 · Ejecución manual de la línea base Expo en un runner aislado

Complementa [AG-310](PERFORMANCE_WEB.md). Este procedimiento aún no se ejecutó de
punta a punta: el entorno de Dot carece de Docker/checkout completo y Chromium
ejecutable. No se afirma que exista línea base de Tienda/Negocio. Se ha comprobado
localmente la generación de medios sintéticos, no su aplicación a PostgreSQL.

## Decisión de CI

El CI actual ya construye una imagen API local, migra/siembra PostgreSQL efímero y
ejecuta las comprobaciones comerciales. Sin embargo, detiene la API antes de
exportar Expo a `ci.invalid`. Esos exports no sirven para medir la carga real de
catálogo ni sesión de Negocio. Lighthouse vigente mide otro producto (Next.js).

La siguiente implementación de workflow debe ser **manual únicamente** (`workflow_dispatch`,
input `sha`, `repeats` acotado, concurrency de un runner), sin publicación de imagen,
APK ni OTA. Construir API una sola vez y exportar cada app una sola vez por SHA.
No agregar el navegador al gate de cada push. Conservar el job normal y sus pruebas.
La alternativa ligera es añadir al CI actual un paso condicionado exclusivamente a
dispatch manual, inmediatamente tras un seed de referencia, antes de pruebas que
mutan tarifas, existencias y pedidos; no mezclar fixtures comerciales ni repetir
exports e imagen. Elegirlo solo después de ejecutar este procedimiento.

## 1. Runner desechable y servicios reales

Ejecutar en runner Linux nuevo y exclusivo (nunca en el VPS o un checkout de
producción). Obtener la SHA exacta, instalar Node del repo y pnpm 10.34.9 con frozen
lockfile, y usar las mismas imágenes por digest que CI. No cargar .env de producción,
tokens reales, cuentas reales ni bases copiadas de producción.

```bash
set -euo pipefail
umask 077
SHA="$(git rev-parse HEAD)"
WORK="$(mktemp -d)"
export AGESTYLES_CI_DISPOSABLE=true
export DATABASE_URL='postgres://agestyles_lab:0123456789abcdef@127.0.0.1:15472/agestyles_mercur_lab'
export REDIS_URL='redis://127.0.0.1:16392'
export JWT_SECRET="$(openssl rand -hex 32)"
export COOKIE_SECRET="$(openssl rand -hex 32)"
export AGESTYLES_LAB_SEEDED_PASSWORD="$(openssl rand -hex 20)"
export EXPO_NO_TELEMETRY=1
corepack pnpm install --frozen-lockfile

PG_IMAGE='public.ecr.aws/docker/library/postgres@sha256:af0fdbc877fc571fd90e131fc083cd84b6ab35e2123a34192592c016cffb8428'
REDIS_IMAGE='public.ecr.aws/docker/library/redis@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe'
docker run -d --rm --name ag313-postgres -p 127.0.0.1:15472:5432 \
  -e POSTGRES_USER=agestyles_lab -e POSTGRES_PASSWORD=0123456789abcdef \
  -e POSTGRES_DB=agestyles_mercur_lab "$PG_IMAGE"
docker run -d --rm --name ag313-redis -p 127.0.0.1:16392:6379 "$REDIS_IMAGE"
for i in $(seq 1 60); do
  docker exec ag313-postgres pg_isready -U agestyles_lab -d agestyles_mercur_lab && break
  sleep 1
done
docker exec ag313-postgres pg_isready -U agestyles_lab -d agestyles_mercur_lab
docker exec ag313-redis redis-cli ping

printf 'DATABASE_URL=%s\nREDIS_URL=%s\nJWT_SECRET=%s\nCOOKIE_SECRET=%s\n' \
  "$DATABASE_URL" "$REDIS_URL" "$JWT_SECRET" "$COOKIE_SECRET" > "$WORK/build.env"
docker buildx build --load --secret id=lab_env,src="$WORK/build.env" \
  -t agestyles/commerce-api:ag313 -f apps/commerce-api/Dockerfile.public .
docker run --rm --network host --env DATABASE_URL --env REDIS_URL \
  --env JWT_SECRET --env COOKIE_SECRET agestyles/commerce-api:ag313 pnpm migrate
docker run --rm --network host --env DATABASE_URL --env REDIS_URL \
  --env JWT_SECRET --env COOKIE_SECRET --env AGESTYLES_LAB_SEEDED_PASSWORD \
  agestyles/commerce-api:ag313 pnpm seed
```

El seed crea tres tiendas demo con productos y ofertas. No es necesario añadir las
tiendas de verificación de permisos para una línea base simple de propietario.
Añadirlas como escenario distinto si se necesita multi-tienda; ejecutar sus
precondiciones exactas del CI y registrar otra revisión del fixture.

## 2. Imágenes del seed sin red

El seed normal contiene URLs jsDelivr (producto), DiceBear (logo), Picsum (banner).
AG-310 bloqueará su descarga; no abrir esos dominios ni aceptar capturas sin imágenes.
El nuevo script **no cambia el seed normal ni se conecta a una BD**: genera PNG locales
sintéticos (800×800 para productos, 128×128 logo, 1200×320 banner), manifiesto SHA-256
y un SQL explícito de laboratorio que reemplaza exclusivamente los valores exactos
del seed; valida base/rol y aborta toda la transacción si faltan imágenes o vendedores.

```bash
python3 tools/performance/web-fixture.py \
  --seed apps/commerce-api/src/scripts/seed.ts --output "$WORK/fixture" --synthetic
sha256sum "$WORK/fixture/manifest.json"
# Verificar las tablas vigentes de la imagen migrada, detenerse si difieren.
docker exec ag313-postgres psql -U agestyles_lab -d agestyles_mercur_lab \
  -v ON_ERROR_STOP=1 -c '\d product' -c '\d image' -c '\d seller'
# Solo después de comprobar thumbnail / url / logo / banner y DB efímera:
docker exec -i ag313-postgres psql -U agestyles_lab -d agestyles_mercur_lab \
  -v ON_ERROR_STOP=1 < "$WORK/fixture/lab-only.sql"
python3 -m http.server 18084 --bind 127.0.0.1 --directory "$WORK/fixture/media" \
  > "$WORK/media.log" 2>&1 &
MEDIA_PID=$!
```

Prueba hecha: seed actual, 14 imágenes de producto + 6 de tres vendedores (20
archivos), 1.707.191 bytes, dos generaciones byte a byte iguales; dimensiones y hashes
comprobados. SHA-256 del manifiesto de esta prueba:
`01b66e99b11ed49e26a9f5f66fe9d49cdb134955bff1710768a05dd227134eed`.
Los dibujos no son fotos comerciales; medir compresión original/WebP y variantes de
resolución con un fixture propio separado si se necesita atribuir una mejora a esa
tecnología. El SQL no se ejecutó durante esta revisión; si el esquema vigente difiere,
corregir el fixture antes de iniciar API, nunca forzar su ejecución.

## 3. API, pasarelas y exports

```bash
export EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY="$(
  docker exec ag313-postgres psql -U agestyles_lab -d agestyles_mercur_lab \
    --tuples-only --no-align \
    -c "SELECT token FROM api_key WHERE type = 'publishable' AND revoked_at IS NULL ORDER BY created_at LIMIT 1"
)"
[[ "$EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY" =~ ^pk_[a-zA-Z0-9]+$ ]]
docker run -d --rm --network host --name ag313-api \
  --env DATABASE_URL --env REDIS_URL --env JWT_SECRET --env COOKIE_SECRET \
  --env AGESTYLES_EXPO_API_URL=http://127.0.0.1:19290/--/api/v2 \
  --env AGESTYLES_NOTIFICATIONS_QUIET_HOURS=off \
  --env AGESTYLES_STOCK_ALERTS=off agestyles/commerce-api:ag313
for i in $(seq 1 90); do curl -fsS http://127.0.0.1:19081/health && break; sleep 2; done
curl -fsS http://127.0.0.1:19081/health

GATEWAY_PREFIX="" GATEWAY_PORT=19182 UPSTREAM_PORT=19081 \
  ALLOWED_ORIGINS=http://127.0.0.1:18083,http://127.0.0.1:18085 \
  node tools/scripts/buyer-lab-gateway.mjs > "$WORK/buyer-gateway.log" 2>&1 &
BUYER_PID=$!
GATEWAY_PREFIX=/negocio GATEWAY_PORT=19183 UPSTREAM_PORT=19081 \
  ALLOWED_ORIGINS=http://127.0.0.1:18085 \
  node tools/scripts/seller-lab-gateway.mjs > "$WORK/seller-gateway.log" 2>&1 &
SELLER_PID=$!
GATEWAY_PREFIX=/admin-app GATEWAY_PORT=19188 UPSTREAM_PORT=19081 \
  ALLOWED_ORIGINS=http://127.0.0.1:18085 \
  node tools/scripts/admin-gateway.mjs > "$WORK/admin-gateway.log" 2>&1 &
ADMIN_PID=$!

# Usar checkout desechable, .env creado solo para el export.
printf 'BUYER_WEB_MEDUSA_URL=http://127.0.0.1:19182\nBUYER_WEB_MEDUSA_PUBLISHABLE_API_KEY=%s\nEXPO_PUBLIC_BUYER_CHAT_ENABLED=false\n' \
  "$EXPO_PUBLIC_MEDUSA_PUBLISHABLE_API_KEY" > .env.buyer-web
corepack pnpm lab:web:build:public

BUSINESS_WEB_MEDUSA_URL=http://127.0.0.1:19183/negocio \
BUSINESS_WEB_BUYER_MEDUSA_URL=http://127.0.0.1:19182 \
EXPO_PUBLIC_ADMIN_MEDUSA_URL=http://127.0.0.1:19188/admin-app \
EXPO_PUBLIC_STORE_WEB_URL=http://127.0.0.1:18083 \
EXPO_PUBLIC_BUYER_CHAT_ENABLED=false \
  node tools/scripts/build-business-web.mjs

# Elegir y fijar el mismo digest Nginx del runtime web en las dos ejecuciones.
# NGINX_IMAGE debe soportar add_header_inherit (el mismo runtime que usa el repo).
: "${NGINX_IMAGE:?Set pinned compatible nginx image}"
docker run -d --rm --name ag313-tienda -p 127.0.0.1:18083:80 \
  -v "$PWD/apps/buyer-app/dist:/usr/share/nginx/html:ro" \
  -v "$PWD/apps/buyer-app/nginx.conf:/etc/nginx/conf.d/default.conf:ro" "$NGINX_IMAGE"
docker run -d --rm --name ag313-negocio -p 127.0.0.1:18085:80 \
  -v "$PWD/apps/business-app/dist:/usr/share/nginx/html:ro" \
  -v "$PWD/apps/business-app/nginx.conf:/etc/nginx/conf.d/default.conf:ro" "$NGINX_IMAGE"
curl -fsS http://127.0.0.1:18083/healthz
curl -fsS http://127.0.0.1:18085/healthz
curl -fsS http://127.0.0.1:18085/products >/dev/null
```

No probar rutas de enlaces compartidos `/productos/*` y `/tiendas/*` sin levantar
también el servicio local `agestyles-catalog-links`: el Nginx Buyer redirigiría
externamente a Catálogo si no está disponible. La ruta in-app de ficha debe salir
de la navegación auténtica y confirmarse en cada export. No seguir la redirección.

## 4. Sesión ficticia, navegador y medición

Instalar un Playwright **fijado** fuera de proyecto para el runner (por ejemplo una
carpeta bajo `$WORK`), con Chrome Chromium headless de esa versión; registrar ambos
números y repetirlos en antes/después. No modificar package.json ni lockfile. Si el
runner no tiene navegador, detenerse. Usar ejecución con red saliente bloqueada
durante medición, incluyendo el navegador; no basta la interceptación del harness.

Preparar sesión por UI, nunca fabricar tokens. El código de Negocio
`apps/business-app/app/index.tsx` confirma etiquetas **Correo del equipo**,
**Contraseña**, botón **Continuar**, y tienda **Sole Society** del seed. En un script
Playwright temporal, sin trace/screenshot durante login, usar:

```js
await page.goto("http://127.0.0.1:18085/");
await page.getByLabel("Correo del equipo", { exact: true }).fill("seller@mercur.dev");
await page.getByLabel("Contraseña", { exact: true }).fill(process.env.AGESTYLES_LAB_SEEDED_PASSWORD);
await page.getByRole("button", { name: "Continuar", exact: true }).click();
// Si el selector de tiendas aparece, escoger Sole Society; una única tienda abre automáticamente.
// Confirmar vendedor y una tarjeta real en /products antes de exportar storageState.
await context.storageState({ path: process.env.SYNTHETIC_SELLER_STATE });
```

El context de login también debe restringir orígenes a los cinco locales y los dos
sitios. Confirmar que el estado privado vuelve a abrir /products tras crear un
contexto nuevo; si el sistema usa otra clase de almacenamiento o sesión, ajustar
la preparación de sesión sin alterar la app ni falsear el readyText.

Crear configuración según AG-310: `sha=$SHA`, hash del manifest en fixtureRevision,
orígenes locales explícitos `18083`, `18085`, `18084`, `19182`, `19183`, `19188`.
La portada puede tener bloques configurables: escoger con el primer recorrido un
nombre sintético visible en ambos SHA. En Negocio /products seleccionar un producto
real visible de Sole Society; no usar “Productos” como condición de éxito. Incluir
estado de sesión privado únicamente para Negocio. Repetir primero una vez por
viewport/tema/ruta, comprobar 24 muestras para dos rutas y cero fallos; después
un único lote de 5 repeticiones (60 pares por dos rutas en 3 vistas × 2 temas).
No guardar el estado de sesión como artefacto. Limitar la primera matriz a portada
y productos; añadir ficha, búsqueda, carrito, inventario y pedidos una vez reproducido
el piloto, con fixtures comerciales y condiciones de autenticación específicas.

```bash
AG_PLAYWRIGHT_MODULE=/ruta/temporal/a/playwright AG_CHROMIUM_PATH=/ruta/chromium \
  node tools/performance/web-browser.mjs "$WORK/scenarios.json" "$WORK/resultados/$SHA"
```

Subir por `actions/upload-artifact@v4` **solo** `resultados/$SHA/report.json`,
capturas y trazas con sesión ficticia, manifiesto de imágenes y registro de versiones;
no subir `build.env`, `.env.buyer-web`, estado privado ni logs indiscriminados.
`retention-days: 7` y límite de tamaño; si la matriz falla conservar diagnóstico
sintético y no declarar éxito. Si un servicio devuelve 429, reducir ritmo o aislar
grupos, no quitar los límites del gateway. Desactivar telemetría y proveedores
externos en laboratorio; petición externa bloqueada invalida la corrida.

Finalizar siempre (trap en script manual o pasos `if: always()`): detener los
procesos propios `MEDIA_PID BUYER_PID SELLER_PID ADMIN_PID` y contenedores
`ag313-tienda ag313-negocio ag313-api ag313-redis ag313-postgres`, nunca ejecutar
prune o parar otros servicios. En runner desechable no queda un despliegue.

## Criterio de salida

El primer workflow manual se habilita **después** de probar estos pasos y guardar
el primer informe real. No confundir la prueba de fixture o del instrumento con una
medición de las apps. Usar el mismo runner/clase CPU/mem, browser, seed, media hash,
versiones y configuración para comparar; si varían, repetir referencia. No lanzar
compilaciones adicionales por cada cambio de documentación.
