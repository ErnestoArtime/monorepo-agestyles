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

No son bytes reales de red, tiempos del servidor, memoria Android ni FPS. Se mantiene el aislamiento visual de AG335; las nuevas solicitudes antiguas siguen consumiendo recursos.

## Contrato candidato, pendiente de ejecución HTTP

El paquete fijado Mercur 2.4.1 declara `id: string | string[]` en StoreGetProductsParams. El middleware fuerza estado publicado y envuelve precios según región. Esto prueba intención del código del paquete, no comportamiento real del servidor de AgeStyles. Medusa 2.22.3 admite una propiedad de orden explícita en query-config; no garantiza el orden implícito global de conjuntos distintos.

El script `apps/commerce-api/src/scripts/verify-favorite-product-filter.ts` se ejecuta exclusivamente dentro de la imagen Medusa de laboratorio desechable, después del seed de dos tiendas. Requiere `AGESTYLES_CI_DISPOSABLE=true`, URL HTTP literal loopback 19081 y DB loopback 15472/agestyles_mercur_lab, clave pública y contraseña de fixture en entorno (no se imprimen). Crea un único borrador sin stock mediante endpoint autorizado del vendedor del seed; lo elimina con la misma ruta de gestión y verifica su desaparición. No usa SQL mutante, producción ni cuentas reales.

La comprobación recorre la línea base completa acotada a 1.000 filas, consulta las mismas columnas que listStoreProducts, contrasta dos regiones de distinta moneda, comprueba ID escalar, array de IDs con codificación indexada del JS SDK 2.22.3 (`qs.stringify(..., { skipNulls: true })`) y con corchetes sin índice, duplicado, ausente y borrador, coincidencia de campos, precio e inventario, cuenta, orden implícito y las dos identidades de vendedor (sin vía de acceso al borrador del otro). Las peticiones se limitan a loopback, sin redirección ni logs de credenciales.

La sonda se prepara para un único CI desechable marcado explícitamente con `[probe AG340/341/342]`; no se ejecuta en cada push. Si un filtro es rechazado con HTTP 400/422 teniendo una petición de referencia válida, o el orden observado no coincide, se emite `AG340_UNSUPPORTED_FILTER_ENCODING` o `AG340_UNSUPPORTED_DEFAULT_ORDER`, respectivamente (`activation: false`). No son un PASS de capacidad; el lector queda sin activar. Cualquier otro error, fuga de borrador, divergencia de datos o denegación de roles incorrecta falla de forma estricta. El estado general de CI no sustituye el resultado de la sonda. La prueba de orden explícito sólo diagnostica una opción futura, no autoriza cambiar el orden actual. También se requiere una verificación de región/cliente y catálogo paginado de más de 1.000 artículos por separado antes de prometer estabilidad a escala.

Cinco escenarios mock del script de sonda completo se verificaron localmente con esbuild y HTTP/Graph simulados: PASS, orden no soportado, filtro HTTP 400 no soportado, fuga de borrador (falla) y diferencia de datos (falla). Se verificó el borrado de la fixture en las cinco ramas. Esto no demuestra la capacidad del servidor real.

## Siguiente fase (no implementada)

Si se confirma el contrato real, agrupar IDs autorizados y deduplicados en lotes pequeños, conservar el orden de la UI, rechazar respuestas extrañas o incompletas según contrato, cancelar tras cambio de dueño/región y antes de solicitudes adicionales, distinguir ausencia exitosa de peticiones fallidas. No rehabilitar silenciosamente la exploración completa ante un error ni exponer datos del dueño anterior. Verificar filtros reales, región, duplicado, artículos desconocidos, selección multitienda, navegación/quickview y cambio concurrente de dueño con las pruebas de AG335.
