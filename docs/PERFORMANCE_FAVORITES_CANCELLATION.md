# AG-344 · Cancelación cooperativa del escaneo de favoritos

Preserva las consultas, el orden actual del catálogo, la disponibilidad, el estado de error activo y el fallback cuando no se pueden cargar etiquetas. No introduce el filtro ID investigado en AG340.

El scope del loader contiene los IDs, región, dueño y estado ready. Su cleanup en layout invalida el loader anterior antes de la carga pasiva siguiente y al desmontar. Se comprueba tras cada await y antes de páginas siguientes, tanto de productos como de ofertas. Un callback Reintentar retenido de un scope anterior no inicia otro trabajo. Una pantalla retenida por el navegador de rutas que siga montada y conserve el mismo scope no se considera cancelada: no se cambia la política de foco/navegación. La solicitud ya en vuelo puede finalizar en servidor; no se afirma abortar HTTP ni ahorrar su coste. El resultado o error obsoleto no puede disparar páginas nuevas ni alterar el loader actual.

## Pruebas reproducibles, sin red

React 19.1.0 + react-test-renderer 19.1.0 + esbuild 0.27.0, instalados solamente en un directorio temporal. El script ejecuta **las fuentes reales** de FavoriteProducts y FavoritesProvider, con renderer, React Native, región, API y AsyncStorage simulados y deterministas. La línea base es `38ce711e37ab7b1f7b31fe8c7fd2aff9bcc3359f` (blob de la ruta AG335 en `58a56b94`); el proveedor exacto es blob `bada751aac6a0e2263ab589cd61216ec669f2ede`.

```bash
# En directorio temporal de dependencias, fuera del checkout:
npm install --no-audit --no-fund react@19.1.0 react-test-renderer@19.1.0 esbuild@0.27.0
# Ejecutar ambos checkouts, línea base con EXPECT_CANCELLED=0 y candidato=1:
for scenario in tail owner region nav offers active-error offer-error stale-handler; do
  FIXTURE_SCENARIO="$scenario" EXPECT_CANCELLED=1 node /ruta/actual/tools/performance/favorite-cancel-fixture.mjs /ruta/candidato /ruta/dependencias
done
```

| Escenario                                        | Catálogo llamadas antes → después | Ofertas llamadas antes → después | Resultado                                    |
| ------------------------------------------------ | --------------------------------: | -------------------------------: | -------------------------------------------- |
| Favoritos al final/inicio de 10k, orden real     |                         100 → 100 |                            1 → 1 | p0, p9999                                    |
| Dueño A ausente cambia a B                       |                           101 → 2 |                            1 → 1 | B solamente; no 99 nuevas páginas antiguas   |
| R1 rechaza tarde, R2 queda vieja, R3 activa      |                             7 → 5 |                            1 → 1 | R3 correcta, rechazo antiguo no pinta error  |
| Dos desmontajes rápidos (tabs Tiendas/Productos) |                             9 → 5 |                            3 → 1 | Sólo loader montado entra a ofertas          |
| Cambio región durante ofertas paginadas          |                             2 → 2 |                            4 → 2 | Región nueva                                 |
| Error activo y Reintentar                        |                             2 → 2 |                            1 → 1 | Error sigue siendo visible/reintento real    |
| Error activo de etiquetas                        |                             1 → 1 |                            1 → 1 | Card sin etiquetas (fallback existente)      |
| Callback Reintentar antiguo tras cambio de dueño |                             3 → 2 |                            2 → 1 | Antes lista en blanco; ahora sigue visible B |

En el caso dueño, el volumen simulado baja de 10.100 a 200 filas y de 567.108 a 10.836 bytes de JSON mock; no son bytes medidos de red real. Ambos checkouts 8/8 y regresión independiente AG335 5/5 con 44 operaciones de almacenamiento (aislamiento, reintento, quickview, escritura serializada). No hay medición de FPS, latencia HTTP ni Android físico.

No se modifica la política existente de mostrar tarjetas actuales durante un refresco de región/IDs; lo corregido es iniciar trabajo viejo o dejar que un resultado viejo reemplace al activo. El cambio de usuario sigue ocultando inmediatamente el scope anterior según AG335. Sin cambios en backend, filtro nuevo, dependencias, producción ni OTA.
