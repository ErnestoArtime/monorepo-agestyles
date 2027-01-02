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
