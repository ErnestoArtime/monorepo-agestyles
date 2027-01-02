# AG-337 · Consentimiento de estadísticas sin superposición

El piloto real AG327 (d5e99d7c, ejecución 53270142305, artefacto 18454712538) mostró el banner fijo por delante de las tarjetas y de la navegación inferior a 360×800. El blob original del componente coincide con el piloto (`7344182edda67b2b915b577154b04ce8d2eeb5ef`).

## Cambio acotado

El banner web de Tienda se mantiene como hermano del Stack en el flujo flex, sin posición fija. El ancho se adapta, las dos decisiones tienen idéntico tamaño, borde, peso y foco; el panel queda desplazable si falta altura, preservando una reserva vertical para la navegación. No hay cierre implícito ni elección predeterminada. Los botones incorporan rol y foco explícito claro/oscuro; el enlace legal conserva su destino. No se añade movimiento. Android nativo sigue sin renderizarlo. No se toca persistencia, política de cookies, eventos propios anónimos, carga de Google Analytics ni arquitectura.

## Medición reproducible

Chromium Headless 141.0.7390.37, Node 24.24.0, React 19.1.0, React Native Web 0.21.4. Se compila y ejecuta el componente original y el candidato **reales**, con las mismas implementaciones de lectura/escritura de consentimiento y cargador GA de Tienda. El almacenamiento se simula con localStorage y el consumidor GA solo incrementa un contador, nunca envía solicitudes. Se reproduce el contenedor flex del Stack con catálogo, barra, formulario y navegación **ficticios**, no las pantallas completas de AgeStyles; incluso a 1440 se conserva la barra inferior para comprobar el escenario conservador. Los colores usados coinciden con los tokens actuales. Ningún usuario, producto, dato operativo o servicio de producción.

| Tamaño   | Alto anterior | Alto candidato | Superposición anterior | Superposición candidata |
| -------- | ------------: | -------------: | ---------------------: | ----------------------: |
| 360×800  |        171 px |         149 px |                  52 px |                    0 px |
| 768×1024 |        150 px |         109 px |                  52 px |                    0 px |
| 1440×900 |        150 px |         109 px |                  52 px |                    0 px |
| 360×400  |        171 px |         149 px |                  52 px |                    0 px |
| 320×240  |        192 px |          48 px |                  52 px |                    0 px |
| 720×360  |        150 px |         109 px |                  52 px |                    0 px |

12 combinaciones tamaño/tema en cada variante (claro movimiento normal, oscuro reducido). Botones de 44 px de alto e iguales dimensiones/estilos. En 320×240 el panel scrollable conserva botones de 44 px: rechazo por foco y Enter, aceptación tras desplazar y clicar. También acepta en los formularios ficticios de login y carrito, sin GA antes de elegir. El rechazo persiste y no habilita GA; aceptación explícita persiste y habilita exactamente una vez el cargador simulado. Sin errores JS observados. El registro bruto está en `results.txt`. Capturas aisladas antes/después separadas de la exportación real; no se versionan binarios.

Para reproducir desde un checkout del commit candidato (sin cambiar lockfile, dependencias o código):

```bash
repo="$(git rev-parse --show-toplevel)"
tmp="$(mktemp -d)"
git -C "$repo" show d5e99d7c:packages/buyer-experience/src/components/cookie-banner.tsx > "$tmp/base.tsx"
cp "$repo/packages/buyer-experience/src/components/cookie-banner.tsx" "$tmp/candidate.tsx"
cp "$repo/packages/buyer-experience/src/components/google-analytics.tsx" "$tmp/google-analytics.tsx"
cp "$repo/packages/buyer-experience/src/lib/analytics-consent.ts" "$tmp/consent.ts"
cp "$repo/docs/performance-evidence/ag337/repro.mjs" "$tmp/run.mjs"
cd "$tmp"
npm install --no-save --ignore-scripts --no-audit --no-fund react@19.1.0 react-dom@19.1.0 react-native-web@0.21.4 esbuild@0.25.12 playwright-core@1.56.1
PLAYWRIGHT_BROWSERS_PATH="$tmp/browsers" node node_modules/playwright-core/cli.js install chromium --only-shell
PLAYWRIGHT_BROWSERS_PATH="$tmp/browsers" node run.mjs
```

Si hay Chromium 141 disponible, también se admite `CHROMIUM_EXECUTABLE=/ruta/al/binario node run.mjs`. No se requiere vídeo. Se generan `base-360.png` y `candidate-360.png` en el directorio temporal.

**Pendiente:** validar en la exportación completa de Tienda (incluido login/carrito reales sin compra, navegación posterior, modales y Negocio modo comprador) en el siguiente piloto A/B, Android Chrome/Safari con área segura y zoom. Las cifras no equivalen a FPS, velocidad ni espacio recuperado en toda la app. Sin despliegue, OTA o cambio de analítica.
