# AG-353 · Proyección compacta Productos (fase A/B)

Diagnóstico aislado, sin endpoint ni UI. Se reutiliza el contrato AG326 y las consultas compartidas de `@agestyles/domain/product-list`. No sustituye el motor Medusa/Mercur ni escribe datos comerciales.

- SQL: misma visibilidad de AG331/342 (autoría de borrador/estado propuesto, publicado no restringido o asignado), borrado lógico, SKU maestro solo autoría verificada, oferta propia exacta por vendedor/producto/variante y rechazo de duplicados. Arrays compactos de variantes/categorías, sin imágenes ni metadata arbitraria. Límite máximo 1.000 con count+1 y fallo cerrado; transacción read-only/repeatable-read, `SET LOCAL jit=off` y verificación posterior en la misma conexión cuando se reutiliza. La lectura de toda la estructura compacta sigue siendo O(N); esta fase **no acredita** un lector escalable 10k.
- Hechos comerciales: precio de Medusa calculado para región/currency explícita, no una implementación nueva de reglas; estructura privada de descuentos/stock autenticada del vendedor y verificación del SKU e identidad exacta de Graph. Sin oferta solo un borrador con vínculo nativo comprobado por el llamante. Oferta/variante/tienda mal vinculada, duplicada, faltante, moneda mixta o lectura incompleta no se convierten en precio/stock cero. El precio mostrado mantiene la precedencia pública del listado legado y el fallback privado. Compartir requiere USD público, in_stock y unidades positivas conocidas.
- La disponibilidad total solo se conoce si todas las variantes del grupo tienen un dato válido: no se presenta un total parcial como completo ni como cero. Se registra la diferencia intencional frente a la suma parcial antigua; no se considera igualdad donde no la hay. Las variantes conocidas siguen individuales.
- Se ejecuta el proyector AG326 sin duplicar filtros de texto/orden/facetas/recuentos, con orden español/numérico e ID como desempate. Canonicalizar IDs de variantes/categorías evita depender del orden de Graph. Los importes privados y públicos nunca se mezclan en una misma moneda de presentación; las rebajas del endpoint privado conservan su orden de selección actual. La hidratación de imágenes solo se hará para página visible en una fase posterior; aún no existe un API de lista.

## Evidencia local previa al gate

Node 24: 9/9 (4 compactos y 5 AG342/351). TS5.9.3 flags Node16 exactos y strict/noImplicitReturns; script con stubs virtuales de dependencias fijadas. Prettier3.10.1. Knex3.2.10 con PGlite0.6.4/PostgreSQL19 WASM sin JIT real: 300/1k dos vendedores, 18 consultas cada combinación (72/72 hashes exactos frente a estructura Graph fixture independiente), filtros no vacíos de agotados/stock bajo/sin precio/rebaja. Comparador separado de precio legado y stock por variante; precio exacto para todas las filas, parcial desconocido explícito. `postgres-wasm.json` conserva tiempos y bytes originales.

| Fixture | Productos visibles | Bytes SQL tuplas | Graph estructural JSON | Precio legado exacto | Stock grupo exacto | Desconocido vs parcial |
| ------- | -----------------: | ---------------: | ---------------------: | -------------------: | -----------------: | ---------------------: |
| 300 A   |                173 |           80.198 |                 87.530 |                  173 |                 39 |                    134 |
| 300 B   |                174 |           80.585 |                 87.718 |                  174 |                 42 |                    132 |
| 1k A    |                577 |          269.759 |                293.863 |                  577 |                130 |                    447 |
| 1k B    |                577 |          269.654 |                292.797 |                  577 |                131 |                    446 |

Comparación A/B de codificación estructural SQL en la misma semilla, objetos→tuplas: 300 A 130.872→80.198 bytes y 1k A 438.692→269.759 (−38,5%). No son bytes HTTP totales; Graph estructural no incluye payload de precios. Los hechos comerciales de prueba son valores sintéticos, no mediciones del cálculo real Medusa. El volumen de lecturas públicas/privadas y la comprobación de identidad son parte del coste real exigido antes de activar. No extrapolar el beneficio SQL a la pantalla.

## Gate real pendiente

Un único CI efímero coordinado con AG354: repetir AG331 con región EUR explícita, Graph y HTTP autorizados, comparar compacta/Graph, hechos públicos/privados y oráculo legado, medir solicitudes/bytes+tiempos; 300/1k SQL temporal con datos comerciales sintéticos. AG354 prueba contexto USD/ladder y borrador nativo oficial por separado. Sin inferir paridad USD de esta sonda EUR. Ante resultado correcto, aún se requiere alcance 10k, USD real, roles, hidratación exacta de página, selección/Excel/atributos y control de snapshots/invalidation para evitar una lectura global por cada pulsación. No despliegue ni OTA.

## Resultado real · 2 ene 2027 UTC

CI inicial [53303203667](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53303203667) no llegó a ejecutar las sondas por TS2724 ajeno AG354 (nombre plural incorrecto del workflow de limpieza). Corregido exactamente con el workflow singular ya fijado en el proyecto. Descendiente `2614b92d60026dbb6767157d83fc180967f021d3`, CI [53305167287](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53305167287) **SUCCESS completo**, job165079660258: AG353 compact, AG354 USD comercial y borrador nativo, y agregado success; todas las comprobaciones obligatorias conservadas.

### Datos efímeros reales EUR

| Vendedor | Productos | SQL compacto ms / B | Graph estructural B | Comercio adicional HTTP / ms / B | Precios exactos legado | Stock completo | Desconocido vs parcial |
| -------- | --------: | ------------------: | ------------------: | -------------------------------: | ---------------------: | -------------: | ---------------------: |
| A2       |        15 |        8,27 / 8.284 |              11.747 |                2 / 49,37 / 7.078 |                     15 |              2 |                      2 |
| B2       |        12 |        8,12 / 7.348 |              10.795 |                2 / 42,13 / 3.548 |                     12 |              0 |                      1 |

- 54 proyecciones exactas (2×9 estructurales enmascaradas + 2×18 comerciales), identidad propia y fixture borrador limpiados. JIT original on, local off, misma conexión posterior on en ambos. Disponibilidad por variante desconocida71/70, no se equipara a agotado. Las 27 coincidencias de precios comparan el oráculo de presentación previo, no un nuevo motor de cálculo.
- Los 2 HTTP son lecturas públicas/privadas adicionales tras la fuente Graph/visibilidad ya obtenida por el diagnóstico. No son el coste total de una futura ruta. SQL incluye transacción y normalización estructural; la comparación comercial ambas proyecciones fue12,67/9,07 ms. No sumar o extrapolar una latencia completa de API donde se reutilizaron lecturas previas.

### Escala PostgreSQL sintético

| Fixture | Productos visibles |      SQL ms / B | Proyección ambas 18×2 consultas (ms) | Precio legado exacto | Stock completo | Desconocido vs parcial |
| ------- | -----------------: | --------------: | -----------------------------------: | -------------------: | -------------: | ---------------------: |
| 300 A   |                173 |  12,25 / 80.198 |                                70,51 |                  173 |             39 |                    134 |
| 300 B   |                174 |  12,20 / 80.585 |                                63,78 |                  174 |             42 |                    132 |
| 1k A    |                577 | 28,94 / 269.759 |                               160,96 |                  577 |            130 |                    447 |
| 1k B    |                577 | 27,06 / 269.654 |                               173,59 |                  577 |            131 |                    446 |

72/72 hashes exactos también frente al laboratorio PGlite, cuatro conjuntos. Hechos comerciales de esa escala siguen sintéticos; por ejemplo 1k A las fuentes públicas/privadas serializadas son426.820/382.111 B, no se han realizado esos HTTP a Medusa ni se mide el motor real de pricing. La lectura de toda la estructura sigue O(N), la futura ruta exige coste completo, 10k, USD real, permisos y consistencia de páginas.

[postgres.json](./postgres.json) conserva la evidencia saneada de logs, SHA256 `d1a12757616aa05a6526b76bc7bcff9f0b6559103b9e8ff6eb8bf54025a6377c`. Ninguna activación, producción ni OTA.
