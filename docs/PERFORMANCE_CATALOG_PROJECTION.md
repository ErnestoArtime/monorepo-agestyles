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
