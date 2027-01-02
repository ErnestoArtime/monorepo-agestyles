# AG-334 · Evitar propagación innecesaria de Region y Favoritos

## Reproducción antes de editar

En `RootNavigation` hay hooks de ruta y parámetros globales. Los proveedores Region/Favoritos reconstruían `value` en cada render aunque sus datos no cambiasen. React propaga un Context nuevo incluso a consumidores memoizados. No es por sí solo prueba de que toda navegación real reproduzca el costo; se verificó ese mecanismo con los componentes fuente exactos.

**Entorno:** Node 24.24.0, React/React Test Renderer 19.1.0, esbuild 0.27.0, nube Linux x64. Renderer React real en modo desarrollo, SDK/AsyncStorage/toast y retry simulados, sin red. Chromium local no tenía binario y su descarga devolvió 403; no se realizó medición browser/Android. React Test Renderer está deprecado y se utiliza solo de forma temporal para reproducir esta propiedad de reconciliación, no entra en deps del proyecto.

**Diseño:** 100 consumidores memoizados por contexto, 40 commits del padre que modifican solo un contador, 9 muestras por versión. Ambos proveedores se habían hidratado antes de medir. Fuente base `066ba54b`:
- Region blob `a2113be1ae5ec5c8ab38ba623f89ef845df96258`
- Favoritos blob `bcf1102f95a88657b32671d461f0dcd217d743d4`
- Región elección blob `e8c671a70fbbcf4e6c1b81576c32c73a41a1a5a4` (idéntica al candidato)

| Métrica por muestra | Base | Candidato |
| --- | ---: | ---: |
| Render de consumidores Region por cambios ajenos | 4.000 | 0 |
| Render de consumidores Favoritos por cambios ajenos | 4.000 | 0 |
| Render por cambio real de Region | 100 | 100 |
| Render por cambio real de Favoritos | 100 | 100 |
| Local lookup 10.000 consultas, 5.000 ids, mediana | 112,696 ms | 0,612 ms |
| Local lookup hits por muestra | 5.000 | 5.000 |
| Diferencias de lookup por consulta | 0 | 0 |

No extrapolar esos recuentos a pantallas: los consumidores no memoizados pueden renderizar por otras razones. Las mediciones de consulta son CPU del callback, no FPS, no latencia de navegación ni reducción de memoria. El Set añade un índice por lista actual y reemplaza el anterior cuando cambian ids; puede gastar memoria a cambio de evitar búsqueda lineal repetida. Muestras crudas lookup (ms, n=9):
- Base: 170.979853, 116.25035, 122.603461, 110.856693, 96.066579, 106.389835, 117.108843, 108.500004, 112.696466.
- Candidato: 1.348145, 1.259061, 0.611859, 0.473922, 0.698139, 0.859471, 0.565865, 0.403476, 0.455194.

## Ajuste

- Region: callbacks de selección/recarga con las mismas escrituras y comportamiento, valor memoizado con todas sus entradas. No cambiar orden de lecturas, errores, retry, hidratación, región por defecto, país, ni reset del carrito.
- Favoritos: `Set` por lista actual para consultas, `value` memoizado con todas sus entradas. La lista persistida sigue siendo array y conserva orden, deduplicación, owner, invitado, rollback, notificación y API. No se toca cuenta, auth, navegación, carga de catálogo, motion ni checkout.
- No se modifica el root para que el comportamiento de deep links y título del navegador sea exactamente el actual. No se cambia lógica de negocio.

Prueba A/B: región r1/cu → r2/us y reload mantienen región/país; toggle elimina p1 y añade p3; invitado pasa de p2/p3 a owner-a junto a su p-a, sale y deja invitado vacío, owner-b ve solo p-b; 13 escrituras simuladas idénticas entre base y candidato. Los cambios reales notifican consumidores. El lookup 5.000 ids se compara por consulta contra `Array.includes`.

## Reproducir sin dependencias del proyecto

En un runner desechable, con repo Git local y permitidas dependencias temporales:

```sh
d=$(mktemp -d)
npm install --prefix "$d/deps" --no-save --no-package-lock react@19.1.0 react-test-renderer@19.1.0 esbuild@0.27.0
mkdir -p "$d/base"
git archive 066ba54b packages/buyer-experience/src/context/region-context.tsx packages/buyer-experience/src/context/favorites-context.tsx packages/buyer-experience/src/lib/region-choice.ts | tar -x -C "$d/base"
node tools/performance/provider-render-fixture.mjs "$d/base" "$d/deps" > "$d/base.json"
node tools/performance/provider-render-fixture.mjs "$PWD" "$d/deps" > "$d/candidate.json"
```

Comprobar recuentos de renders exactos, resultados de cambio real, aislamiento de owners, 13 escrituras y paridad por consulta. El script crea su propio directorio temporal y solo carga copias de los tres archivos del checkout. Sin conexión al VPS o APIs, credenciales ni datos privados. Lint/TypeScript y resto de gates en CI normal; pendiente medir navegación real Tienda/Negocio con AG327 y Android AG330.
