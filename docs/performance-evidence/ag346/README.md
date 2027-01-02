# AG-346 · Favoritos: alcance del snapshot y ficha rápida

La corrección AG344 (`ab4f48011b71556b144485fe5a911243a64c8cdf`) cancela lecturas antiguas, pero la lista ya confirmada, el error y la ficha se asociaban solo a `ownerScope`. Con la misma cuenta, cambiar región/moneda o quitar un favorito permitía pintar una respuesta anterior durante otra consulta y tras un fallo. El caso de región aún no cargada también mostraba «Sin productos disponibles». El blob de partida de la ruta es `2d8caf862fa8b88866852df7418fdcccc868bd60`.

## Solución

- Vincular snapshot, error y carga a generación de dueño, región, moneda y lista de favoritos, solo cuando el dueño está listo. Un objeto nuevo de región con los mismos valores conserva la última respuesta confirmada; no se muestran datos de otra clave.
- Si falla la actualización de esa misma clave, mantener sus tarjetas con aviso/reintento visible. En una clave distinta no mostrar precios, etiquetas o disponibilidad antiguos; si la región aún no está resuelta, indicar carga/error de regiones y permitir reintento. Una lista realmente vacía no requiere consulta.
- Conservar el orden, búsqueda/paginación, enriquecimiento de vendedores y fallback ante error de etiquetas de AG344. No cambiar persistencia ni API.
- La ficha rápida pertenece a esta visita de la clave lógica. Solo una apertura explícita monta una instancia del componente (no hay ficha oculta inicial ni al cambiar el alcance). Cada reapertura monta una instancia distinta para aislar lecturas antiguas de producto/oferta; al cerrar se mantiene esa instancia y pasa `productId=null`, preservando el camino normal de animación de cierre. Un cambio de alcance la oculta inmediatamente. Un callback viejo no abre/cierra otra ficha, y el cierre de la misma ficha sigue permitido tras una actualización de región equivalente. No se altera el componente compartido ProductDetail ni las fichas de otras pantallas. Su deduplicación local de vistas por instancia se reinicia al abrir explícitamente otra ficha; la deduplicación de sesión del servidor sigue intacta. Puede emitirse otro evento normal de vista tras una nueva apertura (no se llamó a ningún proveedor en esta prueba).

## Verificación reproducible

Node 24.24.0, React y react-test-renderer 19.1.0, esbuild 0.27.0. Se montan **el proveedor de Favoritos real y la ruta TSX real** de cada checkout. Almacenamiento, API, RegionContext, componentes de RN y ficha hija son simulados; no hay tráfico externo ni usuarios reales. El stub de tarjeta expone importe y región de la respuesta, moneda actual y etiquetas del servidor simulado; el stub de ficha contabiliza instancias y callbacks, no ejecuta el ProductDetail real ni su animación. No son pruebas E2E de navegador/Android.

| Escenario                               | AG344 (repro fallo o control)                                                            | AG346                                                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| r1 USD → r2 CUP, retraso/fallo          | muestra precios 10/11 y etiquetas r1-M como CUP; ficha anterior sigue abierta; sin retry | lista y ficha ocultas; error y retry de r2; tras éxito solo etiquetas r2                                              |
| Quitar p1, retraso/fallo                | p1 permanece y abre ficha; sin retry                                                     | no quedan tarjetas de la clave antigua; retry recupera solo p0                                                        |
| Refresco de clave equivalente que falla | dos tarjetas confirmadas sin retry visible                                               | mismas dos tarjetas, aviso «últimos datos», retry recupera                                                            |
| r2 → r3 con fallo tardío r2             | control AG344 descarta fallo                                                             | conserva ese control y no presenta r1 durante la carga                                                                |
| Retry retenido de clave antigua         | sin retry visible tras fallo con tarjetas                                                | antiguo callback no lanza petición de r2; el actual termina                                                           |
| Dueño A → B durante carga               | control AG344/AG335, solo p2 de B                                                        | mismo control, callback antiguo no abre ficha                                                                         |
| Región aún no resuelta                  | falso «Sin productos disponibles»                                                        | carga, error de región, reintentar recupera                                                                           |
| Consulta completa sin coincidencias     | control: sin productos disponibles                                                       | mismo estado real, sin retry ni carga pendiente                                                                       |
| Quitar todos los favoritos              | control cancela respuesta antigua                                                        | mismo control, sin consulta adicional ni falsa recuperación                                                           |
| Misma región, moneda cambiada           | r1 muestra antiguos importes bajo CUP durante espera                                     | vacío durante espera, después moneda actual                                                                           |
| Abrir/cerrar/reabrir                    | reutiliza instancia, cierre retenido afecta otra ficha, región cambia con ficha abierta  | instancia nueva al abrir, se conserva al cerrar; cierre retenido no afecta siguiente; cierre de misma clave permitido |

11/11 escenarios en base (reproducciones y controles), 11/11 en candidato; [resultado bruto](results.jsonl). Además se reejecutó el fixture AG344 sin cambios: 8/8, incluidas las 100 páginas de caso extremo, navegación, enriquecimiento y fallos; y AG335: 5/5, 44 operaciones de storage ficticio. El fixture AG335 original pasó en el primer candidato; para la versión final, su única consulta de visibilidad de sheet acepta también ausencia de montaje (misma semántica de cerrada, sin cambiar las 5 aserciones). El original del repositorio no se modifica. Sin dependencias nuevas ni cambios en el lockfile.

Desde un checkout candidato:

```bash
repo="$(git rev-parse --show-toplevel)"
base="$(mktemp -d)"
deps="$(mktemp -d)"
git -C "$repo" archive ab4f48011b71556b144485fe5a911243a64c8cdf packages/buyer-experience/src/context/favorites-context.tsx 'packages/buyer-experience/src/routes/(drawer)/(tabs)/favorites.tsx' | tar -x -C "$base"
npm install --prefix "$deps" --no-save --no-audit --no-fund react@19.1.0 react-test-renderer@19.1.0 esbuild@0.27.0
for scenario in region remove same-key race stale-retry owner missing-region empty currency no-match sheet-reopen; do
  FIXTURE_SCENARIO="$scenario" EXPECT_SCOPED=0 node "$repo/tools/performance/favorite-snapshot-fixture.mjs" "$base" "$deps"
done
for scenario in region remove same-key race stale-retry owner missing-region empty currency no-match sheet-reopen; do
  FIXTURE_SCENARIO="$scenario" EXPECT_SCOPED=1 node "$repo/tools/performance/favorite-snapshot-fixture.mjs" "$repo" "$deps"
done
for scenario in tail owner region nav offers active-error offer-error stale-handler; do
  FIXTURE_SCENARIO="$scenario" EXPECT_CANCELLED=1 node "$repo/tools/performance/favorite-cancel-fixture.mjs" "$repo" "$deps"
done
sed 's/root.root.findByType("sheet").props.productId/root.root.findAllByType("sheet")[0]?.props.productId??null/' \
  "$repo/tools/performance/favorites-owner-fixture.mjs" > "$deps/favorites-owner-regression.mjs"
node "$deps/favorites-owner-regression.mjs" "$repo" "$deps"
```

Pendiente: navegación y cierre reales en dispositivo/navegador, otras entradas de ProductDetail (su lectura compartida tiene riesgos aparte). Sin despliegue, OTA, base de datos ni modificación de usuarios.
