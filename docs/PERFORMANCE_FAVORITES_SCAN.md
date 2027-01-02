# AG-340 · Diagnóstico de carga de favoritos

Diagnóstico, no cambio de aplicación. El filtro debe demostrar su contrato con las versiones fijadas antes de sustituir la exploración del catálogo.

## Reproducción aislada

La ruta real `packages/buyer-experience/src/routes/(drawer)/(tabs)/favorites.tsx` y el proveedor real de favoritos de `58a56b94` se ejecutan con React 19.1.0 / react-test-renderer 19.1.0 / esbuild 0.27.0, usando interfaces de React Native, AsyncStorage y API simuladas. No se instala nada en el monorepo ni se consulta una API real.

```bash
# En un directorio temporal separado del repositorio:
npm install --no-audit --no-fund react@19.1.0 react-test-renderer@19.1.0 esbuild@0.27.0
FIXTURE_SCENARIO=tail node /ruta/al/checkout/tools/performance/favorite-scan-fixture.mjs /ruta/al/checkout /ruta/dependencias-temporales
FIXTURE_SCENARIO=stale node /ruta/al/checkout/tools/performance/favorite-scan-fixture.mjs /ruta/al/checkout /ruta/dependencias-temporales
```

La fixture está anclada al comportamiento legado AG335; es una prueba de reproducción, no un gate de regresión del futuro lector. Con un catálogo sintético de 10.000 artículos y un favorito:

| Caso                                          | Solicitudes mock | Filas de respuesta | Bytes JSON mock | Resultado                                            |
| --------------------------------------------- | ---------------: | -----------------: | --------------: | ---------------------------------------------------- |
| Favorito en la última página                  |              100 |             10.000 |         431.690 | p9999                                                |
| Favorito A ausente, cambio a usuario B con p0 |              101 |             10.100 |         435.808 | Sólo p0; 99 solicitudes A adicionales tras el cambio |

No son bytes reales de red, tiempos del servidor, memoria Android ni FPS. AG344 corrigió posteriormente la cancelación cooperativa; esta reproducción sigue anclada a AG335 para medir el problema original. El escaneo activo del catálogo sigue siendo independiente del filtro candidato.

## Contrato candidato y verificación HTTP

El paquete fijado Mercur 2.4.1 declara `id: string | string[]` en StoreGetProductsParams. El middleware fuerza estado publicado y envuelve precios según región. Esto prueba intención del código del paquete, no comportamiento real del servidor de AgeStyles. Medusa 2.22.3 admite una propiedad de orden explícita en query-config; no garantiza el orden implícito global de conjuntos distintos.

El CI `53274210771` no llegó a consultar el filtro: el seed sólo contenía una moneda al finalizar AG320 y la sonda exigía dos. No es un resultado de capacidad. Para repetir correctamente, `apps/commerce-api/src/scripts/verify-favorite-product-filter.ts` se invoca exclusivamente por el hook opt-in `AGESTYLES_FAVORITE_FILTER_PROBE=true` de `verify-offer-projection-context.ts` durante la fixture exacta AG320: USD temporal, variante A2 con precio base USD40 y EUR49 ya verificados por HTTP. La ejecución AG320 normal no llama a la sonda. Si la sonda falla, se devuelve ese error después de restaurar y re-verificar precio, región y región fiscal; dentro de la sonda se elimina el borrador. Requiere `AGESTYLES_CI_DISPOSABLE=true`, URL HTTP literal loopback 19081 y DB loopback 15472/agestyles_mercur_lab, clave pública y contraseña de fixture en entorno (no se imprimen). Crea un único borrador sin stock mediante endpoint autorizado del vendedor del seed; lo elimina con la misma ruta de gestión y verifica su desaparición. No usa SQL mutante, producción ni cuentas reales.

La comprobación recorre la línea base completa acotada a 1.000 filas, consulta las mismas columnas que listStoreProducts, comprueba el ID y moneda de las dos regiones públicas con `/store/regions/:id`, verifica variante de fixture pública y precio base calculado USD40/EUR49 en cada región sin filtrar, incluye la misma variante entre los IDs filtrados, comprueba ID escalar, array de IDs con codificación indexada del JS SDK 2.22.3 (`qs.stringify(..., { skipNulls: true })`) y con corchetes sin índice, duplicado, ausente y borrador, coincidencia de campos, precio e inventario, cuenta, orden implícito y las dos identidades de vendedor (sin vía de acceso al borrador del otro). Las peticiones se limitan a loopback, sin redirección ni logs de credenciales.

La sonda se prepara para un único CI desechable marcado explícitamente con `[probe AG340/342/347]`; no se ejecuta en cada push. Si un filtro es rechazado con HTTP 400/422 teniendo una petición de referencia válida, o el orden observado no coincide, se emite `AG340_UNSUPPORTED_FILTER_ENCODING` o `AG340_UNSUPPORTED_DEFAULT_ORDER`, respectivamente (`activation: false`). No son un PASS de capacidad; el lector queda sin activar. Cualquier otro error, fuga de borrador, divergencia de datos o denegación de roles incorrecta falla de forma estricta. El estado general de CI no sustituye el resultado de la sonda. La prueba de orden explícito sólo diagnostica una opción futura, no autoriza cambiar el orden actual. También se requiere una verificación de región/cliente y catálogo paginado de más de 1.000 artículos por separado antes de prometer estabilidad a escala.

Ocho escenarios mock de las fuentes completas AG320 + AG340 se verificaron localmente con esbuild, HTTP/Graph/workflows simulados: guard off (0 consultas de sonda), PASS, orden no soportado, filtro HTTP 400 no soportado, fuga de borrador (falla), diferencia de datos (falla), moneda regional incorrecta (falla) y precio regional incorrecto (falla). Se verificó el borrado del borrador anidado, precio, promoción, región y región fiscal en todas las ramas; fallo de sonda se propaga después de verificar restauración. TypeScript5.9.3 Node16/ES2021/strictNullChecks con declaraciones virtuales sin diagnósticos. Repetir con `node tools/performance/favorite-filter-probe-fixture.mjs CHECKOUT TEMP_DEPS`; dependencias temporales arriba. Esto no demuestra la capacidad del servidor real.

## Resultado real final: contrato exacto no confirmado

CI [53277810862](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53277810862), SHA `3bb0b3cf`: todas las validaciones normales terminaron correctamente. El agregador experimental registró AG340=failure, AG342=success, AG347=success, AG348=success. El job global se marca failure por AG340; no se declara un gate verde.

La fixture AG320 estaba activa con los dos IDs regionales públicos y su moneda, y la línea base EUR mostró la variante A2 común a 49 EUR. El primer filtro **escalar** de ese producto publicado devolvió el producto esperado, pero el contrato exacto `projection(single.rows) === projection([pricedProduct])` (línea 254 de la sonda) falló: el diff de Node mostró distinto `variant.offer_id` para una variante; el importe y moneda no difirieron en el diff. En el seed sintético, producto `prod_01MBAVMGD6Q3CEJ32E9NY4FVXX`: escalar `offer_01MBAVN56YZ9YKBP5T7WFV5AYB` versus línea base `offer_01MBAVN4YYYE6PY720HN30PQET`. Los vendedores A2 y B2 de la fixture tienen ofertas EUR49 coincidentes para la variante compartida. No se observó una fuga de borrador: la comprobación de visibilidad del borrador y los permisos vendedor propio/ajeno precede esta aserción y pasó. El fallo conservado es el de proyección escalar, no uno de limpieza; el `finally` anidado eliminó el borrador y el script exterior registró `AG340_AG320_RESTORATION_VERIFIED` después de re-leer la restauración de precio, región y región fiscal.

Hipótesis técnica, no prueba de causalidad: en el paquete oficial fijado `@mercurjs/core@2.4.1`, `api/utils/offers.js`, `wrapProductVariantsWithOfferPrice` reúne los IDs de ofertas de las variantes de la respuesta, usa la unión como contexto para `calculatePrices` y a partir del precio ganador obtiene `variant.offer_id`. Ese wrapper no especifica un desempate estable ante dos ofertas del mismo importe. Los dos IDs observados son consistentes con un ganador distinto en un empate al variar el conjunto consultado; hay que verificar determinismo del motor de precios y no inventarlo.

El fallo se produjo **antes** de ejecutar arrays indexados o con corchetes, duplicados/ausentes, comparación del orden y la consulta de precio de la segunda región USD. Por lo tanto no es evidencia de orden incorrecto ni de rechazo de arrays; tampoco es prueba de que el filtro conserve los datos exactos. La card de Favoritos actualmente no usa directamente `variant.offer_id` para añadir al carrito (no recibe `directOfferId`, abre ficha que vuelve a consultar ofertas), pero eso no justifica retirar una comprobación de identidad de oferta ni prometer equivalencia de todos los consumidores. El contrato requiere demostrar el empate y la identidad comercial correcta, además de comparar el resto de los campos y casos.

**Decisión: cerrar la investigación AG340 como capacidad bloqueada/no activada, no realizar más reruns de este marcador.** Una futura tarea puede fijar un desempate estable real o una equivalencia explícitamente autorizada y verificada por oferta, vendedor, stock, moneda y alcance del consumidor, y ejecutar una nueva batería aislada incluyendo arrays, orden, dos monedas y más de 1.000 productos. No hay cambio en el filtro ni en la consulta actual de Favoritos.

Mientras tanto, AG344 ya elimina trabajo obsoleto tras cambios de dueño (101→2 solicitudes en fixture mock de 10k artículos, no tiempo/bytes de HTTP real) y AG346 vincula la lista y precios visibles a la región/dueño/favoritos correctos. Sus CI normales [53275495258](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53275495258) y [53277286457](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53277286457) terminaron en success. El escaneo activo válido sigue sin optimización de ID.

## Siguiente fase (no implementada)

Si se confirma el contrato real, agrupar IDs autorizados y deduplicados en lotes pequeños, conservar el orden de la UI, rechazar respuestas extrañas o incompletas según contrato, cancelar tras cambio de dueño/región y antes de solicitudes adicionales, distinguir ausencia exitosa de peticiones fallidas. No rehabilitar silenciosamente la exploración completa ante un error ni exponer datos del dueño anterior. Verificar filtros reales, región, duplicado, artículos desconocidos, selección multitienda, navegación/quickview y cambio concurrente de dueño con las pruebas de AG335.
