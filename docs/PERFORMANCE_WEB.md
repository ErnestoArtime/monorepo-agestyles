# AG-310 · Línea base web de Tienda y Negocio

Complementa AG-308: mide los **exports Expo reales**, no el Catálogo Next.js retirado.
Este instrumento no publica nada ni utiliza producción. No confundir capturas y mediciones de
un servidor de prueba con valores de la web publicada.

## Preparación reproducible (laboratorio exclusivo)

1. Desde un checkout limpio, registrar `git rev-parse HEAD`, Node/pnpm y el entorno.
   Usar `pnpm install --frozen-lockfile`; arrancar y poblar el laboratorio privado descrito
   en [mercur-lab.md](mercur-lab.md) con una revisión identificada del seed y datos ficticios.
   Nunca ejecutar los scripts de compra/stock contra producción. No reutilizar volúmenes,
   credenciales, sesiones ni copias con datos personales de producción.
2. Exportar Buyer y Business con variables públicas apuntando a la API/gateway local,
   las mismas funcionalidades habilitadas y el mismo seed para ambos commits.
   Servir los exports como las webs de distribución, con resolución SPA de rutas internas
   e imágenes de prueba locales. Confirmar que no apuntan a una API pública.
3. En un entorno desechable con Playwright y Chromium ya disponibles (sin modificar
   dependencias del monorepo), preparar las sesiones sintéticas de Negocio mediante
   inicio de sesión normal y exportar su `storageState` **solo a una carpeta temporal
   privada**. Identificar qué rutas muestran contenido poblado. Una pantalla de acceso
   no cuenta como una medición de Productos.
4. Crear el JSON de configuración local. El siguiente ejemplo es ilustrativo: sustituir
   los puertos, la SHA y **el nombre de prueba realmente visible** (el criterio no debe
   ser un loader, título genérico ni texto que aparezca en la pantalla de acceso).
   Los IDs de producto y sesiones dependerán del seed.

```json
{
  "synthetic": true,
  "sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "fixtureRevision": "seed-sintetico-v1",
  "repeats": 5,
  "allowedOrigins": ["http://127.0.0.1:19081"],
  "scenarios": [
    {
      "id": "tienda-inicio",
      "app": "tienda",
      "origin": "http://127.0.0.1:18081",
      "path": "/",
      "readyText": "NOMBRE EXACTO DEL PRODUCTO SINTÉTICO VISIBLE"
    },
    {
      "id": "negocio-productos",
      "app": "negocio",
      "origin": "http://127.0.0.1:18082",
      "path": "/products",
      "readyText": "NOMBRE EXACTO DEL PRODUCTO SINTÉTICO VISIBLE",
      "storageState": "/tmp/age-lab/synthetic-seller.json"
    }
  ]
}
```

Añadir ficha, búsqueda, categoría, carrito y pedidos en Tienda; resumen, inventario,
productos, pedidos y pantallas de Administración en Negocio. Comprobar la ruta exportada
y el texto de contenido real a cada tamaño. Mantener las rutas auténticas de los
componentes Expo, no reproducirlas en una página HTML artificial.

```sh
node --test tools/performance/web-browser.test.mjs
AG_PLAYWRIGHT_MODULE=/ruta/al/modulo/playwright AG_CHROMIUM_PATH=/ruta/chromium \
  node tools/performance/web-browser.mjs /tmp/age-lab/scenarios.json /tmp/age-lab/resultados/base
```

Si Playwright está disponible vía la resolución normal de Node y su Chromium está
instalado, no hace falta proporcionar las dos variables. Usar una máquina/runner
aislado con recursos y versión de navegador constantes. No ejecutar estrés en el VPS.

## Resultados y alcance

- Secuencial, viewport 360×800 y 768×1024 táctiles, 1440×900 escritorio, temas
  claro/oscuro; 5 repeticiones recomendadas. Contexto limpio (o sesión sintética
  preparada) y segundo recorrido en el mismo contexto.
- Tiempo de navegación hasta texto visible, bytes codificados y peticiones hasta ese
  punto, heap JS, DOMContentLoaded, responseStart, LCP **observado hasta la captura**
  y desbordamiento horizontal. No equivale a RSS, INP ni LCP de sesión completa.
- Capturas PNG y trazas Playwright ZIP en el primer par de recorridos, JSON con
  SHA, revisión del seed, entorno, versión, muestras, fallos y p50/p95 por grupo.
  Trazas y capturas pueden contener datos de la sesión: **solo datos ficticios**.
- Rechaza orígenes remotos y páginas que redirijan a otra ruta; bloquea tráfico no
  autorizado, service workers y WebSocket cuando la versión de Playwright lo soporta.
  Además ejecutar en entorno de red aislada. No se aceptan escenarios con datos reales.
- La interceptación desactiva la caché HTTP de Playwright. El recorrido caliente mide
  contexto reutilizado, **no caché HTTP caliente**. El perfil no mide red lenta ni gestos
  ni consumo total de navegador; esos escenarios deben añadirse en otro instrumento
  aislado antes de reclamar esos resultados.
- Una sola muestra no acredita mejora. Ejecutar la misma matriz para ambas SHA,
  mismo equipo, datos y configuración; no mezclar resultados si cambia el entorno.
  Si una ruta falla, el informe no es válido para aprobar mejora. Revisar trazas y
  capturas y mantener regresión comercial cero; no aceptar una mejora menor al ruido.
- El test unitario comprueba validación local y percentiles. En la nube de Dot
  el binario Chromium no estaba instalado (el lanzador apunta a un directorio vacío);
  por eso aún falta ejecutar la matriz real de Tienda/Negocio y obtener la línea base.
  No se declara rendimiento ni capturas reales en esta entrega.

Los datos históricos de Lighthouse sobre Catálogo y la comparación de bundles AG-279
son referencias separadas, no esta línea base.
