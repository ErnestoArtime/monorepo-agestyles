# AG-308 · Banco de medición de rendimiento (fase 0)

No es un resultado de rendimiento de AgeStyles. El instrumento permite guardar observaciones reproducibles y compararlas después; no cambia ninguna funcionalidad, despliegue ni dependencia. El primer hito de la reforma es **medir antes de modificar**.

## Protocolo

1. Fijar SHA limpio, lockfile, Node/PNPM, imágenes Docker, hardware, límites de CPU y memoria, versión del navegador y sistema/dispositivo. Guardar commit exacto y copia del fixture sintético. Registrar diferencias si no se puede recrear el mismo entorno.
2. Usar únicamente el laboratorio privado, PostgreSQL y Redis desechables, con datos inventados. Nunca apuntar a producción, ni siquiera mediante túneles o proxy local. No usar credenciales reales.
3. Preparar fixtures repetibles de 1 000 y 10 000 productos, dos vendedores, dos regiones, variantes con disponibilidad y sin existencias. No alterar los datos entre base y candidato. Primero medir pequeño, después escalar solo en un runner dedicado (no VPS compartido).
4. Separar primera petición de un servicio recién iniciado, caché fría de aplicación (reinicio controlado), caché caliente y caché del navegador. Reiniciar explícitamente y repetir la secuencia completa al menos cinco veces si se necesita una distribución fría; la primera observación que registra el banco por sí sola **no prueba** que la caché esté fría. Medir con procesos y compilaciones de distribución, no servidor dev.
5. Guardar al menos 20 muestras calientes por ruta, calentamiento y orden idénticos. No descartar fallos o lentitud. Un fallo invalida la ejecución (sale distinto de cero, no emite un resultado parcial como éxito).
6. Repetir candidato con idénticos datos/configuración. La salida JSON conserva muestras y estadísticos de cada ruta. No comparar si cambia fixture, hardware, perfil, caché, codificación, versión del runtime o carga del entorno. El rango p95 se calcula por rango más próximo; la mediana sirve de centro. Comparar distribución, no solo medias.
7. Ejecutar `pnpm test`, lint, formato, typecheck, smoke HTTP/PostgreSQL y exports en CI sobre SHA exacto. No aceptar mejora que degrade integridad, funcionalidad, estabilidad, accesibilidad o seguridad.

## Instrumento sin dependencias

```sh
node --test tools/performance/benchmark.test.mjs
node tools/performance/benchmark.mjs /tmp/ag308-profile.json > /tmp/ag308-baseline.json
```

Ejemplo de configuración (adaptar rutas a servicios locales realmente aislados y arrancados; no es un fixture preparado automáticamente):

```json
{
  "fixture": "catalogo-sintetico-v1-1000-dos-tiendas-dos-regiones",
  "profile": "laboratorio-api-reinicio-secuencial-gzip",
  "samples": 20,
  "routes": [{ "name": "api-health", "url": "http://127.0.0.1:19081/health" }],
  "artifacts": [
    { "name": "tienda-export", "directory": "apps/buyer-app/dist" },
    { "name": "negocio-export", "directory": "apps/business-app/dist" }
  ]
}
```

Se pueden omitir las rutas o los artefactos. No incluir datos personales ni tokens en las URL ni en el nombre de perfil. Solo GET HTTP a 127.0.0.1 con puerto explícito: sin redirecciones, credenciales, datos de respuesta ni llamadas a internet. El operador debe verificar que el servicio local no redirige internamente a producción. El banco mide tiempo de respuesta completo, tiempo hasta las cabeceras, bytes del cuerpo transferido (gzip si el servidor lo devuelve; no es tamaño descomprimido), primera observación, dos calentamientos y muestras secuenciales con reutilización de conexión. No mide concurrencia, tráfico HTTP total, render, FPS ni memoria. El total de un directorio de exportación mide archivos en disco, no descarga inicial. No confundir resultados con Lighthouse o latencia de usuario.

### Capas de medición a completar

- F0a: fixtures de upstream sintéticos con el código real de catálogo (p. ej. `apps/commerce-api/test/storefront-catalog.test.mjs`: paginación/caché), instrumentar número y volumen de peticiones internas. No equiparar ese tiempo al de una BD.
- F0b: HTTP real en laboratorio PostgreSQL/Redis y catálogo sembrado; capturar EXPLAIN (ANALYZE, BUFFERS), recuentos, CPU/RSS y recuperación de caché. No incluir secretos ni datos reales. Reutilizar `lab:up`, `lab:migrate`, `lab:seed`, `lab:api`, `lab:down` según `docs/mercur-lab.md`. Verificar que el entorno y las credenciales son de laboratorio. No correr estrés hasta reservar un runner.
- F0c: Chromium con mismas versiones y perfiles táctil 360, tablet 768, escritorio 1440; claro/oscuro, red lenta, movimiento reducido, caché fría/caliente. Medir LCP, CLS, tiempo hasta acción útil, tareas largas, bytes y capturas. Lighthouse existente de Next no representa Expo Tienda/Negocio; las exportaciones Expo con destino ci.invalid tampoco prueban la latencia real.
- F0d: APK release firmada de prueba, misma versión/dispositivo, arranque frío con proceso detenido y caliente, Perfetto/adb para memoria y jank, interacción y recuperación tras red caída, Android físico y emulador por separado. Una OTA embebida no equivale a OTA descargada.
- F0e: builds, imagen Docker, tiempos de arranque, inodos/disco y RAM por contenedor. Separar tiempo de compilación y tiempo de ejecución; no medir infraestructura bajo carga ajena.

## Inventario de flujos críticos a congelar

- Tienda: arranque/sesión, menú y favoritos, novedades por publicación y agotado→nueva recepción, búsqueda/filtros, tarjetas y variantes, carrusel de producto, cantidad/precio/stock por región, carrito, dirección/Rutas, checkout multivendedor, moneda CUP/USD, pago/comprobante, pedidos y devolución.
- Negocio: cuenta/tienda/roles, catálogo y filtros, borrador/publicación, editor de fotos/arrastre, variantes y familias, inventario/recepciones, ventas y reversión, trazabilidad y comisiones, pedidos/devoluciones, configuración de tiendas/pagos, informes y exportación, IA Studio y Publicador.
- Administración: aislamiento de vendedores/usuarios, onboarding, permisos, corte de red/reintentos, notificaciones, actualización y rollback, recuperación de datos. No activar punto de venta aparcado.
- Preservar temas, navegación, traducciones, lector de pantalla, acciones de retroceso, estados de error y conectividad limitada.

Capturar una captura inicial y final por flujo y resolución, con fixture idéntico y sin información identificativa. Guardar los resultados como artefactos de CI o ficheros bajo directorio privado de laboratorio, nunca incluir mediciones o fotos privadas en Git.

## Criterios de comparación

Objetivos aspiracionales de Ernesto: memoria -70%, tiempo de arranque/carga -90% y rendimiento 3 veces el inicial. Se verifican por escenario, no se declaran sobre todo el sistema. Como referencia, respetar presupuestos existentes de CI y evitar regresiones perceptibles. El instrumento solo aporta la primera capa; perfiles de CPU/RSS, trazas, APK y pruebas de carga se obtienen en siguientes tareas tras una línea base real.

Tabla final requerida: escenario, commit, fixture, entorno, muestras válidas/fallidas, mediana/p95, unidad, cambio porcentual, regresiones, capturas, resultado. Regla: si no existe dato verificable, escribir «no medido», no cero.
