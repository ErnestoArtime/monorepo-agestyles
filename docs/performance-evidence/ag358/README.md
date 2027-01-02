# AG-358 · Productos: contrato HTTP de laboratorio

## Alcance

Se añade un **piloto de laboratorio solamente**, no un cambio de la pantalla ni un endpoint habilitado en producción. Medusa 2.22.3/Mercur 2.4.1, rutas API propias, middleware existente de autenticación y contexto vendedor. No se modifica el core, ninguna dependencia ni datos reales.

- `GET /vendor/agestyles/products/page?region_id=...&limit=...&offset=...&version=...` y filtros validados de AG326.
- `POST /vendor/agestyles/products/export`, body `{region_id,version,query,selection:{mode: "selected"|"filtered"|"catalogue",ids?: string[]}}`; selección/exportación de lectura, no afecta stock/precio/estado.
- Contexto vendedor/member/rights procedente del middleware, no del JSON. Verifica la membresía exacta, región y clave publicable vinculada a un único canal. La membresía se relee antes de responder. Clave/token, detalle SQL y error interno no se devuelven.
- **Primera fase sólo con permisos products + offers + inventory_items de lectura o superiores.** Los roles mixtos fallan 403 antes de tocar el lector combinado legado. El endpoint legado discounts lee precio e inventario juntos; no es seguro reutilizarlo para offers-only. No se considera resuelta su paridad funcional: requiere lector con campos y consultas separados. Un 403, 409, 429, 503 o error de red no es criterio de fallback.
- Default404 en handler: todos los flags explícitos, API loopback exacta y DB postgres host 127.0.0.1/15472/agestyles_mercur_lab. Middleware previo puede devolver 401/403. Flags de CI sólo en ejecución aislada coordinada. Sin caché persistente, sin desactivar JIT global.
- Retorna página completa con campos permitidos, facets, status counts y source version SHA256; reconstruye fuente por request, requiere versión para offset>0 y export, 409 si cambió. El digest cubre datos de filtro/orden, identidad y hechos comerciales/export; descripciones/opciones/miniaturas se hidratan al leer y no son parte del digest AG357. No es snapshot transaccional de todas las consultas Graph/Medusa, ni reemplazo seguro de página de edición. Hace falta invalidación, coherencia de edición y read model paginado antes de producción.
- Límite 1.000 productos compactos y 6.000 ofertas propias, 4MiB por comprobación de fuente/respuesta, ventana observada de 10s después de cada etapa y un único request activo por proceso. Se mantienen los cap/timeout de AG353/357. La lectura Graph/legado sigue siendo O(N), las comprobaciones de memoria no constituyen un límite de asignación previo, y Graph no se cancela al superar el presupuesto. Se mide tiempo, bytes, RSS/heap acumulados (no memoria atribuible por petición); no reclamar ganancia de 10k.

## Verificación

Local: 6/6 Node24 pruebas ejecutando código real de guard/parser con stubs que prohíben lecturas; typecheck Node16/ES2021/strictNullChecks y strict con los sources AG326/331/342/353/357 exactos y declaraciones de límites externos. Prettier 3.10.1 configuración repo. Verificación real pendiente de CI común (no API/DB de producción).

Gate HTTP `verify-product-page-http.ts`: dos propietarios de fixtures multi-store v1, claves/canales/región EUR exactos, páginas 4 filas y facetas/totales estables, comparación con listado legacy, SKU extranjero cero, precio calculado contra /store/offers y export privado exacto, selección/filtrado/catálogo completo, parámetros inválidos, foreign403 y stale409. Único borrador de prueba propio (título UUID y marcador comprobado antes de tocarlo), caída de versión tras crear y eliminar, limpieza por ruta oficial en finally incluso respuesta perdida.

AG359 coordina roles mixtos y borrador stock nativo positivo antes de la limpieza de la fixture AG354/356; no duplicar entradas de stock. La prueba AG355 de roles Android es independiente, aunque comparte CI normal. No se autoriza activación, UI, despliegue u OTA.

## Pendientes explícitos

- Gate HTTP completo, role masks, control de concurrencia de edición y mutación de stock y prueba física. El resultado del piloto sólo habilita una siguiente fase, no una migración.
- Coste completo de lectura de precios a escala (AG357 10.000 sintéticos excluyen Medusa real, ~11,66MB fuente), búsqueda repetida, presión multiusuario e invalidación sin sesiones persistentes no acotadas.
