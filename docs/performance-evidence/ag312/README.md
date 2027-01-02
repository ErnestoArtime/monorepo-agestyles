# AG-312 · Comparación reproducible del helper de Productos

Esta evidencia es una **segunda ejecución**, distinta de la registrada inicialmente en CODEX_HANDOFF. La primera solo conservó los resúmenes. Esta contiene los 900 tiempos crudos de los 18 escenarios, además de SHA de commits, blobs y entorno.

- Base: `ea77bef0e909fb402af0305181964de4e17e0468` (blob `ff70a3fb017d6529c3cca8a6476b905124862443`).
- Candidato integrado: `c07d7207f64834f59e94502ac4230e4079c5c578` (blob `1e16accf432a2d4ebbaa54e3ca64f7013ecc36bc`).
- Inicio/fin: 2027-01-02T05:20:19.918Z / 2027-01-02T05:22:33.163Z.
- Entorno: v24.24.0; V8 13.6.233.17-node.66; ICU 78.3; AMD EPYC 9V74 80-Core Processor; 9 CPU visibles, Linux x64.
- Se verificaron ambos blobs antes de ejecutar sin checkout en nube de solo lectura.
- Cuatro calentamientos por versión, 25 mediciones alternando orden A/B y B/A, en mismo proceso, mismas fichas.
- Paridad exacta de IDs ordenados y facetas: 18/18. Los valores p50 y p95 son las posiciones documentadas por la función de resumen (p50 índice floor(n/2), p95 techo(0,95*n)-1).
- El script publicado hace explícitos los parámetros de la función de medición que eran referencias léxicas de la ejecución de evidencia, y conserva idéntica lógica, fixtures y formatos. Smoke posterior del script final: 6/6 paridad, dos muestras por versión.
- No se midió render, memoria, APK, red ni backend. No se usa ningún umbral temporal como puerta de CI.

## Repetir en el monorepo

Con Node 24, desde la raíz, con los commits disponibles en el historial Git:

```sh
node apps/business-app/benchmarks/product-list.mjs > ag312-run.json
```

El script lee `git show COMMIT:apps/business-app/lib/product-list.ts` para ambas versiones y comprueba sus blobs. No modifica código ni datos. En un entorno de solo lectura sin checkout, admite `AG312_SOURCE_JSON` con un array de dos textos UTF-8 exactos obtenidos de GitHub (mismo control de hash). Smoke opcional: `AG312_SAMPLES=2 AG312_SIZES=300 node apps/business-app/benchmarks/product-list.mjs`.

## Segunda ejecución — tiempos del helper completo (ms)

| Productos | Caso | p50 antes → después | p95 antes → después |
|---:|---|---:|---:|
| 300 | initial | 6.60 → 2.67 | 9.63 → 4.57 |
| 300 | search-size | 8.43 → 6.63 | 18.71 → 21.90 |
| 300 | sort-name | 14.86 → 2.58 | 25.24 → 9.71 |
| 300 | sort-price | 5.38 → 1.49 | 8.56 → 5.75 |
| 300 | category-stock | 0.27 → 0.10 | 1.11 → 1.77 |
| 300 | size | 14.42 → 4.92 | 19.59 → 8.27 |
| 1000 | initial | 39.16 → 10.04 | 64.92 → 27.51 |
| 1000 | search-size | 25.72 → 17.33 | 56.44 → 27.66 |
| 1000 | sort-name | 51.96 → 7.63 | 87.41 → 24.49 |
| 1000 | sort-price | 25.14 → 6.12 | 33.74 → 10.34 |
| 1000 | category-stock | 1.91 → 0.43 | 7.25 → 1.73 |
| 1000 | size | 40.33 → 11.53 | 63.46 → 19.52 |
| 10000 | initial | 589.75 → 164.53 | 895.41 → 228.68 |
| 10000 | search-size | 335.15 → 176.90 | 519.18 → 250.83 |
| 10000 | sort-name | 998.77 → 164.86 | 1388.33 → 313.38 |
| 10000 | sort-price | 552.10 → 130.25 | 731.64 → 194.39 |
| 10000 | category-stock | 26.27 → 10.26 | 53.58 → 20.69 |
| 10000 | size | 620.52 → 164.43 | 810.24 → 240.04 |

Datos crudos (JSON): [run-20270102T052019Z.json](run-20270102T052019Z.json).

SHA-256 del script publicado: `0d325fe7fe43c7b30b410a11b9c16b12ac020a7ee6539d0cb0cd90b79c57c11b`.

SHA-256 de las muestras: `8b6d336834d80270e8d6ba27cc5c83e99bc8ced4b535c8de2a8aa50d8941ac88`.

La mediana mejora en 18/18 casos, pero el p95 empeora en dos casos de 300 productos (`search-size` y `category-stock`); no se afirma una mejora universal y se conservan esos resultados. Las pruebas nativas/web pendientes deben establecer si esta reducción se traduce en mejor interacción percibida y conservar accesibilidad, filtros, stock y selección al cambiar tienda. No supone una reducción de tiempo de arranque general.
