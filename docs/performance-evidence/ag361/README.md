# AG-361 · Procedencia de precios en Inventario legado

Corrección independiente de AG359, que sigue en laboratorio y no alimenta esta pantalla.
La respuesta privada `/vendor/agestyles/discounts` puede fallar mientras existencias siguen
disponibles. Antes se convertía el fallo a ofertas vacías, se mantenía el filtro de precio y
se habilitaba Excel con columnas de precio en blanco. Era imposible distinguir indisponibilidad
de ausencia verificada; podía aparentar cero coincidencias.

- La vista solo usa precios de una respuesta válida de la tienda/miembro/permiso vigentes. Un array
  vacío recibido es distinto de ausencia de respuesta; 0 es un precio válido y null ausencia
  según el contrato privado existente. Una respuesta malformada o variantes duplicadas no
  autorizan valoraciones.
- Durante consulta o fallo no se muestran valoración ni unidades supuestamente sin precio; el
  filtro de precio existente se conserva, aparece explícitamente «no aplicado», no restringe
  existencias y bloquea exportar esa selección. Quitar únicamente el filtro permite exportar
  existencias sin precios tras fallo; reintentar recupera el filtro cuando la fuente se verifica.
- Exportar sin precios es una acción y nombre de archivo explícitos, con 14 columnas (sin campos
  privados de precio/valor). La exportación con respuesta válida mantiene 16 columnas y cero
  numérico, ausencia en blanco. Carga y stock parcial bloquean exportación; no se modifica stock.
- No amplía permisos, no añade llamadas ni dependencias. No cambia el contrato de paginación
  del endpoint legado: no se asume completitud independiente de la fuente privada existente.
  La primera carga y cambios de contexto siguen usando la generación de lectura existente.
- Fixture de dos registros, precio cero/ausente, misma ubicación y stock físico 3+3; prueba
  política, recuperación, roles/contexto y Excel real. Browser/Android físico no probados.

## Siguiente: optimización de paginación (no activada)

AG356 prueba que serialización compacta baja bytes internos, no coste global al buscar;
AG359 verifica contrato HTTP pero sigue recalculando hechos y revisión O(n).
Antes de usarlo en UI hay que separar hecho comercial exacto de hidratación de página:
scoping por seller/member/roles y relaciones nativas verificadas, una única instantánea
transaccional para filtros/aggregate/page/export. Para búsqueda, no trasladar sin más el
normalizador JS de SKU/talla/Unicode y el desempate español a SQL. Solo pushdown de predicados
que demuestren igualdad y conservan precedencia de atributos/nombre/variante, unknown ≠ 0,
precio ausente/0/fallo y máscaras, antes de cualquier faceta y paginación de grupos completos.
La revisión causal sigue cubriendo todos los datos que cambian el resultado, no solo IDs de
página. Evaluar una revisión transaccional que abarque TODAS las escrituras relevantes o
comparar digest compacto; sin fuente causal probada no hay snapshot persistente/cache.
Medir consulta amplia/selectiva/ajena, facetas/totales/Excel y cambios de roles/stock/precio en
fixtures PostgreSQL 300/1k con dos tiendas, comparar primera carga y búsqueda repetida,
CPU/SQL/round trips/bytes/HTTP completos y p95. Si no hay paridad y beneficio real, continuar
con la vista existente. No migración, endpoint público, despliegue ni OTA.

## Exact integration and verification

AG361 committed separately as `181c7f82`, then atomic fast-forward to combined exact `8346da1640267be7e135a12d389420c70705b71a`; six candidate blobs read back unchanged. Local Node 3/3 policy/fixture tests, strict helper TypeScript 0, TSX transpile diagnostics 0 and Prettier passed. Local environment lacked fflate, so the fourth actual workbook test was deferred to the normal CI rather than substituted.

[CI 53319389822](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53319389822): `@agestyles/business-app:test` succeeded, test script `node --test test/*.test.mjs` includes AG361 fixture and real workbook; all 22 targets ran with 0/22 cache hits. Nx suppressed individual successful test output, so no independent per-test log count claimed. Mandatory typecheck, lint, Prettier and business web export passed. The aggregate workflow failed solely unrelated optional AG364 USD/native probes; AG359/355/363 actual gates passed. [Evidence](../ag359/ci-retry.txt).

No actual browser or physical Android verification, production deployment or OTA. Legacy UI correction is integrated, not published; paginated lab backend remains disabled for users.
