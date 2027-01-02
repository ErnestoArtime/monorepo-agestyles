# AG-317 — F0b: reducir la proyección de ofertas del catálogo

Base de evaluación: `deb523f9d61074952bba634e4731439559cb380a`. Candidato, no cambia Commerce API ni publica. No sustituye Medusa/Mercur ni altera stock/precios.

## Código confirmado de las versiones fijadas

- [Mercur 2.4.1: query-config ofertas](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/api/store/offers/query-config.ts): defaults amplios. [Medusa 2.22.3: parser](https://github.com/medusajs/medusa/blob/v2.22.3/packages/core/framework/src/http/utils/field-filtering/field-parser.ts) conserva defaults con modificadores `+`/`*`; campos sin modificador los sustituyen. [Filtro](https://github.com/medusajs/medusa/blob/v2.22.3/packages/core/framework/src/http/utils/field-filtering/field-validator.ts) exige coincidencia permitida; no asumimos que `*seller` devuelve toda tienda.
- [Mercur 2.4.1: helpers](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/api/store/offers/helpers.ts): precio necesita `product_variant.price_set.id`, impuestos `id`/`product_id`; `in_stock` añade required_quantity/location_id/stocked_quantity/reserved_quantity automáticamente. Se usa pricing y stock oficial.
- [Mercur 2.4.1: route](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/api/store/offers/route.ts) mantiene visibilidad/canal/precios. [List-offers](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/api/utils/list-offers.ts) puede servir conteo estimado, [reconcileCount](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/api/utils/index-engine.ts) conserva señal de página siguiente. No cambiamos PAGE=100 ni paginación.
- [Medusa createFindParams](https://github.com/medusajs/medusa/blob/v2.22.3/packages/medusa/src/api/utils/validators.ts) no fija máximo en el validador básico; no prueba máximo runtime. No incrementar limit antes de F0b.

## Candidato exacto NO aplicado

Únicamente en buildIndex de `apps/commerce-api/src/lib/storefront-catalog.ts` sustituir `+in_stock,+calculated_price,*seller` por:

```text
id,seller_id,product_id,variant_id,seller.id,seller.name,product_variant.price_set.id,prices.amount,prices.currency_code,prices.min_quantity,calculated_price,in_stock
```

Conserva precios fallback, cantidad mínima, computados, visibilidad y seller. No cambiar publicOffers ni sellableVariants por arrastre. No cachear entre usuarios/canales/regiones; no hacer SQL privado para disponibilidad.

## F0a: datos sintéticos, código real

Fixture AG309 ampliada conforme a defaults upstream (JSON preserializado, inventario requerido retenido, datos ficticios), tres vendedores y dos monedas/regiones. Dos warmups + 10 muestras cold por implementación alternada. 21 hashes JSON públicos iguales, 10 escenarios por región y portada cold. Sin HTTP/BD, no son bytes reales de Medusa.

| Escala producto/oferta |     Fetch | Bytes JSON simulados wide → narrow |            p50 ms |            p95 ms |
| ---------------------: | --------: | ---------------------------------: | ----------------: | ----------------: |
|          1.000 / 3.000 |   42 → 42 |    5.427.812 → 3.315.794 (-38,9 %) |   119,84 → 102,00 |   157,04 → 181,53 |
|        10.000 / 30.000 | 402 → 402 |  54.735.303 → 33.315.585 (-39,1 %) | 1.095,30 → 802,76 | 1.555,19 → 973,88 |

Solo ofertas 10k: 45.528.413 → 24.108.695 bytes (-47,0 %). CPU/JSON mock en cloud compartido; p95 de 10 muestras es máximo. No garantizar memoria/latencia reales; 1k p95 empeoró. AG309 tiene fixture ya compacta; no comparar porcentaje con sus 16,9 MB.

Reproducir sin vendorear fuentes: dos worktrees del mismo commit, cambiar exclusivamente la lista de campos del **candidato**, ejecutar:

```bash
BENCHMARK_CANDIDATE_ROOT=/ruta/al/candidato node apps/commerce-api/benchmarks/catalog-projection.mjs 1000
BENCHMARK_CANDIDATE_ROOT=/ruta/al/candidato node apps/commerce-api/benchmarks/catalog-projection.mjs 10000
```

Los JSON de `docs/performance-evidence/ag317/` son la medición original de fuentes exactas mediante type stripping; el reproductor repo-native no copia fuentes. Hash de respuesta pública; símbolos privados independientes no son serializados.

## F0b parte 1: HTTP aislado

`apps/commerce-api/scripts/verify-offer-projection.mjs` se ejecuta en CI normal tras seed multi-store usando API efímero levantado. Requiere AGESTYLES_CI_DISPOSABLE=true, URL exacta loopback 19081 y clave publishable sintética ya exportada. Solo GET y sin mutaciones. Contrato normalizado exacto wide/narrow, stock bool/0, pricing EUR y cantidades observadas, filtros vendedor/producto compartido, páginas y bytes JSON. Confirma A2/B2, oferta stock 0 y precios 49/51 seed. Si no hay otra moneda, ladder o unknown, **no validados**.

Si CI falla o falta campo, no ampliar permisos ni aplicar parche. Antes de aplicar, ampliar laboratorio para precio calculado segunda región cuando disponible, descuento, ladder, stock 0/unknown (o documentar helper booleano), WhatsApp/cerrado y reingreso AG306/307. Medir catálogo completo HTTP cold/hot, p95/consultas/CPU/bytes, precio checkout y stock real. No ejecutar stress en VPS.

## Fases posteriores independientes

1. PAGE 100 → 200/250 solo con max runtime, orden y estabilidad de páginas, exactitud conteo y SQL/Medusa aceptables. No usar estimate como total; rollback claro.
2. Reducir producto: categorías.id/name, options.title/values.value, atributo_id/id/nombre/rank necesarios por [format-product-attributes](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/api/utils/format-product-attributes.ts). Puede cargar all_values por tipo select; quitar campos sin probar orden/branding/facetas es arriesgado. F0b separado.
3. Caché por region + publishableKey: prototipo LRU de índices READY solamente (4 en prueba), nunca evictar promesas in-flight, caducidad y clearCatalogCache. Ensayo 12 claves/500 productos: heap incremental tras GC 7,83→2,95 MiB (-62,3 %), 12→4 retenidos, hit reciente 0 llamadas y reentrada evicted 12 fetch compartidos. No aplicar cap=4 sin medir cardinalidad y ratio de misses; no es memoria global. No resuelve avalancha de scopes pendientes: límites de trabajo separados. No cambiar cache de permisos.
4. Explorar proyección incremental por evento solo después de F0b y medir, preservar visibilidad por canal, precio/stock real, invalidación, promo, fallo upstream y rollback. No SQL directo como fuente de verdad sin demostrar contratos Mercur.

Sin despliegue, datos vivos, migración ni nuevas dependencias.

## AG-320: completar contexto oficial de precios en la misma CI desechable

El seed normal crea una región EUR; AG-317 compara campos reales, pero no debe declarar escalera USD, rebaja o segunda moneda si no se observan. La sonda adicional `apps/commerce-api/src/scripts/verify-offer-projection-context.ts` exige simultáneamente `AGESTYLES_CI_DISPOSABLE=true`, API exacta `127.0.0.1:19081` y PostgreSQL de laboratorio `127.0.0.1:15472/agestyles_mercur_lab`. Usa exclusivamente la clave sintética ya exportada por CI, no registra tokens o cuerpos HTTP y no arranca otro contenedor persistente.

Verifica la identidad exacta de A2 (`agestyles_lab_fixture=multi-store-v1`), precio EUR 49 y oferta original, B2 y A2 agotada. Solo en esta BD desechable, crea una región USD/US y región fiscal si no existen mediante [createRegionsWorkflow](https://github.com/medusajs/medusa/blob/v2.22.3/packages/core/core-flows/src/region/workflows/create-regions.ts) y createTaxRegionsWorkflow; conserva los IDs/reglas de precios EUR mientras añade USD base 40 y tier de 3 unidades a 36 mediante [updateOffersWorkflow](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/workflows/offer/workflows/update-offers.ts) y [upsertOfferPricesWorkflow](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/workflows/offer/workflows/upsert-offer-prices.ts). Compara campos wide/narrow de EUR, USD, ladder, agotado, vendedor ajeno y ausencia de precio USD ajeno. Con [createSellerPriceListsWorkflow](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/workflows/price-list/workflows/create-seller-price-lists.ts) y regla offer_id aplica una rebaja USD 35 y verifica precio original 40 sin alterar EUR u otro vendedor. Recupera los precios originales, promoción y regiones creadas en finally, comprueba precio/IDs/reglas restaurados. Sin cambios en seed normal, sin nuevas dependencias, sin desplegar.

**Límite explícito:** [createOffersWorkflow fijado](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/workflows/offer/workflows/create-offers.ts) rechaza ofertas sin un inventory item. No corromper vínculos en BD para fabricar ese estado. [Helper de stock fijado](https://github.com/mercurjs/mercur/blob/v2.4.1/packages/core/src/api/store/offers/helpers.ts) retorna inventory_quantity=0 e in_stock=false cuando faltan links, y booleano en todo cálculo válido; no tratar stock desconocido como cero en el dominio general. AG320 exige booleano y cantidad en escenarios legítimos, stock0/positivo; falta enlace solo comprobado por fuente oficial (no simulado con mutación de links). Cualquier ausencia de computed, price-set o paridad impide aplicación de la proyección.

### AG-317: resultado HTTP real del seed original

[CI exacta 53259858808](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53259858808) completa verde, job 164936163058. Cinco comparaciones: 100+100 ofertas globales, A2/B2 dos cada uno y producto común 30. 234 filas observadas (no son necesariamente ofertas únicas), computed/price_set 234, stock positivo 233, stock cero 1, unknown 0, ladder 0; solo EUR. Bytes JSON no comprimido 532.184→380.675 (-28,5%). Los cinco hashes de contrato coinciden. Tiempos wide/narrow ms: 541/329, 296/301, 34/27, 32/26, 111/171. Resultados mixtos y muestra no válida para p95; no equipararlos al rendimiento de toda la API. Evidencia JSON del log en `docs/performance-evidence/ag317/http.json`. Faltan contexto USD/ladder/sale; AG-320 lo prueba, no aplicar candidato todavía.


### AG-320: contexto HTTP real completado

[CI exacta 53261481779](https://github.com/ErnestoArtime/monorepo-agestyles/actions/runs/53261481779) verde completa, job 164941296937, commit `90dc5c90`. Nueve hashes de contrato iguales: EUR base, USD base + tier por cantidad, inventario cero EUR, EUR de otro vendedor, ausencia de precio USD ajeno, rebaja USD + tier, EUR sin efecto de la rebaja, EUR ajeno sin efecto y EUR restaurado. La sonda finalizó correctamente tras restaurar los datos sintéticos. Total de las nueve comparaciones: 19.857→14.217 bytes JSON sin compresión (-28,4%). No extrapolar a latencia, memoria ni todos los datos del VPS. Evidencia `docs/performance-evidence/ag320/http.json`.

## AG-324: aplicar únicamente la proyección probada

El índice de catálogo usa la lista narrow validada por AG317/320. Se conservan el precio calculado, moneda y tramos por cantidad, stock, IDs de oferta/producto/variante/tienda y nombre de tienda, sin cambiar el tamaño de página, filtros, caché, detalle, checkout ni autorización. El test de catálogo comprueba literalmente los campos y región de la petición indexada; el CI normal conserva las sondas wide/narrow. No se cambia código de Medusa, datos ni dependencias. Sin despliegue/OTA; las cifras anteriores son comparaciones del laboratorio, no mediciones productivas del cambio.
