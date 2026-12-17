# AG-136 · Probar la galería de productos en Tienda

Este fixture cambia tres registros **del catálogo sintético del laboratorio**, nunca de producción. Las figuras PNG identificadas como «PRUEBA» son locales, no fotos de vendedores. La primera imagen es la portada.

| Producto de prueba | Vistas | Caso |
| --- | ---: | --- |
| Meridian Twin-Strap Buckle Sandal | 3 | Avanzar, retroceder y comprobar el último índice |
| Meridian Clog Slide | 2 | Otro producto con estado independiente |
| Cloudpeak Golden Slide | 1 | Sin indicador ni controles de galería |

## Preparación

Desde la raíz del repositorio, solo con el laboratorio Mercur desechable inicializado y el catálogo de prueba sembrado:

```sh
AGESTYLES_GALLERY_FIXTURE=isolated pnpm --filter @agestyles/commerce-api exec medusa exec ./src/scripts/seed-lab-product-gallery.ts
```

El comando rechaza bases que no sean `127.0.0.1:15472/agestyles_mercur_lab` y no toca el almacenamiento de archivos comerciales. Es reutilizable: vuelve a crear las mismas figuras e ignora los productos que ya tienen exactamente las mismas URLs y portada. Sirve solo la carpeta que imprime el comando (normalmente `/tmp/agestyles-gallery-fixture-v1`) mediante un servidor de prueba en otra terminal:

```sh
python3 -m http.server 19482 --bind 127.0.0.1 --directory /tmp/agestyles-gallery-fixture-v1
```

Con Commerce API escuchando en `http://127.0.0.1:19081`, carga la clave publicable del **propio laboratorio** en `AGESTYLES_GALLERY_QA_KEY` desde tu configuración local, sin copiarla al repositorio ni a los registros, y ejecuta:

```sh
node apps/commerce-api/scripts/verify-lab-product-gallery.mjs
```

El verificador consulta `/store/products`; comprueba la portada, el número de URLs distintas y que cada archivo local sea un PNG de 512 × 384. No sustituye las pruebas del navegador.

## Interacción en el listado

1. Abre Tienda con `pnpm --filter @agestyles/buyer-app web`, configurada con el mismo laboratorio, y localiza los tres productos.
2. En una vista móvil, desliza las fotos de 1 a 3 y de vuelta. Comprueba que el indicador cambia, el desplazamiento vertical del listado sigue funcionando y el gesto no abre la ficha.
3. En escritorio, prueba los controles con ratón y teclado. Comprueba que tocar el enlace normal sigue abriendo el producto y que el otro carrusel conserva su estado.
4. En el producto de una foto, confirma que no aparecen el indicador ni los controles.

El fixture está pensado para la web de desarrollo de Tienda. En Android desechable, la dirección predeterminada requiere `adb reverse tcp:19482 tcp:19482`; también puede regenerarse con `AGESTYLES_GALLERY_MEDIA_ORIGIN=http://10.0.2.2:19482` en el emulador oficial. Utiliza un entorno de desarrollo que ya permita HTTP local; no cambies la seguridad de las APK públicas. Catálogo en producción aplica CSP de imágenes HTTPS; estas URLs no son una prueba de Catálogo en producción y no se debe modificar su CSP para habilitarlas.

Al terminar, para el servidor de archivos y desecha la base del laboratorio. No uses estas URLs en el catálogo público ni ejecutes el fixture contra los datos del VPS.
